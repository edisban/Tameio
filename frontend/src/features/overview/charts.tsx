import { Box, Stack, Tooltip, Typography, useTheme } from '@mui/material'
import { alpha } from '@mui/material/styles'
import { useState } from 'react'
import { formatMoney, MONTH_NAMES, MONTHS } from '../../format'
import { axisLabel, columnPath, niceMax, useWidth } from '../accounting/charts'
import type { CashFlowMonth } from './api'
import { drawLine, fadeIn, growUp } from './motion'

// The two series, in the fixed categorical order: money in first, money out second
export const INCOME = '#257de0'
export const EXPENSES = '#f47230'

const HEIGHT = 240
const pad = { top: 12, right: 8, bottom: 26, left: 52 }

/** "2026-11" as its short and long names: Νοε, Νοέμβριος 2026 */
export function monthLabels(month: string) {
  const [year, number] = month.split('-').map(Number)
  const index = (number ?? 1) - 1
  return { short: MONTHS[index] ?? month, long: `${MONTH_NAMES[index] ?? month} ${year}` }
}

/** An axis from 0, or from below it when a value is negative, in clean 1-2-5 steps. */
export function niceRange(values: number[]) {
  const lo = Math.min(0, ...values)
  const hi = Math.max(0, ...values)
  if (lo >= 0) return { min: 0, ...niceMax(hi) }
  const { step } = niceMax(hi - lo)
  return { min: Math.floor(lo / step) * step, max: Math.max(step, Math.ceil(hi / step) * step), step }
}

function Grid({ width, min, max, step, y }: { width: number; min: number; max: number; step: number; y: (v: number) => number }) {
  const theme = useTheme()
  const ticks = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => min + i * step)
  const span = Math.max(Math.abs(min), Math.abs(max))
  return (
    <>
      {ticks.map(t => (
        <g key={t}>
          <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke={theme.palette.divider} strokeWidth={1} />
          <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={theme.palette.text.secondary}>
            {axisLabel(t, span)}
          </text>
        </g>
      ))}
    </>
  )
}

/** The key for two series: a swatch beside each name, the names in text colour. */
export function Legend() {
  return (
    <Stack direction="row" spacing={2} component="ul" aria-label="Υπόμνημα" sx={{ listStyle: 'none', p: 0, m: 0 }}>
      {[
        { colour: INCOME, label: 'Έσοδα' },
        { colour: EXPENSES, label: 'Έξοδα' },
      ].map(s => (
        <Stack key={s.label} component="li" direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
          <Box sx={{ width: 10, height: 10, borderRadius: '3px', bgcolor: s.colour }} />
          <Typography variant="body2" color="text.secondary">
            {s.label}
          </Typography>
        </Stack>
      ))}
    </Stack>
  )
}

/**
 * Money in beside money out for each month: paired thin columns with a 2px gap, one tooltip per
 * month whose hit area is the whole month, and the columns growing up from the baseline on arrival.
 */
export function CashFlowChart({ months }: { months: CashFlowMonth[] }) {
  const theme = useTheme()
  const [box, width] = useWidth()
  const plotW = width - pad.left - pad.right
  const plotH = HEIGHT - pad.top - pad.bottom
  const { max, step } = niceMax(Math.max(...months.flatMap(m => [m.income, m.expenses])))
  const band = plotW / months.length
  const barW = Math.min(16, (band * 0.7 - 2) / 2)
  const y = (v: number) => pad.top + plotH - (v / max) * plotH

  return (
    <Box ref={box}>
      <Box
        component="svg"
        width={width}
        height={HEIGHT}
        viewBox={`0 0 ${width} ${HEIGHT}`}
        role="img"
        aria-label="Έσοδα και έξοδα ανά μήνα"
        sx={{ display: 'block', maxWidth: '100%' }}
      >
        <Grid width={width} min={0} max={max} step={step} y={y} />
        {months.map((m, i) => {
          const { short, long } = monthLabels(m.month)
          const x = pad.left + i * band + (band - (barW * 2 + 2)) / 2
          const net = m.income - m.expenses
          return (
            <Tooltip
              key={m.month}
              arrow
              title={
                <Stack spacing={0.25}>
                  <Typography variant="caption" sx={{ fontWeight: 700 }}>
                    {long}
                  </Typography>
                  <Typography variant="body2">Έσοδα {formatMoney(m.income)}</Typography>
                  <Typography variant="body2">Έξοδα {formatMoney(m.expenses)}</Typography>
                  <Typography variant="caption">Καθαρό {formatMoney(net)}</Typography>
                </Stack>
              }
            >
              <g
                tabIndex={0}
                aria-label={`${long}: έσοδα ${formatMoney(m.income)}, έξοδα ${formatMoney(m.expenses)}`}
                style={{ outline: 'none' }}
              >
                <rect x={pad.left + i * band} y={pad.top} width={band} height={plotH} fill="transparent" />
                {m.income > 0 && (
                  <Box component="path" d={columnPath(x, y(m.income), barW, y(0) - y(m.income))} fill={INCOME} sx={growUp(i * 35)} />
                )}
                {m.expenses > 0 && (
                  <Box
                    component="path"
                    d={columnPath(x + barW + 2, y(m.expenses), barW, y(0) - y(m.expenses))}
                    fill={EXPENSES}
                    sx={growUp(i * 35 + 60)}
                  />
                )}
                {/* On a phone a month is too narrow for its name: then every other one, the latest always */}
                {(band >= 36 || (months.length - 1 - i) % 2 === 0) && (
                  <text x={pad.left + i * band + band / 2} y={HEIGHT - 8} textAnchor="middle" fontSize={11} fill={theme.palette.text.secondary}>
                    {short}
                  </text>
                )}
              </g>
            </Tooltip>
          )
        })}
      </Box>
    </Box>
  )
}

