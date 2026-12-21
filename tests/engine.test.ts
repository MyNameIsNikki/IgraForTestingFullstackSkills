import { describe, expect, it } from 'vitest';
import {
  EXPANSIONS,
  INITIAL_CASH,
  INITIAL_INVENTORY,
  INITIAL_WEIGHTS,
  PRODUCTS,
  PRODUCT_BY_ID,
} from '../src/game/catalog';
import {
  computeTotals,
  createInitialState,
  expandToShop,
  filterOpsByPeriod,
  forecastUpcomingDay,
  getAutomationPreview,
  getAvailableProducts,
  getLastActiveDay,
  getMaxAffordable,
  getNextExpansion,
  initialInventoryValue,
  inventoryValue,
  manualPurchase,
  openNextStore,
  reconcile,
  resetAdaptation,
  selectStore,
  setAutomationRule,
  setMarketingBudget,
  simulateDay,
  simulateDays,
  totalRevenue,
  totalWithdrawn,
  updatePrice,
  withdraw,
  type PeriodKey,
} from '../src/game/engine';
import type { GameState } from '../src/game/types';

function totalStock(state: GameState, productId: string): number {
  return state.stores.reduce((s, st) => s + (st.inventory[productId] ?? 0), 0);
}

function expectBalanced(state: GameState, period: PeriodKey = 'all') {
  const rec = reconcile(state, period);
  const ops = filterOpsByPeriod(state.operations, period, rec.refDay);
  const sum = ops.reduce((s, op) => s + op.amount, 0);
  expect(rec.totals.netCashFlow).toBe(sum);
  expect(rec.cashDiscrepancy).toBe(0);
  expect(rec.identityDiscrepancy).toBe(0);
  expect(rec.balanced).toBe(true);
  expect(rec.cashDelta).toBe(rec.totals.netCashFlow);
  expect(rec.identityRight).toBe(rec.cashDelta);
  // Последовательность кассы: каждая следующая операция начинается с остатка предыдущей.
  for (let i = 1; i < state.operations.length; i++) {
    expect(state.operations[i].cashBefore).toBe(state.operations[i - 1].cashAfter);
  }
  expect(rec.cashEnd).toBe(state.cash);
  // Касса никогда не отрицательна.
  for (const op of state.operations) {
    expect(op.cashAfter).toBeGreaterThanOrEqual(0);
    expect(op.cashBefore).toBeGreaterThanOrEqual(0);
  }
  return rec;
}

describe('Начальное состояние', () => {
  it('стартует с ларька, начальной кассы и запаса', () => {
    const s = createInitialState(42);
    expect(s.stage).toBe('stall');
    expect(s.day).toBe(1);
    expect(s.cash).toBe(INITIAL_CASH);
    expect(s.stores).toHaveLength(1);
    expect(s.stores[0].format).toBe('stall');
    expect(s.stores[0].inventory.water).toBe(INITIAL_INVENTORY.water);
    expect(s.stores[0].prices.water).toBe(PRODUCT_BY_ID.water.basePrice);
    expect(inventoryValue(s)).toBe(initialInventoryValue());
    expect(s.operations).toHaveLength(0);
  });

  it('детерминирован при одинаковом seed', () => {
    const a = simulateDays(createInitialState(7), 5);
    const b = simulateDays(createInitialState(7), 5);
    expect(a).toEqual(b);
  });
});

