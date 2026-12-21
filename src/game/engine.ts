import {
  ADAPT,
  EXPANSIONS,
  FORMAT_RENT,
  FORMAT_TRAFFIC,
  INITIAL_AUTOMATION,
  INITIAL_CASH,
  INITIAL_INVENTORY,
  INITIAL_WEIGHTS,
  MAX_MARKETING_BUDGET,
  MAX_PRICE,
  MAX_STORES,
  PRODUCTS,
  PRODUCT_BY_ID,
  STAGES,
  WEATHER_LABELS,
  isWeekend,
  stageIndex,
  weatherFactor,
  weekdayOf,
  type Product,
  type StageDef,
} from './catalog';
import { money, num, signedMoney, signedNum } from './format';
import { gaussian, randomWeather } from './rng';
import type {
  ActionResult,
  AdaptParam,
  AdaptationNote,
  AutomationEvent,
  DayStoreResult,
  DaySummary,
  GameState,
  OpType,
  Operation,
  OperationItem,
  PriceChange,
  PriceDirection,
  PriceHistoryFilter,
  ProductWeights,
  Stage,
  Store,
  StoreFormat,
  Weather,
} from './types';

// ───────────────────────────── Базовые помощники ─────────────────────────────

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function fail(error: string): ActionResult {
  return { ok: false, error };
}

function ok(state: GameState): ActionResult {
  return { ok: true, state };
}

export function getProduct(productId: string): Product | undefined {
  return PRODUCT_BY_ID[productId];
}

export function isProductAvailable(stage: Stage, productId: string): boolean {
  const product = PRODUCT_BY_ID[productId];
  return !!product && stageIndex(stage) >= product.minStage;
}

export function getAvailableProducts(stage: Stage): Product[] {
  return PRODUCTS.filter((p) => stageIndex(stage) >= p.minStage);
}

export function getStore(state: GameState, storeId: string): Store | undefined {
  return state.stores.find((s) => s.id === storeId);
}

export function getActiveStore(state: GameState): Store {
  return state.stores.find((s) => s.id === state.activeStoreId) ?? state.stores[0];
}

export function storeInventoryValue(store: Store): number {
  return PRODUCTS.reduce((sum, p) => sum + (store.inventory[p.id] ?? 0) * p.cost, 0);
}

export function inventoryValue(state: GameState): number {
  return state.stores.reduce((sum, store) => sum + storeInventoryValue(store), 0);
}

export function initialInventoryValue(): number {
  return PRODUCTS.reduce((sum, p) => sum + (INITIAL_INVENTORY[p.id] ?? 0) * p.cost, 0);
}

/** Накопленная выручка от продаж за всё время (для условий развития). */
export function totalRevenue(state: GameState): number {
  let sum = 0;
  for (const op of state.operations) if (op.type === 'sale') sum += op.amount;
  return sum;
}

export function totalWithdrawn(state: GameState): number {
  let sum = 0;
  for (const op of state.operations) if (op.type === 'withdrawal') sum += -op.amount;
  return sum;
}

export function totalPurchases(state: GameState): number {
  let sum = 0;
  for (const op of state.operations) if (op.type === 'purchase') sum += -op.amount;
  return sum;
}

export function getMaxAffordable(cash: number, unitCost: number): number {
  if (unitCost <= 0) return 0;
  return Math.max(0, Math.floor(cash / unitCost));
}

// ───────────────────────────── Начальное состояние ────────────────────────────

export function createInitialState(seed = 20261221): GameState {
  const rng = { rngState: seed >>> 0 };
  const weather = randomWeather(rng);
  const inventory: Record<string, number> = {};
  const prices: Record<string, number> = {};
  const weights: Record<string, ProductWeights> = {};
  for (const p of PRODUCTS) {
    inventory[p.id] = INITIAL_INVENTORY[p.id] ?? 0;
    prices[p.id] = p.basePrice;
    weights[p.id] = { ...INITIAL_WEIGHTS };
  }
  return {
    version: 1,
    rngState: rng.rngState,
    day: 1,
    todayWeather: weather,
    stage: 'stall',
    cash: INITIAL_CASH,
    stores: [
      {
        id: 'store-1',
        name: 'Ларёк №1',
        format: 'stall',
        openedDay: 1,
        inventory,
        prices,
      },
    ],
    activeStoreId: 'store-1',
    marketingBudget: 0,
    automation: { ...INITIAL_AUTOMATION },
    adaptation: {
      weights,
      history: [],
      demandHistory: [],
      resetCount: 0,
      lastResetDay: null,
    },
    operations: [],
    priceHistory: [],
    automationLog: [],
    days: [],
    nextId: 1,
    goalCelebrated: false,
  };
}

// ───────────────────────────── Запись операций ───────────────────────────────

type NewOperation = Omit<Operation, 'id' | 'day' | 'cashBefore' | 'cashAfter'>;

function recordOp(draft: GameState, params: NewOperation): Operation {
  const cashBefore = draft.cash;
  const cashAfter = cashBefore + params.amount;
  draft.cash = cashAfter;
  const op: Operation = {
    ...params,
    id: `op-${draft.nextId++}`,
    day: draft.day,
    cashBefore,
    cashAfter,
  };
  draft.operations.push(op);
  return op;
}

// ───────────────────────────── Действия игрока ────────────────────────────────

export function selectStore(state: GameState, storeId: string): GameState {
  if (!state.stores.some((s) => s.id === storeId)) return state;
  if (state.activeStoreId === storeId) return state;
  return { ...state, activeStoreId: storeId };
}

export function updatePrice(state: GameState, storeId: string, productId: string, price: number): ActionResult {
  const draft = structuredClone(state);
  const store = getStore(draft, storeId);
  const product = getProduct(productId);
  if (!store) return fail('Магазин не найден.');
  if (!product) return fail('Товар не найден.');
  if (!isProductAvailable(draft.stage, productId)) {
    return fail(`Товар «${product.name}» ещё не продаётся на этапе «${STAGES[draft.stage].name}».`);
  }
  if (!Number.isFinite(price) || !Number.isInteger(price)) return fail('Цена должна быть целым числом рублей.');
  if (price < 1) return fail('Цена должна быть не меньше 1 ₽.');
  if (price > MAX_PRICE) return fail(`Слишком высокая цена: максимум ${money(MAX_PRICE)}.`);
  const oldPrice = store.prices[productId] ?? product.basePrice;
  if (oldPrice === price) return ok(draft);
  store.prices[productId] = price;
  draft.priceHistory.push({
    id: `price-${draft.nextId++}`,
    day: draft.day,
    storeId: store.id,
    storeName: store.name,
    productId,
    productName: product.name,
    oldPrice,
    newPrice: price,
  });
  return ok(draft);
}

/**
 * Ручная закупка партии. Поставка сразу увеличивает остаток и уменьшает деньги.
 * Если денег не хватает – операция не проводится, возвращается объяснение.
 */
export function manualPurchase(state: GameState, storeId: string, productId: string, qty: number): ActionResult {
  const draft = structuredClone(state);
  const store = getStore(draft, storeId);
  const product = getProduct(productId);
  if (!store) return fail('Магазин не найден.');
  if (!product) return fail('Товар не найден.');
  if (!isProductAvailable(draft.stage, productId)) {
    return fail(`Товар «${product.name}» станет доступен на следующем этапе развития.`);
  }
  if (!Number.isInteger(qty) || qty <= 0) return fail('Количество должно быть целым положительным числом.');
  const total = qty * product.cost;
  if (draft.cash < total) {
    const maxQty = getMaxAffordable(draft.cash, product.cost);
    return fail(
      `Не хватает ${money(total - draft.cash)}: партия ${qty} шт стоит ${money(total)}, а свободных денег ${money(draft.cash)}. ` +
        (maxQty > 0 ? `Можно купить не более ${maxQty} шт.` : 'Денег не хватает даже на 1 шт.'),
    );
  }
  const stockBefore = store.inventory[productId] ?? 0;
  const stockAfter = stockBefore + qty;
  store.inventory[productId] = stockAfter;
  recordOp(draft, {
    type: 'purchase',
    source: 'manual',
    storeId: store.id,
    storeName: store.name,
    items: [
      {
        productId,
        qty,
        unitPrice: product.cost,
        unitCost: product.cost,
        amount: total,
        stockBefore,
        stockAfter,
      },
    ],
    amount: -total,
    note: `Ручная закупка: ${product.name}, ${qty} шт по ${money(product.cost)}`,
  });
  return ok(draft);
}

/** Игрок забирает часть денег магазина себе. Это не расход, а распределение прибыли. */
export function withdraw(state: GameState, amount: number): ActionResult {
  const draft = structuredClone(state);
  if (!Number.isInteger(amount) || amount <= 0) return fail('Сумма должна быть целым положительным числом рублей.');
  if (amount > draft.cash) {
    return fail(`Нельзя забрать ${money(amount)}: в кассе магазина только ${money(draft.cash)}.`);
  }
  recordOp(draft, {
    type: 'withdrawal',
    source: 'manual',
    storeId: null,
    storeName: 'Владелец',
    items: [],
    amount: -amount,
    note: `Вывод владельцу: ${money(amount)}`,
  });
  return ok(draft);
}

export function setAutomationRule(
  state: GameState,
  rule: { enabled: boolean; threshold: number; target: number; useForecast?: boolean },
): ActionResult {
  const draft = structuredClone(state);
  if (!Number.isInteger(rule.threshold) || rule.threshold < 0 || rule.threshold > 500) {
    return fail('Порог срабатывания – целое число от 0 до 500 шт.');
  }
  if (!Number.isInteger(rule.target) || rule.target < 1 || rule.target > 1000) {
    return fail('Целевой остаток – целое число от 1 до 1000 шт.');
  }
  if (rule.target <= rule.threshold) {
    return fail('Целевой остаток должен быть больше порога: иначе правило не пополняет запас.');
  }
  draft.automation = { enabled: !!rule.enabled, threshold: rule.threshold, target: rule.target, useForecast: !!rule.useForecast };
  return ok(draft);
}

