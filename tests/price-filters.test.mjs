// Dashboard filter/sort/URL-state regression tests for the React frontend.
// The pure logic lives in web/src/lib (ported from the old public/app.js);
// Node >= 22.6 type stripping imports the TypeScript modules directly, so
// no build step or extra test framework is needed.
import assert from "node:assert/strict";
import test from "node:test";

import { STRINGS } from "../web/src/lib/i18n.ts";
import { buildStateSearch, parseStateFromSearch } from "../web/src/lib/url-state.ts";
import {
  BUDGET_PLANS_STORAGE_KEY,
  DEFAULT_STATE,
  deleteSavedBudgetPlan,
  filterItems,
  getAdvancedFilterCount,
  getSavedBudgetPlans,
  getVisibleStats,
  restoreSavedBudgetPlan,
  saveCurrentBudgetPlan,
  sortItems
} from "../web/src/lib/wishlist.ts";

const LOCALE = "en-US";
const state = (values = {}) => ({ ...DEFAULT_STATE, priorities: [], ...values });
const filter = (items, values) => filterItems(items, state(values), LOCALE);
const ids = (items) => Array.from(items, (entry) => entry.asin);

function item(asin, price, previous, overrides = {}) {
  return {
    asin, price, previous_price: previous,
    price_history_count: 3, lowest_price: 100, highest_price: 300,
    wishlist_slug: "main", wishlist_name: "Main", title: asin,
    priority: "high", image_url: "https://m.media-amazon.com/images/I/test.jpg",
    created_at: "2026-10-01 00:00:00", ...overrides
  };
}

test("recorded-low and recorded-high filters require comparable history", () => {
  const items = [
    item("low", 100, 200), item("high", 300, 200), item("middle", 200, 300),
    item("flat", 100, 100, { highest_price: 100 }),
    item("first", 100, null, { price_history_count: 1, highest_price: 100 }),
    item("cleared", null, 100), item("no-history", 100, null, { price_history_count: 0 })
  ];
  assert.deepEqual(ids(filter(items, { priceStatus: "lowest" })), ["low", "flat"]);
  assert.deepEqual(ids(filter(items, { priceStatus: "highest" })), ["high", "flat"]);
});

test("a zero saved price can match the recorded low", () => {
  const items = [item("free", 0, 100, { lowest_price: 0 })];
  assert.deepEqual(ids(filter(items, { priceStatus: "lowest" })), ["free"]);
});

test("history filters combine with search, wishlist, priority, and price range", () => {
  const items = [
    item("matching", 100, 200),
    item("other-list", 100, 200, { wishlist_slug: "other" }),
    item("other-priority", 100, 200, { priority: "low" }),
    item("too-expensive", 300, 400, { lowest_price: 300 }),
    item("no-image", 100, 200, { image_url: null })
  ];
  assert.deepEqual(
    ids(filter(items, {
      priceStatus: "lowest", list: "main", priorities: ["high"], maxPrice: 150, imageStatus: "image"
    })),
    ["matching"]
  );
  assert.deepEqual(ids(filter(items, { priceStatus: "lowest", query: "matching" })), ["matching"]);
});

test("price-change sorts use absolute amounts and keep unknown changes last", () => {
  const items = [
    item("large-drop", 5000, 10000), item("large-percent-drop", 1, 100),
    item("flat", 100, 100), item("small-rise", 120, 100), item("large-rise", 9000, 100),
    item("first", 100, null, { price_history_count: 1, created_at: "2026-10-22 00:00:00" }),
    item("cleared", null, 100)
  ];
  assert.deepEqual(
    ids(sortItems(items, "price-drop", LOCALE)),
    ["large-drop", "large-percent-drop", "flat", "small-rise", "large-rise", "first", "cleared"]
  );
  assert.deepEqual(
    ids(sortItems(items, "price-rise", LOCALE)),
    ["large-rise", "small-rise", "flat", "large-percent-drop", "large-drop", "first", "cleared"]
  );
  assert.equal(items[0].asin, "large-drop");
});