describe('Ручные операции', () => {
  it('поставка увеличивает запас и уменьшает деньги, сохраняя детали операции', () => {
    const s0 = createInitialState();
    const res = manualPurchase(s0, 'store-1', 'water', 10);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const s = res.state;
    expect(s.cash).toBe(INITIAL_CASH - 10 * 22);
    expect(s.stores[0].inventory.water).toBe(INITIAL_INVENTORY.water + 10);
    const op = s.operations[0];
    expect(op.type).toBe('purchase');
    expect(op.source).toBe('manual');
    expect(op.storeId).toBe('store-1');
    expect(op.amount).toBe(-220);
    expect(op.cashBefore).toBe(5000);
    expect(op.cashAfter).toBe(4780);
    expect(op.day).toBe(1);
    expect(op.items[0]).toMatchObject({
      productId: 'water',
      qty: 10,
      unitPrice: 22,
      stockBefore: 40,
      stockAfter: 50,
      amount: 220,
    });
    expect(s0.cash).toBe(INITIAL_CASH); // исходное состояние не мутировано
    expect(s0.operations).toHaveLength(0);
  });

  it('нельзя купить товар, закрытый на текущем этапе', () => {
    const s0 = createInitialState();
    const res = manualPurchase(s0, 'store-1', 'milk', 5);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/следующем этапе/);
  });

  it('при нехватке денег объясняет отказ и подсказывает максимум', () => {
    const s0 = { ...createInitialState(), cash: 100 };
    const res = manualPurchase(s0, 'store-1', 'water', 10); // 220 ₽
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toMatch(/Не хватает 120 ₽/);
      expect(res.error).toMatch(/не более 4 шт/);
    }
    expect(getMaxAffordable(100, 22)).toBe(4);
    // На максимально доступное количество покупка проходит.
    const max = manualPurchase(s0, 'store-1', 'water', 4);
    expect(max.ok).toBe(true);
    if (max.ok) {
      expect(max.state.cash).toBe(100 - 88);
      expect(max.state.operations[0].amount).toBe(-88);
    }
  });

  it('нулевое и дробное количество отклоняются', () => {
    const s0 = createInitialState();
    expect(manualPurchase(s0, 'store-1', 'water', 0).ok).toBe(false);
    expect(manualPurchase(s0, 'store-1', 'water', 2.5).ok).toBe(false);
    expect(manualPurchase(s0, 'store-1', 'water', -3).ok).toBe(false);
  });

  it('цены хранятся по каждому магазину отдельно, некорректная цена отклоняется', () => {
    let s = createInitialState();
    const res = updatePrice(s, 'store-1', 'water', 55);
    expect(res.ok).toBe(true);
    if (res.ok) s = res.state;
    expect(s.stores[0].prices.water).toBe(55);
    expect(s.stores[0].prices.bread).toBe(35);
    expect(updatePrice(s, 'store-1', 'water', 0).ok).toBe(false);
    expect(updatePrice(s, 'store-1', 'water', 12.5).ok).toBe(false);
    expect(updatePrice(s, 'store-1', 'milk', 70).ok).toBe(false);
    // Изменение цены не создаёт операцию и не двигает деньги.
    expect(s.operations).toHaveLength(0);
    expect(s.cash).toBe(INITIAL_CASH);
  });

  it('вывод владельцу уменьшает кассу и учитывается отдельно от расходов', () => {
    const s0 = createInitialState();
    const res = withdraw(s0, 1500);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const s = res.state;
    expect(s.cash).toBe(INITIAL_CASH - 1500);
    expect(totalWithdrawn(s)).toBe(1500);
    const op = s.operations[0];
    expect(op.type).toBe('withdrawal');
    expect(op.storeId).toBeNull();
    expect(op.amount).toBe(-1500);
    expect(op.cashBefore).toBe(5000);
    expect(op.cashAfter).toBe(3500);
    const rec = expectBalanced(s);
    expect(rec.totals.withdrawals).toBe(1500);
    expect(rec.totals.netProfit).toBe(0); // вывод не является расходом периода
    expect(reconcile(s, 'all').lifetimeWithdrawn).toBe(1500);
    // Нельзя забрать больше, чем есть в кассе.
    expect(withdraw(s, 3501).ok).toBe(false);
    expect(withdraw(s, 0).ok).toBe(false);
  });
});