export function setMarketingBudget(state: GameState, budget: number): ActionResult {
  const draft = structuredClone(state);
  if (!Number.isInteger(budget) || budget < 0 || budget > MAX_MARKETING_BUDGET) {
    return fail(`Промо-бюджет – целое число от 0 до ${money(MAX_MARKETING_BUDGET)} в день.`);
  }
  if (budget > 0 && !STAGES[draft.stage].marketing) {
    return fail('Промо-бюджет доступен начиная с этапа «Магазин».');
  }
  draft.marketingBudget = budget;
  return ok(draft);
}

/** Сброс только параметров адаптации. Проведённые операции не меняются. */
export function resetAdaptation(state: GameState): GameState {
  const draft = structuredClone(state);
  for (const p of PRODUCTS) draft.adaptation.weights[p.id] = { ...INITIAL_WEIGHTS };
  draft.adaptation.history = [];
  draft.adaptation.demandHistory = [];
  draft.adaptation.resetCount += 1;
  draft.adaptation.lastResetDay = draft.day;
  return draft;
}

// ───────────────────────────── Развитие бизнеса ───────────────────────────────

export interface ExpansionCondition {
  label: string;
  done: boolean;
  current: string;
  need: string;
}

export interface ExpansionOption {
  id: 'toShop' | 'store2' | 'store3';
  title: string;
  actionLabel: string;
  cost: number;
  minRevenue: number;
  revenue: number;
  cash: number;
  canAfford: boolean;
  hasRevenue: boolean;
  available: boolean;
  conditions: ExpansionCondition[];
  benefits: string[];
  resultNote: string;
}

/** Следующий шаг развития с условиями и выгодами (или null, если все точки открыты). */
export function getNextExpansion(state: GameState): ExpansionOption | null {
  const revenue = totalRevenue(state);
  const cash = state.cash;

  const build = (
    id: ExpansionOption['id'],
    title: string,
    actionLabel: string,
    cost: number,
    minRevenue: number,
    benefits: string[],
    resultNote: string,
  ): ExpansionOption => {
    const hasRevenue = revenue >= minRevenue;
    const canAfford = cash >= cost;
    const conditions: ExpansionCondition[] = [
      {
        label: 'Накопленная выручка',
        done: hasRevenue,
        current: money(revenue),
        need: `≥ ${money(minRevenue)}`,
      },
      {
        label: 'Свободные деньги в кассе',
        done: canAfford,
        current: money(cash),
        need: `≥ ${money(cost)}`,
      },
    ];
    return {
      id,
      title,
      actionLabel,
      cost,
      minRevenue,
      revenue,
      cash,
      canAfford,
      hasRevenue,
      available: hasRevenue && canAfford,
      conditions,
      benefits,
      resultNote,
    };
  };

  if (state.stage === 'stall') {
    return build(
      'toShop',
      'Превратить ларёк в магазин',
      `Расшириться за ${money(EXPANSIONS.toShop.cost)}`,
      EXPANSIONS.toShop.cost,
      EXPANSIONS.toShop.minRevenue,
      [
        'Покупателей в 1,7 раза больше (трафик ×1,7)',
        'Открываются товары «Молоко 1 л» и «Чипсы»',
        'Появляется промо-бюджет на день',
        'Аренда вырастет с 250 до 600 ₽ в день',
        'Следующий шаг – открыть второй магазин и стать сетью',
      ],
      'Ларёк №1 станет «Магазином №1». Расход на развитие списывается из кассы один раз.',
    );
  }

  if (state.stage === 'shop' && state.stores.length === 1) {
    return build(
      'store2',
      'Открыть второй магазин и стать сетью',
      `Открыть за ${money(EXPANSIONS.store2.cost)}`,
      EXPANSIONS.store2.cost,
      EXPANSIONS.store2.minRevenue,
      [
        'Новая точка «Магазин №2» со своими остатками, ценами и историей',
        'Этап «Сеть»: +15% трафика всем магазинам',
        'Открывается товар «Кофе с собой»',
        'Автозаказ начинает работать сразу по всем магазинам',
        'Можно открыть третий магазин',
      ],
      'Новый магазин стартует без товара: перед первым днём его нужно закупить (вручную или автозаказом). Аренда второй точки – 600 ₽ в день.',
    );
  }

  if (state.stage === 'chain' && state.stores.length === 2) {
    return build(
      'store3',
      'Открыть третий магазин',
      `Открыть за ${money(EXPANSIONS.store3.cost)}`,
      EXPANSIONS.store3.cost,
      EXPANSIONS.store3.minRevenue,
      [
        'Третий магазин «Магазин №3» со своим складом и ценами',
        'Больше операций, выручки и нагрузки на закупки',
        'Автозаказ и промо продолжают работать на всю сеть',
      ],
      'Новый магазин стартует без товара. Это максимальный размер сети – 3 точки.',
    );
  }

  return null;
}

export function expandToShop(state: GameState): ActionResult {
  const draft = structuredClone(state);
  if (draft.stage !== 'stall') return fail('Ларёк уже расширен.');
  const revenue = totalRevenue(draft);
  if (revenue < EXPANSIONS.toShop.minRevenue) {
    return fail(`Нужна накопленная выручка не меньше ${money(EXPANSIONS.toShop.minRevenue)} – сейчас ${money(revenue)}.`);
  }
  if (draft.cash < EXPANSIONS.toShop.cost) {
    return fail(`Не хватает ${money(EXPANSIONS.toShop.cost - draft.cash)}: расширение стоит ${money(EXPANSIONS.toShop.cost)}, а в кассе ${money(draft.cash)}.`);
  }
  const store = draft.stores[0];
  recordOp(draft, {
    type: 'expansion',
    source: 'manual',
    storeId: store.id,
    storeName: 'Магазин №1',
    items: [],
    amount: -EXPANSIONS.toShop.cost,
    note: 'Расширение: Ларёк №1 превращён в Магазин №1',
  });
  store.format = 'shop';
  store.name = 'Магазин №1';
  draft.stage = 'shop';
  draft.activeStoreId = store.id;
  return ok(draft);
}

export function openNextStore(state: GameState): ActionResult {
  const draft = structuredClone(state);
  if (draft.stage === 'stall') return fail('Сначала превратите ларёк в магазин.');
  if (draft.stores.length >= MAX_STORES) return fail(`Достигнут максимум – ${MAX_STORES} магазина.`);
  const number = draft.stores.length + 1;
  const config = number === 2 ? EXPANSIONS.store2 : EXPANSIONS.store3;
  const revenue = totalRevenue(draft);
  if (revenue < config.minRevenue) {
    return fail(`Нужна накопленная выручка не меньше ${money(config.minRevenue)} – сейчас ${money(revenue)}.`);
  }
  if (draft.cash < config.cost) {
    return fail(`Не хватает ${money(config.cost - draft.cash)}: открытие стоит ${money(config.cost)}, а в кассе ${money(draft.cash)}.`);
  }
  const inventory: Record<string, number> = {};
  const prices: Record<string, number> = {};
  for (const p of PRODUCTS) {
    inventory[p.id] = 0;
    prices[p.id] = p.basePrice;
  }
  const store: Store = {
    id: `store-${number}`,
    name: `Магазин №${number}`,
    format: 'shop',
    openedDay: draft.day,
    inventory,
    prices,
  };
  recordOp(draft, {
    type: 'expansion',
    source: 'manual',
    storeId: store.id,
    storeName: store.name,
    items: [],
    amount: -config.cost,
    note: `Открытие новой точки: ${store.name}`,
  });
  draft.stores.push(store);
  if (draft.stage === 'shop') draft.stage = 'chain';
  draft.activeStoreId = store.id;
  return ok(draft);
}

// ───────────────────────────── Автозаказ ─────────────────────────────────────

function nextAutoId(draft: GameState): string {
  return `auto-${draft.nextId++}`;
}

/** Запас прочности к прогнозу спроса для закупки «по прогнозу», дней. */
export const FORECAST_SAFETY = 1.5;

/** Ожидаемый спрос на товар в магазине на текущий день без шума, шт. */
function expectedDemandFor(state: GameState, store: Store, product: Product, marketingTerm: number): number {
  const weights = state.adaptation.weights[product.id] ?? INITIAL_WEIGHTS;
  const price = store.prices[product.id] ?? product.basePrice;
  return Math.max(
    0,
    potentialDemand({
      product,
      price,
      storeFormat: store.format,
      stage: state.stage,
      weights,
      weather: state.todayWeather,
      day: state.day,
      marketingTerm,
    }),
  );
}

/** Целевой остаток с учётом прогноза: не меньше обычной цели и покрывает спрос с запасом. */
function forecastTarget(expected: number, baseTarget: number): number {
  return Math.max(baseTarget, Math.ceil(expected * FORECAST_SAFETY));
}

