/**
 * Currency catalogue — single source of truth for the Settings → Deals &
 * currency picker and for formatting money anywhere a business's chosen
 * currency is known. Mirrors the shape of wacrm's `src/lib/currency.ts`
 * (code/label/symbol + a currency-aware formatter), scaled down to the
 * currencies this app actually needs.
 */

export const DEFAULT_CURRENCY = 'USD'

export interface CurrencyOption {
  code: string
  label: string
  symbol: string
}

export const CURRENCIES: CurrencyOption[] = [
  { code: 'USD', label: 'US Dollar', symbol: '$' },
  { code: 'EUR', label: 'Euro', symbol: '€' },
  { code: 'GBP', label: 'British Pound', symbol: '£' },
  { code: 'PKR', label: 'Pakistani Rupee', symbol: '₨' },
  { code: 'INR', label: 'Indian Rupee', symbol: '₹' },
  { code: 'AED', label: 'UAE Dirham', symbol: 'د.إ' },
  { code: 'SAR', label: 'Saudi Riyal', symbol: '﷼' },
  { code: 'AUD', label: 'Australian Dollar', symbol: 'A$' },
  { code: 'CAD', label: 'Canadian Dollar', symbol: 'C$' },
  { code: 'ZAR', label: 'South African Rand', symbol: 'R' },
]

export function isCurrencyCode(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Z]{3}$/.test(value)
}

/** Format an amount in a given currency, falling back gracefully on a
 *  malformed/unsupported ISO code rather than throwing. */
export function formatCurrency(value: number, currency: string = DEFAULT_CURRENCY): string {
  const code = (currency || DEFAULT_CURRENCY).trim().toUpperCase()
  const amount = Number(value) || 0
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
    }).format(amount)
  } catch {
    return `${code} ${new Intl.NumberFormat('en-US').format(amount)}`
  }
}
