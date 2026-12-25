import type { Strings } from './i18n'
import { parseDateTime } from './wishlist'

export interface Formatters {
  locale: string
  price: (price: number | null | undefined, currency?: string | null) => string | null
  compact: (price: number | null | undefined) => string
  date: (value: string | null | undefined) => string
  dateTime: (value: string | null | undefined) => string
  relativeChecked: (value: string | null | undefined) => string
}

export function makeFormatters(lang: 'ja' | 'en', t: Strings): Formatters {
  const locale = lang === 'ja' ? 'ja-JP' : 'en-US'
  const date = (value: string | null | undefined) => {
    const ts = parseDateTime(value)
    if (!ts) return ''
    return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(ts))
  }
  return {
    locale,
    price: (price, currency = 'JPY') => {
      if (price === null || price === undefined) return null
      try {
        return new Intl.NumberFormat(locale, {
          style: 'currency',
          currency: currency || 'JPY',
          maximumFractionDigits: 0,
        }).format(Number(price))
      } catch {
        return `¥${Number(price).toLocaleString(locale)}`
      }
    },
    compact: (price) => {
      if (price === null || price === undefined) return '—'
      return `¥${Math.round(Number(price)).toLocaleString(locale)}`
    },
    date,
    dateTime: (value) => {
      const ts = parseDateTime(value)
      if (!ts) return t.unknown
      return new Intl.DateTimeFormat(locale, {
        month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
      }).format(new Date(ts))
    },
    relativeChecked: (value) => {
      const ts = parseDateTime(value)
      if (!ts) return t.notChecked
      const diff = Math.max(0, Date.now() - ts)
      const minute = 60_000
      const hour = 60 * minute
      const day = 24 * hour
      if (diff < minute) return t.checkedJustNow
      if (diff < hour) return t.checkedMinutes(Math.floor(diff / minute))
      if (diff < day) return t.checkedHours(Math.floor(diff / hour))
      if (diff < 7 * day) return t.checkedDays(Math.floor(diff / day))
      return t.checkedOn(date(value))
    },
  }
}