describe('Симуляция дня: продажи, остатки, деньги', () => {
  it('продажа уменьшает запас и увеличивает деньги; аренда списывается', () => {
    const base = createInitialState(1);
    const start = { ...base, todayWeather: 'cloudy' as const, automation: { enabled: false, threshold: 10, target: 30 } };
    const s = simulateDay(start);
    const summary = s.days[0];
    expect(summary.day).toBe(1);
    expect(summary.weather).toBe('cloudy');
    expect(s.day).toBe(2);
    expect(summary.revenue).toBeGreaterThan(0);

    const sales = s.operations.filter((op) => op.type === 'sale');
    expect(sales.length).toBeGreaterThan(0);
    for (const op of sales) {
      expect(op.items).toHaveLength(1);
      const item = op.items[0];
      const product = PRODUCT_BY_ID[item.productId];
      expect(op.amount).toBe(item.qty * item.unitPrice);
      expect(item.unitPrice).toBe(product.basePrice);
      expect(item.cost).toBe(item.qty * product.cost);
      expect(item.stockAfter).toBe(item.stockBefore - item.qty);
      expect(item.stockAfter).toBeGreaterThanOrEqual(0);
    }

    const rent = s.operations.filter((op) => op.type === 'rent');
    expect(rent).toHaveLength(1);
    expect(rent[0].amount).toBe(-250);

    expect(s.cash).toBe(INITIAL_CASH + summary.revenue - summary.rent - summary.marketing);
    for (const p of PRODUCTS) {
      const bought = p.id === 'water' || p.id === 'bread' || p.id === 'chocolate' ? INITIAL_INVENTORY[p.id] : 0;
      const sold = sales.flatMap((o) => o.items).filter((i) => i.productId === p.id).reduce((n, i) => n + i.qty, 0);
      expect(totalStock(s, p.id)).toBe(bought - sold);
    }
    const rec = expectBalanced(s);
    expect(rec.totals.revenue).toBe(summary.revenue);
    expect(rec.totals.cogs).toBe(summary.cogs);
    expect(rec.totals.rent).toBe(250);
    expect(rec.totals.netProfit).toBe(summary.profit);
    expect(rec.inventoryDelta).toBe(-summary.cogs);
    // Новый день, новая погода в состоянии.
    expect(s.days).toHaveLength(1);
  });

  it('нельзя продать товар, которого нет: продажи ограничены остатком', () => {
    const base = createInitialState(3);
    const start: GameState = {
      ...base,
      todayWeather: 'cloudy',
      automation: { enabled: false, threshold: 10, target: 30 },
      stores: [
        {
          ...base.stores[0],
          inventory: Object.fromEntries(PRODUCTS.map((p) => [p.id, p.id === 'water' ? 1 : 0])),
        },
      ],
    };
    const s = simulateDay(start);
    const sales = s.operations.filter((op) => op.type === 'sale');
    expect(sales.every((op) => op.items[0].productId === 'water')).toBe(true);
    expect(sales.reduce((n, op) => n + op.items[0].qty, 0)).toBeLessThanOrEqual(1);
    expect(totalStock(s, 'bread')).toBe(0);
    expect(totalStock(s, 'chocolate')).toBe(0);
    const waterResult = s.days[0].stores[0].products.find((p) => p.productId === 'water')!;
    expect(waterResult.sold).toBe(1);
    expect(waterResult.lost).toBeGreaterThanOrEqual(0);
    // Все товары с нулевым остатком помечаются как распроданные (день исключается из обучения).
    expect(s.days[0].adaptation.every((n) => n.status === 'skipped' || n.status === 'no_data')).toBe(true);
    expectBalanced(s);
  });

  it('если товара нет и спрос нулевой, продажа всё равно не создаётся', () => {
    const base = createInitialState(5);
    const start: GameState = {
      ...base,
      automation: { enabled: false, threshold: 10, target: 30 },
      stores: [
        {
          ...base.stores[0],
          inventory: Object.fromEntries(PRODUCTS.map((p) => [p.id, 0])),
        },
      ],
    };
    const s = simulateDay(start);
    expect(s.operations.filter((op) => op.type === 'sale')).toHaveLength(0);
    expect(s.cash).toBe(INITIAL_CASH - 250); // только аренда
    expect(s.days[0].stores[0].lostUnits).toBeGreaterThan(0);
    expectBalanced(s);
  });
});

