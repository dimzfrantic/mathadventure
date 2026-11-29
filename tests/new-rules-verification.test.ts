import { describe, expect, it } from 'vitest'
import { calculateSessionRewardV2Extended, isLevelEligibleForReward } from '../src/features/math-drill/reward/rewardRulesV2Extended'
import { answerQuestion, createScoreState, generateSession } from '../src/features/math-drill/domain'
import { validateSavedSession } from '../src/features/math-drill/persistence/sessionCodec'
import { createSessionController } from '../src/features/math-drill/persistence/sessionController'
import { remainingSessionMs } from '../src/features/math-drill/persistence/sessionTimer'
import { validateCompletedSession as validateHistorySession } from '../src/features/math-drill/persistence/completedSessionCodec'
import { projectCompletedSession } from '../src/features/math-drill/persistence/completedSessionProjection'
import { evaluateCompletedSessionRewardV1, aggregateRewardCollectionV1 } from '../src/features/math-drill/reward/rewardEngine'

describe('Aturan Baru: Level 4 & 5 Only Reward', () => {
  it('isLevelEligibleForReward returns true only for Level 4 and 5', () => {
    expect(isLevelEligibleForReward(1)).toBe(false)
    expect(isLevelEligibleForReward(2)).toBe(false)
    expect(isLevelEligibleForReward(3)).toBe(false)
    expect(isLevelEligibleForReward(4)).toBe(true)
    expect(isLevelEligibleForReward(5)).toBe(true)
  })

  it('isLevelEligibleForReward strictly checks challenge multi-levels', () => {
    // Hanya level 4 dan/atau 5 yang boleh
    expect(isLevelEligibleForReward([4, 5])).toBe(true)
    expect(isLevelEligibleForReward([4])).toBe(true)
    expect(isLevelEligibleForReward([5])).toBe(true)

    // Jika mengandung level 1, 2, atau 3 -> false (ketat)
    expect(isLevelEligibleForReward([3, 4])).toBe(false)
    expect(isLevelEligibleForReward([1, 2, 4])).toBe(false)
    expect(isLevelEligibleForReward([1, 2, 3])).toBe(false)
    expect(isLevelEligibleForReward([])).toBe(false)
  })

  it('calculateSessionRewardV2Extended returns 0 stars when level is not eligible', () => {
    const result = calculateSessionRewardV2Extended({
      mode: 'challenge',
      plannedCount: 20,
      completedCount: 20,
      totalPoints: 20,
      endReason: 'completed',
      remainingMs: 40000,
      startedAt: 1000,
      deadlineAt: 61000,
      levels: [3, 4], // mengandung level 3 -> tidak berhak dapat bintang
    })
    expect(result.collectibleStars).toBe(0)
    expect(result.finalStars).toBe(0)
  })

  it('calculateSessionRewardV2Extended awards stars when challenge strictly uses Level 4 and 5', () => {
    const result = calculateSessionRewardV2Extended({
      mode: 'challenge',
      plannedCount: 20,
      completedCount: 20,
      totalPoints: 20,
      endReason: 'completed',
      remainingMs: 40000,
      startedAt: 1000,
      deadlineAt: 61000,
      levels: [4, 5],
    })
    // 3 base + 1 speed bonus = 4 stars (pengali tantangan 1.5x telah dihapus)
    expect(result.finalStars).toBe(4)
  })
})

