import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ChildRedemption } from '../src/features/math-drill/ChildRedemption'

const baseSummary = {
  totalEarned: 10,
  pendingStars: 0,
  confirmedStars: 0,
  availableStars: 10,
  rupiahPerStar: 500,
  minStarsPerRedemption: 1,
  maxStarsPerRedemption: 100,
  recentTransactions: [],
}

const json = (body: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response

beforeEach(() => { sessionStorage.clear() })
afterEach(() => { vi.unstubAllGlobals(); sessionStorage.clear() })

describe('ChildRedemption Percentage Slider', () => {
  it('renders slider below star input and above rupiah preview with two-way sync', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(baseSummary)))
    render(<ChildRedemption />)

    // Open details
    fireEvent.click(await screen.findByText('Tukar Bintang'))

    const starInput = screen.getByLabelText('Jumlah bintang') as HTMLInputElement
    const slider = screen.getByLabelText('Persentase tukar bintang') as HTMLInputElement
    const preview = screen.getByTestId('child-preview')

    // Initial state: starts at default (1 star out of 10 available -> 10%)
    expect(starInput.value).toBe('1')
    expect(slider.value).toBe('10')
    expect(screen.getByText('10%')).toBeInTheDocument()
    expect(preview).toHaveTextContent('Rp 500')

    // Moving slider to 50% updates star input to 5 and rupiah to Rp 2.500
    fireEvent.change(slider, { target: { value: '50' } })
    expect(starInput.value).toBe('5')
    expect(slider.value).toBe('50')
    expect(screen.getByText('50%')).toBeInTheDocument()
    expect(preview).toHaveTextContent('Rp 2.500')

    // Typing directly into star input (8 stars) updates slider to 80%
    fireEvent.change(starInput, { target: { value: '8' } })
    expect(slider.value).toBe('80')
    expect(screen.getByText('80%')).toBeInTheDocument()
    expect(preview).toHaveTextContent('Rp 4.000')

    // Moving slider to 100% selects all 10 stars
    fireEvent.change(slider, { target: { value: '100' } })
    expect(starInput.value).toBe('10')
    expect(slider.value).toBe('100')
    expect(screen.getByText('100%')).toBeInTheDocument()
    expect(preview).toHaveTextContent('Rp 5.000')
  })

  it('disables slider when available stars are below minimum', async () => {
    const zeroSummary = { ...baseSummary, availableStars: 0 }
    vi.stubGlobal('fetch', vi.fn(async () => json(zeroSummary)))
    render(<ChildRedemption />)

    fireEvent.click(await screen.findByText('Tukar Bintang'))
    const slider = screen.getByLabelText('Persentase tukar bintang') as HTMLInputElement
    expect(slider).toBeDisabled()
  })
})
