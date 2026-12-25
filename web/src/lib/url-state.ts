// URL <-> filter-state mapping (same params as the original dashboard).
// Kept as pure functions so tests/price-filters.test.mjs can import them
// directly with Node's type stripping.
import type { FilterState, Priority, SortKey } from './wishlist.ts'
import { DEFAULT_STATE, PRIORITY_ORDER, parseNumber } from './wishlist.ts'

export interface UrlState {
  state: FilterState
  filtersOpen: boolean
  itemKey: string | null
}

export function parseStateFromSearch(search: string): UrlState {
  const params = new URLSearchParams(search)
  const sorts: SortKey[] = ['newest', 'oldest', 'price-asc', 'price-desc', 'price-drop', 'price-rise', 'title-asc', 'title-desc', 'priority', 'wishlist']
  const sort = params.get('sort') as SortKey | null
  const price = params.get('price')
  const image = params.get('image')
  const view = params.get('view')
  const priorities = (params.get('priority') ?? '')
    .split(',')
    .filter((p): p is Priority => (PRIORITY_ORDER as string[]).includes(p))
  return {
    state: {
      list: params.get('list') || DEFAULT_STATE.list,
      query: params.get('q') || '',
      sort: sort && sorts.includes(sort) ? sort : DEFAULT_STATE.sort,
      minPrice: parseNumber(params.get('min')),
      maxPrice: parseNumber(params.get('max')),
      priceStatus: price === 'priced' || price === 'missing' || price === 'lowest' || price === 'highest' ? price : 'all',
      imageStatus: image === 'image' || image === 'missing' ? image : 'all',
      priorities: PRIORITY_ORDER.filter((p) => priorities.includes(p)),
      view: view === 'compact' ? 'compact' : 'comfortable',
    },
    filtersOpen: params.get('filters') === '1',
    itemKey: params.get('item'),
  }
}

export function buildStateSearch(
  state: FilterState,
  filtersOpen: boolean,
  itemKey: string | null,
): string {
  const params = new URLSearchParams()
  if (state.list !== DEFAULT_STATE.list) params.set('list', state.list)
  if (state.query) params.set('q', state.query)
  if (state.sort !== DEFAULT_STATE.sort) params.set('sort', state.sort)
  if (state.minPrice !== null) params.set('min', String(state.minPrice))
  if (state.maxPrice !== null) params.set('max', String(state.maxPrice))
  if (state.priceStatus !== 'all') params.set('price', state.priceStatus)
  if (state.imageStatus !== 'all') params.set('image', state.imageStatus)
  if (state.priorities.length > 0) params.set('priority', state.priorities.join(','))
  if (state.view !== DEFAULT_STATE.view) params.set('view', state.view)
  if (filtersOpen) params.set('filters', '1')
  if (itemKey) params.set('item', itemKey)
  return params.toString()
}
