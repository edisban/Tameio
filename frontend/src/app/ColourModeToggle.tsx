import DarkModeOutlinedIcon from '@mui/icons-material/DarkModeOutlined'
import LightModeOutlinedIcon from '@mui/icons-material/LightModeOutlined'
import { IconButton, Tooltip } from '@mui/material'
import { useColourMode } from './colourMode'

/** One button: it shows what a click switches to. */
export function ColourModeToggle() {
  const { mode, toggle } = useColourMode()
  const label = mode === 'dark' ? 'Φωτεινό θέμα' : 'Σκοτεινό θέμα'
  return (
    <Tooltip title={label}>
      <IconButton aria-label={label} size="small" sx={{ color: 'inherit' }} onClick={toggle}>
        {mode === 'dark' ? <LightModeOutlinedIcon fontSize="small" /> : <DarkModeOutlinedIcon fontSize="small" />}
      </IconButton>
    </Tooltip>
  )
}
