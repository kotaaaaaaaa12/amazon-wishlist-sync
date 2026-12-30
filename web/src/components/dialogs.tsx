import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { PillInput, PillSelect, SegmentedTabs } from './controls'
import type { Formatters } from '@/lib/format'
import type { Strings } from '@/lib/i18n'
import type {
  BudgetStage,
  HistoryEntry,
  Priority,
  SavedBudgetPlan,
  WishlistItem,
} from '@/lib/wishlist'
import {
  buildOptimizedBudgetPlan,
  findBudgetAutoSet,
  getBudgetFillSuggestions,
  getBudgetPriorityCounts,
  getBudgetStage,
  getBudgetUnderRecommendation,
  getBudgetWishlistBreakdown,
  getItemKey,
  getPrice,
  getPriceHistoryInfo,
  getSavedBudgetPlanSnapshot,
  normalizePriority,
  parseNumber,
  sumItemPrices,
  type BudgetAutoResult,
} from '@/lib/wishlist'
import { HistoryChart, ItemVisual, ResultRow } from './cards'
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  ExternalIcon,
  MinusIcon,
  PlusIcon,
  TrendUpIcon,
} from './icons'

// Open-dialog stack so Escape / Tab trapping only act on the topmost dialog
// (the confirm dialog opens above the plan / saved-plans dialogs).
const dialogStack: string[] = []
let scrollLockCount = 0

function DialogShell({
  open,
  onOpenChange,
  eyebrow,
  title,
  description,
  widthClass = 'w-[min(42rem,calc(100%-2rem))]!',
  closeLabel,
  children,
  headerExtra,
  footer,
  contentRef,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  eyebrow: string
  title: string
  description?: string
  widthClass?: string
  closeLabel: string
  children: ReactNode
  headerExtra?: ReactNode
  footer?: ReactNode
  contentRef?: React.RefObject<HTMLDivElement | null>
}) {
  // CSS dialog (was the kit glass dialog): mounting WebGL glass surfaces for
  // the pane + tabs/inputs inside re-snapshotted the 147-item list DOM and
  // dropped FPS the moment Settings opened on iPhone. Same geometry as the
  // kit pane (38px radius, 23/22/14 padding, 16px gaps, h-fit capped at
  // 100dvh-2rem) with a near-opaque gradient and dim backdrop, no blur.
  //
  // The scroll area sizes from its content (basis auto) and is capped by an
  // explicit max-height: viewport minus the measured header/headerExtra/
  // footer chrome, pane padding (23px top + 14px bottom) and 16px gaps.
  // A flex-1 (flex-basis: 0%) scroll child collapses to zero height in
  // iOS Safari's fit-content flex-column sizing — that was the empty
  // settings body on Kotaro's iPhone (2026-12-25); do not regress it.
  const headerRef = useRef<HTMLDivElement | null>(null)
  const extraRef = useRef<HTMLDivElement | null>(null)
  const footerRef = useRef<HTMLDivElement | null>(null)
  const paneRef = useRef<HTMLDivElement | null>(null)
  const [chromeHeight, setChromeHeight] = useState<number | null>(null)
  const titleId = useId()
  const descId = useId()
  const stackId = useId()

  useLayoutEffect(() => {
    if (!open) return
    const measure = () => {
      const parts = [headerRef.current, extraRef.current, footerRef.current].filter(
        (el): el is HTMLDivElement => el !== null,
      )
      if (parts.length === 0) return
      const gaps = 16 * parts.length // gap before/after each chrome part + scroll area
      const total = parts.reduce((sum, el) => sum + el.offsetHeight, 0) + 23 + 14 + gaps
      setChromeHeight((prev) => (prev === total ? prev : total))
    }
    measure()
    const observer = new ResizeObserver(measure)
    for (const el of [headerRef.current, extraRef.current, footerRef.current]) {
      if (el) observer.observe(el)
    }
    return () => observer.disconnect()
  }, [open, headerExtra, footer])

  // Escape closes the topmost dialog; body scroll is locked while any
  // dialog is open; focus moves into the pane on open and back on close.
  useEffect(() => {
    if (!open) return
    dialogStack.push(stackId)
    scrollLockCount += 1
    document.body.style.overflow = 'hidden'
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    paneRef.current?.focus({ preventScroll: true })
    const onKeyDown = (event: KeyboardEvent) => {
      if (dialogStack[dialogStack.length - 1] !== stackId) return
      if (event.key === 'Escape') {
        event.preventDefault()
        onOpenChange(false)
      } else if (event.key === 'Tab' && paneRef.current) {
        const focusables = Array.from(
          paneRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.offsetParent !== null || el === document.activeElement)
        if (focusables.length === 0) return
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        if (
          event.shiftKey &&
          (document.activeElement === first || document.activeElement === paneRef.current)
        ) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      const index = dialogStack.indexOf(stackId)
      if (index >= 0) dialogStack.splice(index, 1)
      scrollLockCount = Math.max(0, scrollLockCount - 1)
      if (scrollLockCount === 0) document.body.style.overflow = ''
      if (previouslyFocused?.isConnected) previouslyFocused.focus({ preventScroll: true })
    }
  }, [open, onOpenChange, stackId])

  if (!open) return null

  return createPortal(
    <div
      className="dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onOpenChange(false)
      }}
    >
      <div
        ref={paneRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        className={`dialog-pane ${widthClass}`}
      >
        <div ref={headerRef} className="flex shrink-0 items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-bold tracking-[0.15em] text-ink3">{eyebrow}</p>
            <h2 id={titleId} className="mt-1 text-xl leading-tight font-semibold text-ink">
              {title}
            </h2>
            {description && (
              <p id={descId} className="mt-1 text-sm text-ink2">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            aria-label={closeLabel}
            onClick={() => onOpenChange(false)}
            className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full bg-current/10 transition active:scale-95 [&_svg]:size-4"
          >
            <CloseIcon />
          </button>
        </div>
        {headerExtra ? (
          <div ref={extraRef} className="shrink-0">
            {headerExtra}
          </div>
        ) : null}
        <div
          ref={contentRef}
          className="min-h-0 max-h-[calc(100dvh-13rem)] shrink overflow-y-auto overscroll-contain pr-0.5"
          style={
            chromeHeight === null
              ? undefined
              : { maxHeight: `max(8rem, calc(100dvh - 2rem - ${chromeHeight}px))` }
          }
        >
          {children}
        </div>
        {footer ? (
          <div ref={footerRef} className="shrink-0">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}

function ToolCard({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow: string
  title: string
  description: string
  children: ReactNode
}) {
  return (
    <section className="frosted-panel rounded-3xl p-4">
      <p className="text-[10px] font-bold tracking-[0.15em] text-ink3">{eyebrow}</p>
      <h3 className="mt-1 text-[15px] font-semibold text-ink">{title}</h3>
      <p className="mt-0.5 text-[13px] leading-relaxed text-ink2">{description}</p>
      <div className="mt-3">{children}</div>
    </section>
  )
}


// ---------------------------------------------------------------------------
// Shared budget-plan helpers, transcribed from public/app.js:
// copyTextWithLegacySelection / copyTextToClipboard, showBudgetPlanNotice /
// showSavedPlansNotice timing, showActionConfirm, and the two copy-summary
// text builders (copyBudgetPlanSummary / buildSavedBudgetPlanSummaryText).
// ---------------------------------------------------------------------------

export type NoticeTone = 'success' | 'warning' | 'neutral'
export interface PlanNotice {
  message: string
  tone: NoticeTone
  seq: number
}

function useNotice(durationMs: number) {
  const [notice, setNotice] = useState<{ message: string; tone: NoticeTone } | null>(null)
  const timer = useRef<number | null>(null)
  const showNotice = useCallback(
    (message: string, tone: NoticeTone = 'neutral') => {
      if (timer.current) window.clearTimeout(timer.current)
      setNotice({ message, tone })
      timer.current = window.setTimeout(() => {
        setNotice(null)
        timer.current = null
      }, durationMs)
    },
    [durationMs],
  )
  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current)
    },
    [],
  )
  return { notice, showNotice }
}

function NoticeBanner({ notice }: { notice: { message: string; tone: NoticeTone } | null }) {
  if (!notice) return null
  return (
    <div
      role="status"
      data-notice-tone={notice.tone}
      className={`rounded-xl border px-3 py-2.5 text-[13px] font-semibold ${
        notice.tone === 'success'
          ? 'border-emerald-400/40 bg-emerald-400/10 text-ink'
          : notice.tone === 'warning'
            ? 'border-(--danger)/40 bg-(--danger)/10 text-(--danger)'
            : 'border-(--border) bg-(--surface-secondary) text-ink2'
      }`}
    >
      {notice.message}
    </div>
  )
}

function copyTextWithLegacySelection(text: string, hostOverride: Element | null = null): boolean {
  const host =
    hostOverride ??
    document.querySelector('[role="dialog"]') ??
    document.body
  const activeElement = document.activeElement
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.setAttribute('aria-hidden', 'true')
  Object.assign(textarea.style, {
    position: 'fixed',
    left: '-9999px',
    top: '0',
    width: '1px',
    height: '1px',
    padding: '0',
    border: '0',
    opacity: '0',
    fontSize: '16px',
    pointerEvents: 'none',
  })
  host.append(textarea)
  let copied = false
  try {
    textarea.focus({ preventScroll: true })
    textarea.select()
    textarea.setSelectionRange(0, textarea.value.length)
    copied = Boolean(document.execCommand?.('copy'))
  } catch {
    copied = false
  } finally {
    textarea.remove()
    if (activeElement instanceof HTMLElement && activeElement.isConnected) {
      try {
        activeElement.focus({ preventScroll: true })
      } catch {
        // Restoring focus is cosmetic; copying already finished.
      }
    }
  }
  return copied
}

async function copyTextToClipboard(text: string, host: Element | null = null): Promise<boolean> {
  const isIOSWebKit =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  if (isIOSWebKit && copyTextWithLegacySelection(text, host)) return true
  if (window.isSecureContext && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fall through to the selection path for restricted browsers.
    }
  }
  return copyTextWithLegacySelection(text, host)
}

interface ConfirmState {
  title: string
  message: string
  confirmLabel: string
}

function useActionConfirm() {
  const [confirm, setConfirm] = useState<ConfirmState | null>(null)
  const resolver = useRef<((confirmed: boolean) => void) | null>(null)
  const ask = useCallback((state: ConfirmState): Promise<boolean> => {
    if (resolver.current) return Promise.resolve(false)
    return new Promise((resolve) => {
      resolver.current = resolve
      setConfirm(state)
    })
  }, [])
  const resolve = useCallback((confirmed: boolean) => {
    const settle = resolver.current
    resolver.current = null
    setConfirm(null)
    settle?.(confirmed)
  }, [])
  return { confirm, ask, resolve }
}

function ConfirmDialog({
  confirm,
  t,
  onResolve,
}: {
  confirm: ConfirmState | null
  t: Strings
  onResolve: (confirmed: boolean) => void
}) {
  return (
    <DialogShell
      open={confirm !== null}
      onOpenChange={(open) => {
        if (!open) onResolve(false)
      }}
      eyebrow={t.confirmEyebrow}
      title={confirm?.title ?? t.areYouSure}
      description={confirm?.message}
      widthClass="w-[min(25rem,calc(100%-2rem))]!"
      closeLabel={t.cancel}
    >
      <div className="flex gap-2 pb-1">
        <button type="button" className="pill-button pill-button-md flex-1" onClick={() => onResolve(false)}>
          {t.cancel}
        </button>
        <button
          type="button"
          className="pill-button pill-button-md flex-1 border-transparent! bg-(--danger)! text-white!"
          onClick={() => onResolve(true)}
        >
          {confirm?.confirmLabel ?? t.confirmAction}
        </button>
      </div>
    </DialogShell>
  )
}

function summaryItemLine(item: WishlistItem, stage: BudgetStage, t: Strings, fmt: Formatters): string {
  const stageLabel = stage === 'later' ? t.later : t.now
  const priority =
    normalizePriority(item.priority) === 'none' ? t.noPriority : t.priorityLabel(normalizePriority(item.priority))
  return `- [${stageLabel}] ${item.title || item.asin || t.amazonItem} — ${fmt.price(item.price, item.currency) ?? t.noPrice} — ${priority} — ${item.wishlist_name || t.wishlistFallback}`
}

export function buildBudgetPlanSummaryText(args: {
  selected: WishlistItem[]
  stages: Map<string, BudgetStage>
  budgetAmount: number | null
  t: Strings
  fmt: Formatters
}): string {
  const { selected, stages, budgetAmount, t, fmt } = args
  const total = sumItemPrices(selected)
  const nowItems = selected.filter((item) => getBudgetStage(stages, getItemKey(item)) === 'now')
  const laterItems = selected.filter((item) => getBudgetStage(stages, getItemKey(item)) === 'later')
  const remaining = budgetAmount === null ? null : budgetAmount - total
  const lines = [t.summaryBudgetPlan]
  if (budgetAmount !== null) lines.push(t.summaryBudget(fmt.compact(budgetAmount)))
  lines.push(t.summarySelected(selected.length))
  lines.push(t.summaryTotal(fmt.compact(total)))
  if (remaining !== null) {
    lines.push(
      remaining >= 0
        ? t.summaryRemaining(fmt.compact(remaining))
        : t.summaryOver(fmt.compact(Math.abs(remaining))),
    )
  }
  lines.push(t.summaryNow(fmt.compact(sumItemPrices(nowItems)), nowItems.length))
  lines.push(t.summaryLater(fmt.compact(sumItemPrices(laterItems)), laterItems.length))
  lines.push('')
  for (const item of selected) {
    lines.push(summaryItemLine(item, getBudgetStage(stages, getItemKey(item)), t, fmt))
  }
  return lines.join('\n')
}

export function buildSavedBudgetPlanSummaryText(
  plan: SavedBudgetPlan,
  allItems: WishlistItem[],
  t: Strings,
  fmt: Formatters,
): string {
  const snapshot = getSavedBudgetPlanSnapshot(plan, allItems)
  const budget = parseNumber(plan?.budget)
  const lines = [String(plan?.name || t.savedBudgetPlanFallback)]
  if (budget !== null) lines.push(t.summaryBudget(fmt.compact(budget)))
  lines.push(t.summaryItems(snapshot.available.length))
  lines.push(t.summaryTotal(fmt.compact(snapshot.total)))
  if (budget !== null) {
    const remaining = budget - snapshot.total
    lines.push(
      remaining >= 0
        ? t.summaryRemaining(fmt.compact(remaining))
        : t.summaryOver(fmt.compact(Math.abs(remaining))),
    )
  }
  lines.push(t.summaryNow(fmt.compact(snapshot.nowTotal), snapshot.nowCount))
  lines.push(t.summaryLater(fmt.compact(snapshot.laterTotal), snapshot.laterCount))
  if (snapshot.missing > 0) lines.push(t.summaryUnavailable(snapshot.missing))
  lines.push('')
  for (const entry of snapshot.available) {
    lines.push(summaryItemLine(entry.item, entry.stage, t, fmt))
  }
  return lines.join('\n')
}

function formatBudgetChange(item: WishlistItem, fmt: Formatters): string {
  const info = getPriceHistoryInfo(item)
  if (info.change === null || info.change === 0) return '—'
  const sign = info.change < 0 ? '↓' : '↑'
  return `${sign} ${fmt.compact(Math.abs(info.change))}`
}

function SectionHeading({
  eyebrow,
  title,
  action,
}: {
  eyebrow: string
  title: string
  action?: ReactNode
}) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <span className="text-[10px] font-bold tracking-[0.15em] text-ink3">{eyebrow}</span>
        <h3 className="mt-0.5 text-[15px] leading-tight font-semibold text-ink">{title}</h3>
      </div>
      {action}
    </div>
  )
}

