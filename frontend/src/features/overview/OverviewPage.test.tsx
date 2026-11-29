import { screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { renderWithProviders } from '../../test/render'
import { server } from '../../test/server'
import type { CashFlow } from './api'
import { monthLabels, niceRange } from './charts'
import { OverviewPage } from './OverviewPage'

const business = { id: 'b1', afm: '094014201', name: 'Καφέ Το Στέκι', role: 'OWNER', createdAt: '2026-11-17T10:00:00Z' }
const zero = { net: 0, vat: 0, total: 0, count: 0 }

// Ten quiet months, then October and November
const cashFlow: CashFlow = {
  balance: 2600,
  months: [
    ...Array.from({ length: 10 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, '0')}`, income: 0, expenses: 0, closingBalance: 0 })),
    { month: '2026-11', income: 2000, expenses: 200, closingBalance: 1800 },
    { month: '2026-12', income: 1500, expenses: 700, closingBalance: 2600 },
  ],
}

const account = {
  id: 'a1', iban: 'GR1601101250000000012300695', name: 'Κύριος', holderName: business.name, currency: 'EUR',
  balance: 2600, status: 'ACTIVE', statusReason: null, openedAt: '2026-01-01T10:00:00Z',
}

const deposit = {
  id: 't1', entryId: 'e1', kind: 'INCOMING_PAYMENT', description: 'Κατάθεση', reference: null, amount: 1500,
  balanceAfter: 2600, counterpartyName: 'Πελάτης Α.Ε.', counterpartyIban: null, bookedAt: '2026-12-02T10:00:00Z',
}

const loan = {
  id: 'l1', accountId: 'a1', amount: 10000, termMonths: 24, purpose: 'EQUIPMENT', description: null, annualRate: 0.07,
  monthlyInstalment: 447.73, status: 'DISBURSED', figures: {}, createdAt: '2026-06-01T10:00:00Z', submittedAt: null,
  decisionNote: null, decidedAt: null, disbursedAt: '2026-06-10T10:00:00Z',
  repayment: { nextDueOn: '2026-12-10', nextAmount: 447.73, instalmentsDue: 1 },
}

function serve({ flow = cashFlow, loans = [loan] as object[] } = {}) {
  server.use(
    http.get('*/api/v1/businesses/b1', () => HttpResponse.json(business)),
    http.get('*/api/v1/businesses/b1/cash-flow', () => HttpResponse.json(flow)),
    http.get('*/api/v1/businesses/b1/accounts', () => HttpResponse.json([account])),
    http.get('*/api/v1/businesses/b1/accounts/a1/transactions', () =>
      HttpResponse.json({ content: [deposit], page: { size: 15, number: 0, totalElements: 1, totalPages: 1 } }),
    ),
    http.get('*/api/v1/businesses/b1/loan-applications', () => HttpResponse.json(loans)),
    http.get('*/api/v1/businesses/b1/accounting/summary', () =>
      HttpResponse.json({
        year: 2026, totals: zero, months: [], quarters: [],
        categories: [
          { category: 'GROCERIES', totals: { net: 50, vat: 7.7, total: 57.7, count: 1 } },
          { category: 'RENT', totals: { net: 100, vat: 24, total: 124, count: 2 } },
        ],
      }),
    ),
  )
}

const renderPage = () => renderWithProviders(<OverviewPage />, { path: '/businesses/b1/overview', route: '/businesses/:businessId/overview' })

describe('OverviewPage', () => {
  it('leads with the balance, then this month against the last, good news and bad told apart', async () => {
    serve()
    renderPage()

    expect(await screen.findByText('2.600,00 €')).toBeInTheDocument()
    expect(screen.getByText('σε 1 λογαριασμό')).toBeInTheDocument()
    expect(screen.getByText('Έσοδα · Δεκέμβριος 2026')).toBeInTheDocument()
    expect(screen.getByText('1.500,00 €')).toBeInTheDocument()
    // Income fell by 500 and spending rose by 500: both bad news, so both red
    const fell = screen.getAllByText('−500,00 €')[0]!
    expect(fell.parentElement).toHaveStyle({ color: 'rgb(180, 35, 24)' })
    const rose = screen.getByText('+500,00 €')
    expect(rose.parentElement).toHaveStyle({ color: 'rgb(180, 35, 24)' })
    // Net: 800 now against 1800 then
    expect(screen.getByText('800,00 €')).toBeInTheDocument()
    expect(screen.getByText('−1.000,00 €')).toBeInTheDocument()
  })

  it('charts twelve months of money in and out, with a legend and a table view of the same figures', async () => {
    serve()
    const { user } = renderPage()

    expect(await screen.findByRole('img', { name: 'Έσοδα και έξοδα ανά μήνα' })).toBeInTheDocument()
    expect(screen.getByLabelText('Νοέμβριος 2026: έσοδα 2.000,00 €, έξοδα 200,00 €')).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'Υπόμνημα' })).getAllByRole('listitem')).toHaveLength(2)
    expect(screen.getByLabelText('Νοέμβριος 2026: υπόλοιπο 1.800,00 €')).toBeInTheDocument()

    await user.click(screen.getByLabelText('Πίνακας'))
    const table = screen.getByRole('table', { name: 'Έσοδα και έξοδα ανά μήνα' })
    const november = within(table).getByText('Νοέμβριος 2026').closest('tr')!
    expect(within(november).getByText('1.800,00 €', { selector: 'td:nth-child(4)' })).toBeInTheDocument()
  })

  it('shows the balance of a month on hover or focus', async () => {
    serve()
    const { user } = renderPage()

    await user.hover(await screen.findByLabelText('Νοέμβριος 2026: υπόλοιπο 1.800,00 €'))
    expect(within(screen.getByRole('status')).getByText('1.800,00 €')).toBeInTheDocument()
    await user.unhover(screen.getByLabelText('Νοέμβριος 2026: υπόλοιπο 1.800,00 €'))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('lists the biggest categories first, the next instalment and the latest movements', async () => {
    serve()
    renderPage()

    const bars = await screen.findAllByText(/Ενοίκιο|Τρόφιμα και σούπερ μάρκετ/)
    expect(bars.map(b => b.textContent)).toEqual(['Ενοίκιο', 'Τρόφιμα και σούπερ μάρκετ'])
    expect(screen.getByText('447,73 €')).toBeInTheDocument()
    expect(screen.getByText('στις 10 Δεκεμβρίου 2026')).toBeInTheDocument()
    expect(screen.getByText('Μία δόση είναι πληρωτέα.')).toBeInTheDocument()
    expect(within(await screen.findByRole('list', { name: 'Τελευταίες κινήσεις' })).getByText('Πελάτης Α.Ε.')).toBeInTheDocument()
    expect(screen.getByText('+1.500,00 €')).toBeInTheDocument()
  })

  it('adds up the instalments of every loan that falls due on the same day', async () => {
    const second = { ...loan, id: 'l2', repayment: { nextDueOn: '2026-12-10', nextAmount: 300, instalmentsDue: 0 } }
    const later = { ...loan, id: 'l3', repayment: { nextDueOn: '2027-01-05', nextAmount: 999, instalmentsDue: 0 } }
    serve({ loans: [loan, second, later] })
    renderPage()

    expect(await screen.findByText('747,73 €')).toBeInTheDocument()
    expect(screen.getByText('στις 10 Δεκεμβρίου 2026 · 2 δόσεις μαζί')).toBeInTheDocument()
    expect(screen.getByText('3 δάνεια σε αποπληρωμή')).toBeInTheDocument()
  })

  it('says so when no money moved and no loan is being repaid', async () => {
    serve({
      flow: { balance: 0, months: cashFlow.months.map(m => ({ ...m, income: 0, expenses: 0, closingBalance: 0 })) },
      loans: [],
    })
    renderPage()

    expect(await screen.findByText('Τους τελευταίους 12 μήνες δεν μπήκαν ούτε βγήκαν χρήματα.')).toBeInTheDocument()
    expect(await screen.findByText('Δεν αποπληρώνετε κάποιο δάνειο.')).toBeInTheDocument()
    expect(screen.getAllByText('ίδια με τον Νοέμβριο')).toHaveLength(3)
  })

  it('says so when the overview cannot load', async () => {
    serve()
    server.use(http.get('*/api/v1/businesses/b1/cash-flow', () => HttpResponse.json({ status: 500 }, { status: 500 })))
    renderPage()

    expect(await screen.findByText('Δεν ήταν δυνατό να φορτωθεί η επισκόπηση.')).toBeInTheDocument()
  })
})

describe('the overview charts', () => {
  it('name a month short and long', () => {
    expect(monthLabels('2026-03')).toEqual({ short: 'Μαρ', long: 'Μάρτιος 2026' })
  })

  it('reach below zero only when a value does', () => {
    expect(niceRange([0, 1800, 2600])).toEqual({ min: 0, max: 3000, step: 1000 })
    expect(niceRange([-300, 900])).toEqual({ min: -500, max: 1000, step: 500 })
  })
})
