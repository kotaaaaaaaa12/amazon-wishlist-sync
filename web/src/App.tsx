import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { PillInput, PillSelect, SegmentedTabs } from '@/components/controls'
import { ItemCard } from '@/components/cards'
import {
  BudgetAutoDialog,
  BudgetPlanDialog,
  DetailDialog,
  RandomDialog,
  SavedPlansDialog,
  SettingsDialog,
  type LangPref,
  type PlanNotice,
  type RestorePlanResult,
  type ThemePref,
} from '@/components/dialogs'
import { ArrowUpIcon, FilterIcon, GearIcon, HeartIcon, SearchIcon } from '@/components/icons'
import { makeFormatters } from '@/lib/format'
import { buildStateSearch, parseStateFromSearch } from '@/lib/url-state'
import { STRINGS, type Lang } from '@/lib/i18n'
import type {
  BudgetStage,
  FilterState,
  HistoryEntry,
  Priority,
  SavedBudgetPlan,
  SortKey,
  WishlistItem,
} from '@/lib/wishlist'
import {
  DEFAULT_STATE,
  PRIORITY_ORDER,
  clamp,
  deleteSavedBudgetPlan,
  filterItems,
  getAdvancedFilterCount,
  getAutoFillKeys,
  getItemByKey,
  getItemKey,
  getPrice,
  getSavedBudgetPlans,
  getVisibleStats,
  getWishlistMap,
  hasPrice,
  normalizePriority,
  parseNumber,
  restoreSavedBudgetPlan,
  saveCurrentBudgetPlan,
  shuffle,
  sortItems,
  sumItemPrices,
} from '@/lib/wishlist'

const LANG_KEY = 'wishlist-ui-language-v1'
const THEME_KEY = 'wishlist-ui-theme-v1'

function readPref<T extends string>(key: string, valid: T[], fallback: T): T {
  try {
    const value = localStorage.getItem(key) as T | null
    return value && valid.includes(value) ? value : fallback
  } catch {
    return fallback
  }
}

const readStateFromUrl = () => parseStateFromSearch(window.location.search)

type ReturnTo = 'random' | 'budget-auto' | 'plan' | null

interface DetailResponse {
  item?: WishlistItem
  history?: HistoryEntry[]
  error?: string
}

// Dev/preview-only sample data, loaded by dynamic import under
// import.meta.env.DEV so it is excluded from the production bundle.
let devMockHistory: Record<string, HistoryEntry[]> | null = null