describe('Автозаказ', () => {
  it('срабатывает при низком остатке и фиксирует, что изменилось', () => {
    const base = createInitialState();
    const start: GameState = {
      ...base,
      stores: [{ ...base.stores[0], inventory: { ...base.stores[0].inventory, water: 5 } }],
      automation: { enabled: true, threshold: 10, target: 30 },
    };
    const s = simulateDay(start);
    const events = s.automationLog.filter((e) => e.productId === 'water');
    expect(events).toHaveLength(1);
    const ev = events[0];
    expect(ev.status).toBe('ok');
    expect(ev.stockBefore).toBe(5);
    expect(ev.stockAfter).toBe(30);
    expect(ev.boughtQty).toBe(25);
    expect(ev.cost).toBe(25 * 22);
    expect(ev.day).toBe(1);
    expect(ev.message).toMatch(/заказано 25 шт/);

    const autoOp = s.operations.find((op) => op.type === 'purchase' && op.source === 'auto' && op.items[0].productId === 'water')!;
    expect(autoOp.items[0]).toMatchObject({ qty: 25, stockBefore: 5, stockAfter: 30, unitPrice: 22 });
    expect(autoOp.amount).toBe(-550);
    expect(autoOp.note).toMatch(/Автозаказ/);
    expect(s.days[0].autoEvents).toBeGreaterThanOrEqual(1);
    expect(s.days[0].autoSpent).toBe(s.automationLog.reduce((n, e) => n + e.cost, 0));
    // Автозаказ идёт до продаж: продажа воды уже от остатка 30.
    const sale = s.operations.find((op) => op.type === 'sale' && op.items[0].productId === 'water')!;
    expect(sale.items[0].stockBefore).toBe(30);
    expect(sale.cashBefore).toBeGreaterThanOrEqual(0);
    expectBalanced(s);
  });

  it('при нехватке денег покупает частично или пропускает и объясняет причину', () => {
    const base = createInitialState();
    const start: GameState = {
      ...base,
      cash: 100,
      marketingBudget: 0,
      automation: { enabled: true, threshold: 100, target: 1000 },
      stores: [
        {
          ...base.stores[0],
          inventory: Object.fromEntries(PRODUCTS.map((p) => [p.id, 0])),
        },
      ],
    };
    const preview = getAutomationPreview(start);
    expect(preview[0]).toMatchObject({ productId: 'water', status: 'partial', plannedQty: 4, cost: 88 });
    expect(preview[1]).toMatchObject({ productId: 'bread', status: 'skipped', plannedQty: 0 });

    const s = simulateDay(start);
    expect(s.automationLog).toHaveLength(3); // water, bread, chocolate
    const water = s.automationLog.find((e) => e.productId === 'water')!;
    const bread = s.automationLog.find((e) => e.productId === 'bread')!;
    expect(water.status).toBe('partial');
    expect(water.boughtQty).toBe(4);
    expect(water.missingCash).toBe(1000 * 22 - 4 * 22);
    expect(water.message).toMatch(/Куплено 4 шт/);
    expect(bread.status).toBe('skipped');
    expect(bread.boughtQty).toBe(0);
    expect(bread.message).toMatch(/Заказ пропущен/);
    expect(bread.stockAfter).toBe(0);
    expect(s.cash).toBeGreaterThanOrEqual(0);
    // Вода закуплена (4 шт) и продана в тот же день, выручка и аренда отразились в кассе.
    const sale = s.operations.find((op) => op.type === 'sale')!;
    expect(sale.items[0].productId).toBe('water');
    expect(sale.items[0].qty).toBeLessThanOrEqual(4);
    expect(expectBalanced(s).balanced).toBe(true);
  });

  it('выключенное правило не создаёт событий и закупок', () => {
    const base = createInitialState();
    const start: GameState = {
      ...base,
      stores: [{ ...base.stores[0], inventory: Object.fromEntries(PRODUCTS.map((p) => [p.id, 0])) }],
      automation: { enabled: false, threshold: 100, target: 200 },
    };
    expect(getAutomationPreview(start)).toHaveLength(0);
    const s = simulateDay(start);
    expect(s.automationLog).toHaveLength(0);
    expect(s.operations.filter((op) => op.source === 'auto')).toHaveLength(0);
    expect(s.days[0].autoEvents).toBe(0);
  });

  it('валидация правила: цель должна быть больше порога', () => {
    const s = createInitialState();
    expect(setAutomationRule(s, { enabled: true, threshold: 30, target: 30 }).ok).toBe(false);
    expect(setAutomationRule(s, { enabled: true, threshold: 20, target: 40 }).ok).toBe(true);
    expect(setAutomationRule(s, { enabled: true, threshold: -1, target: 40 }).ok).toBe(false);
    expect(setAutomationRule(s, { enabled: true, threshold: 5, target: 0 }).ok).toBe(false);
  });
});

