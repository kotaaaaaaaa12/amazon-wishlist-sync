import { memo, useState } from 'react'

import type { Formatters } from '@/lib/format'
import type { Strings } from '@/lib/i18n'
import type { HistoryEntry, WishlistItem } from '@/lib/wishlist'
import {
  getInitials,
  getPriceHistoryInfo,
  getWishlistTheme,
  hasPrice,
  normalizePriority,
} from '@/lib/wishlist'
import { CheckIcon, ChevronRightIcon } from './icons'

/**
 * Item visual. In mock mode (preview) this is a CSS-gradient placeholder with
 * the item initials — no external images. With real API data it shows the
 * Amazon image over the same placeholder, like the current dashboard.
 */
export function ItemVisual({
  item,
  mock,
  className = 'size-[88px] rounded-[18px] text-lg max-sm:size-[76px]',
}: {
  item: WishlistItem
  mock: boolean
  className?: string
}) {
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const { hue } = getWishlistTheme(item.wishlist_slug)
  const showImage = !mock && item.image_url && !failed
  return (
    <div
      aria-hidden
      data-item-visual
      className={`relative grid shrink-0 place-items-center overflow-hidden border border-(--border) font-bold tracking-tight ${className}`}
      style={{
        background: `radial-gradient(120% 120% at 20% 15%, hsl(${hue} 85% 78% / 0.9), transparent 60%), radial-gradient(120% 120% at 85% 90%, hsl(${(hue + 70) % 360} 80% 70% / 0.85), transparent 55%), linear-gradient(150deg, hsl(${hue} 65% 88%), hsl(${(hue + 40) % 360} 60% 76%))`,
        color: `hsl(${hue} 45% 28%)`,
      }}
    >
      <span className={loaded && showImage ? 'invisible' : ''}>{getInitials(item.title)}</span>
      {showImage && (
        <img
          src={item.image_url ?? undefined}
          alt=""
          loading="lazy"
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={`absolute inset-0 size-full bg-white object-contain p-2 transition-opacity duration-200 ${loaded ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
    </div>
  )
}

const priorityColor: Record<string, string> = {
  high: 'text-rise',
  medium: 'text-accent',
  low: 'text-ink2',
}

export const ItemCard = memo(function ItemCard({
  item,
  mock,
  t,
  fmt,
  compact,
  budgetMode,
  budgetSelected,
  onOpen,
  onToggleBudget,
  onPointerDownCard,
}: {
  item: WishlistItem
  mock: boolean
  t: Strings
  fmt: Formatters
  compact: boolean
  budgetMode: boolean
  budgetSelected: boolean
  onOpen: (item: WishlistItem, via: 'pointer' | 'keyboard') => void
  onToggleBudget: (item: WishlistItem) => void
  onPointerDownCard?: (item: WishlistItem, card: HTMLElement) => void
}) {
  const priority = normalizePriority(item.priority)
  const info = getPriceHistoryInfo(item)
  const formatted = fmt.price(item.price, item.currency)
  const theme = getWishlistTheme(item.wishlist_slug)
  const title = item.title || item.asin || t.amazonItem

  return (
    <article
      role="button"
      tabIndex={0}
      data-item-card
      data-item-key={`${item.wishlist_slug ?? ''}:${item.asin ?? ''}`}
      aria-label={t.viewDetailsFor(title)}
      onPointerDown={(e) => onPointerDownCard?.(item, e.currentTarget)}
      onClick={() => onOpen(item, 'pointer')}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onOpen(item, 'keyboard')
        }
      }}
      className={`frosted-card group relative cursor-pointer overflow-hidden rounded-[22px] outline-none transition-transform duration-150 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-[#3291ff] active:scale-[0.99] ${
        budgetSelected ? 'ring-2 ring-accent/60' : ''
      }`}
    >
      <span
        aria-hidden
        className="absolute top-4 bottom-4 left-0 w-[3px] rounded-full"
        style={{ background: theme.accent }}
      />
      <div data-item-link className={`grid grid-cols-[auto_minmax(0,1fr)] ${compact ? 'gap-3 p-3 pb-2.5' : 'gap-3.5 p-[15px] pb-3'}`}>
        <ItemVisual
          item={item}
          mock={mock}
          className={compact ? 'size-[72px] rounded-xl text-base' : 'size-[88px] rounded-[18px] text-lg max-sm:size-[76px]'}
        />
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-[11px] font-semibold text-ink2">
                {item.wishlist_name || t.wishlistFallback}
              </span>
              {priority !== 'none' && (
                <span
                  className={`shrink-0 rounded-full border border-(--border) bg-(--surface-secondary) px-1.5 py-0.5 text-[9px] font-extrabold tracking-wide uppercase ${priorityColor[priority]}`}
                >
                  {t.priorityName(priority)}
                </span>
              )}
            </div>
            <span className="shrink-0 text-[11px] text-ink3">{fmt.date(item.created_at)}</span>
          </div>

          <h3 className="mt-2 line-clamp-2 text-sm leading-snug font-semibold tracking-tight text-ink">
            {title}
          </h3>

          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            {formatted ? (
              <>
                <span className={`leading-none font-bold tracking-tight text-ink ${compact ? 'text-[19px]' : 'text-[19px]'}`}>
                  {formatted}
                </span>
                {info.change !== null && info.change !== 0 && (
                  <span className={`text-xs font-bold ${info.change < 0 ? 'text-drop' : 'text-rise'}`}>
                    {info.change < 0 ? '↓' : '↑'} {fmt.compact(Math.abs(info.change))}
                  </span>
                )}
                {!compact && <span className="text-[10px] font-semibold text-ink3">{t.savedPrice}</span>}
              </>
            ) : (
              <span className="text-[13px] font-semibold text-ink3">{t.priceUnavailable}</span>
            )}
          </div>

          {info.historyCount >= 2 && (
            <div className="mt-1 flex items-center gap-2 text-[11px] text-ink3">
              {info.isLowest && (
                <span className="rounded-full bg-drop/15 px-1.5 py-0.5 font-bold text-drop">{t.lowest}</span>
              )}
              {!compact && <span>{t.pricePoints(info.historyCount)}</span>}
            </div>
          )}

          <div className="mt-1.5 text-[11px] text-ink3">
            {fmt.relativeChecked(item.last_checked_at ?? item.price_updated_at ?? item.created_at)}
          </div>

          <div className="mt-1 flex items-center justify-between gap-3">
            <span className="truncate text-[11px] tracking-wide text-ink3">{item.asin}</span>
            <span className="flex shrink-0 items-center gap-0.5 text-xs font-semibold text-ink2 transition-transform duration-150 group-hover:translate-x-0.5">
              {t.details}
              <span className="[&_svg]:size-3.5">
                <ChevronRightIcon />
              </span>
            </span>
          </div>
        </div>
      </div>

      {budgetMode && (
        <div className="px-3 pb-3">
          <button
            type="button"
            disabled={!hasPrice(item)}
            aria-pressed={budgetSelected}
            onClick={(e) => {
              e.stopPropagation()
              onToggleBudget(item)
            }}
            className={`flex h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full text-sm font-semibold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 ${
              budgetSelected
                ? 'bg-accent text-black'
                : 'border border-(--border) bg-(--surface-secondary) text-ink'
            }`}
          >
            {budgetSelected && (
              <span className="[&_svg]:size-4">
                <CheckIcon />
              </span>
            )}
            {!hasPrice(item) ? t.noPrice : budgetSelected ? t.selected : t.addToBudget}
          </button>
        </div>
      )}
    </article>
  )
})

/** Row used by Random Picks and Budget Auto Pick results. */
export function ResultRow({
  item,
  index,
  mock,
  t,
  fmt,
  onOpen,
}: {
  item: WishlistItem
  index: number
  mock: boolean
  t: Strings
  fmt: Formatters
  onOpen: (item: WishlistItem) => void
}) {
  const priority = normalizePriority(item.priority)
  const meta = [
    fmt.price(item.price, item.currency) ?? t.priceUnavailable,
    priority !== 'none' ? t.priorityLabel(priority) : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      className="frosted-panel flex w-full cursor-pointer items-center gap-3 rounded-2xl p-2.5 text-left transition active:scale-[0.99]"
    >
      <span className="w-5 shrink-0 text-center text-sm font-bold text-ink3">{index + 1}</span>
      <ItemVisual item={item} mock={mock} className="size-14 rounded-xl text-sm" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[11px] font-semibold text-ink2">
          {item.wishlist_name || t.wishlistFallback}
        </span>
        <strong className="mt-0.5 line-clamp-2 block text-sm leading-snug font-semibold text-ink">
          {item.title || item.asin || t.amazonItem}
        </strong>
        <span className="mt-0.5 block text-xs text-ink2">{meta}</span>
      </span>
      <span className="shrink-0 text-ink3 [&_svg]:size-4">
        <ChevronRightIcon />
      </span>
    </button>
  )
}

/**
 * Price history line chart, ported from createHistoryChart +
 * bindHistoryChartInteractions (600x190 viewBox, preserveAspectRatio="none").
 * Pinned tooltip semantics match the original exactly: the last point starts
 * pinned with its tooltip shown; hover/focus previews a point; leaving/blurring
 * falls back to the pinned point (or hides when nothing is pinned); clicking a
 * point pins it, clicking the pinned point unpins and hides the tooltip.
 */
export function HistoryChart({
  history,
  t,
  fmt,
}: {
  history: HistoryEntry[]
  t: Strings
  fmt: Formatters
}) {
  const entries = history
    .slice()
    .reverse()
    .map((entry) => ({ ...entry, numericPrice: Number(entry.price) }))
    .filter((entry) => Number.isFinite(entry.numericPrice))
  const [pinnedIndex, setPinnedIndex] = useState<number | null>(() =>
    entries.length >= 2 ? entries.length - 1 : null,
  )
  const [shownIndex, setShownIndex] = useState<number | null>(() =>
    entries.length >= 2 ? entries.length - 1 : null,
  )

  if (entries.length === 0) {
    return <p className="py-8 text-center text-sm text-ink3">{t.noHistory}</p>
  }
  if (entries.length === 1) {
    return (
      <div className="flex flex-col items-center gap-1 py-6">
        <span className="size-2.5 rounded-full bg-accent" />
        <strong className="text-lg text-ink">{fmt.compact(entries[0].numericPrice)}</strong>
        <small className="text-xs text-ink3">{fmt.dateTime(entries[0].recorded_at)}</small>
      </div>
    )
  }

  const width = 600
  const height = 190
  const paddingX = 32
  const paddingY = 26
  const values = entries.map((e) => e.numericPrice)
  const minimum = Math.min(...values)
  const maximum = Math.max(...values)
  const range = maximum - minimum || 1
  const points = entries.map((entry, index) => ({
    x: paddingX + (index / (entries.length - 1)) * (width - paddingX * 2),
    y: height - paddingY - ((entry.numericPrice - minimum) / range) * (height - paddingY * 2),
    entry,
    index,
  }))
  const shown = shownIndex !== null && points[shownIndex] ? points[shownIndex] : null

  const hidePoint = () => {
    // Original hidePoint: fall back to the pinned point, else hide entirely.
    setShownIndex(pinnedIndex !== null && points[pinnedIndex] ? pinnedIndex : null)
  }

  return (
    <div className="history-chart-stage relative" data-pinned-index={pinnedIndex ?? ''}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={t.chartLabel}
        className="h-[190px] w-full"
      >
        {[0.25, 0.5, 0.75].map((ratio) => {
          const y = paddingY + ratio * (height - paddingY * 2)
          return (
            <line
              key={ratio}
              x1={paddingX}
              x2={width - paddingX}
              y1={y}
              y2={y}
              className="stroke-current text-ink/10"
              strokeWidth={1}
              strokeDasharray="4 7"
              vectorEffect="non-scaling-stroke"
            />
          )
        })}
        {shown && (
          <line
            x1={shown.x}
            x2={shown.x}
            y1={paddingY}
            y2={height - paddingY}
            className="history-selection-guide stroke-current text-accent/50"
            strokeWidth={1.5}
            strokeDasharray="3 5"
            vectorEffect="non-scaling-stroke"
          />
        )}
        <polyline
          points={points.map((p) => `${p.x},${p.y}`).join(' ')}
          fill="none"
          className="stroke-current text-accent"
          strokeWidth={3}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        {points.map((point) => {
          const isLow = point.entry.numericPrice === minimum
          const isHigh = point.entry.numericPrice === maximum
          const isSelected = shown !== null && point.index === shown.index
          return (
            <circle
              key={point.index}
              cx={point.x}
              cy={point.y}
              r={isSelected ? 6.5 : 4.5}
              tabIndex={0}
              role="button"
              data-chart-index={point.index}
              aria-label={`${fmt.dateTime(point.entry.recorded_at)} · ${fmt.compact(point.entry.numericPrice)}`}
              onPointerEnter={() => setShownIndex(point.index)}
              onPointerLeave={hidePoint}
              onFocus={() => setShownIndex(point.index)}
              onBlur={hidePoint}
              onClick={(event) => {
                event.stopPropagation()
                if (pinnedIndex === point.index) {
                  setPinnedIndex(null)
                  setShownIndex(null)
                  return
                }
                setPinnedIndex(point.index)
                setShownIndex(point.index)
              }}
              className={`history-point cursor-pointer outline-none transition-[r,fill] duration-100 ${
                isSelected
                  ? isLow
                    ? 'fill-(--drop)'
                    : isHigh
                      ? 'fill-(--rise)'
                      : 'fill-(--accent)'
                  : 'fill-(--surface-solid)'
              } ${isLow ? 'stroke-(--drop)' : isHigh ? 'stroke-(--rise)' : 'stroke-(--accent)'}`}
              strokeWidth={2.5}
            />
          )
        })}
      </svg>
      {shown && (
        <div
          className="history-chart-tooltip"
          style={{
            left: `${(shown.x / width) * 100}%`,
            top: `${(shown.y / height) * 100}%`,
            // Keep edge-point tooltips inside the chart (the original clips them).
            transform: `translate(${
              shown.x / width < 0.14 ? '-12%' : shown.x / width > 0.86 ? '-88%' : '-50%'
            }, calc(-100% - 10px))`,
          }}
        >
          <strong>{fmt.compact(shown.entry.numericPrice)}</strong>
          <span>{fmt.dateTime(shown.entry.recorded_at)}</span>
        </div>
      )}
      <div aria-hidden className="absolute right-1 bottom-0 flex gap-2.5 text-[11px] text-ink3">
        <span className="flex items-center gap-1">
          <i className="size-1.5 rounded-full bg-drop" />
          {t.low}
        </span>
        <span className="flex items-center gap-1">
          <i className="size-1.5 rounded-full bg-rise" />
          {t.high}
        </span>
      </div>
    </div>
  )
}
