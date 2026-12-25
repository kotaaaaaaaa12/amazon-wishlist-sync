// Dev/preview-only sample data (dynamically imported under import.meta.env.DEV;
// never bundled into the production build). Field names match GET /api/items exactly, so the
// real API can replace this without touching the UI. No external image URLs
// are ever loaded in mock mode: cards render gradient placeholders instead
// (image_url is only present/absent to exercise the image-status filter).
import type { HistoryEntry, WishlistItem } from './wishlist'
import { getItemKey } from './wishlist'

const DAY = 24 * 60 * 60 * 1000
const daysAgo = (days: number, hours = 0) => new Date(Date.now() - days * DAY - hours * 3600_000).toISOString()

interface Seed {
  asin: string
  title: string
  list: [string, string] // [slug, name]
  priority: string
  createdDaysAgo: number
  checkedHoursAgo: number
  /** Price points oldest -> newest; empty = no saved price. */
  prices: number[]
  historyDaysAgo?: number[] // parallel to prices, oldest -> newest
  image: boolean
}

const SEEDS: Seed[] = [
  { asin: 'B0MOCK0001', title: 'Keychron K8 Pro ワイヤレス メカニカルキーボード 日本語配列', list: ['desk', 'Desk Setup'], priority: 'high', createdDaysAgo: 42, checkedHoursAgo: 3, prices: [16980, 15980, 14980, 13800], historyDaysAgo: [40, 28, 14, 1], image: true },
  { asin: 'B0MOCK0002', title: 'Anker 737 Power Bank (PowerCore 24000) 140W', list: ['gadgets', 'Gadgets'], priority: 'high', createdDaysAgo: 35, checkedHoursAgo: 5, prices: [17990, 16990, 14990], historyDaysAgo: [33, 20, 2], image: true },
  { asin: 'B0MOCK0003', title: 'Sony WH-1000XM5 ワイヤレスノイズキャンセリングヘッドホン', list: ['gadgets', 'Gadgets'], priority: 'medium', createdDaysAgo: 60, checkedHoursAgo: 26, prices: [47300, 44800, 45800, 39800], historyDaysAgo: [58, 41, 19, 3], image: true },
  { asin: 'B0MOCK0004', title: 'BenQ ScreenBar Halo モニターライト', list: ['desk', 'Desk Setup'], priority: 'medium', createdDaysAgo: 21, checkedHoursAgo: 8, prices: [19900, 18900], historyDaysAgo: [20, 4], image: true },
  { asin: 'B0MOCK0005', title: 'Logicool MX Master 3S ワイヤレスマウス 静音', list: ['desk', 'Desk Setup'], priority: 'high', createdDaysAgo: 14, checkedHoursAgo: 2, prices: [14520, 13480, 12480], historyDaysAgo: [13, 7, 0], image: true },
  { asin: 'B0MOCK0006', title: 'Kindle Paperwhite シグニチャーエディション 32GB', list: ['gadgets', 'Gadgets'], priority: 'low', createdDaysAgo: 88, checkedHoursAgo: 50, prices: [23980, 21980, 23980], historyDaysAgo: [80, 45, 6], image: true },
  { asin: 'B0MOCK0007', title: '万年筆 インク 色彩雫 深海 50ml', list: ['daily', 'Daily'], priority: 'none', createdDaysAgo: 9, checkedHoursAgo: 12, prices: [1650], historyDaysAgo: [8], image: true },
  { asin: 'B0MOCK0008', title: 'モレスキン ノート クラシック ラージ ドット方眼', list: ['daily', 'Daily'], priority: 'low', createdDaysAgo: 30, checkedHoursAgo: 30, prices: [3190, 2970], historyDaysAgo: [29, 9], image: false },
  { asin: 'B0MOCK0009', title: 'Raspberry Pi 5 8GB スターターキット', list: ['gadgets', 'Gadgets'], priority: 'medium', createdDaysAgo: 17, checkedHoursAgo: 6, prices: [16800, 17800, 18800], historyDaysAgo: [16, 10, 1], image: true },
  { asin: 'B0MOCK0010', title: 'HHKB Professional HYBRID Type-S 日本語配列 墨', list: ['desk', 'Desk Setup'], priority: 'high', createdDaysAgo: 120, checkedHoursAgo: 70, prices: [36850, 36850, 34850], historyDaysAgo: [110, 60, 12], image: true },
  { asin: 'B0MOCK0011', title: 'Anker USB-C ケーブル 240W 1.8m ナイロン編み 2本セット', list: ['gadgets', 'Gadgets'], priority: 'none', createdDaysAgo: 5, checkedHoursAgo: 1, prices: [1990, 1690], historyDaysAgo: [4, 0], image: true },
  { asin: 'B0MOCK0012', title: 'デザインのデザイン 増補改訂版 (単行本)', list: ['books', 'Books'], priority: 'medium', createdDaysAgo: 52, checkedHoursAgo: 96, prices: [2090], historyDaysAgo: [50], image: true },
  { asin: 'B0MOCK0013', title: 'リーダブルコード ―より良いコードを書くためのシンプルで実践的なテクニック', list: ['books', 'Books'], priority: 'low', createdDaysAgo: 73, checkedHoursAgo: 120, prices: [2640, 2640], historyDaysAgo: [70, 15], image: false },
  { asin: 'B0MOCK0014', title: 'ダーツ バレル TARGET XENO 2BA 19g タングステン90%', list: ['daily', 'Daily'], priority: 'high', createdDaysAgo: 18, checkedHoursAgo: 4, prices: [14800, 13800, 12800], historyDaysAgo: [17, 9, 1], image: true },
  { asin: 'B0MOCK0015', title: 'エルゴトロン LX モニターアーム マットブラック', list: ['desk', 'Desk Setup'], priority: 'medium', createdDaysAgo: 66, checkedHoursAgo: 44, prices: [19800, 17800, 18800, 16800], historyDaysAgo: [64, 48, 25, 5], image: true },
  { asin: 'B0MOCK0016', title: 'Apple AirPods Pro (第2世代) USB-C充電ケース付き', list: ['gadgets', 'Gadgets'], priority: 'none', createdDaysAgo: 95, checkedHoursAgo: 18, prices: [39800, 34800, 36800], historyDaysAgo: [90, 55, 8], image: true },
  { asin: 'B0MOCK0017', title: '保温マグカップ 350ml 真空断熱 蓋付き', list: ['daily', 'Daily'], priority: 'none', createdDaysAgo: 3, checkedHoursAgo: 20, prices: [], image: false },
  { asin: 'B0MOCK0018', title: 'UNIXという考え方 ―その設計思想と哲学', list: ['books', 'Books'], priority: 'none', createdDaysAgo: 140, checkedHoursAgo: 200, prices: [], image: true },
  { asin: 'B0MOCK0019', title: 'UGREEN Nexode 充電器 100W 4ポート GaN', list: ['gadgets', 'Gadgets'], priority: 'medium', createdDaysAgo: 11, checkedHoursAgo: 7, prices: [7999, 6999, 5999], historyDaysAgo: [10, 5, 0], image: true },
  { asin: 'B0MOCK0020', title: 'デスクマット レザー調 900×450mm チャコール', list: ['desk', 'Desk Setup'], priority: 'low', createdDaysAgo: 26, checkedHoursAgo: 60, prices: [2980, 2480, 2680], historyDaysAgo: [25, 13, 2], image: true },
]