test("equal price changes sort by most recently added", () => {
  const items = [item("old", 100, 200), item("new", 300, 400, { created_at: "2026-10-22 00:00:00" })];
  for (const sort of ["price-drop", "price-rise"]) {
    assert.deepEqual(ids(sortItems(items, sort, LOCALE)), ["new", "old"]);
  }
});

test("history filter and sort survive URL serialization and count as one filter", () => {
  for (const [price, sort] of [["lowest", "price-drop"], ["highest", "price-rise"]]) {
    const parsed = parseStateFromSearch(`?price=${price}&sort=${sort}&filters=1`);
    assert.equal(parsed.state.priceStatus, price);
    assert.equal(parsed.state.sort, sort);
    assert.equal(parsed.filtersOpen, true);
    assert.equal(getAdvancedFilterCount(parsed.state), 1);
    const params = new URLSearchParams(buildStateSearch(parsed.state, parsed.filtersOpen, null));
    assert.equal(params.get("price"), price);
    assert.equal(params.get("sort"), sort);
    const defaults = new URLSearchParams(buildStateSearch(state(), false, null));
    assert.equal(defaults.has("price"), false);
    assert.equal(defaults.has("sort"), false);
    assert.equal(getAdvancedFilterCount(state()), 0);
  }
});

test("invalid URL choices fall back to existing defaults", () => {
  const parsed = parseStateFromSearch("?price=invalid&sort=invalid");
  assert.equal(parsed.state.priceStatus, "all");
  assert.equal(parsed.state.sort, "newest");
});

test("all new filter and sort choices have matching English and Japanese labels", () => {
  assert.equal(STRINGS.en.priceStatuses.lowest, "At recorded low");
  assert.equal(STRINGS.ja.priceStatuses.lowest, "記録上の最安値");
  assert.equal(STRINGS.en.priceStatuses.highest, "At recorded high");
  assert.equal(STRINGS.ja.priceStatuses.highest, "記録上の最高値");
  assert.equal(STRINGS.en.sorts["price-drop"], "Biggest price drop");
  assert.equal(STRINGS.ja.sorts["price-drop"], "値下がり幅が大きい順");
  assert.equal(STRINGS.en.sorts["price-rise"], "Biggest price increase");
  assert.equal(STRINGS.ja.sorts["price-rise"], "値上がり幅が大きい順");
  assert.ok(STRINGS.en.historyHint);
  assert.ok(STRINGS.ja.historyHint);
});

test("visible stats summarise priced and unpriced items", () => {
  const stats = getVisibleStats([item("a", 100, null), item("b", 300, null), item("c", null, null)]);
  assert.deepEqual(
    [stats.count, stats.pricedCount, stats.missingPriceCount, stats.total, stats.average, stats.minimum, stats.maximum],
    [3, 2, 1, 400, 200, 100, 300]
  );
});

test("saved budget plans round-trip through localStorage", () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key)
  };
  try {
    const items = [item("a", 100, null), item("b", 200, null)];
    const saved = saveCurrentBudgetPlan({
      name: "  Test plan  ",
      fallbackName: "Saved plan",
      selected: items,
      stages: new Map([["main:b", "later"]]),
      budgetAmount: 1000
    });
    assert.ok(saved.plan);
    assert.ok(store.has(BUDGET_PLANS_STORAGE_KEY));
    const plans = getSavedBudgetPlans();
    assert.equal(plans.length, 1);
    assert.equal(plans[0].name, "Test plan");

    const restored = restoreSavedBudgetPlan(saved.plan.id, items);
    assert.equal(restored.restored, 2);
    assert.equal(restored.missing, 0);
    assert.equal(restored.budgetAmount, 1000);
    assert.equal(restored.stages.get("main:a"), "now");
    assert.equal(restored.stages.get("main:b"), "later");

    assert.equal(deleteSavedBudgetPlan(saved.plan.id), true);
    assert.equal(getSavedBudgetPlans().length, 0);
    assert.deepEqual(restoreSavedBudgetPlan(saved.plan.id, items), { error: "notFound" });
  } finally {
    delete globalThis.localStorage;
  }
});
