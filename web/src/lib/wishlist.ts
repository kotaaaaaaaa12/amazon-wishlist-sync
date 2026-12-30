// Data model + behaviour ported from amazon-wishlist-sync public/app.js.
// Field names match GET /api/items exactly (see src/worker.js listItems).

export type Priority = 'high' | 'medium' | 'low' | 'none'

export interface WishlistItem {
  asin: string
  url: string
  title: string | null
  image_url: string | null
  price: number | null
  currency: string | null
  price_updated_at: string | null
  last_checked_at: string | null
  created_at: string
  priority: string | null
  wishlist_name: string | null
  wishlist_slug: string | null
  price_history_count: number
  previous_price: number | null
  lowest_price: number | null
  highest_price: number | null
}

export interface HistoryEntry {
  id?: number
  price: number
  currency: string | null
  recorded_at: string
}

export type SortKey =
  | 'newest' | 'oldest' | 'price-asc' | 'price-desc' | 'price-drop'
  | 'price-rise' | 'title-asc' | 'title-desc' | 'priority' | 'wishlist'

export interface FilterState {
  list: string
  query: string
  sort: SortKey
  minPrice: number | null
  maxPrice: number | null
  priceStatus: 'all' | 'priced' | 'missing' | 'lowest' | 'highest'
  imageStatus: 'all' | 'image' | 'missing'
  priorities: Priority[]
  view: 'comfortable' | 'compact'
}

export const DEFAULT_STATE: FilterState = {
  list: 'all',
  query: '',
  sort: 'newest',
  minPrice: null,
  maxPrice: null,
  priceStatus: 'all',
  imageStatus: 'all',
  priorities: [],
  view: 'comfortable',
}

export const PRIORITY_ORDER: Priority[] = ['high', 'medium', 'low', 'none']

export function parseNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  if (!Number.isFinite(number) || number < 0) return null
  return Math.round(number)
}

export const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value))

export function hasPrice(item: WishlistItem): boolean {
  return item.price !== null && item.price !== undefined && Number.isFinite(Number(item.price))
}

export function getPrice(item: WishlistItem): number | null {
  return hasPrice(item) ? Number(item.price) : null
}

function getOptionalPrice(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

export function parseDateTime(value: string | null | undefined): number {
  if (!value) return 0
  let normalized = String(value).trim()
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(normalized)) {
    normalized = normalized.replace(' ', 'T')
  }
  if (!/[zZ]|[+-]\d{2}:\d{2}$/.test(normalized)) normalized = `${normalized}Z`
  const timestamp = new Date(normalized).getTime()
  return Number.isFinite(timestamp) ? timestamp : 0
}

export function getInitials(title: string | null): string {
  if (!title) return 'A'
  const words = String(title).trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return 'A'
  return words.slice(0, 2).map((word) => word[0]).join('').toUpperCase()
}

export const getItemKey = (item: WishlistItem) => `${item.wishlist_slug ?? ''}:${item.asin ?? ''}`

/** Same hash-based per-wishlist accent as the current dashboard. */
export function getWishlistTheme(slug: string | null): { accent: string; soft: string; hue: number } {
  const value = String(slug ?? 'wishlist')
  let hash = 0
  for (let i = 0; i < value.length; i += 1) {
    hash = ((hash << 5) - hash + value.charCodeAt(i)) | 0
  }
  const hue = ((Math.abs(hash) * 47) % 300) + 18
  return { accent: `hsl(${hue} 62% 52%)`, soft: `hsl(${hue} 70% 52% / 0.12)`, hue }
}

export function normalizePriority(value: string | null | undefined): Priority {
  const priority = String(value ?? 'none').toLowerCase()
  return priority === 'high' || priority === 'medium' || priority === 'low' ? priority : 'none'
}

export function getPriorityRank(value: string | null | undefined): number {
  switch (normalizePriority(value)) {
    case 'high': return 3
    case 'medium': return 2
    case 'low': return 1
    default: return 0
  }
}

export interface PriceHistoryInfo {
  current: number | null
  previous: number | null
  lowest: number | null
  highest: number | null
  historyCount: number
  change: number | null
  isLowest: boolean
  isHighest: boolean
}

