import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { renderWithProviders } from '../test/render'
import { useColourMode } from './colourMode'
import { ColourModeToggle } from './ColourModeToggle'

describe('The colour mode button', () => {
  beforeEach(() => useColourMode.setState({ mode: 'light' }))

  it('switches to the dark theme and offers the light one back', async () => {
    const { user } = renderWithProviders(<ColourModeToggle />)

    await user.click(screen.getByRole('button', { name: 'Σκοτεινό θέμα' }))

    expect(useColourMode.getState().mode).toBe('dark')
    expect(screen.getByRole('button', { name: 'Φωτεινό θέμα' })).toBeInTheDocument()
  })

  it('remembers the choice in this browser', async () => {
    const { user } = renderWithProviders(<ColourModeToggle />)

    await user.click(screen.getByRole('button', { name: 'Σκοτεινό θέμα' }))

    expect(JSON.parse(localStorage.getItem('tameio-colour-mode')!).state.mode).toBe('dark')
  })
})