/**
 * The balance at the end of each month: a 2px line over a 10% wash, drawn once from left to right.
 * Hovering or focusing a month shows a guide line, a marker and its balance.
 */
export function BalanceChart({ months }: { months: CashFlowMonth[] }) {
  const theme = useTheme()
  const [box, width] = useWidth()
  const [active, setActive] = useState<number | null>(null)
  const plotW = width - pad.left - pad.right
  const plotH = HEIGHT - pad.top - pad.bottom
  const { min, max, step } = niceRange(months.map(m => m.closingBalance))
  const band = plotW / months.length
  const x = (i: number) => pad.left + i * band + band / 2
  const y = (v: number) => pad.top + plotH - ((v - min) / (max - min)) * plotH
  const points = months.map((m, i) => `${x(i)},${y(m.closingBalance)}`)
  const line = `M${points.join(' L')}`
  const area = `${line} L${x(months.length - 1)},${y(Math.max(min, 0))} L${x(0)},${y(Math.max(min, 0))} Z`
  const shown = active === null ? undefined : months[active]

  return (
    <Box ref={box} sx={{ position: 'relative' }} onMouseLeave={() => setActive(null)}>
      <Box
        component="svg"
        width={width}
        height={HEIGHT}
        viewBox={`0 0 ${width} ${HEIGHT}`}
        role="img"
        aria-label="Υπόλοιπο στο τέλος κάθε μήνα"
        sx={{ display: 'block', maxWidth: '100%' }}
      >
        <Grid width={width} min={min} max={max} step={step} y={y} />
        <Box component="path" d={area} fill={alpha(INCOME, 0.1)} sx={fadeIn(500)} />
        <Box component="path" d={line} pathLength={1} fill="none" stroke={INCOME} strokeWidth={2} strokeLinejoin="round" sx={drawLine} />
        {active !== null && shown && (
          <g pointerEvents="none">
            <line x1={x(active)} x2={x(active)} y1={pad.top} y2={pad.top + plotH} stroke={theme.palette.text.secondary} strokeWidth={1} strokeDasharray="3 3" />
            <circle cx={x(active)} cy={y(shown.closingBalance)} r={5} fill={INCOME} stroke={theme.palette.background.paper} strokeWidth={2} />
          </g>
        )}
        {months.map((m, i) => {
          const { short, long } = monthLabels(m.month)
          return (
            <g
              key={m.month}
              tabIndex={0}
              aria-label={`${long}: υπόλοιπο ${formatMoney(m.closingBalance)}`}
              onMouseEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              style={{ outline: 'none' }}
            >
              <rect x={pad.left + i * band} y={pad.top} width={band} height={plotH} fill="transparent" />
              {/* Every other month named, so twelve labels never crowd a half-width card */}
              {(months.length - 1 - i) % 2 === 0 && (
                <text x={x(i)} y={HEIGHT - 8} textAnchor="middle" fontSize={11} fill={theme.palette.text.secondary}>
                  {short}
                </text>
              )}
            </g>
          )
        })}
      </Box>
      {active !== null && shown && (
        <Box
          role="status"
          sx={{
            position: 'absolute',
            top: 4,
            left: Math.min(Math.max(x(active) - 70, 0), width - 150),
            width: 140,
            pointerEvents: 'none',
            bgcolor: 'background.paper',
            border: 1,
            borderColor: 'divider',
            borderRadius: 1,
            boxShadow: 2,
            px: 1.25,
            py: 0.75,
          }}
        >
          <Typography variant="caption" color="text.secondary">
            {monthLabels(shown.month).long}
          </Typography>
          <Typography variant="body2" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
            {formatMoney(shown.closingBalance)}
          </Typography>
        </Box>
      )}
    </Box>
  )
}