const DETAIL_CACHE_TTL_MS = 120_000
const DETAIL_SWAP_OUT_MS = 160
const DETAIL_SWAP_IN_MS = 230
const MAX_LAYOUT_EXIT_GHOSTS = 6
// Above this many visible items, FLIP rect capture + enter/move animations
// cost more than they are worth on a phone; filter/sort/list presses must
// feel instant with a 100+ item list, so layout changes just apply.
const FLIP_MAX_ITEMS = 60
// 16, not 48: a sort/filter change mounts a whole fresh window of cards
// synchronously, and 48 mounts was a ~100ms long task at 4x CPU throttle
// (the 「sortがモッサリ」 cost). 16 covers ~2.5 phone screens; the sentinel
// reveals more well before the user reaches the end.
const REVEAL_STEP = 16
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export default function App() {
  const [langPref, setLangPref] = useState<LangPref>(() => readPref(LANG_KEY, ['auto', 'ja', 'en'], 'auto'))
  const [themePref, setThemePref] = useState<ThemePref>(() => readPref(THEME_KEY, ['auto', 'light', 'dark'], 'auto'))
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)

  const lang: Lang =
    langPref !== 'auto'
      ? langPref
      : /^ja(?:-|$)/i.test(navigator.languages?.[0] || navigator.language || 'en')
        ? 'ja'
        : 'en'
  const theme = themePref === 'auto' ? (systemDark ? 'dark' : 'light') : themePref
  const t = STRINGS[lang]
  const fmt = useMemo(() => makeFormatters(lang, t), [lang, t])

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.lang = lang
    try {
      localStorage.setItem(LANG_KEY, langPref)
      localStorage.setItem(THEME_KEY, themePref)
    } catch {
      // storage unavailable (e.g. file preview restrictions) — preferences just won't persist
    }
  }, [theme, lang, langPref, themePref])

  const initial = useMemo(readStateFromUrl, [])
  const [state, setState] = useState<FilterState>(initial.state)
  const [filtersOpen, setFiltersOpen] = useState(initial.filtersOpen)
  const [items, setItems] = useState<WishlistItem[]>([])
  const [source, setSource] = useState<'loading' | 'api' | 'mock' | 'error'>('loading')
  const [loadError, setLoadError] = useState<string | null>(null)
  // Detail response cache (original detailResponseCache, 120s TTL per item key).
  const detailCacheRef = useRef(new Map<string, { data: DetailResponse; savedAt: number }>())

  // Data layer: real /api/items (original loadItems). Sample data is a
  // dev/preview-only fallback behind import.meta.env.DEV, dynamically
  // imported so the production bundle contains no mock data; in production
  // a failed load shows the original error message with a retry button.
  const loadItems = useCallback(async () => {
    setSource('loading')
    setLoadError(null)
    try {
      if (window.location.protocol === 'file:') throw new Error('Could not load items.')
      const response = await fetch('/api/items')
      const data = await response.json()
      if (!response.ok) throw new Error(data?.error || 'Could not load items.')
      detailCacheRef.current.clear()
      setItems(Array.isArray(data.items) ? data.items : [])
      setSource('api')
    } catch (error) {
      if (import.meta.env.DEV) {
        const mock = await import('@/lib/mock')
        devMockHistory = mock.MOCK_HISTORY
        detailCacheRef.current.clear()
        setItems(mock.MOCK_ITEMS)
        setSource('mock')
        return
      }
      console.warn('Could not load wishlist items:', error)
      setItems([])
      setLoadError((error as Error)?.message || null)
      setSource('error')
    }
  }, [])

  useEffect(() => {
    void loadItems()
  }, [loadItems])

  const mock = source === 'mock'
  const lists = useMemo(() => getWishlistMap(items), [items])

  // Validate the selected list once data arrives (same as the original).
  useEffect(() => {
    if (source !== 'loading' && source !== 'error' && state.list !== 'all' && !lists.has(state.list)) {
      setState((s) => ({ ...s, list: 'all' }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source])

  // Filter and sort memoized separately: a sort change must not re-run the
  // filter pass (and a view/budget state change must not re-sort).
  const filteredItems = useMemo(
    () => filterItems(items, state, fmt.locale),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, state.list, state.query, state.minPrice, state.maxPrice, state.priceStatus, state.imageStatus, state.priorities, fmt.locale],
  )
  const visibleItems = useMemo(
    () => sortItems(filteredItems, state.sort, fmt.locale),
    [filteredItems, state.sort, fmt.locale],
  )
  const stats = useMemo(() => getVisibleStats(visibleItems), [visibleItems])

  // Rendered-card window: mounting all 147 cards (~3,900 DOM nodes) makes
  // every layout/list change and scroll frame pay for the whole list on
  // iPhone. Render one window, reveal more as the sentinel approaches. Counts,
  // filters, sort, budget selection, random and detail prev/next all keep
  // operating on the full visibleItems list — only DOM mounting is capped.
  // Reset the window in the same render as the list change (adjust-state-
  // during-render pattern). The previous useEffect reset rendered twice:
  // first the new order at the old reveal count (up to all 147 cards after
  // scrolling deep), then again at REVEAL_STEP.
  const [reveal, setReveal] = useState<{ items: WishlistItem[]; count: number }>({
    items: visibleItems,
    count: REVEAL_STEP,
  })
  if (reveal.items !== visibleItems) {
    setReveal({ items: visibleItems, count: REVEAL_STEP })
  }
  const revealCount = reveal.items === visibleItems ? reveal.count : REVEAL_STEP
  const revealMore = useCallback(() => {
    setReveal((r) => ({ items: r.items, count: r.count + REVEAL_STEP }))
  }, [])
  const advancedCount = getAdvancedFilterCount(state)
  const activeListName = state.list === 'all' ? t.all : (lists.get(state.list) ?? t.all)

  const patch = useCallback((partial: Partial<FilterState>) => {
    setState((s) => ({ ...s, ...partial }))
  }, [])

  // Swap an inverted price range once typing settles (original normalizePriceRange).
  useEffect(() => {
    if (state.minPrice === null || state.maxPrice === null || state.minPrice <= state.maxPrice) return
    const timer = setTimeout(() => {
      setState((s) =>
        s.minPrice !== null && s.maxPrice !== null && s.minPrice > s.maxPrice
          ? { ...s, minPrice: s.maxPrice, maxPrice: s.minPrice }
          : s,
      )
    }, 900)
    return () => clearTimeout(timer)
  }, [state.minPrice, state.maxPrice])

  const controlsRef = useRef<HTMLElement | null>(null)

  // ---- dialogs ----
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [randomOpen, setRandomOpen] = useState(false)
  const [budgetAutoOpen, setBudgetAutoOpen] = useState(false)
  const [planOpen, setPlanOpen] = useState(false)
  const [planResetSeq, setPlanResetSeq] = useState(0)
  const [planExternalNotice, setPlanExternalNotice] = useState<PlanNotice | null>(null)
  const [savedPlansOpen, setSavedPlansOpen] = useState(false)
  const [savedPlans, setSavedPlans] = useState<SavedBudgetPlan[]>(() => getSavedBudgetPlans())
  const [detailItem, setDetailItem] = useState<WishlistItem | null>(null)
  const [detailHistory, setDetailHistory] = useState<HistoryEntry[] | null>(null)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [detailSwapClass, setDetailSwapClass] = useState('')
  const [detailRevealKey, setDetailRevealKey] = useState(0)
  const [returnTo, setReturnTo] = useState<ReturnTo>(null)

  const refreshSavedPlans = useCallback(() => setSavedPlans(getSavedBudgetPlans()), [])

  // Original openSettingsDialog re-reads saved plans for the settings entry.
  useEffect(() => {
    if (settingsOpen) refreshSavedPlans()
  }, [settingsOpen, refreshSavedPlans])

  const openPlanFresh = useCallback(() => {
    refreshSavedPlans()
    setPlanResetSeq((seq) => seq + 1)
    setPlanOpen(true)
  }, [refreshSavedPlans])

  // URL state sync (same params as the original dashboard).
  useEffect(() => {
    const query = buildStateSearch(state, filtersOpen, detailItem ? getItemKey(detailItem) : null)
    try {
      window.history.replaceState(null, '', query ? `${window.location.pathname}?${query}` : window.location.pathname)
    } catch {
      // file:// previews may refuse history writes; the UI state still works
    }
  }, [state, filtersOpen, detailItem])

  // ---- detail loading: cache + AbortController + request sequence ----
  // Transcribed from loadProductDetailResponse / openProductDetails /
  // closeProductDetails: a fresh AbortController per open, the previous one
  // aborted, stale responses dropped by sequence, successful responses cached
  // for 120s under the item key, errors surfaced in the history list.
  const detailAbortRef = useRef<AbortController | null>(null)
  const detailRequestSeqRef = useRef(0)
  const detailSwapSeqRef = useRef(0)
  const detailSwappingRef = useRef(false)
  const detailOpenRef = useRef(false)
  const pointerOriginRef = useRef<{
    key: string
    card: HTMLElement
    visual: HTMLElement
    rect: DOMRect
  } | null>(null)
  const sharedOriginRef = useRef<typeof pointerOriginRef.current>(null)

  const loadDetail = useCallback(
    async (item: WishlistItem) => {
      const itemKey = getItemKey(item)
      const requestSequence = ++detailRequestSeqRef.current
      detailAbortRef.current?.abort()
      const controller = new AbortController()
      detailAbortRef.current = controller
      try {
        let data: DetailResponse
        const cached = detailCacheRef.current.get(itemKey)
        if (cached && Date.now() - cached.savedAt <= DETAIL_CACHE_TTL_MS) {
          data = cached.data
        } else {
          if (cached) detailCacheRef.current.delete(itemKey)
          if (mock) {
            data = { item, history: devMockHistory?.[itemKey] ?? [] }
          } else {
            // Original: new URLSearchParams({ list: item.wishlist_slug }) —
            // a null slug therefore serialises as "null", kept as-is.
            const params = new URLSearchParams({ list: String(item.wishlist_slug) })
            const response = await fetch(
              `/api/items/${encodeURIComponent(item.asin)}/history?${params.toString()}`,
              { signal: controller.signal },
            )
            data = (await response.json()) as DetailResponse
            if (!response.ok) {
              if (lang !== 'ja' && data.error) throw new Error(data.error)
              throw new Error(t.couldNotLoadDetails)
            }
          }
          detailCacheRef.current.set(itemKey, { data, savedAt: Date.now() })
        }
        if (controller.signal.aborted || requestSequence !== detailRequestSeqRef.current) return
        const history = Array.isArray(data.history) ? data.history : []
        const mergedItem = { ...item, ...(data.item ?? item) }
        setDetailItem(mergedItem)
        setDetailHistory(history)
        setDetailError(null)
      } catch (error) {
        if ((error as Error)?.name === 'AbortError') return
        if (requestSequence !== detailRequestSeqRef.current) return
        console.warn('Could not load item details:', error)
        setDetailHistory(null)
        setDetailError(
          lang === 'ja' ? t.couldNotLoadDetails : (error as Error)?.message || t.couldNotLoadDetails,
        )
      } finally {
        if (detailAbortRef.current === controller) detailAbortRef.current = null
      }
    },
    [mock, lang, t],
  )

  const openDetail = useCallback(
    (item: WishlistItem, from: ReturnTo = null, via: 'pointer' | 'keyboard' | null = null) => {
      sharedOriginRef.current =
        via === 'pointer' && pointerOriginRef.current?.key === getItemKey(item)
          ? pointerOriginRef.current
          : null
      setReturnTo(from)
      detailOpenRef.current = true
      setDetailItem(item)
      setDetailHistory(null)
      setDetailError(null)
      setDetailSwapClass('')
      setDetailRevealKey((key) => key + 1)
      void loadDetail(item)
    },
    [loadDetail],
  )

  const closeDetail = useCallback(() => {
    detailRequestSeqRef.current += 1
    detailSwapSeqRef.current += 1
    detailSwappingRef.current = false
    detailOpenRef.current = false
    detailAbortRef.current?.abort()
    detailAbortRef.current = null
    const back = returnTo
    const pointerCard = sharedOriginRef.current?.card ?? null
    sharedOriginRef.current = null
    setDetailItem(null)
    setDetailHistory(null)
    setDetailError(null)
    setDetailSwapClass('')
    setReturnTo(null)
    // Original: pointer opens blur the originating card after close so Safari
    // does not leave a :focus-visible ring; keyboard focus is preserved.
    if (pointerCard?.isConnected) {
      pointerCard.blur()
      requestAnimationFrame(() => {
        if (document.activeElement === pointerCard) pointerCard.blur()
      })
    }
    if (back === 'random') setRandomOpen(true)
    else if (back === 'budget-auto') setBudgetAutoOpen(true)
    else if (back === 'plan') setPlanOpen(true)
  }, [returnTo])

  // Shared-element-like transition: a clone of the card visual flies to the
  // dialog visual (original .shared-visual-clone / .shared-transition-target
  // recipe; the original app.js ships the CSS but no driver). The dialog
  // pane itself is never transformed; the clone targets the measured dialog
  // visual while the pane settles, so it lands approximately, not tracked.
  useEffect(() => {
    const origin = sharedOriginRef.current
    if (!detailItem || !origin || reducedMotion()) return
    let clone: HTMLElement | null = null
    let target: HTMLElement | null = null
    let timer = 0
    const raf = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        target = document.querySelector<HTMLElement>('[data-detail-visual]')
        if (!target || !detailOpenRef.current) return
        const targetRect = target.getBoundingClientRect()
        clone = origin.visual.cloneNode(true) as HTMLElement
        clone.classList.add('shared-visual-clone')
        clone.removeAttribute('data-item-visual')
        const sourceImg = origin.visual.querySelector('img')
        const cloneImg = clone.querySelector('img')
        if (sourceImg && cloneImg && sourceImg.complete && sourceImg.naturalWidth > 0) {
          cloneImg.src = sourceImg.currentSrc || sourceImg.src
        }
        Object.assign(clone.style, {
          left: `${origin.rect.left}px`,
          top: `${origin.rect.top}px`,
          width: `${origin.rect.width}px`,
          height: `${origin.rect.height}px`,
          borderRadius: getComputedStyle(origin.visual).borderRadius,
        })
        target.style.setProperty(
          '--shared-x',
          `${origin.rect.left + origin.rect.width / 2 - (targetRect.left + targetRect.width / 2)}px`,
        )
        target.style.setProperty(
          '--shared-y',
          `${origin.rect.top + origin.rect.height / 2 - (targetRect.top + targetRect.height / 2)}px`,
        )
        target.style.setProperty('--shared-scale', String(origin.rect.width / Math.max(1, targetRect.width)))
        target.classList.add('shared-transition-target')
        document.body.append(clone)
        requestAnimationFrame(() => {
          if (!clone || !target) return
          Object.assign(clone.style, {
            left: `${targetRect.left}px`,
            top: `${targetRect.top}px`,
            width: `${targetRect.width}px`,
            height: `${targetRect.height}px`,
            borderRadius: getComputedStyle(target).borderRadius,
          })
        })
        timer = window.setTimeout(() => {
          clone?.remove()
          target?.classList.remove('shared-transition-target')
        }, 300)
      })
    })
    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(timer)
      clone?.remove()
      target?.classList.remove('shared-transition-target')
    }
    // Runs once per fresh open (revealKey), not on prev/next swaps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailRevealKey])

  // Open the item named in the URL once data is in (original behaviour).
  const openedFromUrl = useRef(false)
  useEffect(() => {
    if (source === 'loading' || source === 'error' || openedFromUrl.current || !initial.itemKey) return
    openedFromUrl.current = true
    const item = items.find((i) => getItemKey(i) === initial.itemKey)
    if (item) openDetail(item)
  }, [source, items, initial.itemKey, openDetail])

  const detailPosition = useMemo(() => {
    if (!detailItem) return null
    const index = visibleItems.findIndex((i) => getItemKey(i) === getItemKey(detailItem))
    return index >= 0 ? { index, total: visibleItems.length } : null
  }, [detailItem, visibleItems])

  // Prev/next + swipe: bounded (no wrap), swap-out 160ms / swap-in 230ms,
  // image preloaded, concurrent swaps ignored (original moveProductDetails).
  const moveDetail = useCallback(
    async (direction: 1 | -1) => {
      if (!detailItem || detailSwappingRef.current) return
      const index = visibleItems.findIndex((i) => getItemKey(i) === getItemKey(detailItem))
      if (index === -1) return
      const nextIndex = index + direction
      if (nextIndex < 0 || nextIndex >= visibleItems.length) return
      const nextItem = visibleItems[nextIndex]
      if (!mock && nextItem.image_url) {
        const preload = new Image()
        preload.decoding = 'async'
        preload.src = nextItem.image_url
      }
      const swapSequence = ++detailSwapSeqRef.current
      const outClass = direction > 0 ? 'detail-swap-out-next' : 'detail-swap-out-previous'
      const inClass = direction > 0 ? 'detail-swap-in-next' : 'detail-swap-in-previous'
      detailSwappingRef.current = true
      try {
        if (!reducedMotion()) {
          setDetailSwapClass(outClass)
          await new Promise((resolve) => window.setTimeout(resolve, DETAIL_SWAP_OUT_MS))
          if (swapSequence !== detailSwapSeqRef.current || !detailOpenRef.current) return
          setDetailSwapClass(inClass)
        }
        setDetailItem(nextItem)
        setDetailHistory(null)
        setDetailError(null)
        void loadDetail(nextItem)
        if (swapSequence !== detailSwapSeqRef.current || !detailOpenRef.current) return
        if (!reducedMotion()) {
          requestAnimationFrame(() => {
            if (swapSequence !== detailSwapSeqRef.current) return
            setDetailSwapClass('')
          })
          await new Promise((resolve) => window.setTimeout(resolve, DETAIL_SWAP_IN_MS))
        }
      } finally {
        if (swapSequence === detailSwapSeqRef.current) {
          setDetailSwapClass('')
          detailSwappingRef.current = false
        }
      }
    },
    [detailItem, visibleItems, mock, loadDetail],
  )

  // Arrow keys page the detail; "/" focuses search (original keydown handler).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (detailItem && !event.metaKey && !event.ctrlKey && !event.altKey) {
        if (event.key === 'ArrowLeft') {
          event.preventDefault()
          void moveDetail(-1)
        }
        if (event.key === 'ArrowRight') {
          event.preventDefault()
          void moveDetail(1)
        }
        return
      }
      if (
        event.key === '/' &&
        !detailItem &&
        !settingsOpen &&
        !randomOpen &&
        !budgetAutoOpen &&
        !planOpen &&
        !savedPlansOpen &&
        !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName ?? '')
      ) {
        event.preventDefault()
        controlsRef.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [detailItem, moveDetail, settingsOpen, randomOpen, budgetAutoOpen, planOpen, savedPlansOpen])

  // ---- random picker ----
  const [randomCount, setRandomCount] = useState('1')
  const [picks, setPicks] = useState<WishlistItem[]>([])
  const [picksContext, setPicksContext] = useState('')
  const [picksSummary, setPicksSummary] = useState('')
  const lastRandomKeys = useRef<Set<string>>(new Set())

  const pickRandom = useCallback(() => {
    const filtered = filterItems(items, state, fmt.locale)
    if (filtered.length === 0) return
    const count = clamp(parseNumber(randomCount) ?? 1, 1, Math.min(10, filtered.length))
    let pool = filtered
    if (filtered.length > count && lastRandomKeys.current.size > 0) {
      const fresh = filtered.filter((item) => !lastRandomKeys.current.has(getItemKey(item)))
      if (fresh.length >= count) pool = fresh
    }
    const chosen = shuffle(pool).slice(0, count)
    lastRandomKeys.current = new Set(chosen.map(getItemKey))
    setPicks(chosen)
    const priorityContext =
      state.priorities.length > 0
        ? state.priorities.map((p) => t.priorityName(p)).join(' + ')
        : ''
    setPicksContext(
      t.randomContext(chosen.length, filtered.length, state.list === 'all' ? null : activeListName, priorityContext),
    )
    const prices = chosen.map(getPrice).filter((p): p is number => p !== null)
    setPicksSummary(
      prices.length === 0
        ? t.randomSummaryNone
        : t.randomSummary(prices.length, fmt.compact(prices.reduce((a, b) => a + b, 0))),
    )
    setSettingsOpen(false)
    setRandomOpen(true)
  }, [items, state, fmt, randomCount, t, activeListName])

  // ---- budget planner ----
  const [budgetMode, setBudgetMode] = useState(false)
  const [budgetInput, setBudgetInput] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set())
  const [stages, setStages] = useState<Map<string, BudgetStage>>(new Map())
  const budgetAmount = parseNumber(budgetInput)
  // Original getBudgetSelection iterates selectedBudgetKeys in insertion order.
  const selectedItems = useMemo(() => {
    const selected: WishlistItem[] = []
    for (const key of selectedKeys) {
      const item = getItemByKey(items, key)
      if (item && hasPrice(item)) selected.push(item)
    }
    return selected
  }, [items, selectedKeys])
  const budgetTotal = sumItemPrices(selectedItems)
  const budgetRemaining = budgetAmount === null ? null : budgetAmount - budgetTotal
  const budgetStatusText = t.budgetStatus(selectedItems.length, budgetAmount, budgetRemaining, fmt.compact)
  const budgetProgress =
    budgetAmount && budgetAmount > 0
      ? clamp((budgetTotal / budgetAmount) * 100, 0, 100)
      : selectedItems.length > 0
        ? 12
        : 0

  const toggleBudgetItem = useCallback((item: WishlistItem) => {
    const key = getItemKey(item)
    setSelectedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
    setStages((prev) => {
      const next = new Map(prev)
      if (next.has(key)) next.delete(key)
      else next.set(key, 'now')
      return next
    })
  }, [])

  // Stable card callbacks so memoised ItemCards don't re-render on unrelated
  // state changes (typing, filters, sticky toolbar) with 100+ items mounted.
  const handleOpenCard = useCallback(
    (item: WishlistItem, via: 'pointer' | 'keyboard') => openDetail(item, null, via),
    [openDetail],
  )
  const handlePointerDownCard = useCallback((item: WishlistItem, card: HTMLElement) => {
    const visual = card.querySelector<HTMLElement>('[data-item-visual]')
    pointerOriginRef.current = visual
      ? { key: getItemKey(item), card, visual, rect: visual.getBoundingClientRect() }
      : null
  }, [])

  const removeBudgetItem = (item: WishlistItem) => {
    const key = getItemKey(item)
    setSelectedKeys((prev) => {
      const next = new Set(prev)
      next.delete(key)
      return next
    })
    setStages((prev) => {
      const next = new Map(prev)
      next.delete(key)
      return next
    })
  }

  const addBudgetItem = (item: WishlistItem) => {
    const key = getItemKey(item)
    setSelectedKeys((prev) => new Set(prev).add(key))
    setStages((prev) => new Map(prev).set(key, 'now'))
  }

  // Original applyBudgetKeys: stages of surviving keys are preserved.
  const applyBudgetKeys = useCallback(
    (keys: string[]) => {
      const nextStages = new Map<string, BudgetStage>()
      const nextKeys = new Set<string>()
      for (const key of keys) {
        const item = getItemByKey(items, key)
        if (!item || !hasPrice(item)) continue
        nextKeys.add(key)
        nextStages.set(key, stages.get(key) === 'later' ? 'later' : 'now')
      }
      setSelectedKeys(nextKeys)
      setStages(nextStages)
    },
    [items, stages],
  )

  const autoFillBudget = useCallback((): number => {
    const keys = getAutoFillKeys(items, selectedKeys, selectedItems, budgetAmount, fmt.locale)
    if (keys.length > 0) {
      setSelectedKeys((prev) => {
        const next = new Set(prev)
        for (const key of keys) next.add(key)
        return next
      })
      setStages((prev) => {
        const next = new Map(prev)
        for (const key of keys) next.set(key, 'now')
        return next
      })
    }
    return keys.length
  }, [items, selectedKeys, selectedItems, budgetAmount, fmt.locale])

  const clearBudgetSelection = useCallback(() => {
    setSelectedKeys(new Set())
    setStages(new Map())
  }, [])

  const finishBudgetSelection = () => {
    const hasSelection = selectedKeys.size > 0
    setBudgetMode(false)
    if (hasSelection) openPlanFresh()
  }

  const onToggleBudgetMode = () => {
    if (budgetMode) {
      setSettingsOpen(false)
      finishBudgetSelection()
    } else if (selectedKeys.size > 0) {
      setSettingsOpen(false)
      openPlanFresh()
    } else {
      setBudgetMode(true)
      setSettingsOpen(false)
    }
  }

  const budgetToggleLabel = budgetMode
    ? t.doneSelecting
    : selectedKeys.size > 0
      ? t.reviewPlan(selectedKeys.size)
      : t.selectItems

  // ---- saved budget plans (localStorage, original key/format) ----
  const handleSavePlan = useCallback(
    (name: string) => {
      const result = saveCurrentBudgetPlan({
        name,
        fallbackName: t.defaultSavedName(new Date().toLocaleDateString(fmt.locale)),
        selected: selectedItems,
        stages,
        budgetAmount,
      })
      refreshSavedPlans()
      return result
    },
    [selectedItems, stages, budgetAmount, t, fmt.locale, refreshSavedPlans],
  )

  const handleLoadPlan = useCallback(
    (planId: unknown): RestorePlanResult => {
      const result = restoreSavedBudgetPlan(planId, items)
      if ('error' in result) return result
      setSelectedKeys(result.selectedKeys)
      setStages(result.stages)
      setBudgetInput(result.budgetAmount === null ? '' : String(result.budgetAmount))
      return { restored: result.restored, missing: result.missing, name: result.name }
    },
    [items],
  )

  const handleDeletePlan = useCallback(
    (planId: unknown): boolean => {
      const deleted = deleteSavedBudgetPlan(planId)
      refreshSavedPlans()
      return deleted
    },
    [refreshSavedPlans],
  )

  // Saved-plans dialog "Open plan": restore, close, open the plan on Summary
  // with the loaded notice (original ensureSavedPlansDialog open action).
  const handleOpenSavedPlan = useCallback(
    (planId: unknown): RestorePlanResult => {
      const result = handleLoadPlan(planId)
      if ('error' in result) return result
      setSavedPlansOpen(false)
      openPlanFresh()
      setPlanExternalNotice({
        message:
          result.missing > 0
            ? t.loadedPlanMissing(String(result.name), result.restored, result.missing)
            : t.loadedPlan(String(result.name)),
        tone: result.missing > 0 ? 'warning' : 'success',
        seq: Date.now(),
      })
      return result
    },
    [handleLoadPlan, openPlanFresh, t],
  )

  // ---- sticky toolbar + scroll-top (same thresholds as the original) ----
  const [showSticky, setShowSticky] = useState(false)
  const [stickyMounted, setStickyMounted] = useState(false)
  useEffect(() => {
    if (showSticky) setStickyMounted(true)
  }, [showSticky])
  const [showScrollTop, setShowScrollTop] = useState(false)
  useEffect(() => {
    let ticking = false
    const update = () => {
      const controlsBottom = controlsRef.current?.getBoundingClientRect().bottom ?? Infinity
      setShowSticky(controlsBottom < 8 && window.scrollY > 120)
      setShowScrollTop(window.scrollY > Math.max(700, window.innerHeight * 0.9))
    }
    const onScroll = () => {
      if (ticking) return
      ticking = true
      requestAnimationFrame(() => {
        ticking = false
        update()
      })
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [])

  const openFiltersFromSticky = () => {
    setFiltersOpen(true)
    controlsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const resetFilters = () => {
    setState({ ...DEFAULT_STATE, priorities: [] })
    setFiltersOpen(false)
    lastRandomKeys.current = new Set()
  }

  // ---- FLIP layout animation (original captureItemLayout /
  // animateRemovedItemCards / animateCurrentItemLayout) ----
  // Search commits animate moves/enters but not exits (scheduleSearchCommit
  // passes animateExits: false); other filter/sort/list changes animate exits
  // as fading ghosts (max 6, viewport-visible only). View-mode changes use CSS
  // transitions on the existing cards instead (setViewModeAnimated).
  const gridRef = useRef<HTMLDivElement | null>(null)
  const layoutRef = useRef(new Map<string, { rect: DOMRect; node: HTMLElement }>())
  const layoutSigRef = useRef<{ keys: string | null; budgetMode: boolean; query: string } | null>(null)
  const layoutSeqRef = useRef(0)
  const [viewTransitioning, setViewTransitioning] = useState(false)
  const viewTimerRef = useRef<number | null>(null)

  const onViewChange = useCallback(
    (view: 'comfortable' | 'compact') => {
      if (view === state.view) return
      patch({ view })
      setViewTransitioning(true)
      if (viewTimerRef.current) window.clearTimeout(viewTimerRef.current)
      viewTimerRef.current = window.setTimeout(
        () => {
          setViewTransitioning(false)
          viewTimerRef.current = null
        },
        reducedMotion() ? 0 : 380,
      )
    },
    [state.view, patch],
  )

  useLayoutEffect(() => {
    if (visibleItems.length > FLIP_MAX_ITEMS) {
      layoutRef.current = new Map()
      // keys: null = "over the FLIP cap"; joining 147 keys on every sort
      // change was pure waste since nothing animates at this size.
      layoutSigRef.current = { keys: null, budgetMode, query: state.query }
      return
    }
    const container = gridRef.current
    const cards = container
      ? Array.from(container.querySelectorAll<HTMLElement>('[data-item-key]'))
      : []
    const nextLayout = new Map<string, { rect: DOMRect; node: HTMLElement }>()
    for (const card of cards) {
      const key = card.dataset.itemKey
      if (key) nextLayout.set(key, { rect: card.getBoundingClientRect(), node: card })
    }
    const keys = visibleItems.map(getItemKey).join('\n')
    const prevSig = layoutSigRef.current
    const prevLayout = layoutRef.current
    const changed =
      prevSig !== null && prevSig.keys !== null && (prevSig.keys !== keys || prevSig.budgetMode !== budgetMode)

    if (changed && !reducedMotion()) {
      const sequence = ++layoutSeqRef.current
      document.querySelectorAll('.item-layout-ghost').forEach((ghost) => ghost.remove())
      const animateExits = prevSig.query === state.query
      if (animateExits && prevLayout.size > 0) {
        const nextKeys = new Set(visibleItems.map(getItemKey))
        const candidates: Array<{ rect: DOMRect; node: HTMLElement }> = []
        for (const [key, snapshot] of prevLayout) {
          if (nextKeys.has(key)) continue
          const { rect } = snapshot
          if (rect.bottom > 0 && rect.top < window.innerHeight) candidates.push(snapshot)
          if (candidates.length >= MAX_LAYOUT_EXIT_GHOSTS) break
        }
        for (const snapshot of candidates) {
          const ghost = snapshot.node.cloneNode(true) as HTMLElement
          ghost.classList.add('item-layout-ghost')
          ghost.removeAttribute('role')
          ghost.removeAttribute('tabindex')
          ghost.removeAttribute('data-item-key')
          ghost.setAttribute('aria-hidden', 'true')
          ghost.querySelectorAll('[id]').forEach((element) => element.removeAttribute('id'))
          const sourceImages = Array.from(snapshot.node.querySelectorAll('img'))
          ghost.querySelectorAll('img').forEach((cloneImage, index) => {
            const sourceImage = sourceImages[index]
            if (!sourceImage) return
            const sourceUrl = sourceImage.currentSrc || sourceImage.src
            if (!sourceUrl || !sourceImage.complete || sourceImage.naturalWidth === 0) return
            cloneImage.loading = 'eager'
            cloneImage.decoding = 'sync'
            cloneImage.src = sourceUrl
          })
          Object.assign(ghost.style, {
            left: `${snapshot.rect.left}px`,
            top: `${snapshot.rect.top}px`,
            width: `${snapshot.rect.width}px`,
            height: `${snapshot.rect.height}px`,
          })
          document.body.append(ghost)
          const animation = ghost.animate(
            [
              { opacity: 1, transform: 'scale(1)' },
              { opacity: 0, transform: 'scale(0.965)' },
            ],
            { duration: 190, easing: 'ease-out', fill: 'forwards' },
          )
          animation.finished
            .catch(() => undefined)
            .finally(() => {
              if (sequence === layoutSeqRef.current || ghost.isConnected) ghost.remove()
            })
        }
      }
      cards.forEach((card, index) => {
        const current = nextLayout.get(card.dataset.itemKey ?? '')?.rect
        if (!current) return
        const nearViewport = current.bottom > -120 && current.top < window.innerHeight + 120
        if (!nearViewport) return
        const previous = prevLayout.get(card.dataset.itemKey ?? '')
        if (!previous) {
          const delay = Math.min(index, 12) * 18
          card.animate(
            [
              { opacity: 0, transform: 'translate3d(0, 8px, 0) scale(0.992)' },
              { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
            ],
            { duration: 260, delay, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' },
          )
          return
        }
        const deltaX = previous.rect.left - current.left
        const deltaY = previous.rect.top - current.top
        if (Math.abs(deltaX) < 0.5 && Math.abs(deltaY) < 0.5) return
        card.animate(
          [
            { transform: `translate3d(${deltaX}px, ${deltaY}px, 0)` },
            { transform: 'translate3d(0, 0, 0)' },
          ],
          { duration: 300, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'none' },
        )
      })
    } else if (prevSig === null && !reducedMotion() && cards.length > 0) {
      // First render: original renderItems enters every card with a stagger.
      cards.forEach((card, index) => {
        const current = nextLayout.get(card.dataset.itemKey ?? '')?.rect
        if (!current) return
        if (!(current.bottom > -120 && current.top < window.innerHeight + 120)) return
        card.animate(
          [
            { opacity: 0, transform: 'translate3d(0, 8px, 0) scale(0.992)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
          ],
          {
            duration: 260,
            delay: Math.min(index, 12) * 18,
            easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
            fill: 'backwards',
          },
        )
      })
    }

    layoutRef.current = nextLayout
    layoutSigRef.current = { keys, budgetMode, query: state.query }
  }, [visibleItems, budgetMode, state.query, state.view, source])

  const wishlistOptions = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of items) {
      if (!item.wishlist_slug) continue
      counts.set(item.wishlist_slug, (counts.get(item.wishlist_slug) ?? 0) + 1)
    }
    return [
      { slug: 'all', name: t.all, count: items.length },
      ...Array.from(lists, ([slug, name]) => ({ slug, name, count: counts.get(slug) ?? 0 })),
    ]
  }, [items, lists, t])

  const statusText =
    source === 'loading'
      ? t.loading
      : source === 'error'
        ? t.loadErrorStatus
      : visibleItems.length === items.length
        ? lang === 'ja'
          ? `${items.length}件`
          : `${items.length} ${items.length === 1 ? 'item' : 'items'}`
        : `${visibleItems.length} / ${items.length}`

  return (
    <div className={`relative min-h-dvh ${viewTransitioning ? 'view-mode-transitioning' : ''}`}>
      <div className="ambient" aria-hidden />

      {/* Sticky toolbar: real glass controls floating over the list.
          Mounted lazily on first show and kept mounted after: three glass
          surfaces sitting invisible from page load still re-snapshot the
          list DOM on scroll/layout shifts. */}
      <div
        className={`pointer-events-none fixed inset-x-0 top-3 z-40 flex justify-center px-3 transition-all duration-300 ${
          showSticky ? 'translate-y-0 opacity-100' : '-translate-y-3 opacity-0'
        }`}
        aria-hidden={!showSticky}
      >
        {stickyMounted && (
        <div className={`flex max-w-full min-w-0 items-center gap-2 ${showSticky ? 'pointer-events-auto' : ''}`}>
          <StickySearch
            value={state.query}
            onChange={(query) => patch({ query })}
            placeholder={t.search}
            clearLabel={t.clearSearch}
          />
          <span className="relative">
            <button
              type="button"
              aria-label={t.openFilters}
              className="pill-button pill-button-lg w-10 px-0!"
              onClick={openFiltersFromSticky}
              tabIndex={showSticky ? 0 : -1}
            >
              <FilterIcon />
            </button>
            {advancedCount > 0 && (
              <span className="absolute -top-1 -right-1 grid size-5 place-items-center rounded-full bg-accent text-[11px] font-bold text-black">
                {advancedCount}
              </span>
            )}
          </span>
          <button
            type="button"
            aria-label={t.openSettings}
            className="pill-button pill-button-lg w-10 px-0!"
            onClick={() => setSettingsOpen(true)}
            tabIndex={showSticky ? 0 : -1}
          >
            <GearIcon />
          </button>
        </div>
        )}
      </div>

      <main className="relative z-10 mx-auto w-[min(1040px,calc(100%-32px))] pt-[max(24px,env(safe-area-inset-top))] pb-[max(24px,env(safe-area-inset-bottom))]">
        <header className="px-1 pt-6 pb-4">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h1 className="text-[28px] leading-tight font-bold tracking-tight text-ink">Wishlist</h1>
            <div className="flex items-center gap-2">
              {mock && (
                <span className="rounded-full border border-accent/50 bg-accent/15 px-3 py-1.5 text-xs font-semibold text-ink">
                  {t.mockBadge}
                </span>
              )}
              <span aria-live="polite" className="frosted-panel rounded-full px-3.5 py-2 text-[13px] font-semibold text-ink2">
                {statusText}
              </span>
              <button type="button" className="pill-button pill-button-md" onClick={() => setSettingsOpen(true)}>
                <GearIcon />
                {t.settings}
              </button>
            </div>
          </div>
          <p className="mt-2.5 max-w-xl text-[15px] leading-relaxed text-ink2">{t.intro}</p>
        </header>

        <nav aria-label="Wishlist filters" className="tab-bar-scroll no-scrollbar px-1 pt-1 pb-3">
          <SegmentedTabs
            aria-label="Wishlist filters"
            size="lg"
            scrollable
            value={state.list}
            onValueChange={(list) => {
              patch({ list })
              lastRandomKeys.current = new Set()
            }}
            options={wishlistOptions.map((option) => ({
              value: option.slug,
              label: (
                <span>
                  {option.name} <span className="opacity-50">{option.count}</span>
                </span>
              ),
            }))}
          />
        </nav>

        <section ref={controlsRef} aria-label={t.filters} className="scroll-mt-20 px-1">
          <Controls
            state={state}
            patch={patch}
            t={t}
            filtersOpen={filtersOpen}
            advancedCount={advancedCount}
            onToggleFilters={() => setFiltersOpen((open) => !open)}
            onReset={resetFilters}
          />
        </section>

        <SummaryTicker stats={stats} t={t} fmt={fmt} />

        <section className="px-1">
          <div className="flex items-center justify-between gap-3 pt-4 pb-3">
            <p aria-live="polite" className="text-[13px] font-semibold text-ink3">
              {source === 'loading' ? t.loading : source === 'error' ? '' : t.resultsSummary(stats.count, stats.pricedCount)}
            </p>
            <span className="text-[13px] font-semibold text-ink2">{activeListName}</span>
          </div>

          <div ref={gridRef}>
          {source === 'loading' ? (
            <div className="grid grid-cols-2 gap-2.5 max-md:grid-cols-1" aria-hidden>
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="frosted-card h-[132px] animate-pulse rounded-[22px]" />
              ))}
            </div>
          ) : source === 'error' ? (
            <div className="frosted-card flex flex-col items-center gap-3 rounded-[22px] px-6 py-14 text-center">
              <HeartIcon className="size-8 text-ink3" />
              <p className="text-sm text-ink2">
                {lang === 'ja' ? t.couldNotLoadItems : loadError || t.couldNotLoadItems}
              </p>
              <button type="button" className="pill-button pill-button-md pill-button-active" onClick={() => void loadItems()}>
                {t.retry}
              </button>
            </div>
          ) : visibleItems.length === 0 ? (
            <div className="frosted-card flex flex-col items-center gap-2 rounded-[22px] px-6 py-14 text-center">
              <HeartIcon className="size-8 text-ink3" />
              <p className="text-sm text-ink2">{items.length === 0 ? t.emptyAll : t.emptyFiltered}</p>
            </div>
          ) : (
            <ItemGrid
              items={visibleItems}
              revealCount={revealCount}
              onRevealMore={revealMore}
              mock={mock}
              t={t}
              fmt={fmt}
              compact={state.view === 'compact'}
              budgetMode={budgetMode}
              selectedKeys={selectedKeys}
              onOpen={handleOpenCard}
              onToggleBudget={toggleBudgetItem}
              onPointerDownCard={handlePointerDownCard}
            />
          )}
          </div>
        </section>

        <footer className="px-1 pt-10 pb-2 text-center text-xs text-ink3">{t.footer}</footer>
      </main>

      {/* Budget floating bar */}
      {selectedItems.length > 0 && !planOpen && !detailItem && !settingsOpen && !randomOpen && !budgetAutoOpen && !savedPlansOpen && (
        <div className="fixed inset-x-0 bottom-[max(16px,env(safe-area-inset-bottom))] z-40 flex justify-center px-3">
          <div className="css-card flex items-center gap-4 rounded-full py-2.5 pr-2.5 pl-5">
            <div aria-live="polite" className="min-w-0">
              <span className="block text-[10px] font-bold tracking-[0.12em] text-ink3 uppercase">
                {t.budgetSelection}
              </span>
              <strong className="block text-lg leading-tight text-ink">{fmt.compact(budgetTotal)}</strong>
              <small className="block truncate text-xs text-ink2">{budgetStatusText}</small>
            </div>
            <button
              type="button"
              className="pill-button pill-button-md border-transparent! bg-accent! text-black!"
              onClick={finishBudgetSelection}
            >
              {t.done}
            </button>
          </div>
        </div>
      )}

      {showScrollTop && (
        <div className={`fixed right-4 z-40 ${selectedItems.length > 0 ? 'bottom-28' : 'bottom-6'}`}>
          <button
            type="button"
            aria-label={t.scrollTop}
            className="pill-button pill-button-lg w-10 px-0!"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          >
            <ArrowUpIcon />
          </button>
        </div>
      )}

      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        t={t}
        view={state.view}
        onView={onViewChange}
        langPref={langPref}
        onLangPref={setLangPref}
        themePref={themePref}
        onThemePref={setThemePref}
        randomCount={randomCount}
        onRandomCount={setRandomCount}
        visibleCount={visibleItems.length}
        onPickRandom={pickRandom}
        onOpenBudgetAuto={() => {
          setSettingsOpen(false)
          setBudgetAutoOpen(true)
        }}
        budgetInput={budgetInput}
        onBudgetInput={setBudgetInput}
        budgetTotalText={fmt.compact(budgetTotal)}
        budgetStatusText={budgetStatusText}
        budgetProgress={budgetProgress}
        budgetOver={budgetAmount !== null && budgetTotal > budgetAmount}
        budgetMode={budgetMode}
        budgetToggleLabel={budgetToggleLabel}
        onToggleBudgetMode={onToggleBudgetMode}
        selectedCount={selectedKeys.size}
        onClearBudget={clearBudgetSelection}
        savedPlanCount={savedPlans.length}
        onOpenSavedPlans={() => {
          refreshSavedPlans()
          setSettingsOpen(false)
          setSavedPlansOpen(true)
        }}
      />

      <RandomDialog
        open={randomOpen}
        onOpenChange={setRandomOpen}
        t={t}
        fmt={fmt}
        mock={mock}
        picks={picks}
        context={picksContext}
        summary={picksSummary}
        onAgain={pickRandom}
        onOpenItem={(item) => {
          setRandomOpen(false)
          openDetail(item, 'random')
        }}
      />

      <BudgetAutoDialog
        open={budgetAutoOpen}
        onOpenChange={setBudgetAutoOpen}
        t={t}
        fmt={fmt}
        mock={mock}
        allItems={items}
        visibleItems={visibleItems}
        lists={lists}
        initialBudget={budgetInput}
        onOpenItem={(item) => {
          setBudgetAutoOpen(false)
          openDetail(item, 'budget-auto')
        }}
      />

      <BudgetPlanDialog
        open={planOpen}
        onOpenChange={setPlanOpen}
        resetSeq={planResetSeq}
        externalNotice={planExternalNotice}
        t={t}
        fmt={fmt}
        mock={mock}
        allItems={items}
        selected={selectedItems}
        selectedKeys={selectedKeys}
        stages={stages}
        budgetAmount={budgetAmount}
        savedPlans={savedPlans}
        onSetStage={(item, stage) => {
          const key = getItemKey(item)
          setStages((prev) => new Map(prev).set(key, stage))
        }}
        onRemove={removeBudgetItem}
        onAddItem={addBudgetItem}
        onApplyKeys={applyBudgetKeys}
        onAutoFill={autoFillBudget}
        onClearSelection={clearBudgetSelection}
        onEditSelection={() => {
          setPlanOpen(false)
          setBudgetMode(true)
        }}
        onOpenItem={(item) => {
          setPlanOpen(false)
          openDetail(item, 'plan')
        }}
        onSavePlan={handleSavePlan}
        onLoadPlan={handleLoadPlan}
        onDeletePlan={handleDeletePlan}
      />

      <SavedPlansDialog
        open={savedPlansOpen}
        onOpenChange={setSavedPlansOpen}
        t={t}
        fmt={fmt}
        allItems={items}
        savedPlans={savedPlans}
        onOpenPlan={handleOpenSavedPlan}
        onDeletePlan={handleDeletePlan}
      />

      <DetailDialog
        open={detailItem !== null}
        onOpenChange={(open) => {
          if (!open) closeDetail()
        }}
        t={t}
        fmt={fmt}
        mock={mock}
        item={detailItem}
        history={detailHistory}
        detailError={detailError}
        position={detailPosition}
        onPrev={() => void moveDetail(-1)}
        onNext={() => void moveDetail(1)}
        onSwipe={(direction) => void moveDetail(direction)}
        swapClass={detailSwapClass}
        revealKey={detailRevealKey}
        returnTo={returnTo}
        onBack={closeDetail}
      />
    </div>
  )
}