describe('Этапы развития', () => {
  /** Простая стратегия: автозаказ пополняет полки, развитие – как только доступно. */
  function play(state: GameState, maxDays: number, log?: string[]): GameState {
    let s = state;
    let days = 0;
    while (days < maxDays) {
      const step = getNextExpansion(s);
      if (step && step.available) {
        const res = step.id === 'toShop' ? expandToShop(s) : openNextStore(s);
        if (res.ok) {
          s = res.state;
          log?.push(`День ${s.day}: ${step.id} за ${step.cost} ₽, касса ${s.cash} ₽, этап ${s.stage}, точек ${s.stores.length}`);
          continue;
        }
      }
      s = simulateDays(s, 1);
      days++;
      log?.push(
        `День ${s.day - 1}: выручка ${s.days[s.days.length - 1].revenue}, прибыль ${s.days[s.days.length - 1].profit}, касса ${s.cash}, всего выручки ${totalRevenue(s)}, точек ${s.stores.length}, этап ${s.stage}`,
      );
    }
    return s;
  }

  it('ларёк превращается в магазин, затем открываются второй и третий магазины', () => {
    const log: string[] = [];
    let s = createInitialState(20261221);
    s = { ...s, automation: { enabled: true, threshold: 10, target: 35 } };

    // До выполнения условий расширение недоступно.
    expect(getNextExpansion(s)!.id).toBe('toShop');
    expect(expandToShop(s).ok).toBe(false);
    expect(openNextStore(s).ok).toBe(false);

    s = play(s, 80, log);
    // (Отладочный вывод убран; лог стратегии доступен в истории теста.)
    expect(s.stage).toBe('chain');
    expect(s.stores).toHaveLength(3);
    expect(getNextExpansion(s)).toBeNull();
    // Новая точка начинает с нулевого запаса.
    expect(s.stores[2].inventory.water).toBe(0);
    // Кофе доступен только в сети.
    expect(openNextStore(s).ok).toBe(false);
    expect(expandToShop(s).ok).toBe(false);
    expect(totalRevenue(s)).toBeGreaterThanOrEqual(EXPANSIONS.store3.minRevenue);
    expectBalanced(s);
  });
});

