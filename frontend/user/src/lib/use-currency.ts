import { useQuery } from '@tanstack/react-query'
import { getAccountFeatures } from '@/lib/api/services/account-features'
import { formatCurrency } from '@/lib/format'
export function useCurrency() {
  const query = useQuery({queryKey: ['user-config'], queryFn: getAccountFeatures, staleTime: 60_000})
  return {
    formatCurrency: (cents?: number | null) => formatCurrency(cents, query.data),
    currencyLabel: query.data?.currency ?? query.data?.currency_symbol ?? '币种未确认',
    currencyReady: !!(query.data?.currency || query.data?.currency_symbol),
  }
}