// Memoised grid: opening/closing the filter panel (or other chrome state)
// re-renders App, but with stable props this skips walking all 147 cards.
const ItemGrid = memo(function ItemGrid(props: {
  items: WishlistItem[]
  revealCount: number
  onRevealMore: () => void
  mock: boolean
  t: (typeof STRINGS)['ja']
  fmt: ReturnType<typeof makeFormatters>
  compact: boolean
  budgetMode: boolean
  selectedKeys: Set<string>
  onOpen: (item: WishlistItem, via: 'pointer' | 'keyboard') => void
  onToggleBudget: (item: WishlistItem) => void
  onPointerDownCard: (item: WishlistItem, card: HTMLElement) => void
}) {
  const shown = props.items.slice(0, props.revealCount)
  const hasMore = props.revealCount < props.items.length
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  const { onRevealMore } = props
  useEffect(() => {
    const sentinel = sentinelRef.current
    if (!sentinel || !hasMore) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onRevealMore()
      },
      { rootMargin: '800px 0px' },
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [hasMore, props.revealCount, onRevealMore])

  return (
    <>
      <div className={`item-grid grid grid-cols-2 max-md:grid-cols-1 ${props.compact ? 'gap-2' : 'gap-2.5'}`}>
        {shown.map((item) => (
          <ItemCard
            key={getItemKey(item)}
            item={item}
            mock={props.mock}
            t={props.t}
            fmt={props.fmt}
            compact={props.compact}
            budgetMode={props.budgetMode}
            budgetSelected={props.selectedKeys.has(getItemKey(item))}
            onOpen={props.onOpen}
            onToggleBudget={props.onToggleBudget}
            onPointerDownCard={props.onPointerDownCard}
          />
        ))}
      </div>
      {hasMore && <div ref={sentinelRef} aria-hidden className="h-1" />}
    </>
  )
})

