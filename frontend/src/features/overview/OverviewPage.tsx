import ArrowDownwardRoundedIcon from '@mui/icons-material/ArrowDownwardRounded'
import ArrowUpwardRoundedIcon from '@mui/icons-material/ArrowUpwardRounded'
import CallMadeRoundedIcon from '@mui/icons-material/CallMadeRounded'
import CallReceivedRoundedIcon from '@mui/icons-material/CallReceivedRounded'
import {
  Alert,
  Box,
  Card,
  CardContent,
  FormControlLabel,
  Link,
  List,
  ListItem,
  ListItemText,
  Skeleton,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material'
import { useState, type ReactNode } from 'react'
import { Link as RouterLink, useParams } from 'react-router'
import { formatDateTime, formatLongDay, formatMoney } from '../../format'
import { useYearSummary } from '../accounting/api'
import { BarList } from '../accounting/charts'
import { useAccounts, useStatement } from '../banking/api'
import { useBusiness } from '../businesses/api'
import { BusinessHeader } from '../businesses/BusinessHeader'
import { categoryLabel } from '../documents/categories'
import { useApplications } from '../lending/api'
import { useCashFlow, type CashFlowMonth } from './api'
import { BalanceChart, CashFlowChart, Legend, monthLabels } from './charts'
import { CountUp, riseIn } from './motion'

const num = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' } as const

function Panel({ title, action, order, children }: { title: string; action?: ReactNode; order: number; children: ReactNode }) {
  return (
    <Card variant="outlined" sx={{ height: '100%', ...riseIn(order) }}>
      <CardContent>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1.5, minHeight: 32 }}>
          <Typography variant="h6" component="h2">
            {title}
          </Typography>
          {action}
        </Stack>
        {children}
      </CardContent>
    </Card>
  )
}

/**
 * The change since last month, coloured by whether it is good news: more income is, more spending is not.
 * The arrow and the sign carry it too, so colour is never alone.
 */
function Change({ now, before, previous, upIsGood }: { now: number; before: number; previous: string; upIsGood: boolean }) {
  const delta = Math.round((now - before) * 100) / 100
  if (delta === 0) {
    return (
      <Typography variant="caption" color="text.secondary">
        ίδια με τον {previous}
      </Typography>
    )
  }
  const up = delta > 0
  const Arrow = up ? ArrowUpwardRoundedIcon : ArrowDownwardRoundedIcon
  return (
    <Stack direction="row" useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap', columnGap: 0.5, color: up === upIsGood ? 'success.main' : 'error.main' }}>
      <Arrow sx={{ fontSize: 16 }} />
      <Typography variant="caption" sx={{ fontWeight: 600, ...num }}>
        {up ? '+' : '−'}
        {formatMoney(Math.abs(delta))}
      </Typography>
      <Typography variant="caption" sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>
        από τον {previous}
      </Typography>
    </Stack>
  )
}

function Tile({ label, value, order, children }: { label: string; value: number; order: number; children: ReactNode }) {
  return (
    <Card variant="outlined" sx={riseIn(order)}>
      <CardContent>
        <Typography variant="body2" color="text.secondary">
          {label}
        </Typography>
        <Typography variant="h5" component="p" sx={{ fontWeight: 600, my: 0.5, ...num }}>
          <CountUp value={value} format={formatMoney} />
        </Typography>
        {children}
      </CardContent>
    </Card>
  )
}

/** One hero figure, the balance, then this month's money in, out and what is left, against last month. */
function Figures({ balance, accounts, months }: { balance: number; accounts: number; months: CashFlowMonth[] }) {
  const now = months.at(-1)
  const before = months.at(-2)
  if (!now || !before) return null
  // "από τον Νοέμβριο": the month in the accusative, which for every Greek month drops the final ς
  const previous = monthLabels(before.month).long.split(' ')[0]!.slice(0, -1)
  const current = monthLabels(now.month).long

  return (
    <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: '1.4fr 1fr 1fr 1fr' } }}>
      <Card variant="outlined" sx={{ bgcolor: 'secondary.main', color: 'secondary.contrastText', gridColumn: { sm: 'span 2', lg: 'auto' }, ...riseIn(0) }}>
        <CardContent>
          <Typography variant="body2" sx={{ opacity: 0.8 }}>
            Διαθέσιμο υπόλοιπο
          </Typography>
          <Typography variant="h3" component="p" sx={{ my: 0.5, ...num }}>
            <CountUp value={balance} format={formatMoney} />
          </Typography>
          <Typography variant="caption" sx={{ opacity: 0.8 }}>
            {accounts === 1 ? 'σε 1 λογαριασμό' : `σε ${accounts} λογαριασμούς`}
          </Typography>
        </CardContent>
      </Card>
      <Tile label={`Έσοδα · ${current}`} value={now.income} order={1}>
        <Change now={now.income} before={before.income} previous={previous} upIsGood />
      </Tile>
      <Tile label={`Έξοδα · ${current}`} value={now.expenses} order={2}>
        <Change now={now.expenses} before={before.expenses} previous={previous} upIsGood={false} />
      </Tile>
      <Tile label={`Καθαρό · ${current}`} value={now.income - now.expenses} order={3}>
        <Change now={now.income - now.expenses} before={before.income - before.expenses} previous={previous} upIsGood />
      </Tile>
    </Box>
  )
}

