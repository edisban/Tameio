import { useQuery } from '@tanstack/react-query'
import { api } from '../../api/http'

/** One calendar month in Athens time: money in (loans paid in left out), money out, and the balance at its end. */
export type CashFlowMonth = { month: string; income: number; expenses: number; closingBalance: number }

/** Today's balance over all the business's accounts, and the last months oldest first, this one last. */
export type CashFlow = { balance: number; months: CashFlowMonth[] }

export function useCashFlow(businessId: string, months = 12) {
  return useQuery({
    // Under 'banking' so a deposit, which refreshes the accounts, refreshes this too
    queryKey: ['banking', businessId, 'cash-flow', months],
    queryFn: () => api<CashFlow>(`/api/v1/businesses/${businessId}/cash-flow?months=${months}`),
  })
}