const plainButtonClass =
  'inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-(--border) bg-(--surface-solid) px-3 text-[13px] font-semibold text-ink2 transition active:scale-[0.98] disabled:cursor-default disabled:opacity-40'
const primaryButtonClass =
  'inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-neutral-900 px-3 text-[13px] font-semibold text-white transition active:scale-[0.98] disabled:cursor-default disabled:opacity-40 dark:bg-white dark:text-black'

export type LangPref = 'auto' | 'ja' | 'en'
export type ThemePref = 'auto' | 'light' | 'dark'

export function SettingsDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  t: Strings
  view: 'comfortable' | 'compact'
  onView: (view: 'comfortable' | 'compact') => void
  langPref: LangPref
  onLangPref: (pref: LangPref) => void
  themePref: ThemePref
  onThemePref: (pref: ThemePref) => void
  randomCount: string
  onRandomCount: (value: string) => void
  visibleCount: number
  onPickRandom: () => void
  onOpenBudgetAuto: () => void
  budgetInput: string
  onBudgetInput: (value: string) => void
  budgetTotalText: string
  budgetStatusText: string
  budgetProgress: number
  budgetOver: boolean
  budgetMode: boolean
  budgetToggleLabel: string
  onToggleBudgetMode: () => void
  selectedCount: number
  onClearBudget: () => void
  savedPlanCount: number
  onOpenSavedPlans: () => void
}) {
  const { t } = props
  const randomMax = Math.max(1, Math.min(10, props.visibleCount))
  return (
    <DialogShell
      open={props.open}
      onOpenChange={props.onOpenChange}
      eyebrow={t.settingsEyebrow}
      title={t.settingsTitle}
      description={t.settingsDesc}
      closeLabel={t.close}
    >
      <div className="flex flex-col gap-3 pb-1">
        <ToolCard eyebrow={t.viewMode} title={t.viewModeTitle} description={t.viewModeDesc}>
          <SegmentedTabs
            aria-label={t.viewMode}
            size="lg"
            value={props.view}
            onValueChange={props.onView}
            options={[
              { value: 'comfortable', label: t.comfortable },
              { value: 'compact', label: t.compact },
            ]}
          />
        </ToolCard>

        <ToolCard eyebrow={t.appearance} title={t.appearanceTitle} description="">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-ink2">{t.language}</span>
              <SegmentedTabs
                aria-label={t.language}
                value={props.langPref}
                onValueChange={props.onLangPref}
                options={[
                  { value: 'auto', label: t.auto },
                  { value: 'ja', label: t.japanese },
                  { value: 'en', label: t.english },
                ]}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-ink2">{t.theme}</span>
              <SegmentedTabs
                aria-label={t.theme}
                value={props.themePref}
                onValueChange={props.onThemePref}
                options={[
                  { value: 'auto', label: t.auto },
                  { value: 'light', label: t.light },
                  { value: 'dark', label: t.dark },
                ]}
              />
            </div>
          </div>
        </ToolCard>

        <ToolCard eyebrow={t.randomPicker} title={t.randomTitle} description={t.randomDesc}>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-0 flex-col gap-1">
              <span className="text-xs font-semibold text-ink2">{t.itemsLabel}</span>
              <PillInput
                type="number"
                inputMode="numeric"
                min={1}
                max={randomMax}
                step={1}
                value={props.randomCount}
                onValueChange={props.onRandomCount}
                disabled={props.visibleCount === 0}
                clearable={false}
                className="w-24 min-w-0 max-w-full"
                aria-label={t.itemsLabel}
              />
            </label>
            <button
              type="button"
              className="pill-button pill-button-lg pill-button-active"
              disabled={props.visibleCount === 0}
              onClick={props.onPickRandom}
            >
              {t.pickRandom}
            </button>
          </div>
        </ToolCard>

        <ToolCard eyebrow={t.budgetAuto} title={t.budgetAutoTitle} description={t.budgetAutoDesc}>
          <button
            type="button"
            className="pill-button pill-button-lg pill-button-active w-full"
            onClick={props.onOpenBudgetAuto}
          >
            {t.openBudgetAuto}
          </button>
        </ToolCard>

        <ToolCard eyebrow={t.budgetPlanner} title={t.budgetPlannerTitle} description={t.budgetPlannerDesc}>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex min-w-0 flex-col gap-1">
              <span className="text-xs font-semibold text-ink2">{t.budget}</span>
              <PillInput
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                placeholder="30000"
                start="¥"
                value={props.budgetInput}
                onValueChange={props.onBudgetInput}
                className="w-44 min-w-0 max-w-full"
                aria-label={t.budget}
              />
            </label>
            <div className="min-w-32 flex-1 pb-1" aria-live="polite">
              <strong className="block text-lg leading-tight text-ink">{props.budgetTotalText}</strong>
              <span className="text-xs text-ink2">{props.budgetStatusText}</span>
            </div>
          </div>
          <div aria-hidden className="mt-3 h-1.5 overflow-hidden rounded-full bg-current/10">
            <div
              className={`h-full rounded-full transition-all duration-300 ${props.budgetOver ? 'bg-rise' : 'bg-accent'}`}
              style={{ width: `${props.budgetProgress}%` }}
            />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={props.budgetMode}
              className={`pill-button pill-button-md ${props.budgetMode ? 'border-transparent! bg-accent! text-black!' : ''}`}
              onClick={props.onToggleBudgetMode}
            >
              {props.budgetToggleLabel}
            </button>
            <button
              type="button"
              className="pill-button pill-button-md"
              disabled={props.selectedCount === 0}
              onClick={props.onClearBudget}
            >
              {t.clearSelection}
            </button>
          </div>
        </ToolCard>

        <ToolCard
          eyebrow={t.savedPlansEyebrow}
          title={t.savedPlansSettingsTitle}
          description={t.savedPlansSettingsCount(props.savedPlanCount)}
        >
          <button
            type="button"
            id="saved-plans-open"
            className="pill-button pill-button-lg pill-button-active w-full"
            onClick={props.onOpenSavedPlans}
          >
            {t.openSavedPlans(props.savedPlanCount)}
          </button>
        </ToolCard>
      </div>
    </DialogShell>
  )
}