function StickySearch(props: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  clearLabel: string
}) {
  return (
    <PillInput
      type="search"
      value={props.value}
      onValueChange={props.onChange}
      placeholder={props.placeholder}
      clearLabel={props.clearLabel}
      start={
        <span className="flex [&_svg]:size-4">
          <SearchIcon />
        </span>
      }
      className="w-52 min-w-0 max-w-full sm:w-72"
      aria-label={props.placeholder}
    />
  )
}

function Controls({
  state,
  patch,
  t,
  filtersOpen,
  advancedCount,
  onToggleFilters,
  onReset,
}: {
  state: FilterState
  patch: (partial: Partial<FilterState>) => void
  t: (typeof STRINGS)['ja']
  filtersOpen: boolean
  advancedCount: number
  onToggleFilters: () => void
  onReset: () => void
}) {
  const presets: Array<{ label: string; min: number | null; max: number | null }> = [
    { label: '≤ ¥3,000', min: null, max: 3000 },
    { label: '¥3k – ¥10k', min: 3000, max: 10000 },
    { label: '¥10k – ¥30k', min: 10000, max: 30000 },
    { label: '≥ ¥30,000', min: 30000, max: null },
  ]
  const togglePriority = (priority: Priority | 'all') => {
    if (priority === 'all') {
      patch({ priorities: [] })
      return
    }
    const next = state.priorities.includes(priority)
      ? state.priorities.filter((p) => p !== priority)
      : PRIORITY_ORDER.filter((p) => [...state.priorities, priority].includes(p))
    patch({ priorities: next })
  }

  return (
    <div>
      <div className="flex flex-wrap items-end gap-2">
        <PillInput
          size="lg"
          type="search"
          value={state.query}
          onValueChange={(query) => patch({ query })}
          placeholder={t.searchPlaceholder}
          clearLabel={t.clearSearch}
          start={
            <span className="flex [&_svg]:size-[18px]">
              <SearchIcon />
            </span>
          }
          className="w-full min-w-0 flex-1 max-sm:basis-full"
          aria-label={t.searchPlaceholder}
        />
        <PillSelect
          label={t.sort}
          value={state.sort}
          onValueChange={(v) => patch({ sort: v as SortKey })}
          options={Object.entries(t.sorts).map(([value, label]) => ({ value, label }))}
          className="w-52! min-w-0 max-sm:w-auto! max-sm:flex-1"
        />
        <span className="relative">
          {/* CSS pill, not GlassButton: pressing a glass surface snapshots
              the whole 147-card DOM behind it, which made opening this
              panel feel heavy on iPhone. Same solid/translucent look. */}
          <button
            type="button"
            aria-expanded={filtersOpen}
            className={`pill-button pill-button-lg ${filtersOpen || advancedCount > 0 ? 'pill-button-active' : ''}`}
            onClick={onToggleFilters}
          >
            <FilterIcon />
            {t.filters}
          </button>
          {advancedCount > 0 && (
            <span className="absolute -top-1 -right-1 grid size-5 place-items-center rounded-full bg-accent text-[11px] font-bold text-black">
              {advancedCount}
            </span>
          )}
        </span>
      </div>

      {filtersOpen && (
        <div className="filter-panel mt-3 grid gap-5 rounded-[28px] p-5 md:grid-cols-2">
          <section className="min-w-0">
            <h2 className="text-sm font-semibold text-ink">{t.priceRange}</h2>
            <p className="mt-0.5 text-[13px] text-ink2">{t.priceRangeDesc}</p>
            <div className="mt-3 flex items-end gap-2">
              <label className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-xs font-semibold text-ink2">{t.minimum}</span>
                <span className="pill-field w-full">
                  <span aria-hidden className="pill-field-prefix">¥</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    placeholder="0"
                    value={state.minPrice === null ? '' : String(state.minPrice)}
                    onChange={(e) => patch({ minPrice: parseNumber(e.target.value) })}
                    aria-label={t.minimum}
                  />
                </span>
              </label>
              <span aria-hidden className="pb-2.5 text-ink3">–</span>
              <label className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-xs font-semibold text-ink2">{t.maximum}</span>
                <span className="pill-field w-full">
                  <span aria-hidden className="pill-field-prefix">¥</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    placeholder={t.noLimit}
                    value={state.maxPrice === null ? '' : String(state.maxPrice)}
                    onChange={(e) => patch({ maxPrice: parseNumber(e.target.value) })}
                    aria-label={t.maximum}
                  />
                </span>
              </label>
            </div>
            <div className="mt-3 flex flex-wrap gap-2" aria-label={t.priceRange}>
              {presets.map((preset) => {
                const active = preset.min === state.minPrice && preset.max === state.maxPrice
                return (
                  <button
                    key={preset.label}
                    type="button"
                    aria-pressed={active}
                    className={`pill-button pill-button-sm ${active ? 'pill-button-active' : ''}`}
                    onClick={() => patch({ minPrice: preset.min, maxPrice: preset.max })}
                  >
                    {preset.label}
                  </button>
                )
              })}
            </div>
          </section>

          <section className="min-w-0">
            <h2 className="text-sm font-semibold text-ink">{t.priority}</h2>
            <p className="mt-0.5 text-[13px] text-ink2">{t.priorityDesc}</p>
            <div className="mt-3 flex flex-wrap gap-2" aria-label={t.priority}>
              {(['all', ...PRIORITY_ORDER] as Array<Priority | 'all'>).map((priority) => {
                const active =
                  priority === 'all' ? state.priorities.length === 0 : state.priorities.includes(priority)
                return (
                  <button
                    key={priority}
                    type="button"
                    aria-pressed={active}
                    className={`pill-button pill-button-sm ${active ? 'pill-button-active' : ''}`}
                    onClick={() => togglePriority(priority)}
                  >
                    {priority === 'all' ? t.all : t.priorityName(priority)}
                  </button>
                )
              })}
            </div>
          </section>

          <section className="min-w-0 md:col-span-2">
            <h2 className="text-sm font-semibold text-ink">{t.itemData}</h2>
            <p className="mt-0.5 text-[13px] text-ink2">{t.itemDataDesc}</p>
            <div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2">
              <PillSelect
                label={t.price}
                value={state.priceStatus}
                onValueChange={(v) => patch({ priceStatus: v as FilterState['priceStatus'] })}
                options={Object.entries(t.priceStatuses).map(([value, label]) => ({ value, label }))}
              />
              <PillSelect
                label={t.image}
                value={state.imageStatus}
                onValueChange={(v) => patch({ imageStatus: v as FilterState['imageStatus'] })}
                options={Object.entries(t.imageStatuses).map(([value, label]) => ({ value, label }))}
              />
            </div>
            <p className="mt-2 text-xs text-ink3">{t.historyHint}</p>
          </section>

          <div className="flex justify-end md:col-span-2">
            <button type="button" className="pill-button pill-button-md" onClick={onReset}>{t.resetAll}</button>
          </div>
        </div>
      )}
    </div>
  )
}