/** Выполняет правило автозаказа для одного товара одного магазина в начале дня. */
function runAutoOrder(draft: GameState, store: Store, product: Product, marketingTerm: number): void {
  const rule = draft.automation;
  const stockBefore = store.inventory[product.id] ?? 0;
  let wantQty: number;
  let targetQty: number;
  let forecastNote = '';
  if (rule.useForecast) {
    const expected = expectedDemandFor(draft, store, product, marketingTerm);
    targetQty = forecastTarget(expected, rule.target);
    if (stockBefore >= targetQty) return;
    wantQty = targetQty - stockBefore;
    forecastNote = ` (прогноз ${Math.round(expected)} шт × ${FORECAST_SAFETY})`;
  } else {
    if (stockBefore > rule.threshold) return;
    targetQty = rule.target;
    wantQty = targetQty - stockBefore;
    if (wantQty <= 0) return;
  }

  const unitCost = product.cost;
  const totalCost = wantQty * unitCost;
  const cashBefore = draft.cash;
  let status: AutomationEvent['status'];
  let boughtQty: number;
  let missingCash = 0;

  if (cashBefore >= totalCost) {
    status = 'ok';
    boughtQty = wantQty;
  } else {
    boughtQty = Math.min(wantQty, getMaxAffordable(cashBefore, unitCost));
    status = boughtQty > 0 ? 'partial' : 'skipped';
    missingCash = totalCost - boughtQty * unitCost;
  }

  const stockAfter = stockBefore + boughtQty;
  const cost = boughtQty * unitCost;

  if (boughtQty > 0) {
    store.inventory[product.id] = stockAfter;
    recordOp(draft, {
      type: 'purchase',
      source: 'auto',
      storeId: store.id,
      storeName: store.name,
      items: [
        {
          productId: product.id,
          qty: boughtQty,
          unitPrice: unitCost,
          unitCost,
          amount: cost,
          stockBefore,
          stockAfter,
        },
      ],
      amount: -cost,
      note:
        status === 'partial'
          ? `Автозаказ (частично): ${boughtQty} из ${wantQty} шт, не хватило ${money(missingCash)}${forecastNote}`
          : rule.useForecast
            ? `Автозаказ по прогнозу: остаток ${stockBefore} → заказано ${boughtQty} шт до ${targetQty} шт${forecastNote}`
            : `Автозаказ: остаток ${stockBefore} ≤ ${rule.threshold} → заказано ${boughtQty} шт до ${rule.target} шт`,
    });
  }

  const trigger = rule.useForecast ? `Остаток ${stockBefore} шт ниже цели по прогнозу ${stockBefore + wantQty} шт` : `Остаток ${stockBefore} шт ≤ порога ${rule.threshold} шт`;
  let message: string;
  if (status === 'ok') {
    message = `${trigger} → заказано ${boughtQty} шт до ${stockBefore + wantQty} шт за ${money(cost)}${forecastNote}.`;
  } else if (status === 'partial') {
    message = `${trigger} → нужно ${wantQty} шт за ${money(totalCost)}, но свободных денег было ${money(cashBefore)}. Куплено ${boughtQty} шт за ${money(cost)}, не хватило ${money(missingCash)}${forecastNote}.`;
  } else {
    message = `${trigger} → требовалось ${wantQty} шт за ${money(totalCost)}, но свободных денег ${money(cashBefore)} (не хватает ${money(missingCash)})${forecastNote}. Заказ пропущен, остаток не изменился.`;
  }

  draft.automationLog.push({
    id: nextAutoId(draft),
    day: draft.day,
    storeId: store.id,
    storeName: store.name,
    productId: product.id,
    productName: product.name,
    status,
    wantQty,
    boughtQty,
    cost,
    missingCash,
    cashBefore,
    cashAfter: draft.cash,
    stockBefore,
    stockAfter,
    message,
  });
}

export interface AutomationPreviewRow {
  storeId: string;
  storeName: string;
  productId: string;
  productName: string;
  stock: number;
  wantQty: number;
  plannedQty: number;
  cost: number;
  status: AutomationEvent['status'];
  missingCash: number;
}

/**
 * Что сделает правило, если открыть день прямо сейчас (с учётом текущих остатков, денег
 * и, если включено, прогноза спроса). Используется на вкладке «Автоматизация».
 */
export function getAutomationPreview(state: GameState): AutomationPreviewRow[] {
  const rows: AutomationPreviewRow[] = [];
  if (!state.automation.enabled) return rows;
  const available = getAvailableProducts(state.stage);
  const marketingTerm = marketingTermFor(state.stage, state.marketingBudget);
  let cash = state.cash;
  for (const store of state.stores) {
    for (const product of available) {
      const stock = store.inventory[product.id] ?? 0;
      let wantQty: number;
      if (state.automation.useForecast) {
        const target = forecastTarget(expectedDemandFor(state, store, product, marketingTerm), state.automation.target);
        if (stock >= target) continue;
        wantQty = target - stock;
      } else {
        if (stock > state.automation.threshold) continue;
        wantQty = state.automation.target - stock;
        if (wantQty <= 0) continue;
      }
      const totalCost = wantQty * product.cost;
      let status: AutomationEvent['status'];
      let plannedQty: number;
      if (cash >= totalCost) {
        status = 'ok';
        plannedQty = wantQty;
      } else {
        plannedQty = Math.min(wantQty, getMaxAffordable(cash, product.cost));
        status = plannedQty > 0 ? 'partial' : 'skipped';
      }
      const cost = plannedQty * product.cost;
      cash -= cost;
      rows.push({
        storeId: store.id,
        storeName: store.name,
        productId: product.id,
        productName: product.name,
        stock,
        wantQty,
        plannedQty,
        cost,
        status,
        missingCash: totalCost - cost,
      });
    }
  }
  return rows;
}

// ───────────────────────────── Модель спроса ─────────────────────────────────

export interface PotentialInput {
  product: Product;
  price: number;
  storeFormat: StoreFormat;
  stage: Stage;
  weights: ProductWeights;
  weather: Weather;
  day: number;
  marketingTerm: number;
}

export function marketingTermFor(stage: Stage, marketingSpent: number): number {
  if (!STAGES[stage].marketing) return 0;
  return clamp(marketingSpent / 1000, 0, 1);
}

/** Детерминированный (без шума) ожидаемый спрос на товар в магазине за день, шт. */
export function potentialDemand(input: PotentialInput): number {
  const { product, price, storeFormat, stage, weights, weather, day, marketingTerm } = input;
  const stageDef: StageDef = STAGES[stage];
  const priceGap = price / product.basePrice - 1;
  const priceFactor = clamp(1 - weights.priceSensitivity * priceGap, 0.15, 2.2);
  const marketingFactor = 1 + weights.marketingEffect * marketingTerm;
  const dayMult = isWeekend(day) ? 1.2 : 1;
  const traffic = FORMAT_TRAFFIC[storeFormat] * stageDef.trafficBonus;
  const raw =
    product.baseDemand *
    traffic *
    dayMult *
    weatherFactor(product.id, weather) *
    weights.popularity *
    priceFactor *
    marketingFactor;
  return Math.max(0, raw);
}

export interface ForecastRow {
  productId: string;
  expectedTotal: number;
  byStore: Record<string, number>;
}

/** Прогноз спроса на текущий планируемый день (state.day) с его погодой и ценами. */
export function forecastUpcomingDay(state: GameState): ForecastRow[] {
  const available = getAvailableProducts(state.stage);
  const dayMult = isWeekend(state.day) ? 1.2 : 1;
  const trafficStage = STAGES[state.stage].trafficBonus;
  const marketingTerm = marketingTermFor(state.stage, state.marketingBudget);
  const rows: ForecastRow[] = [];
  for (const product of available) {
    const weights = state.adaptation.weights[product.id];
    const byStore: Record<string, number> = {};
    let expectedTotal = 0;
    for (const store of state.stores) {
      const price = store.prices[product.id] ?? product.basePrice;
      const priceGap = price / product.basePrice - 1;
      const priceFactor = clamp(1 - weights.priceSensitivity * priceGap, 0.15, 2.2);
      const marketingFactor = 1 + weights.marketingEffect * marketingTerm;
      const value =
        product.baseDemand *
        FORMAT_TRAFFIC[store.format] *
        trafficStage *
        dayMult *
        weatherFactor(product.id, state.todayWeather) *
        weights.popularity *
        priceFactor *
        marketingFactor;
      byStore[store.id] = Math.max(0, value);
      expectedTotal += Math.max(0, value);
    }
    rows.push({ productId: product.id, expectedTotal, byStore });
  }
  return rows;
}

export interface PriceWhatIf {
  productId: string;
  storeId: string;
  price: number;
  /** Ожидаемый спрос за день при выбранной цене (округлённый, без шума). */
  demand: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
  /** То же самое при текущей цене магазина – для сравнения. */
  currentPrice: number;
  currentDemand: number;
  currentRevenue: number;
  currentGrossProfit: number;
  /** Остаток на полке сейчас – столько максимум можно продать без дозаказа. */
  stock: number;
}

/** «Что если»: ожидаемый спрос, выручка и валовая прибыль за день при другой цене товара. */
export function whatIfPrice(state: GameState, storeId: string, productId: string, price: number): PriceWhatIf | null {
  const store = getStore(state, storeId);
  const product = getProduct(productId);
  if (!store || !product || !isProductAvailable(state.stage, productId)) return null;
  if (!Number.isFinite(price) || price <= 0) return null;
  const weights = state.adaptation.weights[product.id];
  if (!weights) return null;
  const marketingTerm = marketingTermFor(state.stage, state.marketingBudget);
  const calc = (p: number) => {
    const demand = Math.max(0, Math.round(potentialDemand({
      product,
      price: p,
      storeFormat: store.format,
      stage: state.stage,
      weights,
      weather: state.todayWeather,
      day: state.day,
      marketingTerm,
    })));
    const cogs = demand * product.cost;
    return { price: p, demand, revenue: demand * p, cogs, grossProfit: demand * p - cogs };
  };
  const currentPrice = store.prices[productId] ?? product.basePrice;
  const next = calc(price);
  const current = calc(currentPrice);
  return {
    productId,
    storeId,
    price,
    demand: next.demand,
    revenue: next.revenue,
    cogs: next.cogs,
    grossProfit: next.grossProfit,
    currentPrice,
    currentDemand: current.demand,
    currentRevenue: current.revenue,
    currentGrossProfit: current.grossProfit,
    stock: store.inventory[productId] ?? 0,
  };
}

// ───────────────────────────── Симуляция дня ─────────────────────────────────