export function getPriceHistoryInfo(item: WishlistItem): PriceHistoryInfo {
  const current = getPrice(item)
  const previous = getOptionalPrice(item.previous_price)
  const lowest = getOptionalPrice(item.lowest_price)
  const highest = getOptionalPrice(item.highest_price)
  const historyCount = Number(item.price_history_count ?? 0)
  const hasHistory = historyCount >= 2 && current !== null && previous !== null
  return {
    current,
    previous,
    lowest,
    highest,
    historyCount,
    change: hasHistory ? current - previous : null,
    isLowest: historyCount >= 2 && current !== null && lowest !== null && current === lowest,
    isHighest: historyCount >= 2 && current !== null && highest !== null && current === highest,
  }
}

export function getWishlistMap(items: WishlistItem[]): Map<string, string> {
  const lists = new Map<string, string>()
  for (const item of items) {
    if (!item.wishlist_slug || !item.wishlist_name) continue
    lists.set(item.wishlist_slug, item.wishlist_name)
  }
  return lists
}

const normalizeSearchText = (value: unknown, locale: string) =>
  String(value ?? '').toLocaleLowerCase(locale).trim()

export function filterItems(items: WishlistItem[], state: FilterState, locale: string): WishlistItem[] {
  const query = normalizeSearchText(state.query, locale)
  return items.filter((item) => {
    if (state.list !== 'all' && item.wishlist_slug !== state.list) return false
    if (query) {
      const searchable = [item.title, item.asin, item.wishlist_name, item.wishlist_slug]
        .map((v) => normalizeSearchText(v, locale))
        .join(' ')
      if (!searchable.includes(query)) return false
    }
    if (state.minPrice !== null || state.maxPrice !== null) {
      const price = getPrice(item)
      if (price === null) return false
      if (state.minPrice !== null && price < state.minPrice) return false
      if (state.maxPrice !== null && price > state.maxPrice) return false
    }
    if (state.priceStatus === 'priced' && !hasPrice(item)) return false
    if (state.priceStatus === 'missing' && hasPrice(item)) return false
    if (state.priceStatus === 'lowest' && !getPriceHistoryInfo(item).isLowest) return false
    if (state.priceStatus === 'highest' && !getPriceHistoryInfo(item).isHighest) return false
    if (state.imageStatus === 'image' && !item.image_url) return false
    if (state.imageStatus === 'missing' && item.image_url) return false
    if (state.priorities.length > 0 && !state.priorities.includes(normalizePriority(item.priority))) return false
    return true
  })
}

// Sort keys are precomputed once per item (decorate-sort-undecorate):
// comparators previously re-parsed dates / rebuilt price-history info on
// every comparison (~1,000x for 147 items). Comparator logic and tie
// behaviour are unchanged; Array.sort is stable, so equal keys keep the
// original order exactly as before.
interface SortKeys {
  item: WishlistItem
  created: number
  price: number | null
  change: number | null
  rank: number
  title: string
  list: string
}

function comparePrices(first: SortKeys, second: SortKeys, direction: number): number {
  if (first.price === null && second.price === null) {
    return second.created - first.created
  }
  if (first.price === null) return 1
  if (second.price === null) return -1
  return (first.price - second.price) * direction
}

function comparePriceChanges(first: SortKeys, second: SortKeys, direction: number): number {
  if (first.change === null && second.change !== null) return 1
  if (second.change === null && first.change !== null) return -1
  if (first.change !== null && second.change !== null) {
    const difference = (first.change - second.change) * direction
    if (difference !== 0) return difference
  }
  return second.created - first.created
}

export function sortItems(items: WishlistItem[], sort: SortKey, locale: string): WishlistItem[] {
  const collator = new Intl.Collator(locale, { sensitivity: 'base' })
  const decorated: SortKeys[] = items.map((item) => ({
    item,
    created: parseDateTime(item.created_at),
    price: getPrice(item),
    change: getPriceHistoryInfo(item).change,
    rank: getPriorityRank(item.priority),
    title: String(item.title ?? item.asin ?? ''),
    list: String(item.wishlist_name ?? ''),
  }))
  switch (sort) {
    case 'oldest':
      decorated.sort((a, b) => a.created - b.created)
      break
    case 'price-asc':
      decorated.sort((a, b) => comparePrices(a, b, 1))
      break
    case 'price-desc':
      decorated.sort((a, b) => comparePrices(a, b, -1))
      break
    case 'price-drop':
      decorated.sort((a, b) => comparePriceChanges(a, b, 1))
      break
    case 'price-rise':
      decorated.sort((a, b) => comparePriceChanges(a, b, -1))
      break
    case 'title-asc':
      decorated.sort((a, b) => collator.compare(a.title, b.title))
      break
    case 'title-desc':
      decorated.sort((a, b) => collator.compare(b.title, a.title))
      break
    case 'priority':
      decorated.sort((a, b) => {
        const rank = b.rank - a.rank
        return rank !== 0 ? rank : b.created - a.created
      })
      break
    case 'wishlist':
      decorated.sort((a, b) => {
        const list = collator.compare(a.list, b.list)
        if (list !== 0) return list
        return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' })
      })
      break
    default:
      decorated.sort((a, b) => b.created - a.created)
  }
  return decorated.map((entry) => entry.item)
}