const SummaryTicker = memo(function SummaryTicker({
  stats,
  t,
  fmt,
}: {
  stats: ReturnType<typeof getVisibleStats>
  t: (typeof STRINGS)['ja']
  fmt: ReturnType<typeof makeFormatters>
}) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const groupRef = useRef<HTMLDivElement | null>(null)
  const [layout, setLayout] = useState<{ copies: number; shift: number; duration: number }>({
    copies: 3,
    shift: 600,
    duration: 30,
  })

  const range =
    stats.minimum === null || stats.maximum === null
      ? '—'
      : stats.minimum === stats.maximum
        ? fmt.compact(stats.minimum)
        : `${fmt.compact(stats.minimum)} – ${fmt.compact(stats.maximum)}`
  const note =
    stats.count === 0 ? t.noMatchNote : t.pricedNote(stats.pricedCount, stats.missingPriceCount)

  useEffect(() => {
    const measure = () => {
      const viewport = containerRef.current?.clientWidth ?? 0
      const group = groupRef.current?.getBoundingClientRect().width ?? 0
      if (!viewport || !group) return
      const gap = window.innerWidth <= 720 ? 48 : 68
      const unit = Math.ceil(group) + gap
      const copies = Math.max(2, Math.ceil((viewport + unit) / unit) + 1)
      const duration = Math.max(12, unit / (window.innerWidth <= 720 ? 40 : 34))
      setLayout((prev) =>
        prev.copies === copies && prev.shift === unit ? prev : { copies, shift: unit, duration },
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    if (containerRef.current) observer.observe(containerRef.current)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [stats, note])

  const group = (key: number, hidden: boolean) => (
    <div
      key={key}
      ref={key === 0 ? groupRef : undefined}
      aria-hidden={hidden || undefined}
      className="flex shrink-0 items-center gap-10 pr-12 whitespace-nowrap sm:gap-14 sm:pr-[68px]"
    >
      {[
        [t.items, String(stats.count)],
        [t.total, stats.pricedCount > 0 ? fmt.compact(stats.total) : '—'],
        [t.average, stats.average !== null ? fmt.compact(stats.average) : '—'],
        [t.range, range],
      ].map(([label, value]) => (
        <span key={label} className="flex items-baseline gap-2">
          <span className="text-xs font-semibold text-ink3">{label}</span>
          <strong className="text-base font-bold tracking-tight text-ink">{value}</strong>
        </span>
      ))}
      <span className="text-xs font-medium text-ink2">{note}</span>
    </div>
  )

  return (
    <section aria-label={t.total} className="px-1 pt-4">
      <div className="css-card overflow-hidden rounded-full px-5 py-3">
        <div ref={containerRef} className="overflow-hidden">
          <div
            className="ticker-track"
            style={
              {
                '--ticker-shift': `${layout.shift}px`,
                '--ticker-duration': `${layout.duration}s`,
              } as React.CSSProperties
            }
          >
            {Array.from({ length: layout.copies }).map((_, i) => group(i, i > 0))}
          </div>
        </div>
      </div>
    </section>
  )
})