describe('Адаптация модели спроса', () => {
  it('веса меняются по накопленным продажам, история содержит сигналы', () => {
    let s = createInitialState(11);
    s = { ...s, automation: { enabled: true, threshold: 15, target: 60 } };
    const before = structuredClone(s.adaptation.weights);
    s = simulateDays(s, 12);
    const changed = PRODUCTS.filter((p) => {
      const w = s.adaptation.weights[p.id];
      const b = before[p.id];
      return w.popularity !== b.popularity || w.priceSensitivity !== b.priceSensitivity || w.marketingEffect !== b.marketingEffect;
    });
    expect(changed.length).toBeGreaterThan(0);
    expect(s.adaptation.history.length).toBeGreaterThan(0);
    expect(s.adaptation.demandHistory.length).toBeGreaterThan(0);
    for (const h of s.adaptation.history) {
      expect(h.newValue).not.toBe(h.oldValue);
      expect(h.signal).toMatch(/Факт/);
      expect(h.day).toBeGreaterThanOrEqual(1);
    }
    // Все веса в допустимых границах.
    for (const p of PRODUCTS) {
      const w = s.adaptation.weights[p.id];
      expect(w.priceSensitivity).toBeGreaterThanOrEqual(0.3);
      expect(w.priceSensitivity).toBeLessThanOrEqual(3);
      expect(w.popularity).toBeGreaterThanOrEqual(0.55);
      expect(w.popularity).toBeLessThanOrEqual(1.7);
      expect(w.marketingEffect).toBeGreaterThanOrEqual(0);
      expect(w.marketingEffect).toBeLessThanOrEqual(1.5);
    }
  });

  it('адаптация меняет будущий прогноз, но не трогает проведённые операции', () => {
    let s = createInitialState(11);
    s = { ...s, automation: { enabled: true, threshold: 15, target: 60 } };
    // Небольшая предыстория, затем меняем цены и промо, чтобы получить выраженные сигналы.
    s = simulateDays(s, 5);
    const opsBefore = structuredClone(s.operations);
    for (const p of getAvailableProducts(s.stage)) {
      const res = updatePrice(s, 'store-1', p.id, Math.round(p.basePrice * 1.25));
      expect(res.ok).toBe(true);
      if (res.ok) s = res.state;
    }
    s = simulateDays(s, 10);

    const forecastBeforeReset = forecastUpcomingDay(s);
    const weightsChanged = structuredClone(s.adaptation.weights);
    const historyLen = s.adaptation.history.length;
    expect(historyLen).toBeGreaterThan(0);
    // Старые операции не изменились после дней адаптации.
    expect(s.operations.slice(0, opsBefore.length)).toEqual(opsBefore);

    // Сброс адаптации: веса – начальные, история пуста, операции и цены – нет.
    const opsSnapshot = structuredClone(s.operations);
    const s2 = resetAdaptation(s);
    expect(s2.adaptation.resetCount).toBe(1);
    expect(s2.adaptation.lastResetDay).toBe(s.day);
    expect(s2.adaptation.history).toHaveLength(0);
    expect(s2.adaptation.demandHistory).toHaveLength(0);
    for (const p of PRODUCTS) expect(s2.adaptation.weights[p.id]).toEqual(INITIAL_WEIGHTS);
    expect(s2.operations).toEqual(opsSnapshot);
    expect(s2.cash).toBe(s.cash);
    expect(totalRevenue(s2)).toBe(totalRevenue(s));
    expect(s2.stores[0].prices).toEqual(s.stores[0].prices);
    const forecastAfterReset = forecastUpcomingDay(s2);
    expect(forecastAfterReset).not.toEqual(forecastBeforeReset);
    expect(forecastAfterReset.some((row, i) => Math.abs(row.expectedTotal - forecastBeforeReset[i].expectedTotal) > 1e-6)).toBe(true);
    // После сброса адаптация снова накапливается с нуля.
    const s3 = simulateDays(s2, 3);
    expect(s3.adaptation.history.length).toBeGreaterThan(0);
    expect(s3.operations.slice(0, opsSnapshot.length)).toEqual(opsSnapshot);
    expect(weightsChanged).not.toEqual(INITIAL_WEIGHTS);
  });

  it('день с нехваткой товара исключается из обучения', () => {
    let s = createInitialState(2);
    s = { ...s, automation: { enabled: false, threshold: 10, target: 30 } };
    const stockBefore = structuredClone(s.adaptation.weights);
    s = simulateDay(s);
    // На старте запаса хватает, но даже если случился дефицит – по каждому товару есть отметка.
    expect(s.days[0].adaptation.length).toBe(3);
    for (const note of s.days[0].adaptation) {
      const point = s.adaptation.demandHistory.find((d) => d.day === 1 && d.productId === note.productId)!;
      if (point.stockout) {
        expect(note.status).toBe('skipped');
        expect(s.adaptation.weights[note.productId]).toEqual(stockBefore[note.productId]);
      } else {
        expect(['updated', 'no_data']).toContain(note.status);
      }
    }
  });
});

