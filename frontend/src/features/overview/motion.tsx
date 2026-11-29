import { Box } from '@mui/material'
import { keyframes } from '@mui/material/styles'
import { useEffect, useRef, useState } from 'react'

// Motion for a bank: once, on arrival, short and eased; never looping, never on every hover.
// Anyone who asked their system for less motion sees the finished page straight away.

// Read by screen readers, invisible on screen
const visuallyHidden = { position: 'absolute', width: '1px', height: '1px', margin: '-1px', padding: 0, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0 } as const

const quiet = '@media (prefers-reduced-motion: reduce)'
const ease = 'cubic-bezier(0.2, 0.7, 0.2, 1)'

/** True when the system asks for less motion, or cannot say (tests, old browsers): then nothing moves. */
export function reducedMotion() {
  return typeof window === 'undefined' || typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

const grow = keyframes`from { transform: scaleY(0); } to { transform: scaleY(1); }`
const draw = keyframes`from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; }`
const fade = keyframes`from { opacity: 0; } to { opacity: 1; }`
const rise = keyframes`from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; }`

/** A column grows up from its baseline; `delay` staggers neighbours by a few milliseconds. */
export const growUp = (delay: number) => ({
  transformBox: 'fill-box',
  transformOrigin: 'bottom',
  animation: `${grow} 700ms ${ease} ${delay}ms both`,
  [quiet]: { animation: 'none' },
})

/** A line drawn once from left to right; the path needs pathLength="1". */
export const drawLine = {
  strokeDasharray: 1,
  animation: `${draw} 1100ms ${ease} both`,
  [quiet]: { animation: 'none', strokeDasharray: 'none' },
}

export const fadeIn = (delay = 0) => ({ animation: `${fade} 600ms ${ease} ${delay}ms both`, [quiet]: { animation: 'none' } })

/** A card settles into place, a little after the one before it. */
export const riseIn = (order: number) => ({ animation: `${rise} 500ms ${ease} ${order * 70}ms both`, [quiet]: { animation: 'none' } })

/** Counts from where it was to `target` over `duration` ms, easing out; just `target` when motion is reduced. */
export function useCountUp(target: number, duration = 900) {
  const [value, setValue] = useState(0)
  const shown = useRef(0)
  useEffect(() => {
    if (reducedMotion()) return
    const start = performance.now()
    const origin = shown.current
    let frame = 0
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      shown.current = origin + (target - origin) * (1 - (1 - t) ** 3)
      setValue(shown.current)
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target, duration])
  return reducedMotion() ? target : value
}

/**
 * A figure that counts up as the page arrives. Screen readers get the final figure only, never the
 * numbers flying past on the way.
 */
export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const shown = useCountUp(value)
  if (shown === value) return <>{format(value)}</>
  return (
    <>
      <span aria-hidden>{format(shown)}</span>
      <Box component="span" sx={visuallyHidden}>
        {format(value)}
      </Box>
    </>
  )
}