export function getVisibleStats(items: WishlistItem[]) {
  const prices = items.map(getPrice).filter((p): p is number => p !== null)
  const total = prices.reduce((sum, p) => sum + p, 0)
  return {
    count: items.length,
    pricedCount: prices.length,
    missingPriceCount: items.length - prices.length,
    total,
    average: prices.length > 0 ? total / prices.length : null,
    minimum: prices.length > 0 ? Math.min(...prices) : null,
    maximum: prices.length > 0 ? Math.max(...prices) : null,
  }
}

export function getAdvancedFilterCount(state: FilterState): number {
  let count = 0
  if (state.minPrice !== null || state.maxPrice !== null) count += 1
  if (state.priceStatus !== 'all') count += 1
  if (state.imageStatus !== 'all') count += 1
  if (state.priorities.length > 0) count += 1
  return count
}

export function shuffle<T>(items: T[]): T[] {
  const array = [...items]
  for (let i = array.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[array[i], array[j]] = [array[j], array[i]]
  }
  return array
}

export const sumItemPrices = (items: WishlistItem[]) =>
  items.reduce((sum, item) => sum + (getPrice(item) ?? 0), 0)

export type BudgetAutoResult =
  | { error: 'tooFew' | 'tooLow'; candidateCount: number; minimumRequired?: number }
  | { items: WishlistItem[]; total: number; remaining: number; candidateCount: number }

/** Same randomised search as the current dashboard's Budget Auto Pick. */
export function findBudgetAutoSet(candidates: WishlistItem[], budget: number, count: number): BudgetAutoResult {
  if (candidates.length < count) {
    return { error: 'tooFew', candidateCount: candidates.length }
  }
  const cheapest = [...candidates]
    .sort((a, b) => (getPrice(a) ?? 0) - (getPrice(b) ?? 0))
    .slice(0, count)
  const minimumRequired = sumItemPrices(cheapest)
  if (minimumRequired > budget) {
    return { error: 'tooLow', candidateCount: candidates.length, minimumRequired }
  }
  let best = cheapest
  let bestTotal = minimumRequired
  const attempts = Math.min(1600, Math.max(450, candidates.length * 12))
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const pool = shuffle(candidates)
    const selected: WishlistItem[] = []
    let remaining = budget
    for (const item of pool) {
      if (selected.length >= count) break
      const price = getPrice(item)
      if (price !== null && price <= remaining) {
        selected.push(item)
        remaining -= price
      }
    }
    if (selected.length !== count) continue
    const total = budget - remaining
    if (total > bestTotal) {
      best = selected
      bestTotal = total
      if (bestTotal === budget) break
    }
  }
  return { items: best, total: bestTotal, remaining: budget - bestTotal, candidateCount: candidates.length }
}

// ---------------------------------------------------------------------------
// Budget planner smart actions + saved plans.
// Transcribed from public/app.js: compareBudgetCandidates,
// getBudgetFillSuggestions, getBudgetUnderRecommendation,
// buildOptimizedBudgetPlan, applyBudgetKeys, autoFillBudgetRemaining,
// getSavedBudgetPlans / writeSavedBudgetPlans / saveCurrentBudgetPlan /
// restoreSavedBudgetPlan / deleteSavedBudgetPlan / getSavedBudgetPlanSnapshot.
// ---------------------------------------------------------------------------

export type BudgetStage = 'now' | 'later'

export function getBudgetStage(stages: Map<string, BudgetStage>, key: string): BudgetStage {
  return stages.get(key) === 'later' ? 'later' : 'now'
}

export function getBudgetPriorityCounts(items: WishlistItem[]) {
  const counts = { high: 0, medium: 0, low: 0, none: 0 }
  for (const item of items) counts[normalizePriority(item.priority)] += 1
  return counts
}