describe('Aturan Scoring: Percobaan 2x untuk Level 1, 2, 3 dan Single Attempt untuk Level 4, 5', () => {
  const mockSessionLevel1 = {
    id: 'test-session-l1',
    questions: [
      {
        key: 'q1',
        level: 1 as const,
        operation: 'addition' as const,
        prompt: '1 + 1',
        operands: [1, 1],
        answer: 2,
        choices: [1, 2, 3],
        correctChoiceIndex: 1,
        skillTags: [] as const,
      },
    ],
  }

  const mockSessionLevel4 = {
    id: 'test-session-l4',
    questions: [
      {
        key: 'q4',
        level: 4 as const,
        operation: 'addition' as const,
        prompt: '12 + 15',
        operands: [12, 15],
        answer: 27,
        choices: [25, 27, 30],
        correctChoiceIndex: 1,
        skillTags: [] as const,
      },
    ],
  }

  it('Level 1-3: jawaban salah di percobaan pertama status awaiting-second-attempt dan bisa coba lagi', () => {
    const initial = createScoreState(mockSessionLevel1)
    const res = answerQuestion(initial, mockSessionLevel1, 'q1', 0) // salah
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.state.responses['q1']).toEqual({
      status: 'awaiting-second-attempt',
      attempts: [0],
      points: 0,
    })

    // Percobaan kedua benar mendapat 0.5 poin
    const retry = answerQuestion(res.state, mockSessionLevel1, 'q1', 1)
    expect(retry.ok).toBe(true)
    if (!retry.ok) return
    expect(retry.state.responses['q1']).toEqual({
      status: 'completed',
      attempts: [0, 1],
      points: 0.5,
    })
  })

  it('Level 4-5: jawaban salah langsung selesai (single attempt) dengan 0 poin tanpa kesempatan kedua', () => {
    const initial = createScoreState(mockSessionLevel4)
    const res = answerQuestion(initial, mockSessionLevel4, 'q4', 0) // salah
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.state.responses['q4']).toEqual({
      status: 'completed',
      attempts: [0],
      points: 0,
    })

    // Tidak bisa menjawab ulang
    const retry = answerQuestion(res.state, mockSessionLevel4, 'q4', 1)
    expect(retry.ok).toBe(false)
  })

  it('validates session codec when question is answered incorrectly (single attempt with 0 points)', () => {
    const generated = generateSession({ level: 4, mode: 'addition', count: 10, seed: 12345 })
    expect(generated.ok).toBe(true)
    if (!generated.ok) return
    const session = generated.session
    const q = session.questions[0]
    const wrongChoice = (q.correctChoiceIndex + 1) % q.choices.length

    const scoring = answerQuestion(createScoreState(session), session, q.key, wrongChoice)
    expect(scoring.ok).toBe(true)
    if (!scoring.ok) return

    const wrongSnapshot = {
      schemaVersion: 2,
      mode: 'regular' as const,
      instanceId: '123e4567-e89b-42d3-a456-426614174000',
      sessionId: session.id,
      revision: 1,
      createdAt: 1000,
      updatedAt: 1000,
      session,
      score: scoring.state,
      cursor: {
        questionIndex: 0,
        phase: 'manual-advance' as const,
        pendingAdvanceAt: null,
      },
      timing: {
        durationMs: 60000,
        startedAt: 1000,
        deadlineAt: 61000,
        endedAt: null,
        remainingMs: null,
        endReason: null,
      },
    }

    const validation = validateSavedSession(wrongSnapshot)
    expect(validation.status).toBe('valid')
  })

  it('accepts extended deadlineAt from round pause in sessionCodec', () => {
    const generated = generateSession({ level: 4, mode: 'addition', count: 10, seed: 67890 })
    expect(generated.ok).toBe(true)
    if (!generated.ok) return

    const snapshot = {
      schemaVersion: 2,
      mode: 'regular' as const,
      instanceId: '11111111-1111-4111-8111-111111111111',
      sessionId: generated.session.id,
      revision: 2,
      createdAt: 1000,
      updatedAt: 15000,
      session: generated.session,
      score: createScoreState(generated.session),
      cursor: {
        questionIndex: 0,
        phase: 'answering' as const,
        pendingAdvanceAt: null,
      },
      timing: {
        durationMs: 60000,
        startedAt: 1000,
        deadlineAt: 61000 + 5000, // 5 second pause extension
        endedAt: null,
        remainingMs: null,
        endReason: null,
      },
    }

    const validation = validateSavedSession(snapshot)
    expect(validation.status).toBe('valid')
  })

  it('extends deadlineAt by exact pause duration when continueRound is called', async () => {
    let currentTime = 1000
    let nextId = 0
    const tasks = new Map<number, { readonly callback: () => void | Promise<void>; readonly dueAt: number }>()
    const mockTimers = {
      now: () => currentTime,
      setTimeout(callback: () => void | Promise<void>, delayMs: number) {
        const id = ++nextId
        tasks.set(id, { callback, dueAt: currentTime + delayMs })
        return id
      },
      clearTimeout(id: unknown) {
        tasks.delete(id as number)
      },
      async advanceBy(ms: number) {
        const target = currentTime + ms
        while (true) {
          const due = [...tasks.entries()].filter(([, t]) => t.dueAt <= target).sort((a, b) => a[1].dueAt - b[1].dueAt)[0]
          if (!due) break
          tasks.delete(due[0])
          currentTime = due[1].dueAt
          await due[1].callback()
        }
        currentTime = target
      },
    }

    let record: any = null
    const mockStore = {
      load: async (_mode: string) => (record ? { status: 'valid' as const, value: record } : { status: 'empty' as const }),
      create: async (snapshot: any) => {
        record = { ...snapshot, revision: 1, createdAt: currentTime, updatedAt: currentTime }
        return { status: 'success' as const, value: record }
      },
      save: async (snapshot: any, _expected: any) => {
        record = { ...snapshot, revision: (record?.revision ?? 1) + 1, createdAt: record?.createdAt ?? currentTime, updatedAt: currentTime }
        return { status: 'success' as const, value: record }
      },
    }

    const controller = createSessionController({ store: mockStore as any, now: mockTimers.now, timers: mockTimers })
    const generated = generateSession({ level: 4, mode: 'addition', count: 4, seed: 999, roundSize: 2 })
    expect(generated.ok).toBe(true)
    if (!generated.ok) return
    const session = generated.session

    await controller.startSession(session, '123e4567-e89b-42d3-a456-426614174001', 60000)
    let state = controller.getState()
    expect(state.status).toBe('ready')
    if (state.status !== 'ready' || state.snapshot.schemaVersion !== 2) return
    expect(state.snapshot.timing.deadlineAt).toBe(61000)

    await controller.submitAnswer(session.questions[0].correctChoiceIndex)
    await mockTimers.advanceBy(600)
    state = controller.getState()
    if (state.status !== 'ready') return
    expect(state.snapshot.cursor.questionIndex).toBe(1)
    expect(state.snapshot.cursor.phase).toBe('answering')

    await controller.submitAnswer(session.questions[1].correctChoiceIndex)
    await mockTimers.advanceBy(600)
    state = controller.getState()
    if (state.status !== 'ready') return
    expect(state.snapshot.cursor.phase).toBe('round')
    const roundEnteredAt = (state.snapshot.cursor as any).roundEnteredAt
    expect(roundEnteredAt).toBe(mockTimers.now())

    const remainingBeforePause = remainingSessionMs((state.snapshot as any).timing, roundEnteredAt)

    // Pause on round screen for 25 seconds
    await mockTimers.advanceBy(25000)

    state = controller.getState()
    if (state.status !== 'ready') return
    expect(state.snapshot.cursor.phase).toBe('round')

    await controller.continueRound()
    state = controller.getState()
    if (state.status !== 'ready' || state.snapshot.schemaVersion !== 2) return
    expect(state.snapshot.cursor.phase).toBe('answering')
    expect(state.snapshot.cursor.questionIndex).toBe(2)

    // Deadline must be extended by exactly 25,000ms
    expect(state.snapshot.timing.deadlineAt).toBe(61000 + 25000)
    const remainingAfterResume = remainingSessionMs(state.snapshot.timing, mockTimers.now())
    expect(remainingAfterResume).toBe(remainingBeforePause)

    // Finish the session
    await controller.submitAnswer(session.questions[2].correctChoiceIndex)
    await mockTimers.advanceBy(600)
    await controller.submitAnswer(session.questions[3].correctChoiceIndex)
    await mockTimers.advanceBy(600)

    state = controller.getState()
    if (state.status !== 'ready' || state.snapshot.schemaVersion !== 2) return
    expect(state.snapshot.cursor.phase).toBe('result')

    // Verification: projectCompletedSession must be valid even with extended deadlineAt
    const projection = projectCompletedSession(state.snapshot, { recordedAt: mockTimers.now() })
    expect(projection.status).toBe('valid')
    if (projection.status !== 'valid') return
    const historyValidation = validateHistorySession(projection.value)
    expect(historyValidation.status).toBe('valid')
  })

  it('evaluates 0 stars in rewardEngine for sessions with levels under 4', () => {
    const level2Record = {
      historySchemaVersion: 2,
      instanceId: '123e4567-e89b-42d3-a456-426614174001',
      sessionId: 'session-l2',
      mode: 'regular',
      operationMode: 'addition',
      endReason: 'completed',
      plannedCount: 10,
      completedCount: 10,
      startedAt: 1000,
      durationMs: 60000,
      deadlineAt: 61000,
      endedAt: 30000,
      remainingMs: 31000,
      recordedAt: 31000,
      outcomes: Array.from({ length: 10 }, () => ({
        level: 2,
        operation: 'addition',
        points: 1,
      })),
    }

    const evalL2 = evaluateCompletedSessionRewardV1(level2Record)
    expect(evalL2.status).toBe('valid')
    if (evalL2.status === 'valid') {
      expect(evalL2.reward.collectibleStars).toBe(0)
      expect(evalL2.reward.sessionStars).toBe(0)
    }

    const summary = aggregateRewardCollectionV1([level2Record])
    expect(summary.totalCollectibleStars).toBe(0)
    expect(summary.totalSessionStars).toBe(0)
  })

  it('evaluates normal stars in rewardEngine for sessions with Level 4 or 5', () => {
    const level4Record = {
      historySchemaVersion: 2,
      instanceId: '123e4567-e89b-42d3-a456-426614174002',
      sessionId: 'session-l4',
      mode: 'regular',
      operationMode: 'addition',
      endReason: 'completed',
      plannedCount: 10,
      completedCount: 10,
      startedAt: 1000,
      durationMs: 60000,
      deadlineAt: 61000,
      endedAt: 30000,
      remainingMs: 31000,
      recordedAt: 31000,
      outcomes: Array.from({ length: 10 }, () => ({
        level: 4,
        operation: 'addition',
        points: 1,
      })),
    }

    const evalL4 = evaluateCompletedSessionRewardV1(level4Record)
    expect(evalL4.status).toBe('valid')
    if (evalL4.status === 'valid') {
      expect(evalL4.reward.collectibleStars).toBe(3)
      expect(evalL4.reward.sessionStars).toBe(3)
    }

    const summary = aggregateRewardCollectionV1([level4Record])
    expect(summary.totalCollectibleStars).toBe(3)
    expect(summary.totalSessionStars).toBe(3)
  })
})
