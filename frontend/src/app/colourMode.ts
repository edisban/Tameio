import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { ColourMode } from './theme'

type ColourModeState = {
  mode: ColourMode
  toggle: () => void
}

/** On a first visit, what the computer is set to; jsdom and old browsers have no matchMedia, so light. */
function systemMode(): ColourMode {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

/**
 * Light or dark, chosen with the button in the menu. It is a preference of this browser, not of the user's
 * account, so it is kept in localStorage and never sent to the server.
 */
export const useColourMode = create<ColourModeState>()(
  persist(
    set => ({
      mode: systemMode(),
      toggle: () => set(state => ({ mode: state.mode === 'dark' ? 'light' : 'dark' })),
    }),
    { name: 'tameio-colour-mode', storage: createJSONStorage(() => localStorage), partialize: state => ({ mode: state.mode }) },
  ),
)