export function getBudgetWishlistBreakdown(items: WishlistItem[], fallbackName: string) {
  const map = new Map<string, { name: string; count: number; total: number }>()
  for (const item of items) {
    const name = item.wishlist_name || fallbackName
    const current = map.get(name) ?? { name, count: 0, total: 0 }
    current.count += 1
    current.total += getPrice(item) ?? 0
    map.set(name, current)
  }
  return Array.from(map.values()).sort((first, second) => second.total - first.total)
}

/** Priority, then recorded-low, then dropping, then higher price, then title. */
export function compareBudgetCandidates(
  first: WishlistItem,
  second: WishlistItem,
  locale: string,
): number {
  const priorityDifference = getPriorityRank(second.priority) - getPriorityRank(first.priority)
  if (priorityDifference !== 0) return priorityDifference

  const firstInfo = getPriceHistoryInfo(first)
  const secondInfo = getPriceHistoryInfo(second)
  if (firstInfo.isLowest !== secondInfo.isLowest) return secondInfo.isLowest ? 1 : -1

  const firstDropping = firstInfo.change !== null && firstInfo.change < 0
  const secondDropping = secondInfo.change !== null && secondInfo.change < 0
  if (firstDropping !== secondDropping) return secondDropping ? 1 : -1

  const priceDifference = (getPrice(second) ?? 0) - (getPrice(first) ?? 0)
  if (priceDifference !== 0) return priceDifference

  const collator = new Intl.Collator(locale, { sensitivity: 'base' })
  return collator.compare(first.title ?? first.asin ?? '', second.title ?? second.asin ?? '')
}

export function getBudgetFillSuggestions(
  allItems: WishlistItem[],
  selectedKeys: Set<string>,
  selected: WishlistItem[],
  budgetAmount: number | null,
  locale: string,
  limit = 8,
): WishlistItem[] {
  if (budgetAmount === null) return []
  const remaining = budgetAmount - sumItemPrices(selected)
  if (remaining <= 0) return []
  return allItems
    .filter((item) => {
      const price = getPrice(item)
      return !selectedKeys.has(getItemKey(item)) && price !== null && price > 0 && price <= remaining
    })
    .sort((a, b) => compareBudgetCandidates(a, b, locale))
    .slice(0, limit)
}

export interface BudgetUnderRecommendation {
  items: WishlistItem[]
  overage: number
  saved: number
  finalTotal: number
  remaining: number
}

export function getBudgetUnderRecommendation(
  selected: WishlistItem[],
  budgetAmount: number | null,
): BudgetUnderRecommendation | null {
  if (budgetAmount === null) return null
  const total = sumItemPrices(selected)
  const overage = total - budgetAmount
  if (overage <= 0) return null

  const ordered = [...selected].sort((first, second) => {
    const priorityDifference = getPriorityRank(first.priority) - getPriorityRank(second.priority)
    if (priorityDifference !== 0) return priorityDifference
    const firstInfo = getPriceHistoryInfo(first)
    const secondInfo = getPriceHistoryInfo(second)
    if (firstInfo.isLowest !== secondInfo.isLowest) return firstInfo.isLowest ? 1 : -1
    return (getPrice(second) ?? 0) - (getPrice(first) ?? 0)
  })

  const removed: WishlistItem[] = []
  let saved = 0
  for (const item of ordered) {
    removed.push(item)
    saved += getPrice(item) ?? 0
    if (saved >= overage) break
  }
  return { items: removed, overage, saved, finalTotal: total - saved, remaining: budgetAmount - (total - saved) }
}

export type OptimizedBudgetPlan =
  | { error: 'noBudget' | 'noSelection' }
  | {
      items: WishlistItem[]
      finalKeys: string[]
      kept: WishlistItem[]
      removed: WishlistItem[]
      added: WishlistItem[]
      total: number
      remaining: number
      originalTotal: number
    }

