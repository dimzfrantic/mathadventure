import type { SessionRewardInputV1, SessionRewardV1 } from './rewardTypes'
import { calculateSessionRewardV1 } from './rewardRulesV1.ts'

/**
 * Extended reward calculation for Phase 2 — adds conditional speed bonus for Challenge.
 *
 * Rules:
 * - Speed bonus: Challenge ONLY, requires all conditions:
 *   • endReason = 'completed'
 *   • accuracy >= 80%
 *   • remaining time >= 20% of allocated time
 *   • Metadata (remainingMs, deadlineAt, startedAt) valid
 * - Regular: No speed bonus (uses base reward)
 */

export interface SessionRewardInputV2Extended extends SessionRewardInputV1 {
  readonly mode: 'regular' | 'challenge'
  readonly endReason?: 'completed' | 'timeout'
  readonly remainingMs?: number | null
  readonly deadlineAt?: number | null
  readonly startedAt?: number | null
  readonly levels?: number | readonly number[]
}

export function isLevelEligibleForReward(levels: number | readonly number[] | undefined): boolean {
  if (levels === undefined) return false
  if (typeof levels === 'number') return levels === 4 || levels === 5
  if (!Array.isArray(levels) || levels.length === 0) return false
  return levels.every(lvl => lvl === 4 || lvl === 5)
}

export interface SessionRewardV2Extended extends SessionRewardV1 {
  readonly speedBonusApplied: boolean
  readonly challengeMultiplierApplied: boolean
  readonly finalStars: number
}

/**
 * Calculate session reward with Challenge multiplier and conditional speed bonus.
 * @param input Session parameters including mode, endReason, and timer metadata
 * @returns Extended reward with speed bonus flag and final stars after multiplier
 */
export function calculateSessionRewardV2Extended(
  input: SessionRewardInputV2Extended
): SessionRewardV2Extended {
  if (input.levels !== undefined && !isLevelEligibleForReward(input.levels)) {
    const baseReward = calculateSessionRewardV1({
      plannedCount: input.plannedCount,
      completedCount: input.completedCount,
      totalPoints: input.totalPoints,
    })
    return {
      ...baseReward,
      collectibleStars: 0,
      sessionStars: 0,
      speedBonusApplied: false,
      challengeMultiplierApplied: false,
      finalStars: 0,
    }
  }

  // Step 1: Calculate base reward (Rules A-E)
  const baseReward = calculateSessionRewardV1({
    plannedCount: input.plannedCount,
    completedCount: input.completedCount,
    totalPoints: input.totalPoints,
  })

  // Step 2: Calculate speed bonus (Challenge only, conditional)
  let speedBonusStars = 0
  let speedBonusApplied = false

  if (
    input.mode === 'challenge' &&
    input.endReason === 'completed' &&
    input.remainingMs !== null &&
    input.remainingMs !== undefined &&
    input.deadlineAt !== null &&
    input.deadlineAt !== undefined &&
    input.startedAt !== null &&
    input.startedAt !== undefined
  ) {
    const timeAvailable = input.deadlineAt - input.startedAt
    
    // Validate timer metadata: timeAvailable must be positive
    if (timeAvailable > 0) {
      const coverage = input.plannedCount > 0 ? input.completedCount / input.plannedCount : 0

      // Use integer arithmetic for accuracy check (same as V1 rules)
      // Accuracy >= 80% <=> 5 * S2 >= 8 * completedCount (where S2 = 2*totalPoints)
      const S2 = 2 * input.totalPoints
      const isIntegerS2 = Number.isInteger(S2)
      const isAccuracy80 = isIntegerS2
        ? 5 * S2 >= 8 * input.completedCount
        : (input.totalPoints / input.completedCount) >= 0.8 - 1e-12

      // ALL conditions must be met:
      // 1. Coverage >= 70%
      // 2. Accuracy >= 80% (using integer arithmetic)
      // 3. Time remaining >= 20% of allocated time
      if (
        coverage >= 0.7 &&
        isAccuracy80 &&
        input.remainingMs >= timeAvailable * 0.2
      ) {
        speedBonusStars = 1
        speedBonusApplied = true
      }
    }
  }

  // Step 3: Final stars calculation
  // Challenge multiplier removed: finalStars = collectibleStars + speedBonusStars
  const finalStars = baseReward.collectibleStars + speedBonusStars
  const challengeMultiplierApplied = false

  return {
    ...baseReward,
    speedBonusApplied,
    challengeMultiplierApplied,
    finalStars,
  }
}