function simulateOneDay(draft: GameState): void {
  const day = draft.day;
  const weather = draft.todayWeather;
  const stageDef = STAGES[draft.stage];
  const available = getAvailableProducts(draft.stage);

  // 1. Промо-бюджет списывается в начале дня (только магазин/сеть).
  let marketingSpent = 0;
  if (stageDef.marketing && draft.marketingBudget > 0) {
    const want = draft.marketingBudget;
    const spent = Math.min(want, draft.cash);
    if (spent > 0) {
      recordOp(draft, {
        type: 'marketing',
        source: 'system',
        storeId: null,
        storeName: 'Вся сеть',
        items: [],
        amount: -spent,
        note:
          spent < want
            ? `Промо-бюджет: списано ${money(spent)} из ${money(want)} – не хватило денег`
            : `Промо-бюджет на день: ${money(spent)}`,
      });
      marketingSpent = spent;
    }
  }
  const marketingTerm = marketingTermFor(draft.stage, marketingSpent);

  // 2. Автозаказ в начале дня, до продаж.
  const autoStart = draft.automationLog.length;
  if (draft.automation.enabled) {
    for (const store of draft.stores) {
      for (const product of available) {
        runAutoOrder(draft, store, product, marketingTerm);
      }
    }
  }
  const newAutoEvents = draft.automationLog.slice(autoStart);
  const autoSpent = newAutoEvents.reduce((sum, e) => sum + e.cost, 0);

  // 3. Продажи и аренда по каждому магазину.
  const storeResults: DayStoreResult[] = [];
  const aggExpected: Record<string, number> = {};
  const aggActual: Record<string, number> = {};
  const aggStockout: Record<string, boolean> = {};
  const aggDesired: Record<string, number> = {};
  const aggGap: Record<string, { weighted: number; weight: number }> = {};
  const gapFor = (id: string) => (aggGap[id] ??= { weighted: 0, weight: 0 });

  for (const store of draft.stores) {
    let revenue = 0;
    let cogs = 0;
    let unitsSold = 0;
    let lostUnits = 0;
    let lostRevenue = 0;
    const productResults: DayStoreResult['products'] = [];

    for (const product of available) {
      const price = store.prices[product.id] ?? product.basePrice;
      const gap = price / product.basePrice - 1;
      const weights = draft.adaptation.weights[product.id];
      const potential = potentialDemand({
        product,
        price,
        storeFormat: store.format,
        stage: draft.stage,
        weights,
        weather,
        day,
        marketingTerm,
      });
      const noise = Math.exp(ADAPT.noiseSigma * gaussian(draft));
      const desired = Math.max(0, Math.round(potential * noise));
      const stockBefore = store.inventory[product.id] ?? 0;
      const sold = Math.min(desired, stockBefore);
      const lost = desired - sold;
      const stockAfter = stockBefore - sold;

      if (sold > 0) {
        store.inventory[product.id] = stockAfter;
        const amount = sold * price;
        const cost = sold * product.cost;
        const item: OperationItem = {
          productId: product.id,
          qty: sold,
          unitPrice: price,
          unitCost: product.cost,
          amount,
          cost,
          stockBefore,
          stockAfter,
        };
        recordOp(draft, {
          type: 'sale',
          source: 'system',
          storeId: store.id,
          storeName: store.name,
          items: [item],
          amount,
          note: `Продажа за день: ${product.name}, ${sold} шт по ${money(price)}`,
        });
        revenue += amount;
        cogs += cost;
        unitsSold += sold;
      }

      lostUnits += lost;
      lostRevenue += lost * price;
      productResults.push({
        productId: product.id,
        potential,
        desired,
        sold,
        lost,
        stockBefore,
        stockLeft: stockAfter,
        price,
      });

      aggExpected[product.id] = (aggExpected[product.id] ?? 0) + potential;
      aggActual[product.id] = (aggActual[product.id] ?? 0) + sold;
      aggDesired[product.id] = (aggDesired[product.id] ?? 0) + desired;
      if (lost > 0 || stockBefore === 0) aggStockout[product.id] = true;
      const g = gapFor(product.id);
      g.weighted += potential * gap;
      g.weight += potential;
    }

    // Аренда списывается после продаж; касса не может уйти в минус.
    const rentDue = FORMAT_RENT[store.format];
    const rentPaid = Math.min(rentDue, draft.cash);
    if (rentPaid > 0) {
      recordOp(draft, {
        type: 'rent',
        source: 'system',
        storeId: store.id,
        storeName: store.name,
        items: [],
        amount: -rentPaid,
        note:
          rentPaid < rentDue
            ? `Аренда: списано ${money(rentPaid)} из ${money(rentDue)} – не хватило денег`
            : `Аренда за день: ${money(rentDue)}`,
      });
    }

    storeResults.push({
      storeId: store.id,
      storeName: store.name,
      revenue,
      cogs,
      unitsSold,
      lostUnits,
      lostRevenue,
      rent: rentPaid,
      rentDue,
      products: productResults,
    });
  }

  // 4. Адаптация модели спроса по итогам дня.
  const adaptationNotes: AdaptationNote[] = [];
  for (const product of available) {
    const expected = aggExpected[product.id] ?? 0;
    const actual = aggActual[product.id] ?? 0;
    const stockout = !!aggStockout[product.id];
    const demandPoint = {
      day,
      productId: product.id,
      expected: round2(expected),
      actual,
      stockout,
    };
    draft.adaptation.demandHistory.push(demandPoint);

    if (expected < 1) {
      adaptationNotes.push({
        productId: product.id,
        status: 'no_data',
        comment: 'Слишком низкий ожидаемый спрос – данных для обучения недостаточно.',
      });
      continue;
    }

    if (stockout) {
      adaptationNotes.push({
        productId: product.id,
        status: 'skipped',
        comment: `Нехватка товара: желали купить ${aggDesired[product.id] ?? actual} шт, продано ${actual} шт. День исключён из обучения, чтобы не занижать спрос.`,
      });
      continue;
    }

    const error = clamp((actual - expected) / expected, -ADAPT.errorClamp, ADAPT.errorClamp);
    const old = draft.adaptation.weights[product.id];
    const gapStat = aggGap[product.id];
    const avgGap = gapStat && gapStat.weight > 0 ? gapStat.weighted / gapStat.weight : 0;

    const next: ProductWeights = {
      priceSensitivity:
        Math.abs(avgGap) >= ADAPT.minPriceGap
          ? round4(clamp(old.priceSensitivity - ADAPT.priceLr * error * avgGap, ADAPT.priceMin, ADAPT.priceMax))
          : old.priceSensitivity,
      marketingEffect:
        marketingTerm >= ADAPT.minMarketingTerm
          ? round4(clamp(old.marketingEffect + ADAPT.marketingLr * error * marketingTerm, ADAPT.marketingMin, ADAPT.marketingMax))
          : old.marketingEffect,
      popularity: round4(clamp(old.popularity * (1 + ADAPT.popLr * error), ADAPT.popularityMin, ADAPT.popularityMax)),
    };
    draft.adaptation.weights[product.id] = next;

    const devPct = (actual - expected) / expected * 100;
    const parts = [
      `Факт ${actual} шт против прогноза ${num(expected, 1)} шт (${signedNum(devPct, 0)}%)`,
      Math.abs(avgGap) >= 0.005
        ? `цена ${avgGap > 0 ? '+' : '−'}${Math.round(Math.abs(avgGap) * 100)}% к базовой`
        : 'цена базовая',
      marketingTerm > 0 ? `промо ${money(marketingSpent)} (доля ${num(marketingTerm, 2)})` : 'без промо',
    ];
    const signal = parts.join('; ');

    const changes: Array<[AdaptParam, number, number]> = [
      ['priceSensitivity', old.priceSensitivity, next.priceSensitivity],
      ['marketingEffect', old.marketingEffect, next.marketingEffect],
      ['popularity', old.popularity, next.popularity],
    ];
    let changed = false;
    for (const [param, before, after] of changes) {
      if (Math.abs(after - before) >= 0.0001) {
        changed = true;
        draft.adaptation.history.push({
          id: `chg-${draft.nextId++}`,
          day,
          productId: product.id,
          param,
          oldValue: before,
          newValue: after,
          signal,
        });
      }
    }
    adaptationNotes.push({
      productId: product.id,
      status: 'updated',
      comment: changed
        ? `Учтено: ${signal}. Веса плавно скорректированы.`
        : `Отклонение в пределах погрешности (${signal}) – веса не изменились.`,
    });
  }

  if (draft.adaptation.history.length > ADAPT.maxHistory) {
    draft.adaptation.history.splice(0, draft.adaptation.history.length - ADAPT.maxHistory);
  }
  if (draft.adaptation.demandHistory.length > ADAPT.maxDemandHistory) {
    draft.adaptation.demandHistory.splice(0, draft.adaptation.demandHistory.length - ADAPT.maxDemandHistory);
  }
  if (draft.automationLog.length > 2000) {
    draft.automationLog.splice(0, draft.automationLog.length - 2000);
  }

  const revenue = storeResults.reduce((s, r) => s + r.revenue, 0);
  const cogs = storeResults.reduce((s, r) => s + r.cogs, 0);
  const rent = storeResults.reduce((s, r) => s + r.rent, 0);
  const summary: DaySummary = {
    day,
    weekday: weekdayOf(day),
    weather,
    marketingSpent,
    stores: storeResults,
    revenue,
    cogs,
    rent,
    marketing: marketingSpent,
    profit: revenue - cogs - rent - marketingSpent,
    autoEvents: newAutoEvents.length,
    autoSpent,
    adaptation: adaptationNotes,
    cashEnd: draft.cash,
  };
  draft.days.push(summary);
  if (draft.days.length > 120) draft.days.splice(0, draft.days.length - 120);

  // 5. Переход к следующему дню.
  draft.day += 1;
  draft.todayWeather = randomWeather(draft);
}

/** Проживает N игровых дней подряд (быстрый набор операций). */
export function simulateDays(state: GameState, days: number): GameState {
  const draft = structuredClone(state);
  const count = Math.max(1, Math.floor(days));
  for (let i = 0; i < count; i++) simulateOneDay(draft);
  return draft;
}

export function simulateDay(state: GameState): GameState {
  return simulateDays(state, 1);
}

// ───────────────────────────── Учёт и сверка ─────────────────────────────────

export type PeriodKey = 'all' | 'day' | '7' | '30';

export const PERIOD_LABELS: Record<PeriodKey, string> = {
  all: 'За всё время',
  day: 'За последний день',
  '7': 'За 7 дней',
  '30': 'За 30 дней',
};

export const OP_TYPE_LABELS: Record<OpType, string> = {
  sale: 'Продажа',
  purchase: 'Поставка',
  rent: 'Аренда',
  marketing: 'Промо',
  expansion: 'Развитие',
  withdrawal: 'Вывод владельцу',
};

export const OP_TYPE_ICONS: Record<OpType, string> = {
  sale: '💰',
  purchase: '📦',
  rent: '🏠',
  marketing: '📣',
  expansion: '🏗️',
  withdrawal: '👤',
};