export function buildOptimizedBudgetPlan(
  allItems: WishlistItem[],
  selected: WishlistItem[],
  budgetAmount: number | null,
  locale: string,
): OptimizedBudgetPlan {
  if (budgetAmount === null || budgetAmount <= 0) return { error: 'noBudget' }
  const original = selected
  if (original.length === 0) return { error: 'noSelection' }

  const originalKeys = new Set(original.map(getItemKey))
  const targetCount = original.length
  const working = [...original]
  const removed: WishlistItem[] = []
  let total = sumItemPrices(working)

  if (total > budgetAmount) {
    const recommendation = getBudgetUnderRecommendation(original, budgetAmount)
    if (recommendation) {
      const removeKeys = new Set(recommendation.items.map(getItemKey))
      for (let index = working.length - 1; index >= 0; index -= 1) {
        if (!removeKeys.has(getItemKey(working[index]))) continue
        removed.push(working[index])
        total -= getPrice(working[index]) ?? 0
        working.splice(index, 1)
      }
    }
  }

  const workingKeys = new Set(working.map(getItemKey))
  const removedKeys = new Set(removed.map(getItemKey))
  const candidates = allItems
    .filter((item) => {
      const key = getItemKey(item)
      const price = getPrice(item)
      return price !== null && price > 0 && !workingKeys.has(key) && !removedKeys.has(key)
    })
    .sort((a, b) => compareBudgetCandidates(a, b, locale))

  const added: WishlistItem[] = []
  for (const candidate of candidates) {
    if (working.length >= targetCount) break
    const price = getPrice(candidate) ?? 0
    if (total + price > budgetAmount) continue
    working.push(candidate)
    workingKeys.add(getItemKey(candidate))
    added.push(candidate)
    total += price
  }

  // When the count is already satisfied, try higher-priority one-for-one
  // upgrades without changing the number of planned purchases or the budget.
  const upgradeCandidates = allItems
    .filter((item) => {
      const key = getItemKey(item)
      const price = getPrice(item)
      return price !== null && price > 0 && !workingKeys.has(key) && !removedKeys.has(key)
    })
    .sort((a, b) => compareBudgetCandidates(a, b, locale))

  const replaceable = [...working].sort((first, second) => {
    const priorityDifference = getPriorityRank(first.priority) - getPriorityRank(second.priority)
    if (priorityDifference !== 0) return priorityDifference
    return (getPrice(second) ?? 0) - (getPrice(first) ?? 0)
  })

  for (const current of replaceable) {
    const currentRank = getPriorityRank(current.priority)
    const currentPrice = getPrice(current) ?? 0
    const better = upgradeCandidates.find((candidate) => {
      if (workingKeys.has(getItemKey(candidate))) return false
      if (getPriorityRank(candidate.priority) <= currentRank) return false
      const candidatePrice = getPrice(candidate) ?? 0
      return total - currentPrice + candidatePrice <= budgetAmount
    })
    if (!better) continue
    const currentIndex = working.findIndex((item) => getItemKey(item) === getItemKey(current))
    if (currentIndex === -1) continue
    working[currentIndex] = better
    workingKeys.delete(getItemKey(current))
    workingKeys.add(getItemKey(better))
    removed.push(current)
    added.push(better)
    total = total - currentPrice + (getPrice(better) ?? 0)
  }

  return {
    items: working,
    finalKeys: working.map(getItemKey),
    kept: working.filter((item) => originalKeys.has(getItemKey(item))),
    removed,
    added,
    total,
    remaining: budgetAmount - total,
    originalTotal: sumItemPrices(original),
  }
}

/** Keys autoFillBudgetRemaining would add (max 8, best candidates first). */
export function getAutoFillKeys(
  allItems: WishlistItem[],
  selectedKeys: Set<string>,
  selected: WishlistItem[],
  budgetAmount: number | null,
  locale: string,
): string[] {
  if (budgetAmount === null) return []
  let remaining = budgetAmount - sumItemPrices(selected)
  if (remaining <= 0) return []
  const candidates = allItems
    .filter((item) => {
      const price = getPrice(item)
      return price !== null && price > 0 && !selectedKeys.has(getItemKey(item))
    })
    .sort((a, b) => compareBudgetCandidates(a, b, locale))
  const keys: string[] = []
  for (const item of candidates) {
    if (keys.length >= 8) break
    const price = getPrice(item) ?? 0
    if (price > remaining) continue
    keys.push(getItemKey(item))
    remaining -= price
  }
  return keys
}

// Saved plans: same localStorage key and JSON shape as the original, so plans
// saved by the current dashboard load here unchanged (and vice versa):
// [{ id, name, budget, createdAt, items: [{ key, stage }] }], newest first,
// capped at 12 on write. Unknown extra fields are preserved on rewrite.
export const BUDGET_PLANS_STORAGE_KEY = 'wishlist-budget-plans-v1'
export const MAX_SAVED_BUDGET_PLANS = 12