function CashFlowTable({ months }: { months: CashFlowMonth[] }) {
  return (
    <TableContainer>
      <Table size="small" aria-label="Έσοδα και έξοδα ανά μήνα">
        <TableHead>
          <TableRow>
            <TableCell>Μήνας</TableCell>
            <TableCell align="right">Έσοδα</TableCell>
            <TableCell align="right">Έξοδα</TableCell>
            <TableCell align="right">Καθαρό</TableCell>
            <TableCell align="right">Υπόλοιπο τέλους</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {months.map(m => (
            <TableRow key={m.month}>
              <TableCell>{monthLabels(m.month).long}</TableCell>
              <TableCell align="right" sx={num}>{formatMoney(m.income)}</TableCell>
              <TableCell align="right" sx={num}>{formatMoney(m.expenses)}</TableCell>
              <TableCell align="right" sx={num}>{formatMoney(m.income - m.expenses)}</TableCell>
              <TableCell align="right" sx={num}>{formatMoney(m.closingBalance)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  )
}

/** Where this year's expense book went, the five biggest categories. */
function Categories({ businessId }: { businessId: string }) {
  const year = new Date().getFullYear()
  const summary = useYearSummary(businessId, year)
  if (summary.isError) return <Alert severity="error">Δεν ήταν δυνατό να φορτωθούν τα έξοδα.</Alert>
  if (!summary.data) return <Skeleton variant="rounded" height={180} />
  const top = [...summary.data.categories].sort((a, b) => b.totals.total - a.totals.total).slice(0, 5)
  if (top.length === 0) {
    return <Typography color="text.secondary">Δεν υπάρχουν επιβεβαιωμένα παραστατικά για το {year}.</Typography>
  }
  return (
    <BarList
      bars={top.map(c => ({
        label: categoryLabel(c.category),
        value: c.totals.total,
        detail: c.totals.count === 1 ? '1 παραστατικό' : `${c.totals.count} παραστατικά`,
      }))}
    />
  )
}

/** The soonest day an instalment falls due, with every loan's instalment that day added up, and a warning when some
 * are due. Two loans can fall due the same day: showing one of them would understate what leaves the account. */
function NextInstalment({ businessId }: { businessId: string }) {
  const applications = useApplications(businessId)
  if (applications.isError) return <Alert severity="error">Δεν ήταν δυνατό να φορτωθούν τα δάνεια.</Alert>
  if (!applications.data) return <Skeleton variant="rounded" height={96} />
  const repaying = applications.data.filter(a => a.status === 'DISBURSED' && a.repayment)
  const due = repaying.reduce((sum, a) => sum + (a.repayment?.instalmentsDue ?? 0), 0)
  const upcoming = repaying.map(a => a.repayment!).filter(r => r.nextDueOn && r.nextAmount !== null)
  const soonest = upcoming.map(r => r.nextDueOn!).sort()[0]
  const sameDay = upcoming.filter(r => r.nextDueOn === soonest)
  const next = soonest ? { dueOn: soonest, amount: sameDay.reduce((sum, r) => sum + r.nextAmount!, 0), count: sameDay.length } : null

  if (repaying.length === 0) {
    return <Typography color="text.secondary">Δεν αποπληρώνετε κάποιο δάνειο.</Typography>
  }
  return (
    <Stack spacing={1.5}>
      {due > 0 && <Alert severity="warning">{due === 1 ? 'Μία δόση είναι πληρωτέα.' : `${due} δόσεις είναι πληρωτέες.`}</Alert>}
      {next && (
        <Box>
          <Typography variant="h5" component="p" sx={{ fontWeight: 600, ...num }}>
            {formatMoney(next.amount)}
          </Typography>
          <Typography color="text.secondary">
            στις {formatLongDay(next.dueOn)}
            {next.count > 1 && ` · ${next.count} δόσεις μαζί`}
          </Typography>
        </Box>
      )}
      <Typography variant="body2" color="text.secondary">
        {repaying.length === 1 ? '1 δάνειο σε αποπληρωμή' : `${repaying.length} δάνεια σε αποπληρωμή`}
      </Typography>
    </Stack>
  )
}

const signed = (amount: number) => (amount > 0 ? `+${formatMoney(amount)}` : `−${formatMoney(-amount)}`)

/** The five latest movements of the main account. */
function Recent({ businessId, accountId }: { businessId: string; accountId: string }) {
  const statement = useStatement(businessId, accountId, 0)
  if (statement.isError) return <Alert severity="error">Δεν ήταν δυνατό να φορτωθούν οι κινήσεις.</Alert>
  if (!statement.data) return <Skeleton variant="rounded" height={180} />
  const latest = statement.data.content.slice(0, 5)
  if (latest.length === 0) return <Typography color="text.secondary">Καμία κίνηση ακόμα.</Typography>
  return (
    <List aria-label="Τελευταίες κινήσεις" disablePadding>
      {latest.map((t, i) => {
        const incoming = t.amount > 0
        const Icon = incoming ? CallReceivedRoundedIcon : CallMadeRoundedIcon
        return (
          <ListItem key={t.id} divider={i < latest.length - 1} disableGutters sx={{ py: 1 }}>
            <Icon
              titleAccess={incoming ? 'Εισερχόμενη' : 'Εξερχόμενη'}
              sx={{ mr: 1.5, fontSize: 20, color: incoming ? 'success.main' : 'text.secondary' }}
            />
            <ListItemText
              primary={t.counterpartyName ?? t.description}
              secondary={formatDateTime(t.bookedAt)}
              slotProps={{ primary: { noWrap: true, sx: { fontWeight: 600 } } }}
              sx={{ minWidth: 0 }}
            />
            <Typography sx={{ fontWeight: 700, ml: 2, color: incoming ? 'success.main' : 'text.primary', ...num }}>{signed(t.amount)}</Typography>
          </ListItem>
        )
      })}
    </List>
  )
}

function Overview({ businessId }: { businessId: string }) {
  const cashFlow = useCashFlow(businessId)
  const accounts = useAccounts(businessId)
  const [asTable, setAsTable] = useState(false)

  if (cashFlow.isError || accounts.isError) return <Alert severity="error">Δεν ήταν δυνατό να φορτωθεί η επισκόπηση.</Alert>
  if (!cashFlow.data || !accounts.data) {
    return (
      <Stack spacing={2}>
        <Skeleton variant="rounded" height={120} />
        <Skeleton variant="rounded" height={320} />
      </Stack>
    )
  }

  const { months, balance } = cashFlow.data
  const main = accounts.data[0]
  const moneyMoved = months.some(m => m.income > 0 || m.expenses > 0)

  return (
    <Stack spacing={2}>
      <Figures balance={balance} accounts={accounts.data.length} months={months} />

      <Panel
        title="Έσοδα και έξοδα"
        order={4}
        action={<FormControlLabel control={<Switch checked={asTable} onChange={e => setAsTable(e.target.checked)} />} label="Πίνακας" />}
      >
        {asTable ? (
          <CashFlowTable months={months} />
        ) : moneyMoved ? (
          <Stack spacing={1}>
            <Legend />
            <CashFlowChart months={months} />
          </Stack>
        ) : (
          <Typography color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
            Τους τελευταίους 12 μήνες δεν μπήκαν ούτε βγήκαν χρήματα.
          </Typography>
        )}
        <Typography variant="caption" color="text.secondary">
          Από τις κινήσεις των λογαριασμών· τα δάνεια που εκταμιεύτηκαν δεν μετρούν ως έσοδα.
        </Typography>
      </Panel>

      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
        <Panel title="Υπόλοιπο ανά μήνα" order={5}>
          <BalanceChart months={months} />
        </Panel>
        <Panel
          title="Έξοδα ανά κατηγορία"
          order={6}
          action={
            <Link component={RouterLink} to={`/businesses/${businessId}/accounting`} variant="body2">
              Λογιστικά
            </Link>
          }
        >
          <Categories businessId={businessId} />
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.5 }}>
            Από το βιβλίο εξόδων του {new Date().getFullYear()}.
          </Typography>
        </Panel>
        <Panel
          title="Επόμενη δόση"
          order={7}
          action={
            <Link component={RouterLink} to={`/businesses/${businessId}/loans`} variant="body2">
              Δάνεια
            </Link>
          }
        >
          <NextInstalment businessId={businessId} />
        </Panel>
        <Panel
          title="Τελευταίες κινήσεις"
          order={8}
          action={
            <Link component={RouterLink} to={`/businesses/${businessId}/accounts`} variant="body2">
              Όλες
            </Link>
          }
        >
          {main ? <Recent businessId={businessId} accountId={main.id} /> : <Typography color="text.secondary">Δεν έχετε ανοίξει λογαριασμό.</Typography>}
        </Panel>
      </Box>
    </Stack>
  )
}

/** The business at a glance: balance, this month against the last, twelve months of money, and what is due. */
export function OverviewPage() {
  const { businessId = '' } = useParams()
  const business = useBusiness(businessId)
  return (
    <Stack spacing={3}>
      <BusinessHeader businessId={businessId} section="overview" />
      {business.data && <Overview businessId={businessId} />}
    </Stack>
  )
}