/** Последний день, в который были операции (или текущий день, если операций ещё нет). */
export function getLastActiveDay(state: GameState): number {
  let max = 0;
  for (const op of state.operations) if (op.day > max) max = op.day;
  return max || state.day;
}

export function filterOpsByPeriod(ops: Operation[], period: PeriodKey, refDay: number): Operation[] {
  if (period === 'all') return ops;
  if (period === 'day') return ops.filter((op) => op.day === refDay);
  const span = period === '7' ? 7 : 30;
  return ops.filter((op) => op.day > refDay - span);
}

function dayInPeriod(day: number, period: PeriodKey, refDay: number): boolean {
  if (period === 'all') return true;
  if (period === 'day') return day === refDay;
  const span = period === '7' ? 7 : 30;
  return day > refDay - span;
}

export const PRICE_DIRECTION_LABELS: Record<PriceDirection, string> = {
  all: 'Все изменения',
  up: 'Повышение цены',
  down: 'Понижение цены',
};

export const DEFAULT_PRICE_HISTORY_FILTER: PriceHistoryFilter = {
  period: 'all',
  storeId: 'all',
  productId: 'all',
  direction: 'all',
};

/**
 * Журнал изменений цен с фильтрами по периоду, магазину, товару и направлению.
 * Возвращает новые записи первыми; состояние и исходный массив не меняет.
 */
export function filterPriceHistory(state: GameState, filter: Partial<PriceHistoryFilter> = {}): PriceChange[] {
  const f: PriceHistoryFilter = { ...DEFAULT_PRICE_HISTORY_FILTER, ...filter };
  const refDay = state.day;
  return (state.priceHistory ?? [])
    .filter((ch) => {
      if (!dayInPeriod(ch.day, f.period, refDay)) return false;
      if (f.storeId !== 'all' && ch.storeId !== f.storeId) return false;
      if (f.productId !== 'all' && ch.productId !== f.productId) return false;
      if (f.direction === 'up' && ch.newPrice <= ch.oldPrice) return false;
      if (f.direction === 'down' && ch.newPrice >= ch.oldPrice) return false;
      return true;
    })
    .reverse();
}

export interface ProductSalesStats {
  units: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
  lostUnits: number;
  lostRevenue: number;
}

export interface StoreSalesStats {
  storeId: string;
  storeName: string;
  revenue: number;
  cogs: number;
  grossProfit: number;
  units: number;
  lostUnits: number;
  lostRevenue: number;
  rent: number;
}

export interface SalesAnalytics {
  period: PeriodKey;
  refDay: number;
  fromDay: number;
  toDay: number;
  daysCount: number;
  stores: StoreSalesStats[];
  marketing: number;
  /** Ключ – `${storeId}|${productId}`. */
  byStoreProduct: Record<string, ProductSalesStats>;
  byProduct: Record<string, ProductSalesStats>;
  total: ProductSalesStats;
}

const EMPTY_PRODUCT_STATS = (): ProductSalesStats => ({ units: 0, revenue: 0, cogs: 0, grossProfit: 0, lostUnits: 0, lostRevenue: 0 });

/**
 * Аналитика продаж за период: по магазинам, по товарам и по паре «магазин + товар».
 * Считается только по операциям продаж (выручка, себестоимость, валовая прибыль)
 * и итогам дней (упущенные продажи из-за нехватки товара).
 */
export function getSalesAnalytics(state: GameState, period: PeriodKey): SalesAnalytics {
  const refDay = getLastActiveDay(state);
  const lastSummaryDay = state.days[state.days.length - 1]?.day ?? refDay;
  const toDay = period === 'all' ? Math.max(lastSummaryDay, refDay) : refDay;
  const span = period === '7' ? 7 : period === '30' ? 30 : 1;
  const fromDay = period === 'all' ? 1 : refDay - span + 1;

  const stores: StoreSalesStats[] = state.stores.map((s) => ({
    storeId: s.id,
    storeName: s.name,
    revenue: 0,
    cogs: 0,
    grossProfit: 0,
    units: 0,
    lostUnits: 0,
    lostRevenue: 0,
    rent: 0,
  }));
  const byStoreProduct: Record<string, ProductSalesStats> = {};
  const byProduct: Record<string, ProductSalesStats> = {};
  const ops = filterOpsByPeriod(state.operations, period, refDay);
  let marketing = 0;

  for (const op of ops) {
    if (op.type === 'marketing') {
      marketing += -op.amount;
      continue;
    }
    if (op.type === 'rent') {
      const st = stores.find((s) => s.storeId === op.storeId);
      if (st) st.rent += -op.amount;
      continue;
    }
    if (op.type !== 'sale') continue;
    const st = stores.find((s) => s.storeId === op.storeId);
    for (const item of op.items) {
      const rev = item.amount;
      const cogs = item.cost ?? item.qty * item.unitCost;
      const gross = rev - cogs;
      const key = `${op.storeId}|${item.productId}`;
      const cell = (byStoreProduct[key] ??= EMPTY_PRODUCT_STATS());
      cell.units += item.qty;
      cell.revenue += rev;
      cell.cogs += cogs;
      cell.grossProfit += gross;
      const prod = (byProduct[item.productId] ??= EMPTY_PRODUCT_STATS());
      prod.units += item.qty;
      prod.revenue += rev;
      prod.cogs += cogs;
      prod.grossProfit += gross;
      if (st) {
        st.revenue += rev;
        st.cogs += cogs;
        st.grossProfit += gross;
        st.units += item.qty;
      }
    }
  }

  for (const d of state.days) {
    if (d.day < fromDay || d.day > toDay) continue;
    for (const sr of d.stores) {
      const st = stores.find((s) => s.storeId === sr.storeId);
      for (const pr of sr.products) {
        if (pr.lost <= 0) continue;
        const lostRevenue = pr.lost * pr.price;
        const cell = (byStoreProduct[`${sr.storeId}|${pr.productId}`] ??= EMPTY_PRODUCT_STATS());
        cell.lostUnits += pr.lost;
        cell.lostRevenue += lostRevenue;
        const prod = (byProduct[pr.productId] ??= EMPTY_PRODUCT_STATS());
        prod.lostUnits += pr.lost;
        prod.lostRevenue += lostRevenue;
        if (st) {
          st.lostUnits += pr.lost;
          st.lostRevenue += lostRevenue;
        }
      }
    }
  }

  const total: ProductSalesStats = { units: 0, revenue: 0, cogs: 0, grossProfit: 0, lostUnits: 0, lostRevenue: 0 };
  for (const st of stores) {
    total.units += st.units;
    total.revenue += st.revenue;
    total.cogs += st.cogs;
    total.grossProfit += st.grossProfit;
    total.lostUnits += st.lostUnits;
    total.lostRevenue += st.lostRevenue;
  }
  const daysCount = state.days.filter((d) => d.day >= fromDay && d.day <= toDay).length;
  return { period, refDay, fromDay, toDay, stores, marketing, byStoreProduct, byProduct, total, daysCount };
}

export interface Totals {
  revenue: number;
  cogs: number;
  grossProfit: number;
  rent: number;
  marketing: number;
  opex: number;
  expansion: number;
  operatingProfit: number;
  netProfit: number;
  /** Деньги, потраченные на закупку товара (увеличивают запас, а не расход периода). */
  purchases: number;
  withdrawals: number;
  /** Изменение денег в кассе по операциям периода. */
  netCashFlow: number;
  salesUnits: number;
  purchaseUnits: number;
  count: number;
}

export function computeTotals(ops: Operation[]): Totals {
  let revenue = 0;
  let cogs = 0;
  let rent = 0;
  let marketing = 0;
  let expansion = 0;
  let purchases = 0;
  let withdrawals = 0;
  let salesUnits = 0;
  let purchaseUnits = 0;
  for (const op of ops) {
    switch (op.type) {
      case 'sale':
        revenue += op.amount;
        for (const item of op.items) {
          cogs += item.cost ?? 0;
          salesUnits += item.qty;
        }
        break;
      case 'purchase':
        purchases += -op.amount;
        for (const item of op.items) purchaseUnits += item.qty;
        break;
      case 'rent':
        rent += -op.amount;
        break;
      case 'marketing':
        marketing += -op.amount;
        break;
      case 'expansion':
        expansion += -op.amount;
        break;
      case 'withdrawal':
        withdrawals += -op.amount;
        break;
    }
  }
  const grossProfit = revenue - cogs;
  const opex = rent + marketing;
  const operatingProfit = grossProfit - opex;
  const netProfit = operatingProfit - expansion;
  const netCashFlow = revenue - purchases - rent - marketing - expansion - withdrawals;
  return {
    revenue,
    cogs,
    grossProfit,
    rent,
    marketing,
    opex,
    expansion,
    operatingProfit,
    netProfit,
    purchases,
    withdrawals,
    netCashFlow,
    salesUnits,
    purchaseUnits,
    count: ops.length,
  };
}

export interface Reconciliation {
  period: PeriodKey;
  refDay: number;
  fromDay: number;
  toDay: number;
  opsCount: number;
  totals: Totals;
  cashStart: number;
  cashEnd: number;
  cashDelta: number;
  inventoryStart: number;
  inventoryEnd: number;
  inventoryDelta: number;
  /** Расхождение: Δденег − чистый денежный поток по операциям. */
  cashDiscrepancy: number;
  /** Проверка: Δденег = Прибыль − Δзапаса − Выводы. */
  identityRight: number;
  identityDiscrepancy: number;
  balanced: boolean;
  initialCapital: number;
  capitalStart: number;
  capitalEnd: number;
  /** Накопленная выручка за всё время (не зависит от выбранного периода). */
  lifetimeRevenue: number;
  /** Забрано владельцем за всё время. */
  lifetimeWithdrawn: number;
}