function buildItem(seed: Seed): WishlistItem {
  const prices = seed.prices
  const current = prices.length > 0 ? prices[prices.length - 1] : null
  return {
    asin: seed.asin,
    url: `https://www.amazon.co.jp/dp/${seed.asin}`,
    title: seed.title,
    image_url: seed.image ? `mock://image/${seed.asin}` : null,
    price: current,
    currency: 'JPY',
    price_updated_at: current !== null ? daysAgo(0, seed.checkedHoursAgo) : null,
    last_checked_at: daysAgo(0, seed.checkedHoursAgo),
    created_at: daysAgo(seed.createdDaysAgo),
    priority: seed.priority,
    wishlist_name: seed.list[1],
    wishlist_slug: seed.list[0],
    price_history_count: prices.length,
    previous_price: prices.length >= 2 ? prices[prices.length - 2] : null,
    lowest_price: prices.length > 0 ? Math.min(...prices) : null,
    highest_price: prices.length > 0 ? Math.max(...prices) : null,
  }
}

export const MOCK_ITEMS: WishlistItem[] = SEEDS.map(buildItem)

/** History per item key, newest first — same order as GET /api/items/:asin/history. */
export const MOCK_HISTORY: Record<string, HistoryEntry[]> = Object.fromEntries(
  SEEDS.map((seed) => {
    const item = buildItem(seed)
    const entries: HistoryEntry[] = seed.prices
      .map((price, index) => ({
        price,
        currency: 'JPY',
        recorded_at: daysAgo(seed.historyDaysAgo?.[index] ?? seed.createdDaysAgo - index),
      }))
      .reverse()
    return [getItemKey(item), entries]
  }),
)