export interface SavedBudgetPlan {
  id: unknown
  name?: unknown
  budget?: unknown
  createdAt?: unknown
  items?: unknown
  [key: string]: unknown
}

export function getSavedBudgetPlans(): SavedBudgetPlan[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(BUDGET_PLANS_STORAGE_KEY) || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function writeSavedBudgetPlans(plans: SavedBudgetPlan[]): boolean {
  try {
    localStorage.setItem(
      BUDGET_PLANS_STORAGE_KEY,
      JSON.stringify(plans.slice(0, MAX_SAVED_BUDGET_PLANS)),
    )
    return true
  } catch {
    return false
  }
}

export function saveCurrentBudgetPlan(args: {
  name: string
  fallbackName: string
  selected: WishlistItem[]
  stages: Map<string, BudgetStage>
  budgetAmount: number | null
}): { plan: SavedBudgetPlan } | { error: 'empty' | 'write' } {
  if (args.selected.length === 0) return { error: 'empty' }
  const cleanName = String(args.name ?? '').trim() || args.fallbackName
  const plan: SavedBudgetPlan = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: cleanName.slice(0, 80),
    budget: args.budgetAmount,
    createdAt: new Date().toISOString(),
    items: args.selected.map((item) => {
      const key = getItemKey(item)
      return { key, stage: getBudgetStage(args.stages, key) }
    }),
  }
  const plans = getSavedBudgetPlans()
  plans.unshift(plan)
  if (!writeSavedBudgetPlans(plans)) return { error: 'write' }
  return { plan }
}

export function deleteSavedBudgetPlan(planId: unknown): boolean {
  const plans = getSavedBudgetPlans()
  const next = plans.filter((plan) => plan.id !== planId)
  if (next.length === plans.length) return false
  return writeSavedBudgetPlans(next)
}

function planEntries(plan: SavedBudgetPlan): Array<{ key?: unknown; stage?: unknown }> {
  return Array.isArray(plan?.items) ? (plan.items as Array<{ key?: unknown; stage?: unknown }>) : []
}

export function getItemByKey(allItems: WishlistItem[], key: unknown): WishlistItem | null {
  return allItems.find((item) => getItemKey(item) === key) ?? null
}

export function getSavedBudgetPlanSnapshot(plan: SavedBudgetPlan, allItems: WishlistItem[]) {
  const available: Array<{ item: WishlistItem; stage: BudgetStage }> = []
  let missing = 0
  for (const entry of planEntries(plan)) {
    const item = getItemByKey(allItems, entry.key)
    if (!item || !hasPrice(item)) {
      missing += 1
      continue
    }
    available.push({ item, stage: entry.stage === 'later' ? 'later' : 'now' })
  }
  const now = available.filter((entry) => entry.stage === 'now')
  const later = available.filter((entry) => entry.stage === 'later')
  return {
    available,
    missing,
    total: sumItemPrices(available.map((entry) => entry.item)),
    nowTotal: sumItemPrices(now.map((entry) => entry.item)),
    laterTotal: sumItemPrices(later.map((entry) => entry.item)),
    nowCount: now.length,
    laterCount: later.length,
  }
}

export function restoreSavedBudgetPlan(
  planId: unknown,
  allItems: WishlistItem[],
):
  | { error: 'notFound' }
  | {
      selectedKeys: Set<string>
      stages: Map<string, BudgetStage>
      budgetAmount: number | null
      restored: number
      missing: number
      name: unknown
    } {
  const plan = getSavedBudgetPlans().find((candidate) => candidate.id === planId)
  if (!plan) return { error: 'notFound' }
  const selectedKeys = new Set<string>()
  const stages = new Map<string, BudgetStage>()
  let restored = 0
  let missing = 0
  for (const entry of planEntries(plan)) {
    const item = getItemByKey(allItems, entry.key)
    if (!item || !hasPrice(item)) {
      missing += 1
      continue
    }
    selectedKeys.add(entry.key as string)
    stages.set(entry.key as string, entry.stage === 'later' ? 'later' : 'now')
    restored += 1
  }
  return {
    selectedKeys,
    stages,
    budgetAmount: parseNumber(plan.budget),
    restored,
    missing,
    name: plan.name,
  }
}