export function reconcile(state: GameState, period: PeriodKey): Reconciliation {
  const refDay = getLastActiveDay(state);
  const ops = filterOpsByPeriod(state.operations, period, refDay);
  const totals = computeTotals(ops);
  const span = period === '7' ? 7 : period === '30' ? 30 : 1;
  const firstOp = ops[0];
  const fromDay = period === 'all' ? (firstOp ? firstOp.day : refDay) : period === 'day' ? refDay : Math.max(1, refDay - span + 1);
  const toDay = refDay;
  const cashEnd = state.cash;
  const cashStart = firstOp ? firstOp.cashBefore : state.cash;
  const cashDelta = cashEnd - cashStart;
  const inventoryEnd = inventoryValue(state);
  const inventoryDelta = totals.purchases - totals.cogs;
  const inventoryStart = inventoryEnd - inventoryDelta;
  const identityRight = totals.netProfit - inventoryDelta - totals.withdrawals;
  const cashDiscrepancy = cashDelta - totals.netCashFlow;
  const identityDiscrepancy = cashDelta - identityRight;
  const capitalStart = cashStart + inventoryStart;
  const capitalEnd = cashEnd + inventoryEnd;
  const initInv = initialInventoryValue();
  return {
    period,
    refDay,
    fromDay,
    toDay,
    opsCount: ops.length,
    totals,
    cashStart,
    cashEnd,
    cashDelta,
    inventoryStart,
    inventoryEnd,
    inventoryDelta,
    cashDiscrepancy,
    identityRight,
    identityDiscrepancy,
    balanced: Math.abs(cashDiscrepancy) < 0.01 && Math.abs(identityDiscrepancy) < 0.01,
    initialCapital: INITIAL_CASH + initInv,
    capitalStart,
    capitalEnd,
    lifetimeRevenue: totalRevenue(state),
    lifetimeWithdrawn: totalWithdrawn(state),
  };
}

export interface ForecastPurchaseRow {
  storeId: string;
  storeName: string;
  productId: string;
  productName: string;
  stock: number;
  /** Ожидаемый спрос на текущий день, шт (без шума). */
  expectedDemand: number;
  /** Целевой остаток: max(target, ожидаемый спрос × 1,5). */
  target: number;
  /** Сколько рекомендуем заказать до целевого остатка. */
  recommendQty: number;
  unitCost: number;
  cost: number;
  /** Сколько реально можно купить с учётом денег в кассе. */
  affordableQty: number;
  status: 'order' | 'enough' | 'partial' | 'no_cash';
}

/**
 * План закупки по прогнозу спроса на текущий день: целевой остаток = прогноз × 1,5.
 * Деньги учитываются последовательно по строкам, как в автозаказе.
 */
export function getForecastPurchasePlan(state: GameState): ForecastPurchaseRow[] {
  const available = getAvailableProducts(state.stage);
  const marketingTerm = marketingTermFor(state.stage, state.marketingBudget);
  let cash = state.cash;
  const rows: ForecastPurchaseRow[] = [];
  for (const store of state.stores) {
    for (const product of available) {
      const stock = store.inventory[product.id] ?? 0;
      const expectedDemand = expectedDemandFor(state, store, product, marketingTerm);
      const target = forecastTarget(expectedDemand, state.automation.target);
      const recommendQty = Math.max(0, target - stock);
      const cost = recommendQty * product.cost;
      const affordableQty = Math.min(recommendQty, getMaxAffordable(cash, product.cost));
      cash -= affordableQty * product.cost;
      let status: ForecastPurchaseRow['status'];
      if (recommendQty === 0) status = 'enough';
      else if (affordableQty === recommendQty) status = 'order';
      else if (affordableQty > 0) status = 'partial';
      else status = 'no_cash';
      rows.push({
        storeId: store.id,
        storeName: store.name,
        productId: product.id,
        productName: product.name,
        stock,
        expectedDemand: round2(expectedDemand),
        target,
        recommendQty,
        unitCost: product.cost,
        cost,
        affordableQty,
        status,
      });
    }
  }
  return rows;
}

/** Заказать по прогнозу всё, на что хватает денег (последовательно по плану). */
export function purchaseByForecast(state: GameState): ActionResult {
  const plan = getForecastPurchasePlan(state).filter((r) => r.recommendQty > 0);
  if (plan.length === 0) return fail('По прогнозу закупать нечего: запаса хватает на ожидаемый спрос.');
  const draft = structuredClone(state);
  let totalBought = 0;
  let totalCost = 0;
  for (const row of plan) {
    const store = getStore(draft, row.storeId);
    const product = getProduct(row.productId);
    if (!store || !product) continue;
    const qty = Math.min(row.recommendQty, getMaxAffordable(draft.cash, product.cost));
    if (qty <= 0) continue;
    const stockBefore = store.inventory[product.id] ?? 0;
    const stockAfter = stockBefore + qty;
    const cost = qty * product.cost;
    store.inventory[product.id] = stockAfter;
    recordOp(draft, {
      type: 'purchase',
      source: 'manual',
      storeId: store.id,
      storeName: store.name,
      items: [
        {
          productId: product.id,
          qty,
          unitPrice: product.cost,
          unitCost: product.cost,
          amount: cost,
          stockBefore,
          stockAfter,
        },
      ],
      amount: -cost,
      note: `Закупка по прогнозу: ${product.name}, ${qty} шт (спрос ${Math.round(row.expectedDemand)} шт × ${FORECAST_SAFETY} − остаток ${stockBefore})`,
    });
    totalBought += qty;
    totalCost += cost;
  }
  if (totalBought === 0) return fail('Не хватает денег на закупку по прогнозу: в кассе нет свободных средств.');
  return ok(draft);
}

export interface FinancialReport {
  period: PeriodKey;
  refDay: number;
  fromDay: number;
  toDay: number;
  daysCount: number;
  operationsCount: number;
  pnl: {
    revenue: number;
    cogs: number;
    grossProfit: number;
    rent: number;
    marketing: number;
    operatingProfit: number;
    expansion: number;
    netProfit: number;
  };
  cashFlow: {
    cashStart: number;
    revenue: number;
    purchases: number;
    rent: number;
    marketing: number;
    expansion: number;
    withdrawals: number;
    netChange: number;
    cashEnd: number;
  };
  stores: {
    storeId: string;
    storeName: string;
    revenue: number;
    cogs: number;
    grossProfit: number;
    rent: number;
    operatingProfit: number;
    purchases: number;
  }[];
  /** Сходится ли движение денег: касса на конец − касса на начало = чистый поток. */
  balanced: boolean;
  generatedAtDay: number;
}

/**
 * Печатный финансовый отчёт за период: ОПиУ (прибыли и убытки), движение денег (ДДС)
 * и разбивка по магазинам. Все суммы – из тех же операций, что и сверка.
 */
export function buildFinancialReport(state: GameState, period: PeriodKey): FinancialReport {
  const refDay = getLastActiveDay(state);
  const ops = filterOpsByPeriod(state.operations, period, refDay);
  const totals = computeTotals(ops);
  const span = period === '7' ? 7 : period === '30' ? 30 : 1;
  const fromDay = period === 'all' ? (ops[0]?.day ?? refDay) : period === 'day' ? refDay : Math.max(1, refDay - span + 1);
  const toDay = period === 'all' ? (state.days[state.days.length - 1]?.day ?? refDay) : refDay;
  const firstOp = ops[0];
  const cashStart = firstOp ? firstOp.cashBefore : state.cash;
  const cashEnd = state.cash;
  const stores = state.stores.map((s) => ({
    storeId: s.id,
    storeName: s.name,
    revenue: 0,
    cogs: 0,
    grossProfit: 0,
    rent: 0,
    operatingProfit: 0,
    purchases: 0,
  }));
  for (const op of ops) {
    const st = stores.find((s) => s.storeId === op.storeId);
    if (!st) continue;
    if (op.type === 'sale') {
      st.revenue += op.amount;
      for (const item of op.items) st.cogs += item.cost ?? item.qty * item.unitCost;
    } else if (op.type === 'rent') {
      st.rent += -op.amount;
    } else if (op.type === 'purchase') {
      st.purchases += -op.amount;
    }
  }
  for (const st of stores) {
    st.grossProfit = st.revenue - st.cogs;
    st.operatingProfit = st.grossProfit - st.rent;
  }
  const daysCount = state.days.filter((d) => d.day >= fromDay && d.day <= toDay).length;
  return {
    period,
    refDay,
    fromDay,
    toDay,
    daysCount,
    operationsCount: ops.length,
    pnl: {
      revenue: totals.revenue,
      cogs: totals.cogs,
      grossProfit: totals.grossProfit,
      rent: totals.rent,
      marketing: totals.marketing,
      operatingProfit: totals.operatingProfit,
      expansion: totals.expansion,
      netProfit: totals.netProfit,
    },
    cashFlow: {
      cashStart,
      revenue: totals.revenue,
      purchases: totals.purchases,
      rent: totals.rent,
      marketing: totals.marketing,
      expansion: totals.expansion,
      withdrawals: totals.withdrawals,
      netChange: totals.netCashFlow,
      cashEnd,
    },
    stores,
    balanced: Math.abs(cashEnd - cashStart - totals.netCashFlow) < 0.01,
    generatedAtDay: state.day,
  };
}

export interface BreakEvenInfo {
  hasData: boolean;
  daysUsed: number;
  rentDaily: number;
  marketingDaily: number;
  fixedDaily: number;
  marginRatio: number;
  contributionPerUnit: number;
  avgCheck: number;
  breakEvenRevenue: number;
  breakEvenUnits: number;
  currentDailyRevenue: number;
  currentDailyProfit: number;
  currentDailyUnits: number;
  /** Прибыль последних дней в среднем ниже нуля. */
  losingMoney: boolean;
}

/**
 * Точка безубыточности: сколько нужно продавать в день, чтобы покрыть аренду и промо.
 * Постоянные расходы – текущие (аренда всех магазинов + запланированное промо),
 * маржа и средний чек – по последним дням (до 7).
 */
