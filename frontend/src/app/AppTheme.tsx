import { CssBaseline, ThemeProvider } from '@mui/material'
import { useMemo, type ReactNode } from 'react'
import { useColourMode } from './colourMode'
import { themeFor } from './theme'

/** The theme for the chosen colour mode; switching it repaints the whole app at once. */
export function AppTheme({ children }: { children: ReactNode }) {
  const mode = useColourMode(state => state.mode)
  const theme = useMemo(() => themeFor(mode), [mode])
  return (
    <ThemeProvider theme={theme}>
      {/* enableColorScheme also turns the browser's own scrollbars and form controls dark */}
      <CssBaseline enableColorScheme />
      {children}
    </ThemeProvider>
  )
}