describe('Учёт, периоды и сверка', () => {
  function scenario(): GameState {
    let s = createInitialState(20261221);
    s = { ...s, automation: { enabled: true, threshold: 12, target: 45 } };
    const buy = manualPurchase(s, 'store-1', 'water', 10);
    if (buy.ok) s = buy.state;
    const w = withdraw(s, 700);
    if (w.ok) s = w.state;
    s = simulateDays(s, 6);
    if (getNextExpansion(s)?.available) {
      const r = expandToShop(s);
      if (r.ok) s = r.state;
    }
    const w2 = withdraw(s, 500);
    if (w2.ok) s = w2.state;
    const m = setMarketingBudget(s, 500);
    if (m.ok) s = m.state;
    s = simulateDays(s, 5);
    return s;
  }

  it('итоги за периоды сходятся с операциями и деньгами', () => {
    const s = scenario();
    expect(s.operations.length).toBeGreaterThan(30);
    for (const period of ['all', 'day', '7', '30'] as PeriodKey[]) {
      const rec = expectBalanced(s, period);
      expect(rec.opsCount).toBe(filterOpsByPeriod(s.operations, period, getLastActiveDay(s)).length);
    }
    const all = reconcile(s, 'all');
    expect(all.cashStart).toBe(INITIAL_CASH);
    expect(all.inventoryStart).toBe(initialInventoryValue());
    expect(all.capitalEnd).toBe(all.capitalStart + all.totals.netProfit - all.totals.withdrawals);
    expect(all.totals.withdrawals).toBe(totalWithdrawn(s));
    expect(all.lifetimeWithdrawn).toBe(1200);
    expect(all.lifetimeRevenue).toBe(totalRevenue(s));
    expect(all.totals.revenue).toBe(totalRevenue(s));
    expect(all.totals.expansion).toBe(EXPANSIONS.toShop.cost);
    expect(all.totals.rent).toBeGreaterThan(0);
    // Закупки – не расход периода: прибыль не зависит от закупок напрямую.
    expect(all.totals.netProfit).toBe(all.totals.revenue - all.totals.cogs - all.totals.rent - all.totals.marketing - all.totals.expansion);
    // Деньги владельца не смешиваются с деньгами магазина.
    expect(reconcile(s, 'all').cashEnd).toBe(s.cash);
    expect(s.cash).toBeLessThan(all.totals.revenue + INITIAL_CASH);
  });

  it('покупка и вывод в текущем (ещё не прожитом) дне видны в отчёте за последний день', () => {
    let s = createInitialState(5);
    s = simulateDays(s, 2);
    const before = s.cash;
    const buy = manualPurchase(s, 'store-1', 'water', 5);
    if (buy.ok) s = buy.state;
    const w = withdraw(s, 300);
    if (w.ok) s = w.state;
    const rec = reconcile(s, 'day');
    expect(rec.totals.purchases).toBe(5 * 22);
    expect(rec.totals.withdrawals).toBe(300);
    expect(rec.totals.netProfit).toBe(0);
    expect(rec.cashDelta).toBe(-110 - 300);
    expect(rec.cashStart).toBe(before);
    expect(rec.balanced).toBe(true);
    expect(rec.totals.revenue).toBe(0);
  });

  it('итоги за 7 дней включают ровно последние 7 игровых дней', () => {
    let s = createInitialState(9);
    s = { ...s, automation: { enabled: true, threshold: 15, target: 40 } };
    s = simulateDays(s, 12);
    const ref = getLastActiveDay(s);
    const ops7 = filterOpsByPeriod(s.operations, '7', ref);
    expect(ops7.length).toBeGreaterThan(0);
    expect(Math.min(...ops7.map((o) => o.day))).toBe(ref - 6);
    expect(Math.max(...ops7.map((o) => o.day))).toBe(ref);
    const totals = computeTotals(ops7);
    expect(totals.revenue).toBeGreaterThan(0);
    expect(reconcile(s, '7').balanced).toBe(true);
  });
});

describe('Большой поток операций', () => {
  it('14 дней подряд создают большой поток операций, сверка сходится', () => {
    let s = createInitialState(77);
    s = { ...s, automation: { enabled: true, threshold: 12, target: 40 } };
    s = simulateDays(s, 14);
    const before = s.operations.length;
    // Копим на расширение честно, проживая дни, затем превращаем ларёк в магазин
    // и прогоняем ещё 14 дней: товаров и строк становится больше.
    let guard = 0;
    while (!(getNextExpansion(s)?.available) && guard < 40) {
      s = simulateDays(s, 1);
      guard++;
    }
    const up = expandToShop(s);
    expect(up.ok).toBe(true);
    if (up.ok) s = up.state;
    s = simulateDays(s, 14);
    expect(s.operations.length - before).toBeGreaterThan(120);
    expect(s.day).toBeGreaterThanOrEqual(29);
    expectBalanced(s);
    const sales = s.operations.filter((o) => o.type === 'sale');
    expect(sales.length).toBeGreaterThan(30);
    // Все операции – с днём, магазином, суммами и остатками до/после.
    for (const op of s.operations) {
      expect(op.day).toBeGreaterThanOrEqual(1);
      expect(op.type).toBeTruthy();
      expect(typeof op.storeName).toBe('string');
      expect(Number.isFinite(op.amount)).toBe(true);
      expect(op.cashAfter - op.cashBefore).toBe(op.amount);
      for (const item of op.items) {
        expect(item.stockAfter).toBe(item.stockBefore + (op.type === 'purchase' ? item.qty : -item.qty));
      }
    }
  });
});

describe('Вспомогательные функции', () => {
  it('selectStore переключает активный магазин только на существующий', () => {
    const s = createInitialState();
    expect(selectStore(s, 'store-1')).toBe(s);
    expect(selectStore(s, 'nope').activeStoreId).toBe('store-1');
  });
});