export function getBreakEven(state: GameState): BreakEvenInfo {
  const rentDaily = state.stores.reduce((sum, s) => sum + FORMAT_RENT[s.format], 0);
  const marketingDaily = STAGES[state.stage].marketing ? Math.min(state.marketingBudget, MAX_MARKETING_BUDGET) : 0;
  const fixedDaily = rentDaily + marketingDaily;
  const recent = state.days.slice(-7);
  const daysUsed = recent.length;
  const revenue = recent.reduce((s, d) => s + d.revenue, 0);
  const cogs = recent.reduce((s, d) => s + d.cogs, 0);
  const profit = recent.reduce((s, d) => s + d.profit, 0);
  const units = recent.reduce((s, d) => s + d.stores.reduce((x, st) => x + st.unitsSold, 0), 0);
  const available = getAvailableProducts(state.stage);
  const fallbackMargin =
    available.length > 0 ? available.reduce((s, p) => s + (p.basePrice - p.cost) / p.basePrice, 0) / available.length : 0.3;
  const fallbackContribution =
    available.length > 0 ? available.reduce((s, p) => s + (p.basePrice - p.cost), 0) / available.length : 10;
  const marginRatio = revenue > 0 ? (revenue - cogs) / revenue : fallbackMargin;
  const contributionPerUnit = units > 0 ? (revenue - cogs) / units : fallbackContribution;
  return {
    hasData: daysUsed > 0,
    daysUsed,
    rentDaily,
    marketingDaily,
    fixedDaily,
    marginRatio,
    contributionPerUnit,
    avgCheck: units > 0 ? revenue / units : available.length > 0 ? available.reduce((s, p) => s + p.basePrice, 0) / available.length : 0,
    breakEvenRevenue: marginRatio > 0 ? fixedDaily / marginRatio : 0,
    breakEvenUnits: contributionPerUnit > 0 ? Math.ceil(fixedDaily / contributionPerUnit) : 0,
    currentDailyRevenue: daysUsed > 0 ? revenue / daysUsed : 0,
    currentDailyProfit: daysUsed > 0 ? profit / daysUsed : 0,
    currentDailyUnits: daysUsed > 0 ? units / daysUsed : 0,
    losingMoney: daysUsed > 0 && profit < 0,
  };
}

export interface PeriodStats {
  days: number;
  fromDay: number | null;
  toDay: number | null;
  revenue: number;
  cogs: number;
  profit: number;
  rent: number;
  marketing: number;
  lostUnits: number;
  lostRevenue: number;
  units: number;
  avgCheck: number;
}

export interface WeekComparison {
  /** Последние до 7 прожитых дней. */
  current: PeriodStats;
  /** Предыдущие до 7 дней (если истории хватает). */
  previous: PeriodStats | null;
  deltas: {
    revenue: number;
    profit: number;
    lostRevenue: number;
    avgCheck: number;
    units: number;
  } | null;
}

function summarizeDays(days: DaySummary[]): PeriodStats {
  let revenue = 0;
  let cogs = 0;
  let profit = 0;
  let rent = 0;
  let marketing = 0;
  let lostUnits = 0;
  let lostRevenue = 0;
  let units = 0;
  for (const d of days) {
    revenue += d.revenue;
    cogs += d.cogs;
    profit += d.profit;
    rent += d.rent;
    marketing += d.marketing;
    for (const st of d.stores) {
      lostUnits += st.lostUnits;
      lostRevenue += st.lostRevenue;
      units += st.unitsSold;
    }
  }
  return {
    days: days.length,
    fromDay: days[0]?.day ?? null,
    toDay: days[days.length - 1]?.day ?? null,
    revenue,
    cogs,
    profit,
    rent,
    marketing,
    lostUnits,
    lostRevenue,
    units,
    avgCheck: units > 0 ? revenue / units : 0,
  };
}

/** Сравнение последней недели (до 7 дней) с предыдущей неделей (до 7 дней). */
export function getWeekComparison(state: GameState): WeekComparison {
  const all = state.days;
  const lastStart = Math.max(0, all.length - 7);
  const current = summarizeDays(all.slice(lastStart));
  const previous = lastStart > 0 ? summarizeDays(all.slice(Math.max(0, lastStart - 7), lastStart)) : null;
  const deltas = previous
    ? {
        revenue: current.revenue - previous.revenue,
        profit: current.profit - previous.profit,
        lostRevenue: current.lostRevenue - previous.lostRevenue,
        avgCheck: current.avgCheck - previous.avgCheck,
        units: current.units - previous.units,
      }
    : null;
  return { current, previous, deltas };
}

/** Подпись для погоды (для экспорта в UI). */
export function weatherLabel(weather: Weather): string {
  return `${WEATHER_LABELS[weather].emoji} ${WEATHER_LABELS[weather].label}`;
}

// ───────────────────────────── Цель и достижения ──────────────────────────────

/** Условия победы: сеть из трёх точек и накопленная операционная прибыль. */
export const GOAL = {
  stores: MAX_STORES,
  operatingProfit: 60000,
} as const;

export interface GoalCondition {
  id: string;
  label: string;
  current: string;
  need: string;
  currentValue: number;
  needValue: number;
  done: boolean;
}

export interface GoalStatus {
  reached: boolean;
  conditions: GoalCondition[];
  /** Доля выполнения цели от 0 до 1. */
  progress: number;
  profit: number;
  stores: number;
}

/** Текущее состояние цели «От ларька до сети». */
export function getGoal(state: GameState): GoalStatus {
  const stores = state.stores.length;
  const profit = computeTotals(state.operations).operatingProfit;
  const conditions: GoalCondition[] = [
    {
      id: 'stores',
      label: 'Точек в сети',
      current: `${stores} из ${GOAL.stores}`,
      need: `${GOAL.stores}`,
      currentValue: stores,
      needValue: GOAL.stores,
      done: stores >= GOAL.stores,
    },
    {
      id: 'profit',
      label: 'Операционная прибыль за всё время',
      current: money(profit),
      need: `≥ ${money(GOAL.operatingProfit)}`,
      currentValue: Math.max(0, profit),
      needValue: GOAL.operatingProfit,
      done: profit >= GOAL.operatingProfit,
    },
  ];
  const progress = conditions.reduce((sum, c) => sum + Math.min(1, c.currentValue / c.needValue), 0) / conditions.length;
  return { reached: conditions.every((c) => c.done), conditions, progress, profit, stores };
}

/** Отметить, что экран победы уже показан (повторно не открывается). */
export function markGoalCelebrated(state: GameState): GameState {
  if (state.goalCelebrated) return state;
  const draft = structuredClone(state);
  draft.goalCelebrated = true;
  return draft;
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
}

export const ACHIEVEMENT_DEFS: AchievementDef[] = [
  { id: 'first-day', title: 'Первый день', description: 'Прожить первый игровой день.' },
  { id: 'first-profit', title: 'В плюсе', description: 'Закрыть день с прибылью.' },
  { id: 'thousand', title: 'Первая тысяча', description: 'Накопить 1 000 ₽ прибыли за дни.' },
  { id: 'shop', title: 'Из ларька в магазин', description: 'Превратить ларёк в магазин.' },
  { id: 'chain', title: 'Своя сеть', description: 'Открыть три магазина.' },
  { id: 'perfect-day', title: 'Ни одного упущенного', description: 'Продавать весь день и не упустить ни одного покупателя из-за нехватки товара.' },
  { id: 'promo', title: 'Реклама работает', description: 'Провести день с промо-бюджетом.' },
  { id: 'learner', title: 'Модель учится', description: 'Получить первые корректировки коэффициентов спроса.' },
  { id: 'cashier', title: 'Полная касса', description: 'Накопить 50 000 ₽ в кассе.' },
  { id: 'goal', title: 'От ларька до сети', description: 'Выполнить оба условия цели игры.' },
];

export interface AchievementStatus extends AchievementDef {
  unlocked: boolean;
  unlockedDay: number | null;
}

/** Достижения и день, когда каждое из них было получено (или null). */
export function getAchievements(state: GameState): AchievementStatus[] {
  let firstProfit: number | null = null;
  let thousand: number | null = null;
  let perfect: number | null = null;
  let promo: number | null = null;
  let learner: number | null = null;
  let cashier: number | null = null;
  let cumulative = 0;
  for (const d of state.days) {
    cumulative += d.profit;
    if (firstProfit === null && d.profit > 0) firstProfit = d.day;
    if (thousand === null && cumulative >= 1000) thousand = d.day;
    const lost = d.stores.reduce((s, st) => s + st.lostUnits, 0);
    if (perfect === null && d.revenue > 0 && lost === 0) perfect = d.day;
    if (promo === null && d.marketingSpent > 0) promo = d.day;
    if (learner === null && d.adaptation.some((n) => n.status === 'updated')) learner = d.day;
    if (cashier === null && typeof d.cashEnd === 'number' && d.cashEnd >= 50000) cashier = d.day;
  }
  if (cashier === null && state.cash >= 50000) cashier = state.day;

  const expansionDays = state.operations.filter((op) => op.type === 'expansion').map((op) => op.day);
  const shopDay = expansionDays[0] ?? null;
  const chainDay = expansionDays.length >= 2 && state.stores.length >= 3 ? expansionDays[expansionDays.length - 1] : null;
  const goal = getGoal(state);
  const goalDay = goal.reached ? (state.days[state.days.length - 1]?.day ?? state.day) : null;

  const unlockedAt: Record<string, number | null> = {
    'first-day': state.days[0]?.day ?? null,
    'first-profit': firstProfit,
    thousand,
    shop: shopDay,
    chain: chainDay,
    'perfect-day': perfect,
    promo,
    learner,
    cashier,
    goal: goalDay,
  };
  return ACHIEVEMENT_DEFS.map((def) => {
    const day = unlockedAt[def.id] ?? null;
    return { ...def, unlocked: day !== null, unlockedDay: day };
  });
}

export interface AchievementHint {
  id: string;
  title: string;
  /** Чего не хватает до открытия – короткой фразой. */
  text: string;
  /** Числовой прогресс от 0 до 1. */
  progress: number;
}

