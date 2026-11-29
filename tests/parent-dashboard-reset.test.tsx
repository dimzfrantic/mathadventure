import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { ParentDashboard } from '../src/features/math-drill/ParentDashboard'
import * as sessionApi from '../src/features/math-drill/api/sessionApi'
import type { RewardWiringResult } from '../src/features/math-drill/rewardWiring'

vi.mock('../src/features/math-drill/api/sessionApi', () => ({
  getParentStatus: vi.fn().mockResolvedValue({ configured: true, locked: false, remainingAttempts: 5 }),
  setupParentPin: vi.fn().mockResolvedValue({ success: true, message: 'PIN configured' }),
  verifyParentPin: vi.fn().mockResolvedValue({ success: true, sessionToken: 'mock-token' }),
  lockParent: vi.fn().mockResolvedValue({ success: true }),
  checkParentSession: vi.fn().mockResolvedValue(true),
  getParentSessionToken: vi.fn().mockReturnValue('mock-token'),
  setParentSessionToken: vi.fn(),
  clearParentSessionToken: vi.fn(),
  checkServerHealth: vi.fn().mockResolvedValue({ status: 'ok', uptime: 100, sessions: 0, timestamp: Date.now() }),
  resetServerHistory: vi.fn().mockResolvedValue({ success: true, message: 'All session history cleared' }),
  resetServerStars: vi.fn().mockResolvedValue({ success: true, config: { initialStars: 59 }, balance: { availableBalance: 59 } }),
}))

vi.mock('../src/features/math-drill/api/childRewardApi', () => ({
  fetchChildRewardSummary: vi.fn().mockResolvedValue({
    availableBalance: 59,
    rupiahPerStar: 1000,
  }),
}))

describe('Parent Dashboard Reset Functionality', () => {
  const mockClearCompletedSessions = vi.fn().mockResolvedValue(undefined)
  const mockStore = {
    list: vi.fn().mockResolvedValue({ status: 'success', records: [] }),
    clearCompletedSessions: mockClearCompletedSessions,
  }

  const mockController = {
    getState: vi.fn().mockReturnValue({
      status: 'ready',
      transactions: [],
      corrections: [],
      config: { rupiahPerStar: 1000, minStarsPerRedemption: 1, maxStarsPerRedemption: 100 },
      balance: {
        availableBalance: 59,
        totalCollectibleStarsEarned: 59,
        totalStarsRedeemed: 0,
        totalRupiahPaid: 0,
        unredeemedStarsValueRupiah: 59000,
      },
    }),
    getBalance: vi.fn().mockResolvedValue(59),
    getAvailableStars: vi.fn().mockReturnValue(59),
    load: vi.fn().mockImplementation(async () => mockController.getState()),
    reload: vi.fn().mockResolvedValue(undefined),
    syncWithRemote: vi.fn().mockResolvedValue(undefined),
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    vi.spyOn(window, 'alert').mockImplementation(() => {})
    ;(window as any).__TEST_PARENT_AUTH__ = true
  })

  afterEach(() => {
    delete (window as any).__TEST_PARENT_AUTH__
  })

  it('renders reset history button and invokes resetServerHistory & clearCompletedSessions on confirm', async () => {
    render(
      <ParentDashboard
        store={mockStore as any}
        controller={mockController as any}
        onBack={() => {}}
      />
    )

    const learningTabBtn = await screen.findByRole('button', { name: /Progres Belajar/i })
    fireEvent.click(learningTabBtn)

    const resetBtn = await screen.findByRole('button', { name: /Reset Riwayat Latihan/i })
    expect(resetBtn).toBeInTheDocument()

    fireEvent.click(resetBtn)

    await waitFor(() => {
      expect(window.confirm).toHaveBeenCalled()
      expect(sessionApi.resetServerHistory).toHaveBeenCalled()
      expect(mockClearCompletedSessions).toHaveBeenCalled()
    })
  })

  it('renders reset stars controls in rewards settings and invokes resetServerStars on confirm', async () => {
    render(
      <ParentDashboard
        store={mockStore as any}
        controller={mockController as any}
        onBack={() => {}}
      />
    )

    const rewardsTabBtn = await screen.findByRole('button', { name: /Reward & Penukaran/i })
    fireEvent.click(rewardsTabBtn)

    const resetStarsInput = await screen.findByLabelText(/Bintang Awal/i)
    expect(resetStarsInput).toBeInTheDocument()
    expect(resetStarsInput).toHaveValue(59)

    const resetStarsBtn = screen.getByRole('button', { name: /Reset Saldo Bintang/i })
    fireEvent.click(resetStarsBtn)

    await waitFor(() => {
      expect(window.confirm).toHaveBeenCalled()
      expect(sessionApi.resetServerStars).toHaveBeenCalledWith(59)
    })
  })
})