export function RandomDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  t: Strings
  fmt: Formatters
  mock: boolean
  picks: WishlistItem[]
  context: string
  summary: string
  onAgain: () => void
  onOpenItem: (item: WishlistItem) => void
}) {
  const { t } = props
  return (
    <DialogShell
      open={props.open}
      onOpenChange={props.onOpenChange}
      eyebrow={t.randomEyebrow}
      title={t.yourPicks}
      description={props.context}
      widthClass="w-[min(36rem,calc(100%-2rem))]!"
      closeLabel={t.close}
    >
      <div className="flex flex-col gap-2 pb-1">
        {props.picks.map((item, index) => (
          <ResultRow
            key={getItemKey(item)}
            item={item}
            index={index}
            mock={props.mock}
            t={t}
            fmt={props.fmt}
            onOpen={props.onOpenItem}
          />
        ))}
        <p className="mt-1 text-xs text-ink3">{t.randomHint}</p>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium text-ink2">{props.summary}</p>
          <button type="button" className="pill-button pill-button-md pill-button-active" onClick={props.onAgain}>
            {t.pickAgain}
          </button>
        </div>
      </div>
    </DialogShell>
  )
}

export function BudgetAutoDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  t: Strings
  fmt: Formatters
  mock: boolean
  allItems: WishlistItem[]
  visibleItems: WishlistItem[]
  lists: Map<string, string>
  initialBudget: string
  onOpenItem: (item: WishlistItem) => void
}) {
  const { t, fmt } = props
  const [budget, setBudget] = useState('')
  const [count, setCount] = useState('3')
  const [source, setSource] = useState('current')
  const [priority, setPriority] = useState('any')
  const [status, setStatus] = useState('')
  const [summary, setSummary] = useState('')
  const [resultItems, setResultItems] = useState<WishlistItem[]>([])

  useEffect(() => {
    if (props.open) {
      setBudget(props.initialBudget || '20000')
      setStatus('')
      setSummary('')
      setResultItems([])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open])

  const run = () => {
    const budgetValue = parseNumber(budget)
    const countValue = parseNumber(count)
    setResultItems([])
    setSummary('')
    if (budgetValue === null || budgetValue <= 0) {
      setStatus(t.enterBudget)
      return
    }
    if (countValue === null || countValue < 1 || countValue > 20) {
      setStatus(t.chooseCount)
      return
    }
    let candidates: WishlistItem[]
    if (source === 'current') candidates = props.visibleItems
    else if (source === 'all') candidates = props.allItems
    else if (source.startsWith('list:')) {
      const slug = source.slice(5)
      candidates = props.allItems.filter((item) => item.wishlist_slug === slug)
    } else candidates = props.visibleItems

    const allowed: Set<Priority> | null =
      priority === 'high' ? new Set(['high'])
      : priority === 'medium' ? new Set(['medium'])
      : priority === 'low' ? new Set(['low'])
      : priority === 'high-medium' ? new Set(['high', 'medium'])
      : priority === 'assigned' ? new Set(['high', 'medium', 'low'])
      : priority === 'none' ? new Set(['none'])
      : null

    const priced = candidates.filter((item) => {
      const price = getPrice(item)
      if (price === null || price <= 0) return false
      if (allowed && !allowed.has(normalizePriority(item.priority))) return false
      return true
    })

    const result: BudgetAutoResult = findBudgetAutoSet(priced, budgetValue, countValue)
    if ('error' in result) {
      setStatus(
        result.error === 'tooFew'
          ? t.tooFew(result.candidateCount)
          : t.tooLow(countValue, fmt.compact(result.minimumRequired)),
      )
      return
    }
    setResultItems(result.items)
    setStatus(t.autoStatus(result.candidateCount, result.items.length))
    setSummary(t.autoSummary(fmt.compact(result.total), fmt.compact(budgetValue), fmt.compact(result.remaining)))
  }

  const sourceOptions = useMemo(
    () => [
      { value: 'current', label: t.currentResults },
      { value: 'all', label: t.allWishlists },
      ...Array.from(props.lists, ([slug, name]) => ({ value: `list:${slug}`, label: name })),
    ],
    [props.lists, t],
  )

  return (
    <DialogShell
      open={props.open}
      onOpenChange={props.onOpenChange}
      eyebrow={t.budgetAuto}
      title={t.budgetAutoDialogTitle}
      description={t.budgetAutoDialogDesc}
      closeLabel={t.close}
    >
      <div className="flex flex-col gap-3 pb-1">
        <div className="grid min-w-0 grid-cols-2 gap-3 max-sm:grid-cols-1">
          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-xs font-semibold text-ink2">{t.budget}</span>
            <PillInput
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              placeholder="20000"
              start="¥"
              value={budget}
              onValueChange={setBudget}
              className="w-full! min-w-0 max-w-full"
              aria-label={t.budget}
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-xs font-semibold text-ink2">{t.itemsLabel}</span>
            <PillInput
              type="number"
              inputMode="numeric"
              min={1}
              max={20}
              step={1}
              value={count}
              onValueChange={setCount}
              clearable={false}
              className="w-full! min-w-0 max-w-full"
              aria-label={t.itemsLabel}
            />
          </label>
          <PillSelect
            label={t.source}
            value={source}
            onValueChange={setSource}
            options={sourceOptions}
            className="w-full! min-w-0 max-w-full"
          />
          <PillSelect
            label={t.priority}
            value={priority}
            onValueChange={setPriority}
            options={[
              { value: 'any', label: t.anyPriority },
              { value: 'high', label: t.highOnly },
              { value: 'medium', label: t.mediumOnly },
              { value: 'low', label: t.lowOnly },
              { value: 'high-medium', label: t.highMedium },
              { value: 'assigned', label: t.assigned },
              { value: 'none', label: t.noneOnly },
            ]}
            className="w-full! min-w-0 max-w-full"
          />
        </div>
        <button type="button" className="pill-button pill-button-lg pill-button-active w-full" onClick={run}>
          {t.findSet}
        </button>
        {status && (
          <p aria-live="polite" className="text-sm text-ink2">
            {status}
          </p>
        )}
        <div className="flex flex-col gap-2">
          {resultItems.map((item, index) => (
            <ResultRow
              key={getItemKey(item)}
              item={item}
              index={index}
              mock={props.mock}
              t={t}
              fmt={fmt}
              onOpen={props.onOpenItem}
            />
          ))}
        </div>
        {summary && <p className="text-sm font-semibold text-ink">{summary}</p>}
      </div>
    </DialogShell>
  )
}

export function DetailDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  t: Strings
  fmt: Formatters
  mock: boolean
  item: WishlistItem | null
  history: HistoryEntry[] | null
  detailError: string | null
  position: { index: number; total: number } | null
  onPrev: () => void
  onNext: () => void
  onSwipe: (direction: 1 | -1) => void
  swapClass: string
  revealKey: number
  returnTo: 'random' | 'budget-auto' | 'plan' | null
  onBack: () => void
}) {
  const { t, fmt, item } = props
  const swipeRef = useRef<{ x: number; y: number; time: number } | null>(null)
  if (!item) return null
  const info = getPriceHistoryInfo(item)
  const formatted = fmt.price(item.price, item.currency)
  const priority = normalizePriority(item.priority)
  const meta = [
    item.wishlist_name || t.wishlistFallback,
    priority !== 'none' ? t.priorityLabel(priority) : '',
  ]
    .filter(Boolean)
    .join(' · ')

  // Original setHistoryLoading shows the item's recorded low/high; once the
  // detail response lands, current/low/high are recomputed from its history.
  const loaded = props.history !== null && !props.detailError
  const historyPrices = loaded
    ? props.history!.map((entry) => Number(entry.price)).filter((price) => Number.isFinite(price))
    : []
  const currentText = loaded
    ? info.current !== null
      ? fmt.compact(info.current)
      : t.noPrice
    : (formatted ?? t.noPrice)
  const lowestText = loaded
    ? historyPrices.length > 0
      ? fmt.compact(Math.min(...historyPrices))
      : '—'
    : info.lowest !== null
      ? fmt.compact(info.lowest)
      : '—'
  const highestText = loaded
    ? historyPrices.length > 0
      ? fmt.compact(Math.max(...historyPrices))
      : '—'
    : info.highest !== null
      ? fmt.compact(info.highest)
      : '—'

  const canPrev = props.position !== null && props.position.index > 0
  const canNext = props.position !== null && props.position.index < props.position.total - 1

  return (
    <DialogShell
      open={props.open}
      onOpenChange={props.onOpenChange}
      eyebrow={t.itemDetails}
      title={item.title || item.asin || t.amazonItem}
      closeLabel={t.close}
      headerExtra={
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            className="pill-button pill-button-sm"
            disabled={!canPrev}
            onClick={props.onPrev}
            aria-label={t.previous}
          >
            <ChevronLeftIcon />
            {t.previous}
          </button>
          <span className="flex-1 text-center text-xs font-semibold whitespace-nowrap text-ink3">
            {props.position ? `${props.position.index + 1} / ${props.position.total}` : t.outsideResults}
          </span>
          <button
            type="button"
            className="pill-button pill-button-sm"
            disabled={!canNext}
            onClick={props.onNext}
            aria-label={t.next}
          >
            {t.next}
            <ChevronRightIcon />
          </button>
          {props.returnTo && (
            <button type="button" className="pill-button pill-button-sm" onClick={props.onBack}>
              {props.returnTo === 'random'
                ? t.backRandom
                : props.returnTo === 'budget-auto'
                  ? t.backBudgetAuto
                  : t.back}
            </button>
          )}
        </div>
      }
    >
      <div
        key={props.revealKey}
        data-detail-content
        className={`detail-content detail-reveal flex flex-col gap-4 pb-1 ${props.swapClass}`}
        onTouchStart={(event) => {
          if (event.touches.length !== 1) {
            swipeRef.current = null
            return
          }
          if (
            (event.target as HTMLElement).closest(
              '[data-history-chart], button, a, input, select, textarea',
            )
          ) {
            swipeRef.current = null
            return
          }
          const touch = event.touches[0]
          swipeRef.current = { x: touch.clientX, y: touch.clientY, time: performance.now() }
        }}
        onTouchEnd={(event) => {
          const swipe = swipeRef.current
          if (!swipe || event.changedTouches.length !== 1) return
          const touch = event.changedTouches[0]
          const deltaX = touch.clientX - swipe.x
          const deltaY = touch.clientY - swipe.y
          const elapsed = performance.now() - swipe.time
          swipeRef.current = null
          if (elapsed > 800) return
          if (Math.abs(deltaX) < 52 || Math.abs(deltaX) <= Math.abs(deltaY) * 1.25) return
          props.onSwipe(deltaX < 0 ? 1 : -1)
        }}
      >
        <div className="flex gap-4 max-sm:flex-col">
          <div data-detail-visual className="detail-visual shrink-0" style={{ animationDelay: '55ms' }}>
            <ItemVisual item={item} mock={props.mock} className="size-32 rounded-3xl text-3xl max-sm:size-24" />
          </div>
          <div className="detail-copy-section min-w-0" style={{ animationDelay: '97ms' }}>
            <p className="text-sm text-ink2">{meta}</p>
            <div className="mt-2 flex flex-wrap items-baseline gap-2">
              <strong className={`text-3xl font-bold tracking-tight ${formatted ? 'text-ink' : 'text-ink3'}`}>
                {formatted ?? t.priceUnavailable}
              </strong>
              {info.change !== null && info.change !== 0 && (
                <span className={`text-sm font-bold ${info.change < 0 ? 'text-drop' : 'text-rise'}`}>
                  {info.change < 0 ? '↓' : '↑'} {fmt.compact(Math.abs(info.change))}
                </span>
              )}
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-xs text-ink3">{t.lastChecked}</dt>
                <dd className="mt-0.5 font-medium text-ink">
                  {fmt.dateTime(item.last_checked_at ?? item.price_updated_at ?? item.created_at)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink3">{t.asin}</dt>
                <dd className="mt-0.5 font-medium text-ink">{item.asin || '—'}</dd>
              </div>
            </dl>
          </div>
        </div>

        <section className="detail-copy-section" style={{ animationDelay: '139ms' }}>
          <p className="text-[10px] font-bold tracking-[0.15em] text-ink3">{t.priceHistory}</p>
          <h3 className="mt-1 text-[15px] font-semibold text-ink">{t.recordedPrices}</h3>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {[
              [t.current, currentText],
              [t.lowestLabel, lowestText],
              [t.highestLabel, highestText],
            ].map(([label, value]) => (
              <div key={label} className="frosted-panel rounded-2xl px-3 py-2.5">
                <span className="block text-[11px] text-ink3">{label}</span>
                <strong className="mt-0.5 block text-[15px] text-ink">{value}</strong>
              </div>
            ))}
          </div>

          <div data-history-chart className="frosted-panel mt-2 rounded-3xl p-3">
            {props.detailError ? (
              <div aria-hidden className="py-8" />
            ) : props.history === null ? (
              <p className="py-8 text-center text-sm text-ink3">{t.loadingHistory}</p>
            ) : (
              <HistoryChart key={getItemKey(item)} history={props.history} t={t} fmt={fmt} />
            )}
          </div>

          <div className="mt-2 flex flex-col">
            {props.detailError ? (
              <p className="py-3 text-sm text-ink3">{props.detailError}</p>
            ) : props.history !== null ? (
              props.history.length === 0 ? (
                <p className="py-3 text-sm text-ink3">{t.noPricePoints}</p>
              ) : (
                props.history.map((entry, index) => (
                  <div
                    key={`${entry.recorded_at}-${index}`}
                    className="flex items-center justify-between gap-3 border-b border-current/8 py-2.5 last:border-0"
                  >
                    <div>
                      <strong className="block text-sm font-medium text-ink">{fmt.dateTime(entry.recorded_at)}</strong>
                      <span className="text-xs text-ink3">{index === 0 ? t.latestRecorded : t.recorded}</span>
                    </div>
                    <strong className="text-sm text-ink">{fmt.price(entry.price, entry.currency) ?? '—'}</strong>
                  </div>
                ))
              )
            ) : null}
          </div>
        </section>

        <div
          className="detail-copy-section flex flex-wrap items-center justify-between gap-2"
          style={{ animationDelay: '181ms' }}
        >
          <span className="text-xs text-ink3">{t.amazonFootnote}</span>
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            className="pill-button pill-button-md border-transparent! bg-[#ff9900]! text-black!"
          >
            {t.openAmazon}
            <ExternalIcon />
          </a>
        </div>
      </div>
    </DialogShell>
  )
}

// ---------------------------------------------------------------------------
// Budget plan dialog: hero metrics, Summary / Compare / Saved tabs, smart
// actions (fill remaining / get under budget / optimize), saved-plan
// save/load/delete. Behaviour and strings transcribed from
// ensureBudgetPlanDialog + renderBudgetSummaryTab / renderBudgetCompareTab /
// renderBudgetSavedTab / renderBudgetSmartResultHtml in public/app.js.
// ---------------------------------------------------------------------------

export type RestorePlanResult =
  | { error: 'notFound' }
  | { restored: number; missing: number; name: unknown }

function PlanItemRow(props: {
  item: WishlistItem
  t: Strings
  fmt: Formatters
  mock: boolean
  compact?: boolean
  action: 'selected' | 'add' | 'none'
  stage: BudgetStage
  onSetStage?: (item: WishlistItem, stage: BudgetStage) => void
  onRemove?: (item: WishlistItem) => void
  onAdd?: (item: WishlistItem) => void
  onOpenItem?: (item: WishlistItem) => void
}) {
  const { item, t, fmt } = props
  const key = getItemKey(item)
  const title = item.title || item.asin || t.amazonItem
  const priority = normalizePriority(item.priority)
  const copy = (
    <>
      <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold text-ink3">
        <span className="truncate">{item.wishlist_name || t.wishlistFallback}</span>
        <span
          className={`shrink-0 rounded-full border border-(--border) px-1.5 py-px text-[10px] font-bold ${
            priority === 'high' ? 'text-(--danger)' : priority === 'medium' ? 'text-accent' : ''
          }`}
        >
          {priority === 'none' ? t.noPriority : t.priorityName(priority)}
        </span>
      </span>
      <strong className="line-clamp-2 text-sm leading-snug font-semibold text-ink">{title}</strong>
      <span className="text-xs text-ink2">
        {fmt.price(item.price, item.currency) ?? t.priceUnavailable}
        {getPriceHistoryInfo(item).isLowest ? t.lowestSuffix : ''}
      </span>
    </>
  )
  return (
    <div
      data-key={key}
      className="frosted-panel flex flex-wrap items-center gap-3 rounded-2xl p-2.5"
    >
      <ItemVisual
        item={item}
        mock={props.mock}
        className={props.compact ? 'size-11 rounded-xl text-xs' : 'size-14 rounded-xl text-sm'}
      />
      {props.action === 'selected' && props.onOpenItem ? (
        <button
          type="button"
          onClick={() => props.onOpenItem?.(item)}
          className="flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-0.5 text-left"
        >
          {copy}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 flex-col items-start gap-0.5">{copy}</div>
      )}
      {props.action === 'selected' && (
        <div className="flex items-center gap-1.5 max-[720px]:w-full max-[720px]:justify-end">
          <div
            role="group"
            aria-label={t.purchaseTimingFor(title)}
            className="grid grid-cols-2 gap-0.5 rounded-xl border border-(--border) bg-(--surface-secondary) p-0.5 max-[720px]:flex-1"
          >
            {(['now', 'later'] as BudgetStage[]).map((stage) => (
              <button
                key={stage}
                type="button"
                data-budget-action="set-stage"
                data-stage={stage}
                data-key={key}
                aria-pressed={props.stage === stage}
                onClick={() => props.onSetStage?.(item, stage)}
                className={`min-h-8 cursor-pointer rounded-[10px] px-3 text-xs font-bold whitespace-nowrap transition ${
                  props.stage === stage
                    ? 'bg-neutral-900 text-white dark:bg-white dark:text-black'
                    : 'text-ink3'
                }`}
              >
                {stage === 'now' ? t.now : t.later}
              </button>
            ))}
          </div>
          <button
            type="button"
            data-budget-action="remove-item"
            data-key={key}
            aria-label={t.removeItemLabel(title)}
            onClick={() => props.onRemove?.(item)}
            className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-xl border border-(--border) bg-(--surface-solid) text-ink3 transition active:scale-95 [&_svg]:size-3.5"
          >
            <CloseIcon />
          </button>
        </div>
      )}
      {props.action === 'add' && (
        <button
          type="button"
          data-budget-action="add-item"
          data-key={key}
          onClick={() => props.onAdd?.(item)}
          className={`${primaryButtonClass} max-[720px]:flex-1`}
        >
          {t.addItem}
        </button>
      )}
    </div>
  )
}

type BudgetPlanTab = 'summary' | 'compare' | 'saved'
type SmartResult = { kind: 'fill' | 'under' | 'optimize' } | null

export function BudgetPlanDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Incremented on a fresh open (original openBudgetPlanDialog resets tab + smart result). */
  resetSeq: number
  externalNotice: PlanNotice | null
  t: Strings
  fmt: Formatters
  mock: boolean
  allItems: WishlistItem[]
  selected: WishlistItem[]
  selectedKeys: Set<string>
  stages: Map<string, BudgetStage>
  budgetAmount: number | null
  savedPlans: SavedBudgetPlan[]
  onSetStage: (item: WishlistItem, stage: BudgetStage) => void
  onRemove: (item: WishlistItem) => void
  onAddItem: (item: WishlistItem) => void
  onApplyKeys: (keys: string[]) => void
  onAutoFill: () => number
  onClearSelection: () => void
  onEditSelection: () => void
  onOpenItem: (item: WishlistItem) => void
  onSavePlan: (name: string) => { plan: SavedBudgetPlan } | { error: 'empty' | 'write' }
  onLoadPlan: (planId: unknown) => RestorePlanResult
  onDeletePlan: (planId: unknown) => boolean
}) {
  const { t, fmt } = props
  const [tab, setTab] = useState<BudgetPlanTab>('summary')
  const [smart, setSmart] = useState<SmartResult>(null)
  const [saveName, setSaveName] = useState('')
  const [copyLabel, setCopyLabel] = useState<string | null>(null)
  const { notice, showNotice } = useNotice(2600)
  const { confirm, ask, resolve } = useActionConfirm()
  const contentRef = useRef<HTMLDivElement | null>(null)

  const defaultSaveName = useCallback(
    () => t.defaultPlanName(new Date().toLocaleDateString(fmt.locale)),
    [t, fmt.locale],
  )

  useEffect(() => {
    if (props.resetSeq === 0) return
    setTab('summary')
    setSmart(null)
    setSaveName(defaultSaveName())
    requestAnimationFrame(() => {
      if (contentRef.current) contentRef.current.scrollTop = 0
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.resetSeq])

  useEffect(() => {
    if (props.externalNotice) showNotice(props.externalNotice.message, props.externalNotice.tone)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.externalNotice?.seq])

  const selected = props.selected
  const total = sumItemPrices(selected)
  const nowItems = selected.filter((item) => getBudgetStage(props.stages, getItemKey(item)) === 'now')
  const laterItems = selected.filter((item) => getBudgetStage(props.stages, getItemKey(item)) === 'later')
  const nowTotal = sumItemPrices(nowItems)
  const laterTotal = sumItemPrices(laterItems)
  const remaining = props.budgetAmount === null ? null : props.budgetAmount - total
  const average = selected.length > 0 ? Math.round(total / selected.length) : 0
  const isOver = remaining !== null && remaining < 0
  const progress =
    props.budgetAmount === null
      ? selected.length
        ? 12
        : 0
      : Math.min(100, Math.max(0, (total / Math.max(1, props.budgetAmount)) * 100))

  const switchTab = (next: BudgetPlanTab) => {
    setTab(next)
    setSmart(null)
    if (next === 'saved') setSaveName(defaultSaveName())
    requestAnimationFrame(() => {
      if (contentRef.current) contentRef.current.scrollTop = 0
    })
  }

  const handleAddItem = (item: WishlistItem) => {
    const price = getPrice(item)
    if (price === null) return
    if (props.budgetAmount !== null && total + price > props.budgetAmount) {
      showNotice(t.itemWouldOverBudget, 'warning')
      return
    }
    props.onAddItem(item)
    setSmart({ kind: 'fill' })
  }

  const handleRemove = (item: WishlistItem) => {
    props.onRemove(item)
    setSmart(null)
  }

  const renderSmartResult = () => {
    if (!smart) return null
    if (smart.kind === 'fill') {
      const suggestions = getBudgetFillSuggestions(
        props.allItems,
        props.selectedKeys,
        selected,
        props.budgetAmount,
        fmt.locale,
      )
      return (
        <section className="frosted-panel rounded-3xl p-4">
          <SectionHeading
            eyebrow={t.smartResult}
            title={suggestions.length === 0 ? t.fillRemaining : t.bestFits}
            action={
              suggestions.length > 0 ? (
                <button
                  type="button"
                  data-budget-action="auto-fill"
                  className={plainButtonClass}
                  onClick={() => {
                    const count = props.onAutoFill()
                    setSmart(null)
                    showNotice(
                      count > 0 ? t.addedItems(count) : t.nothingFits,
                      count > 0 ? 'success' : 'neutral',
                    )
                  }}
                >
                  {t.autoFill}
                </button>
              ) : undefined
            }
          />
          {suggestions.length === 0 ? (
            <p className="text-sm text-ink3">{t.noFillFit}</p>
          ) : (
            <div className="flex flex-col gap-2">
              {suggestions.map((item) => (
                <PlanItemRow
                  key={getItemKey(item)}
                  item={item}
                  t={t}
                  fmt={fmt}
                  mock={props.mock}
                  compact
                  action="add"
                  stage="now"
                  onAdd={handleAddItem}
                />
              ))}
            </div>
          )}
        </section>
      )
    }
    if (smart.kind === 'under') {
      const recommendation = getBudgetUnderRecommendation(selected, props.budgetAmount)
      if (!recommendation) {
        return (
          <section className="frosted-panel rounded-3xl p-4">
            <SectionHeading eyebrow={t.smartResult} title={t.getUnderBudget} />
            <p className="text-sm text-ink3">{t.alreadyWithinBudget}</p>
          </section>
        )
      }
      return (
        <section className="frosted-panel rounded-3xl bg-(--danger)/5 p-4">
          <SectionHeading
            eyebrow={t.smartResult}
            title={t.removeCount(recommendation.items.length)}
            action={
              <button
                type="button"
                data-budget-action="apply-under"
                className={plainButtonClass}
                onClick={() => {
                  const removeKeys = new Set(recommendation.items.map(getItemKey))
                  props.onApplyKeys(
                    selected.filter((item) => !removeKeys.has(getItemKey(item))).map(getItemKey),
                  )
                  setSmart(null)
                  showNotice(t.lowerPriorityRemoved, 'success')
                }}
              >
                {t.apply}
              </button>
            }
          />
          <p className="mb-3 text-[13px] leading-relaxed text-ink2">
            {t.underCopy(fmt.compact(recommendation.saved), fmt.compact(recommendation.remaining))}
          </p>
          <div className="flex flex-col gap-2">
            {recommendation.items.map((item) => (
              <PlanItemRow
                key={getItemKey(item)}
                item={item}
                t={t}
                fmt={fmt}
                mock={props.mock}
                compact
                action="none"
                stage={getBudgetStage(props.stages, getItemKey(item))}
              />
            ))}
          </div>
        </section>
      )
    }
    const optimized = buildOptimizedBudgetPlan(props.allItems, selected, props.budgetAmount, fmt.locale)
    if ('error' in optimized) {
      return (
        <section className="frosted-panel rounded-3xl p-4">
          <SectionHeading eyebrow={t.smartResult} title={t.optimize} />
          <p className="text-sm text-ink3">
            {optimized.error === 'noBudget' ? t.setBudgetBeforeOptimize : t.selectAtLeastOne}
          </p>
        </section>
      )
    }
    const dedupe = (items: WishlistItem[]) =>
      items.filter((item, index, array) => array.findIndex((other) => getItemKey(other) === getItemKey(item)) === index)
    const removed = dedupe(optimized.removed)
    const added = dedupe(optimized.added)
    return (
      <section className="frosted-panel rounded-3xl p-4">
        <SectionHeading
          eyebrow={t.smartResult}
          title={t.optimizedPlan}
          action={
            <button
              type="button"
              data-budget-action="apply-optimize"
              className={primaryButtonClass}
              onClick={() => {
                const result = buildOptimizedBudgetPlan(
                  props.allItems,
                  selected,
                  props.budgetAmount,
                  fmt.locale,
                )
                if ('error' in result) {
                  showNotice(
                    result.error === 'noBudget' ? t.setBudgetBeforeOptimize : t.selectAtLeastOne,
                    'warning',
                  )
                  return
                }
                props.onApplyKeys(result.finalKeys)
                setSmart(null)
                showNotice(t.optimizedApplied, 'success')
              }}
            >
              {t.applyOptimized}
            </button>
          }
        />
        <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] text-ink2">
          <span>
            <strong className="text-ink">{fmt.compact(optimized.total)}</strong> {t.finalTotal}
          </span>
          <span>
            <strong className="text-ink">{fmt.compact(optimized.remaining)}</strong> {t.remainingWord}
          </span>
          <span>
            <strong className="text-ink">{optimized.kept.length}</strong> {t.keptWord}
          </span>
          <span>
            <strong className="text-ink">{added.length}</strong> {t.addedWord}
          </span>
        </div>
        {removed.length > 0 && (
          <p className="mt-2.5 text-[13px] leading-relaxed text-ink2">
            {t.removePrefix} {removed.map((item) => item.title || item.asin).join(' · ')}
          </p>
        )}
        {added.length > 0 && (
          <p className="mt-1.5 text-[13px] leading-relaxed text-ink2">
            {t.addPrefix} {added.map((item) => item.title || item.asin).join(' · ')}
          </p>
        )}
      </section>
    )
  }

  const renderSummaryTab = () => {
    const counts = getBudgetPriorityCounts(selected)
    const wishlists = getBudgetWishlistBreakdown(selected, t.wishlistFallback)
    const smartButtons = [
      {
        action: 'show-fill',
        icon: <PlusIcon />,
        label: t.fillRemaining,
        desc: t.fillRemainingDesc,
        disabled: props.budgetAmount === null || (remaining ?? 0) <= 0,
        onClick: () => setSmart({ kind: 'fill' }),
      },
      {
        action: 'show-under',
        icon: <MinusIcon />,
        label: t.getUnderBudget,
        desc: t.getUnderDesc,
        disabled: !isOver,
        onClick: () => setSmart({ kind: 'under' }),
      },
      {
        action: 'show-optimize',
        icon: <TrendUpIcon />,
        label: t.optimize,
        desc: t.optimizeDesc,
        disabled: props.budgetAmount === null || selected.length === 0,
        onClick: () => setSmart({ kind: 'optimize' }),
      },
    ]
    return (
      <div className="flex flex-col gap-3">
        <section className="frosted-panel rounded-3xl p-4">
          <SectionHeading eyebrow={t.smartActions} title={t.smartActionsTitle} />
          <div className="grid grid-cols-3 gap-2 max-[720px]:grid-cols-1">
            {smartButtons.map((button) => (
              <button
                key={button.action}
                type="button"
                data-budget-action={button.action}
                disabled={button.disabled}
                onClick={button.onClick}
                className="flex min-h-24 cursor-pointer flex-col items-start justify-center gap-1 rounded-2xl border border-(--border) bg-(--surface-solid) p-3 text-left transition active:scale-[0.985] disabled:cursor-default disabled:opacity-35 max-[720px]:min-h-16"
              >
                <span className="text-accent [&_svg]:size-5">{button.icon}</span>
                <strong className="text-sm text-ink">{button.label}</strong>
                <small className="text-xs leading-snug text-ink3">{button.desc}</small>
              </button>
            ))}
          </div>
        </section>

        {renderSmartResult()}

        <section className="frosted-panel rounded-3xl p-4">
          <SectionHeading eyebrow={t.shoppingPlan} title={t.buyNowVsLater} />
          <div className="grid grid-cols-2 gap-2">
            {[
              [t.now, nowTotal, nowItems.length],
              [t.later, laterTotal, laterItems.length],
            ].map(([label, value, count]) => (
              <div key={label as string} className="rounded-2xl border border-(--border) bg-(--surface-solid) p-3">
                <span className="block text-xs font-semibold text-ink3">{label}</span>
                <strong className="mt-0.5 block text-xl tracking-tight text-ink">
                  {fmt.compact(value as number)}
                </strong>
                <small className="text-xs text-ink3">{t.itemCount(count as number)}</small>
              </div>
            ))}
          </div>
        </section>

        <section className="frosted-panel rounded-3xl p-4">
          <SectionHeading eyebrow={t.breakdown} title={t.priorityAndWishlists} />
          <div className="grid grid-cols-4 gap-2 max-[720px]:grid-cols-2">
            {(
              [
                ['high', counts.high, t.priorityName('high')],
                ['medium', counts.medium, t.priorityName('medium')],
                ['low', counts.low, t.priorityName('low')],
                ['none', counts.none, t.priorityName('none')],
              ] as Array<[string, number, string]>
            ).map(([key, count, label]) => (
              <span
                key={key}
                className="rounded-xl border border-(--border) bg-(--surface-solid) px-3 py-2 text-xs text-ink3"
              >
                <strong
                  className={`block text-[15px] ${
                    key === 'high' ? 'text-(--danger)' : key === 'medium' ? 'text-accent' : 'text-ink'
                  }`}
                >
                  {count}
                </strong>
                {label}
              </span>
            ))}
          </div>
          <div className="mt-2 flex flex-col">
            {wishlists.length === 0 ? (
              <p className="py-2 text-sm text-ink3">{t.noSelectedYet}</p>
            ) : (
              wishlists.map((entry) => (
                <div
                  key={entry.name}
                  className="flex items-center justify-between gap-3 border-b border-current/8 py-2 text-sm last:border-0"
                >
                  <span className="min-w-0 truncate text-ink2">
                    {entry.name} · {entry.count}
                  </span>
                  <strong className="text-ink">{fmt.compact(entry.total)}</strong>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="frosted-panel rounded-3xl p-4">
          <SectionHeading eyebrow={t.selectedItemsEyebrow} title={t.plannedCount(selected.length)} />
          {selected.length === 0 ? (
            <p className="text-sm text-ink3">{t.planEmpty}</p>
          ) : (
            <div className="flex flex-col gap-2">
              {selected.map((item) => (
                <PlanItemRow
                  key={getItemKey(item)}
                  item={item}
                  t={t}
                  fmt={fmt}
                  mock={props.mock}
                  action="selected"
                  stage={getBudgetStage(props.stages, getItemKey(item))}
                  onSetStage={props.onSetStage}
                  onRemove={handleRemove}
                  onOpenItem={props.onOpenItem}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    )
  }

  const renderCompareTab = () => {
    if (selected.length === 0) {
      return <p className="py-10 text-center text-sm text-ink3">{t.selectBeforeCompare}</p>
    }
    const prices = selected.map((item) => getPrice(item) ?? 0)
    const minimum = Math.min(...prices)
    const maximum = Math.max(...prices)
    const rows = [...selected]
      .sort((first, second) => (getPrice(second) ?? 0) - (getPrice(first) ?? 0))
      .map((item) => {
        const price = getPrice(item) ?? 0
        const historyInfo = getPriceHistoryInfo(item)
        const badges = [
          price === maximum ? t.highestBadge : '',
          price === minimum ? t.lowestBadge : '',
          historyInfo.isLowest ? t.priceLowBadge : '',
        ].filter(Boolean)
        return {
          item,
          title: item.title || item.asin || t.amazonItem,
          sub: `${item.asin || ''}${badges.length ? ` · ${badges.join(' · ')}` : ''}`,
          priceText: fmt.price(item.price, item.currency) ?? '—',
          changeText: formatBudgetChange(item, fmt),
          changeClass:
            historyInfo.change !== null && historyInfo.change < 0
              ? 'text-drop'
              : historyInfo.change !== null && historyInfo.change > 0
                ? 'text-rise'
                : '',
          priority:
            normalizePriority(item.priority) === 'none'
              ? t.priorityName('none')
              : t.priorityLabel(normalizePriority(item.priority)),
          wishlist: item.wishlist_name || t.wishlistFallback,
          stage: getBudgetStage(props.stages, getItemKey(item)) === 'later' ? t.later : t.now,
          checked: fmt.relativeChecked(item.last_checked_at ?? item.price_updated_at ?? item.created_at),
        }
      })
    return (
      <section className="frosted-panel rounded-3xl p-4">
        <SectionHeading eyebrow={t.compareEyebrow} title={t.compareTitle} />
        <div className="overflow-x-auto rounded-2xl border border-(--border) bg-(--surface-solid) max-[720px]:hidden">
          <table className="w-full min-w-[820px] border-collapse text-[13px]">
            <thead>
              <tr className="[&>th]:border-b [&>th]:border-(--border) [&>th]:px-3 [&>th]:py-2.5 [&>th]:text-left [&>th]:text-[11px] [&>th]:font-bold [&>th]:tracking-wide [&>th]:text-ink3 [&>th]:uppercase">
                <th>{t.compareItem}</th>
                <th>{t.price}</th>
                <th>{t.compareChange}</th>
                <th>{t.priority}</th>
                <th>{t.wishlistFallback}</th>
                <th>{t.comparePlan}</th>
                <th>{t.compareChecked}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={getItemKey(row.item)}
                  className="[&>td]:border-b [&>td]:border-(--border) [&>td]:px-3 [&>td]:py-2.5 [&>td]:align-middle [&>td]:whitespace-nowrap last:[&>td]:border-0"
                >
                  <td className="max-w-70 whitespace-normal!">
                    <strong className="block font-semibold text-ink">{row.title}</strong>
                    <small className="mt-0.5 block text-ink3">{row.sub}</small>
                  </td>
                  <td className="text-ink">{row.priceText}</td>
                  <td className={row.changeClass}>{row.changeText}</td>
                  <td className="text-ink2">{row.priority}</td>
                  <td className="text-ink2">{row.wishlist}</td>
                  <td className="text-ink2">{row.stage}</td>
                  <td className="text-ink2">{row.checked}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="hidden flex-col gap-2 max-[720px]:flex">
          {rows.map((row) => (
            <article
              key={getItemKey(row.item)}
              className="rounded-2xl border border-(--border) bg-(--surface-solid) p-3"
            >
              <strong className="block text-sm leading-snug font-semibold text-ink">{row.title}</strong>
              <small className="mt-0.5 block truncate text-xs text-ink3">{row.sub}</small>
              <dl className="mt-2.5 grid grid-cols-2 gap-2">
                {(
                  [
                    [t.price, row.priceText, ''],
                    [t.compareChange, row.changeText, row.changeClass],
                    [t.priority, row.priority, ''],
                    [t.comparePlan, row.stage, ''],
                    [t.wishlistFallback, row.wishlist, 'col-span-2'],
                    [t.compareChecked, row.checked, 'col-span-2'],
                  ] as Array<[string, string, string]>
                ).map(([label, value, extra]) => (
                  <div
                    key={label}
                    className={`rounded-xl border border-(--border) bg-(--surface-secondary) px-2.5 py-2 ${extra === 'col-span-2' ? 'col-span-2' : ''}`}
                  >
                    <dt className="text-[10px] font-bold tracking-wide text-ink3 uppercase">{label}</dt>
                    <dd className={`mt-0.5 text-[13px] font-semibold text-ink2 ${extra !== 'col-span-2' ? extra : ''}`}>
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </article>
          ))}
        </div>
      </section>
    )
  }

  const askDeletePlan = async (plan: SavedBudgetPlan) => {
    const confirmed = await ask({
      title: t.deleteSavedPlanTitle,
      message: t.deleteSavedPlanMessage(String(plan?.name || t.savedPlanFallback)),
      confirmLabel: t.deletePlan,
    })
    if (!confirmed) return
    if (props.onDeletePlan(plan.id)) showNotice(t.savedPlanDeleted, 'neutral')
  }

  const renderSavedTab = () => (
    <div className="flex flex-col gap-3">
      <section className="frosted-panel rounded-3xl p-4">
        <SectionHeading eyebrow={t.savePlanEyebrow} title={t.savePlanTitle} />
        <div className="flex gap-2 max-[720px]:flex-col">
          <PillInput
            id="budget-plan-name"
            type="text"
            maxLength={80}
            value={saveName}
            onValueChange={setSaveName}
            clearable={false}
            className="w-full! min-w-0 flex-1"
            aria-label={t.planName}
          />
          <button
            type="button"
            data-budget-action="save-plan"
            className={`${primaryButtonClass} min-h-10 px-4`}
            onClick={() => {
              const result = props.onSavePlan(saveName)
              if ('error' in result) {
                showNotice(result.error === 'empty' ? t.nothingToSave : t.couldNotSavePlan, 'warning')
                return
              }
              setSaveName(defaultSaveName())
              showNotice(t.savedPlanNotice(String(result.plan.name)), 'success')
            }}
          >
            {t.saveCurrent}
          </button>
        </div>
        <p className="mt-2.5 text-xs text-ink3">{t.savedLocalNote}</p>
      </section>

      <section className="frosted-panel rounded-3xl p-4">
        <SectionHeading eyebrow={t.savedEyebrow} title={t.planCount(props.savedPlans.length)} />
        {props.savedPlans.length === 0 ? (
          <p className="text-sm text-ink3">{t.noSavedPlans}</p>
        ) : (
          <div className="flex flex-col gap-2">
            {props.savedPlans.map((plan, index) => {
              const snapshot = getSavedBudgetPlanSnapshot(plan, props.allItems)
              const budget = parseNumber(plan.budget)
              return (
                <div
                  key={String(plan.id ?? index)}
                  className="frosted-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3"
                >
                  <div className="min-w-0">
                    <strong className="block truncate text-sm font-semibold text-ink">
                      {String(plan.name || t.savedPlanFallback)}
                    </strong>
                    <small className="text-xs text-ink3">
                      {t.savedPlanMeta(
                        snapshot.available.length,
                        fmt.compact(snapshot.total),
                        budget !== null && plan.budget !== undefined ? fmt.compact(budget) : null,
                      )}
                    </small>
                  </div>
                  <div className="flex gap-1.5 max-[720px]:w-full">
                    <button
                      type="button"
                      data-budget-action="load-plan"
                      className={`${plainButtonClass} max-[720px]:flex-1`}
                      onClick={() => {
                        const result = props.onLoadPlan(plan.id)
                        if ('error' in result) {
                          showNotice(t.savedPlanNotFound, 'warning')
                          return
                        }
                        setTab('summary')
                        setSmart(null)
                        showNotice(
                          result.missing > 0
                            ? t.loadedPlanMissing(String(result.name), result.restored, result.missing)
                            : t.loadedPlan(String(result.name)),
                          result.missing > 0 ? 'warning' : 'success',
                        )
                      }}
                    >
                      {t.loadPlan}
                    </button>
                    <button
                      type="button"
                      data-budget-action="delete-plan"
                      className={`${plainButtonClass} text-(--danger) max-[720px]:flex-1`}
                      onClick={() => void askDeletePlan(plan)}
                    >
                      {t.delete}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )

  return (
    <>
      <DialogShell
        open={props.open}
        onOpenChange={props.onOpenChange}
        eyebrow={t.budgetPlan}
        title={t.budgetPlanTitle}
        widthClass="w-[min(46rem,calc(100%-2rem))]!"
        closeLabel={t.closeBudgetPlan}
        contentRef={contentRef}
        headerExtra={
          <div className="flex shrink-0 flex-col gap-2.5">
            <nav
              aria-label={t.budgetPlanSections}
              className="grid grid-cols-3 gap-1 rounded-2xl border border-(--border) bg-(--surface-secondary) p-1"
            >
              {(
                [
                  ['summary', t.summaryTab],
                  ['compare', t.compareTab],
                  ['saved', t.savedTab],
                ] as Array<[BudgetPlanTab, string]>
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  data-budget-tab={value}
                  aria-pressed={tab === value}
                  onClick={() => switchTab(value)}
                  className={`min-h-9 cursor-pointer rounded-xl text-sm font-bold transition ${
                    tab === value
                      ? 'bg-neutral-900 text-white dark:bg-white dark:text-black'
                      : 'text-ink2'
                  }`}
                >
                  {label}
                </button>
              ))}
            </nav>
            <NoticeBanner notice={notice} />
          </div>
        }
        footer={
          <div className="flex shrink-0 flex-wrap justify-end gap-2 pt-1">
            <button type="button" data-budget-action="edit-selection" onClick={props.onEditSelection} className="pill-button pill-button-md max-[720px]:w-full">
              {t.editSelection}
            </button>
            <button
              type="button"
              data-budget-action="copy-summary"
              className="pill-button pill-button-md max-[720px]:flex-1"
              onClick={async (event) => {
                const copied = await copyTextToClipboard(
                  buildBudgetPlanSummaryText({
                    selected,
                    stages: props.stages,
                    budgetAmount: props.budgetAmount,
                    t,
                    fmt,
                  }),
                  (event.currentTarget as HTMLElement).closest('[role="dialog"]'),
                )
                setCopyLabel(copied ? t.copiedCheck : t.copyFailed)
                showNotice(
                  copied ? t.budgetSummaryCopied : t.couldNotCopySummary,
                  copied ? 'success' : 'warning',
                )
                window.setTimeout(() => setCopyLabel(null), 1400)
              }}
            >
              {copyLabel ?? t.copySummary}
            </button>
            <button
              type="button"
              data-budget-action="clear-selection"
              className="pill-button pill-button-md text-(--danger)! max-[720px]:flex-1"
              onClick={async () => {
                if (props.selectedKeys.size === 0) return
                const confirmed = await ask({
                  title: t.clearSelectionTitle,
                  message: t.clearSelectionMessage(props.selectedKeys.size),
                  confirmLabel: t.clearSelection,
                })
                if (!confirmed) return
                props.onClearSelection()
                setSmart(null)
                showNotice(t.selectionCleared, 'neutral')
              }}
            >
              {t.clearSelection}
            </button>
          </div>
        }
      >
        <div className="flex flex-col gap-3 pb-1">
            <section className="frosted-panel rounded-3xl p-4">
              <span className="text-[11px] font-bold tracking-[0.12em] text-ink3 uppercase">
                {t.selectedTotal}
              </span>
              <strong className="mt-0.5 block text-3xl tracking-tight text-ink">{fmt.compact(total)}</strong>
              <small className="text-[13px] text-ink2">
                {props.budgetAmount === null
                  ? t.setBudgetUnlock
                  : t.planBudgetStatus(fmt.compact(total), fmt.compact(props.budgetAmount), isOver)}
              </small>
              <div aria-hidden className="mt-3 h-1.5 overflow-hidden rounded-full bg-current/10">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${isOver ? 'bg-rise' : 'bg-accent'}`}
                  style={{ width: `${progress}%` }}
                />
              </div>
              <div className="mt-3 grid grid-cols-4 gap-2 max-[720px]:grid-cols-2">
                {(
                  [
                    [t.selectedLabel, String(selected.length), ''],
                    [
                      t.planRemaining,
                      remaining === null
                        ? '—'
                        : isOver
                          ? `−${fmt.compact(Math.abs(remaining))}`
                          : fmt.compact(remaining),
                      isOver ? 'text-rise' : '',
                    ],
                    [t.planAverage, selected.length ? fmt.compact(average) : '—', ''],
                    [t.now, fmt.compact(nowTotal), ''],
                  ] as Array<[string, string, string]>
                ).map(([label, value, extra]) => (
                  <div key={label} className="rounded-xl border border-(--border) bg-(--surface-solid) px-2.5 py-2">
                    <span className="block text-[11px] text-ink3">{label}</span>
                    <strong className={`mt-0.5 block text-[15px] text-ink ${extra}`}>{value}</strong>
                  </div>
                ))}
              </div>
            </section>
          {tab === 'compare' ? renderCompareTab() : tab === 'saved' ? renderSavedTab() : renderSummaryTab()}
        </div>
      </DialogShell>
      <ConfirmDialog confirm={confirm} t={t} onResolve={resolve} />
    </>
  )
}

// ---------------------------------------------------------------------------
// Saved plans dialog (settings entry): plan cards with metrics, item details,
// open / copy / delete. Transcribed from ensureSavedPlansDialog +
// renderSavedPlansDialog in public/app.js.
// ---------------------------------------------------------------------------

export function SavedPlansDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  t: Strings
  fmt: Formatters
  allItems: WishlistItem[]
  savedPlans: SavedBudgetPlan[]
  onOpenPlan: (planId: unknown) => RestorePlanResult
  onDeletePlan: (planId: unknown) => boolean
}) {
  const { t, fmt } = props
  const { notice, showNotice } = useNotice(2400)
  const { confirm, ask, resolve } = useActionConfirm()
  const [copyLabels, setCopyLabels] = useState<Map<string, string>>(new Map())

  return (
    <>
      <DialogShell
        open={props.open}
        onOpenChange={props.onOpenChange}
        eyebrow={t.savedPlansEyebrow}
        title={t.purchasePlans}
        description={t.savedPlansCountLine(props.savedPlans.length)}
        widthClass="w-[min(45rem,calc(100%-2rem))]!"
        closeLabel={t.closeSavedPlans}
        headerExtra={<NoticeBanner notice={notice} />}
      >
        <div className="flex flex-col gap-3 pb-1">
          {props.savedPlans.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-(--border) px-6 py-10 text-center">
              <strong className="text-[15px] text-ink">{t.savedPlansEmptyTitle}</strong>
              <p className="mx-auto mt-1.5 max-w-sm text-sm leading-relaxed text-ink3">
                {t.savedPlansEmptyBody}
              </p>
            </div>
          ) : (
            props.savedPlans.map((plan, index) => {
              const snapshot = getSavedBudgetPlanSnapshot(plan, props.allItems)
              const budget = parseNumber(plan.budget)
              const created = plan.createdAt ? fmt.dateTime(String(plan.createdAt)) : t.savedPlanFallback
              const planIdKey = String(plan.id ?? index)
              return (
                <article key={planIdKey} data-plan-id={planIdKey} className="frosted-panel rounded-3xl p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <strong className="block text-[15px] leading-snug font-semibold wrap-anywhere text-ink">
                        {String(plan.name || t.savedPlanFallback)}
                      </strong>
                      <small className="mt-0.5 block text-xs text-ink3">{created}</small>
                    </div>
                    <span className="shrink-0 rounded-full border border-(--border) px-2 py-1 text-[11px] font-bold text-ink2">
                      {t.itemCount(snapshot.available.length)}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-4 gap-2 max-[720px]:grid-cols-2">
                    {(
                      [
                        [t.total, fmt.compact(snapshot.total)],
                        [t.budget, budget === null ? '—' : fmt.compact(budget)],
                        [t.now, String(snapshot.nowCount)],
                        [t.later, String(snapshot.laterCount)],
                      ] as Array<[string, string]>
                    ).map(([label, value]) => (
                      <div
                        key={label}
                        className="rounded-xl border border-(--border) bg-(--surface-solid) px-2.5 py-2"
                      >
                        <span className="block text-[10px] font-bold tracking-wide text-ink3 uppercase">
                          {label}
                        </span>
                        <strong className="mt-0.5 block text-sm wrap-anywhere text-ink">{value}</strong>
                      </div>
                    ))}
                  </div>

                  {snapshot.missing > 0 && (
                    <p className="mt-2.5 text-[13px] text-(--danger)">{t.missingSavedItems(snapshot.missing)}</p>
                  )}

                  <details className="mt-3 border-t border-(--border)">
                    <summary className="cursor-pointer pt-3 text-sm font-semibold text-ink2">
                      {t.viewItems}
                    </summary>
                    <div className="mt-2.5 flex flex-col gap-2">
                      {snapshot.available.length === 0 ? (
                        <p className="text-sm text-ink3">{t.noAvailableItems}</p>
                      ) : (
                        snapshot.available.map(({ item, stage }) => (
                          <div
                            key={getItemKey(item)}
                            className="flex items-start gap-2.5 rounded-xl bg-(--surface-solid) px-3 py-2.5"
                          >
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap ${
                                stage === 'later'
                                  ? 'bg-current/10 text-ink2'
                                  : 'bg-accent/15 text-accent'
                              }`}
                            >
                              {stage === 'later' ? t.later : t.now}
                            </span>
                            <div className="min-w-0">
                              <strong className="block text-sm leading-snug font-semibold text-ink">
                                {item.title || item.asin || t.amazonItem}
                              </strong>
                              <small className="mt-0.5 block text-xs text-ink3">
                                {fmt.price(item.price, item.currency) ?? t.priceUnavailable} ·{' '}
                                {item.wishlist_name || t.wishlistFallback}
                              </small>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </details>

                  <div className="mt-3.5 grid grid-cols-[1.5fr_1fr_1fr] gap-2">
                    <button
                      type="button"
                      data-saved-plan-action="open"
                      className={`${primaryButtonClass} min-h-11 justify-between px-4`}
                      onClick={() => {
                        const result = props.onOpenPlan(plan.id)
                        if ('error' in result) showNotice(t.savedPlanNotFound, 'warning')
                      }}
                    >
                      <span>{t.openPlan}</span>
                      <span aria-hidden className="[&_svg]:size-4">
                        <ChevronRightIcon />
                      </span>
                    </button>
                    <button
                      type="button"
                      data-saved-plan-action="copy"
                      className={`${plainButtonClass} min-h-11`}
                      onClick={async (event) => {
                        const copied = await copyTextToClipboard(
                          buildSavedBudgetPlanSummaryText(plan, props.allItems, t, fmt),
                          (event.currentTarget as HTMLElement).closest('[role="dialog"]'),
                        )
                        setCopyLabels((prev) =>
                          new Map(prev).set(planIdKey, copied ? t.copiedCheck : t.copyFailed),
                        )
                        showNotice(
                          copied
                            ? t.copiedPlan(String(plan.name || t.savedPlanFallback))
                            : t.couldNotCopyPlan,
                          copied ? 'success' : 'warning',
                        )
                        window.setTimeout(
                          () =>
                            setCopyLabels((prev) => {
                              const next = new Map(prev)
                              next.delete(planIdKey)
                              return next
                            }),
                          1400,
                        )
                      }}
                    >
                      {copyLabels.get(planIdKey) ?? t.copy}
                    </button>
                    <button
                      type="button"
                      data-saved-plan-action="delete"
                      className={`${plainButtonClass} min-h-11 text-(--danger)`}
                      onClick={async () => {
                        const confirmed = await ask({
                          title: t.deleteSavedPlanTitle,
                          message: t.deleteSavedPlanMessage(
                            String(plan.name || t.savedPlanFallback),
                          ),
                          confirmLabel: t.deletePlan,
                        })
                        if (!confirmed) return
                        if (props.onDeletePlan(plan.id)) showNotice(t.savedPlanDeleted, 'neutral')
                      }}
                    >
                      {t.delete}
                    </button>
                  </div>
                </article>
              )
            })
          )}
        </div>
      </DialogShell>
      <ConfirmDialog confirm={confirm} t={t} onResolve={resolve} />
    </>
  )
}