/** Подсказки по ближайшим закрытым достижениям: что осталось сделать. */
export function getAchievementHints(state: GameState, limit = 3): AchievementHint[] {
  const achievements = getAchievements(state);
  const stores = state.stores.length;
  const expansions = state.operations.filter((op) => op.type === 'expansion').length;
  const cumulativeProfit = state.days.reduce((s, d) => s + d.profit, 0);
  const maxCash = Math.max(state.cash, ...state.days.map((d) => d.cashEnd ?? 0));
  const cleanDays = state.days.filter((d) => d.revenue > 0 && d.stores.every((st) => st.lostUnits === 0)).length;
  const goal = getGoal(state);

  const hints: AchievementHint[] = [];
  for (const a of achievements) {
    if (a.unlocked) continue;
    let text = a.description;
    let progress = 0;
    switch (a.id) {
      case 'first-day':
        text = `Проживите первый день: осталось ${1} дн.`;
        progress = 0;
        break;
      case 'first-profit':
        text = 'Закройте любой день с прибылью: пока прибыльных дней нет.';
        progress = 0;
        break;
      case 'thousand':
        text = `Накопите 1 000 ₽ прибыли за дни: уже ${money(Math.max(0, cumulativeProfit))} из ${money(1000)}.`;
        progress = clamp(Math.max(0, cumulativeProfit) / 1000, 0, 0.99);
        break;
      case 'shop':
        text = 'Превратите ларёк в магазин: накопите выручку и деньги на расширение.';
        progress = clamp(expansions / 1, 0, 0.99);
        break;
      case 'chain':
        text = `Откройте три магазина: сейчас ${stores} из ${GOAL.stores}.`;
        progress = clamp(stores / GOAL.stores, 0, 0.99);
        break;
      case 'perfect-day':
        text = 'Проведите день без единой упущенной продажи: поднимите запас или цель автозаказа.';
        progress = clamp(cleanDays / 1, 0, 0.99);
        break;
      case 'promo':
        text = state.stage === 'stall' ? 'Промо станет доступно после превращения ларька в магазин.' : 'Задайте промо-бюджет (например, 500 ₽) и откройте день.';
        progress = 0;
        break;
      case 'learner':
        text = 'Модель спроса уточнит коэффициенты после двух дней продаж по товару.';
        progress = clamp(state.adaptation.demandHistory.length > 0 ? 0.5 : 0, 0, 0.99);
        break;
      case 'cashier':
        text = `Накопите 50 000 ₽ в кассе: максимум был ${money(maxCash)}.`;
        progress = clamp(maxCash / 50000, 0, 0.99);
        break;
      case 'goal':
        text = `Цель игры: ${goal.conditions.map((c) => `${c.label.toLowerCase()} – ${c.current} из ${c.need}`).join('; ')}.`;
        progress = clamp(goal.progress, 0, 0.99);
        break;
      default:
        break;
    }
    hints.push({ id: a.id, title: a.title, text, progress });
  }
  return hints.sort((x, y) => y.progress - x.progress).slice(0, limit);
}

// ───────────────────────── Объяснение итогов дня ──────────────────────────────

export type ExplainTone = 'pos' | 'neg' | 'neutral';

export interface DayDriver {
  label: string;
  text: string;
  tone: ExplainTone;
}

export interface DayExplanation {
  day: number;
  tone: 'up' | 'down' | 'flat' | 'first';
  headline: string;
  drivers: DayDriver[];
}

function signedUnits(n: number): string {
  return n > 0 ? `+${n}` : `−${Math.abs(n)}`;
}

function revTone(diff: number): ExplainTone {
  return diff > 0 ? 'pos' : diff < 0 ? 'neg' : 'neutral';
}

/** Человеческое объяснение итогов дня: что изменилось и почему. */
export function explainDay(state: GameState, day: number): DayExplanation | null {
  const idx = state.days.findIndex((d) => d.day === day);
  if (idx < 0) return null;
  const d = state.days[idx];
  const prev = idx > 0 ? state.days[idx - 1] : null;
  const units = d.stores.reduce((s, st) => s + st.unitsSold, 0);
  const lostUnits = d.stores.reduce((s, st) => s + st.lostUnits, 0);
  const lostRevenue = d.stores.reduce((s, st) => s + st.lostRevenue, 0);
  const drivers: DayDriver[] = [];

  // 1. Прибыль и выручка.
  let tone: DayExplanation['tone'] = 'first';
  let headline: string;
  if (!prev) {
    tone = d.profit > 0 ? 'up' : d.profit < 0 ? 'down' : 'flat';
    headline = `Первый день: выручка ${money(d.revenue)}, прибыль ${signedMoney(d.profit)}.`;
    drivers.push({
      label: 'Продажи',
      text: `Выручка ${money(d.revenue)}, продано ${units} шт. по средней цене ${units > 0 ? money(Math.round(d.revenue / units)) : '–'}.`,
      tone: revTone(d.revenue),
    });
  } else {
    const diff = d.profit - prev.profit;
    if (Math.abs(diff) < 0.5) {
      tone = 'flat';
      headline = `Прибыль не изменилась: ${signedMoney(d.profit)} (выручка ${signedMoney(d.revenue - prev.revenue)}).`;
    } else {
      tone = diff > 0 ? 'up' : 'down';
      const pct = prev.profit !== 0 ? ` (${diff > 0 ? '+' : '−'}${Math.abs(Math.round((diff / Math.abs(prev.profit)) * 100))}%)` : '';
      headline = `Прибыль ${diff > 0 ? 'выросла' : 'снизилась'} на ${money(Math.abs(diff))}${pct} к прошлому дню: ${signedMoney(prev.profit)} → ${signedMoney(d.profit)}.`;
    }
    const revDiff = d.revenue - prev.revenue;
    const prevUnits = prev.stores.reduce((s, st) => s + st.unitsSold, 0);
    const unitDiff = units - prevUnits;
    drivers.push({
      label: 'Продажи',
      text: `Выручка ${signedMoney(revDiff)} к прошлому дню, продано ${units} шт. (${signedUnits(unitDiff)} шт.) по средней цене ${units > 0 ? money(Math.round(d.revenue / units)) : '–'}.`,
      tone: revTone(revDiff),
    });
  }

  // 2. Погода и день недели.
  const factors = PRODUCTS.filter((p) => isProductAvailable(state.stage, p.id))
    .map((p) => ({ name: p.name, f: weatherFactor(p.id, d.weather) }))
    .filter((x) => Math.abs(x.f - 1) > 0.001);
  const weatherText = factors.length
    ? `Погода «${WEATHER_LABELS[d.weather].label}»: ${factors.map((x) => `${x.name} ×${x.f.toFixed(2).replace('.', ',')}`).join(', ')}.`
    : `Погода «${WEATHER_LABELS[d.weather].label}» не дала заметного сдвига спроса.`;
  drivers.push({
    label: 'Погода',
    text: `${d.weekday}, ${weatherText}`,
    tone: factors.some((x) => x.f > 1) ? 'pos' : 'neutral',
  });

  // 3. Промо.
  if (d.marketingSpent > 0) {
    drivers.push({
      label: 'Промо',
      text: `На промо потрачено ${money(d.marketingSpent)} – это расход дня, который увеличивает спрос на товары.`,
      tone: prev && d.marketingSpent > prev.marketingSpent ? 'neg' : 'neutral',
    });
  }

  // 4. Дефицит.
  if (lostUnits > 0) {
    drivers.push({
      label: 'Дефицит',
      text: `Из-за нехватки товара упущено ${lostUnits} шт. примерно на ${money(lostRevenue)} выручки. Часть этих денег могла бы стать прибылью.`,
      tone: 'neg',
    });
  } else if (d.revenue > 0) {
    drivers.push({ label: 'Запас', text: 'Хватило товара на весь спрос: ни один покупатель не ушёл из-за пустой полки.', tone: 'pos' });
  }

  // 5. Постоянные расходы.
  drivers.push({
    label: 'Аренда',
    text: `Аренда за день – ${money(d.rent)}, себестоимость проданного товара – ${money(d.cogs)}.`,
    tone: 'neutral',
  });

  // 6. Адаптация.
  const updated = d.adaptation.filter((n) => n.status === 'updated').length;
  if (updated > 0) {
    drivers.push({
      label: 'Адаптация',
      text: `Модель спроса уточнила коэффициенты по ${updated} тов. – это повлияет только на будущие дни.`,
      tone: 'neutral',
    });
  }

  return { day, tone, headline, drivers };
}

// ──────────────────────────────── Подсказки ───────────────────────────────────

/** Одна контекстная подсказка «что делать дальше» по последнему дню. */
export function getHint(state: GameState): string | null {
  const last = state.days[state.days.length - 1];
  if (!last) {
    return 'Сначала загляните в «Товары и остатки» и поправьте цены или закупку, если нужно, а затем нажмите «Открыть день 1».';
  }
  const lostUnits = last.stores.reduce((s, st) => s + st.lostUnits, 0);
  const lostRevenue = last.stores.reduce((s, st) => s + st.lostRevenue, 0);
  if (lostUnits > 0 && last.day === state.day - 1) {
    return `За день ${last.day} из-за нехватки товара упущено ${lostUnits} шт. примерно на ${money(lostRevenue)}. Поднимите целевой остаток в автозаказе или закупите товар вручную.`;
  }
  // Пустая полка по доступному товару.
  for (const store of state.stores) {
    for (const p of PRODUCTS) {
      if (!isProductAvailable(state.stage, p.id)) continue;
      if ((store.inventory[p.id] ?? 0) <= 0 && state.automation.target > 0) {
        return `В «${store.name}» закончился товар «${p.name}». Закажите его вручную или проверьте правило автозаказа.`;
      }
    }
  }
  const next = getNextExpansion(state);
  if (next && next.hasRevenue && !next.canAfford) {
    return `До шага «${next.title}» не хватает ${money(Math.max(0, next.cost - state.cash))}: не выводите деньги из кассы и проживите ещё немного дней.`;
  }
  if (next && !next.hasRevenue) {
    return `Для шага «${next.title}» нужна накопленная выручка ${money(next.minRevenue)} – сейчас ${money(next.revenue)}. Продавайте больше: цены, запас и промо в помощь.`;
  }
  if (last.day === state.day - 1 && last.profit < 0) {
    return `День ${last.day} закрылся с убытком ${money(last.profit)}. Проверьте цены: слишком низкая наценка или пустые полки съедают прибыль.`;
  }
  if (state.stage !== 'stall' && state.marketingBudget === 0 && last.day === state.day - 1 && last.day >= 2) {
    return 'Промо-бюджет 500–1000 ₽ на день поднимает спрос. Включите его и посмотрите, окупается ли прибавка к выручке.';
  }
  return null;
}

export type { Operation };
