import { describe, expect, it } from 'vitest';
import {
  GOAL,
  computeTotals,
  createInitialState,
  expandToShop,
  explainDay,
  getAchievementHints,
  getAchievements,
  getGoal,
  getHint,
  getNextExpansion,
  getSalesAnalytics,
  manualPurchase,
  markGoalCelebrated,
  openNextStore,
  reconcile,
  resetAdaptation,
  selectStore,
  setAutomationRule,
  setMarketingBudget,
  simulateDays,
  updatePrice,
  whatIfPrice,
  withdraw,
  getAvailableProducts,
  FORECAST_SAFETY,
  buildFinancialReport,
  filterOpsByPeriod,
  getBreakEven,
  getForecastPurchasePlan,
  getWeekComparison,
  purchaseByForecast,
  filterPriceHistory,
} from '../src/game/engine';
import { daysCsv, operationsCsv, parseImportedSave, priceHistoryCsv } from '../src/export';
import { sanitizeLoadedState } from '../src/storage';
import type { GameState } from '../src/game/types';

// ── Вспомогательный детерминированный генератор для фазз-теста ────────────────
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rnd = () => number;
const int = (r: Rnd, min: number, max: number) => min + Math.floor(r() * (max - min + 1));
const pick = <T,>(r: Rnd, arr: T[]): T => arr[Math.floor(r() * arr.length)];

/** Случайное допустимое действие игрока: не падает и не ломает инварианты. */
function randomStep(state: GameState, r: Rnd): GameState {
  const store = pick(r, state.stores);
  const product = pick(r, getAvailableProducts(state.stage));
  const roll = r();
  let res: { ok: true; state: GameState } | { ok: false; error: string } | null = null;

  if (roll < 0.16) res = updatePrice(state, store.id, product.id, int(r, 15, 220));
  else if (roll < 0.34) res = manualPurchase(state, store.id, product.id, int(r, 1, 45));
  else if (roll < 0.42 && state.cash > 1) res = withdraw(state, int(r, 1, Math.min(3000, Math.floor(state.cash))));
  else if (roll < 0.54) {
    const threshold = int(r, 0, 25);
    res = setAutomationRule(state, { enabled: r() > 0.15, threshold, target: threshold + int(r, 1, 45) });
  } else if (roll < 0.62 && state.stage !== 'stall') res = setMarketingBudget(state, int(r, 0, 10) * 200);
  else if (roll < 0.66) return selectStore(state, pick(r, state.stores).id);
  else if (roll < 0.70) {
    const next = getNextExpansion(state);
    if (next && next.available) res = next.id === 'toShop' ? expandToShop(state) : openNextStore(state);
  } else if (roll < 0.72) return resetAdaptation(state);
  else return simulateDays(state, int(r, 1, 4));

  return res && res.ok ? res.state : state;
}

/** Все инварианты, которые обязаны выполняться после любого шага игрока. */
function checkInvariants(state: GameState): void {
  // 1. Сверка сходится во всех периодах.
  for (const period of ['all', 'day', '7', '30'] as const) {
    const rec = reconcile(state, period);
    expect(rec.balanced, `сверка ${period} на дне ${state.day}`).toBe(true);
    expect(rec.cashDiscrepancy, `расхождение по кассе ${period}`).toBe(0);
    expect(rec.identityDiscrepancy, `расхождение по балансу ${period}`).toBe(0);
  }

  // 2. Операции – непрерывная цепочка по кассе, каждая меняет деньги ровно на свою сумму.
  let prevCash: number | null = null;
  for (const op of state.operations) {
    expect(op.cashAfter - op.cashBefore).toBe(op.amount);
    if (op.type === 'sale' || op.type === 'purchase') {
      expect(op.amount).toBe(op.items.reduce((s, it) => s + (op.type === 'sale' ? it.amount : -it.amount), 0));
    } else {
      expect(op.items).toEqual([]);
      expect(op.amount).toBeLessThan(0);
    }
    if (prevCash === null) {
      expect(op.cashBefore).toBe(5000);
    } else {
      expect(op.cashBefore).toBe(prevCash);
    }
    prevCash = op.cashAfter;
    // Снимки остатков согласованы с количеством.
    for (const it of op.items) {
      if (op.type === 'sale') {
        expect(it.stockBefore - it.qty).toBe(it.stockAfter);
        expect(it.cost).toBe(it.qty * it.unitCost);
        expect(it.amount).toBe(it.qty * it.unitPrice);
      } else if (op.type === 'purchase') {
        expect(it.stockBefore + it.qty).toBe(it.stockAfter);
        expect(it.amount).toBe(it.qty * it.unitCost);
      }
    }
  }
  if (prevCash !== null) expect(prevCash).toBe(state.cash);

  // 3. Касса не отрицательна, счётчик id не откатывается.
  expect(state.cash).toBeGreaterThanOrEqual(0);
  expect(Number.isInteger(state.day)).toBe(true);
  expect(state.day).toBeGreaterThanOrEqual(1);
  expect(state.stores.length).toBeGreaterThanOrEqual(1);
  expect(state.stores.length).toBeLessThanOrEqual(3);

  // 4. Цель и достижения согласованы между собой.
  const goal = getGoal(state);
  expect(goal.reached).toBe(goal.conditions.every((c) => c.done));
  const ach = getAchievements(state);
  expect(ach.length).toBeGreaterThanOrEqual(8);
  expect(ach.find((a) => a.id === 'goal')?.unlocked).toBe(goal.reached);

  // 5. Состояние сериализуемо и переживает мягкую проверку без изменений.
  const roundTrip = sanitizeLoadedState(JSON.parse(JSON.stringify(state)));
  expect(roundTrip).not.toBeNull();
  expect(roundTrip).toEqual(state);

  // 6. История дней не длиннее 120 записей и идёт по возрастанию дней.
  expect(state.days.length).toBeLessThanOrEqual(120);
  for (let i = 1; i < state.days.length; i++) expect(state.days[i].day).toBe(state.days[i - 1].day + 1);
}

describe('Фазз-тест инвариантов', () => {
  it('после сотен случайных действий сверка всегда 0 ₽, операции согласованы, цель и достижения непротиворечивы', () => {
    let totalSteps = 0;
    for (const seed of [7, 42, 20261221]) {
      const r = rng(seed);
      let state = createInitialState(seed);
      checkInvariants(state);
      for (let step = 0; step < 60; step++) {
        state = randomStep(state, r);
        totalSteps++;
        checkInvariants(state);
        // Цель не может «разжаловаться» после отметки о показе экрана победы.
        if (state.goalCelebrated) expect(getGoal(state).reached).toBe(true);
      }
    }
    expect(totalSteps).toBe(180);
  }, 120_000);

  it('один и тот же сид и одинаковые действия дают одинаковый результат (детерминизм)', () => {
    const play = () => {
      const r = rng(777);
      let state = createInitialState(777);
      for (let i = 0; i < 60; i++) state = randomStep(state, r);
      return state;
    };
    const a = play();
    const b = play();
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.stores.length).toBeGreaterThanOrEqual(1);
  });

  it('прожитые дни не переписывают прошлое: старые операции и итоги дней остаются прежними', () => {
    let state = createInitialState(12345);
    state = simulateDays(state, 3);
    state = manualPurchase(state, state.stores[0].id, 'water', 20).ok ? (manualPurchase(state, state.stores[0].id, 'water', 20) as { ok: true; state: GameState }).state : state;
    const opsBefore = JSON.stringify(state.operations);
    const daysBefore = JSON.stringify(state.days);
    const cashBefore = state.cash;

    const later = simulateDays(state, 5);
    expect(JSON.stringify(later.operations.slice(0, state.operations.length))).toBe(opsBefore);
    expect(JSON.stringify(later.days.slice(0, state.days.length))).toBe(daysBefore);
    expect(later.cash).not.toBe(cashBefore); // дни реально что-то изменили
    expect(state.operations.length).toBe(JSON.parse(opsBefore).length); // исходное состояние не мутировано
  });

  it('изменение цены не трогает операции, дни, кассу и адаптацию', () => {
    let state = simulateDays(createInitialState(5), 4);
    const before = { ops: JSON.stringify(state.operations), days: JSON.stringify(state.days), cash: state.cash, adapt: JSON.stringify(state.adaptation) };
    const res = updatePrice(state, state.stores[0].id, 'bread', 50);
    expect(res.ok).toBe(true);
    state = res.ok ? res.state : state;
    expect(JSON.stringify(state.operations)).toBe(before.ops);
    expect(JSON.stringify(state.days)).toBe(before.days);
    expect(state.cash).toBe(before.cash);
    expect(JSON.stringify(state.adaptation)).toBe(before.adapt);
  });

  it('сброс адаптации не меняет операции, деньги, остатки и цены', () => {
    let state = simulateDays(createInitialState(9), 10);
    const res = resetAdaptation(state);
    expect(res.operations).toEqual(state.operations);
    expect(res.cash).toBe(state.cash);
    expect(res.stores).toEqual(state.stores);
    expect(res.days).toEqual(state.days);
    expect(res.adaptation.history).toEqual([]);
    expect(res.adaptation.demandHistory).toEqual([]);
    expect(res.adaptation.resetCount).toBe(state.adaptation.resetCount + 1);
    state = res;
    checkInvariants(state);
  });
});

describe('Цель, победа и достижения', () => {
  it('на старте цель не достигнута, прогресс между 0 и 1', () => {
    const goal = getGoal(createInitialState());
    expect(goal.reached).toBe(false);
    expect(goal.stores).toBe(1);
    expect(goal.progress).toBeGreaterThan(0);
    expect(goal.progress).toBeLessThan(1);
  });

  it('бот, играющий по базовым ценам, доходит до сети из трёх магазинов и выполняет цель', () => {
    let state = createInitialState(20261221);
    let reachedAt: number | null = null;
    for (let step = 0; step < 40 && reachedAt === null; step++) {
      const next = getNextExpansion(state);
      if (next && next.available) {
        const res = next.id === 'toShop' ? expandToShop(state) : openNextStore(state);
        if (res.ok) state = res.state;
      }
      if (getGoal(state).reached && reachedAt === null) reachedAt = state.days.length;
      state = simulateDays(state, 7);
      if (getGoal(state).reached && reachedAt === null) reachedAt = state.days.length;
    }
    const goal = getGoal(state);
    expect(goal.reached).toBe(true);
    expect(state.stores.length).toBe(3);
    expect(goal.profit).toBeGreaterThanOrEqual(GOAL.operatingProfit);
    expect(reachedAt).not.toBeNull();
    // Отметка о показе экрана победы не меняет ничего, кроме флага, и идемпотентна.
    const marked = markGoalCelebrated(state);
    expect(marked.goalCelebrated).toBe(true);
    expect({ ...marked, goalCelebrated: false }).toEqual(state);
    expect(markGoalCelebrated(marked)).toBe(marked);
    // Достижения, напрямую связанные с целью, открыты. «Промо» и «Полная касса» бот не обязан получить:
    // он не включает рекламу и тратит деньги на развитие сразу, как только они появляются.
    const achievements = getAchievements(marked);
    const unlockedIds = achievements.filter((a) => a.unlocked).map((a) => a.id);
    for (const id of ['first-day', 'first-profit', 'shop', 'chain', 'goal']) {
      expect(unlockedIds, `достижение ${id}`).toContain(id);
    }
    checkInvariants(marked);
  });

  it('достижения открываются по мере игры и не «мигают» после сброса адаптации', () => {
    const fresh = createInitialState();
    expect(getAchievements(fresh).every((a) => !a.unlocked)).toBe(true);
    let state = simulateDays(fresh, 2);
    const afterTwo = getAchievements(state);
    expect(afterTwo.find((a) => a.id === 'first-day')?.unlocked).toBe(true);
    const learner = afterTwo.find((a) => a.id === 'learner')?.unlocked ?? false;
    state = resetAdaptation(state);
    expect(getAchievements(state).find((a) => a.id === 'learner')?.unlocked).toBe(learner);
    expect(getAchievements(state).find((a) => a.id === 'first-day')?.unlockedDay).toBe(1);
  });
});

describe('Объяснение дня и подсказки', () => {
  it('первый день объясняется простым текстом с несколькими факторами', () => {
    const state = simulateDays(createInitialState(20261221), 1);
    const ex = explainDay(state, 1);
    expect(ex).not.toBeNull();
    expect(ex!.headline).toContain('Первый день');
    const labels = ex!.drivers.map((d) => d.label);
    expect(labels).toContain('Продажи');
    expect(labels).toContain('Погода');
    expect(labels).toContain('Аренда');
    expect(ex!.drivers.length).toBeGreaterThanOrEqual(4);
  });

  it('следующий день сравнивается с предыдущим, а дефицит попадает в объяснение', () => {
    let state = createInitialState(20261221);
    // Опустошаем воду и хлеб, чтобы гарантированно получить дефицит.
    const store = state.stores[0];
    for (const id of ['water', 'bread', 'chocolate']) {
      const res = manualPurchase(state, store.id, id, 1);
      if (res.ok) state = res.state;
    }
    state = { ...state, stores: state.stores.map((s) => ({ ...s, inventory: Object.fromEntries(Object.keys(s.inventory).map((k) => [k, 0])) })) };
    state = simulateDays(state, 2);
    const ex2 = explainDay(state, 2);
    expect(ex2).not.toBeNull();
    expect(ex2!.tone).not.toBe('first');
    expect(ex2!.drivers.find((d) => d.label === 'Дефицит')?.tone).toBe('neg');
    expect(explainDay(state, 99)).toBeNull();
  });

  it('подсказка «что дальше» появляется на старте и после проблемного дня', () => {
    const fresh = createInitialState();
    expect(getHint(fresh)).toContain('Открыть день 1');
    let state = simulateDays(fresh, 1);
    state = { ...state, stores: state.stores.map((s) => ({ ...s, inventory: Object.fromEntries(Object.keys(s.inventory).map((k) => [k, 0])) })) };
    state = simulateDays(state, 1);
    const hint = getHint(state);
    expect(hint).not.toBeNull();
    expect(hint!).toMatch(/упущено|закончился/);
  });
});

describe('Экспорт, импорт и CSV', () => {
  it('сохранение переживает экспорт и импорт без изменений', () => {
    const state = simulateDays(createInitialState(20261221), 3);
    const text = JSON.stringify(state);
    const restored = parseImportedSave(text);
    expect(restored).toEqual(state);
  });

  it('импорт отклоняет мусор, чужие и повреждённые файлы', () => {
    expect(parseImportedSave('не json')).toBeNull();
    expect(parseImportedSave('{}')).toBeNull();
    expect(parseImportedSave(JSON.stringify({ version: 2, cash: 100 }))).toBeNull();
    const broken = { ...createInitialState(), cash: -5 };
    expect(parseImportedSave(JSON.stringify(broken))).toBeNull();
    const partial = { ...createInitialState() } as Record<string, unknown>;
    delete partial.goalCelebrated;
    const repaired = parseImportedSave(JSON.stringify(partial));
    expect(repaired?.goalCelebrated).toBe(false);
  });

  it('CSV операций и дней содержат BOM, заголовки и по строке на каждую запись', () => {
    const state = simulateDays(createInitialState(20261221), 2);
    const opsCsv = operationsCsv(state);
    expect(opsCsv.charCodeAt(0)).toBe(0xfeff);
    const opLines = opsCsv.trim().split('\r\n');
    const itemRows = state.operations.reduce((s, op) => s + Math.max(1, op.items.length), 0);
    expect(opLines.length).toBe(1 + itemRows);
    expect(opLines[0]).toContain('Касса до;Касса после');

    const dCsv = daysCsv(state);
    const dayLines = dCsv.trim().split('\r\n');
    expect(dayLines.length).toBe(1 + state.days.length);
    expect(dayLines[0]).toContain('Прибыль дня');
    expect(dayLines[1].split(';').length).toBe(dayLines[0].split(';').length);
  });
});

// Проверка, что computeTotals согласован с суммой по операциям (используется в цели).
describe('Согласованность цели с учётом', () => {
  it('операционная прибыль цели равна итогу по операциям', () => {
    const state = simulateDays(createInitialState(31), 6);
    const totals = computeTotals(state.operations);
    expect(getGoal(state).profit).toBe(totals.operatingProfit);
    expect(getGoal(state).profit).toBe(totals.revenue - totals.cogs - totals.rent - totals.marketing);
  });
});

describe('Аналитика продаж, «что если» и подсказки достижений', () => {
  it('аналитика за всё время сходится с итогами операций, а периоды не больше общего', () => {
    const state = simulateDays(createInitialState(20261221), 9);
    const all = getSalesAnalytics(state, 'all');
    const totals = computeTotals(state.operations);
    expect(all.total.revenue).toBe(totals.revenue);
    expect(all.total.cogs).toBe(totals.cogs);
    expect(all.total.grossProfit).toBe(totals.grossProfit);
    expect(all.marketing).toBe(totals.marketing);
    expect(all.stores.reduce((s, st) => s + st.rent, 0)).toBe(totals.rent);
    for (const period of ['day', '7', '30'] as const) {
      const part = getSalesAnalytics(state, period);
      expect(part.total.revenue).toBeLessThanOrEqual(all.total.revenue);
      expect(part.total.units).toBeLessThanOrEqual(all.total.units);
    }
    // Сумма по магазинам равна общему итогу, и по товарам тоже.
    expect(all.stores.reduce((s, st) => s + st.revenue, 0)).toBe(all.total.revenue);
    const byStoreSum = Object.values(all.byStoreProduct).reduce((s, x) => s + x.grossProfit, 0);
    expect(byStoreSum).toBe(all.total.grossProfit);
    const byProductSum = Object.values(all.byProduct).reduce((s, x) => s + x.units, 0);
    expect(byProductSum).toBe(all.total.units);
  });

  it('калькулятор цены: рост цены снижает спрос, выручка и прибыль считаются по формуле', () => {
    const state = simulateDays(createInitialState(20261221), 3);
    const store = state.stores[0];
    const cur = whatIfPrice(state, store.id, 'water', store.prices.water);
    expect(cur).not.toBeNull();
    expect(cur!.demand).toBe(cur!.currentDemand);
    expect(cur!.revenue).toBe(cur!.demand * store.prices.water);
    expect(cur!.grossProfit).toBe(cur!.revenue - cur!.demand * 22);
    expect(cur!.stock).toBe(store.inventory.water);
    const cheap = whatIfPrice(state, store.id, 'water', 30)!;
    const expensive = whatIfPrice(state, store.id, 'water', 70)!;
    expect(cheap.demand).toBeGreaterThan(cur!.demand);
    expect(expensive.demand).toBeLessThan(cur!.demand);
    // Умеренная наценка выгоднее крайностей: при 70 ₽ спрос почти исчезает.
    expect(whatIfPrice(state, store.id, 'water', 46)!.grossProfit).toBeGreaterThan(expensive.grossProfit);
    // Нулевая и невозможная цена не считаются, чужой товар – тоже.
    expect(whatIfPrice(state, store.id, 'water', 0)).toBeNull();
    expect(whatIfPrice(state, 'nope', 'water', 40)).toBeNull();
    expect(whatIfPrice(state, store.id, 'coffee', 100)).toBeNull();
    // Расчёт ничего не меняет в состоянии.
    const before = JSON.stringify(state);
    whatIfPrice(state, store.id, 'bread', 55);
    expect(JSON.stringify(state)).toBe(before);
  });

  it('подсказки достижений: только закрытые, с прогрессом от 0 до 1, без повторов', () => {
    const fresh = createInitialState();
    const hints = getAchievementHints(fresh, 3);
    expect(hints.length).toBe(3);
    const ids = new Set(hints.map((h) => h.id));
    expect(ids.size).toBe(3);
    for (const h of hints) {
      expect(h.progress).toBeGreaterThanOrEqual(0);
      expect(h.progress).toBeLessThanOrEqual(1);
      expect(h.text.length).toBeGreaterThan(5);
      expect(getAchievements(fresh).find((a) => a.id === h.id)?.unlocked).toBe(false);
    }
    let state = simulateDays(fresh, 14);
    state = simulateDays(state, 14);
    // На длинной дистанции подсказки не повторяют открытые достижения.
    for (const h of getAchievementHints(state, 5)) {
      expect(getAchievements(state).find((a) => a.id === h.id)?.unlocked).toBe(false);
    }
  });
});

describe('Прогноз закупок, финансовый отчёт, безубыточность и сравнение недель', () => {
  it('план закупки по прогнозу: рекомендация = цель − остаток, закупка пополняет остатки и тратит кассу', () => {
    const fresh = createInitialState(20261221);
    const plan = getForecastPurchasePlan(fresh);
    expect(plan.length).toBe(fresh.stores.length * getAvailableProducts(fresh.stage).length);
    for (const r of plan) {
      expect(r.target).toBe(Math.max(fresh.automation.target, Math.ceil(r.expectedDemand * FORECAST_SAFETY)));
      expect(r.recommendQty).toBe(Math.max(0, r.target - r.stock));
      expect(r.cost).toBe(r.recommendQty * r.unitCost);
      expect(r.affordableQty).toBeLessThanOrEqual(r.recommendQty);
    }
    const needed = plan.reduce((s, r) => s + r.recommendQty, 0);
    expect(needed).toBeGreaterThan(0);

    const res = purchaseByForecast(fresh);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // Состояние исходное не изменилось.
    expect(fresh.cash).toBe(5000);
    expect(res.state.cash).toBeLessThan(fresh.cash);
    const spent = res.state.operations
      .filter((o) => o.type === 'purchase' && o.note.includes('Закупка по прогнозу'))
      .reduce((s, o) => s + -o.amount, 0);
    expect(spent).toBe(fresh.cash - res.state.cash);
    const after = getForecastPurchasePlan(res.state);
    for (const r of after) expect(r.recommendQty).toBe(0);
    for (const r of plan) {
      const store = res.state.stores.find((s) => s.id === r.storeId)!;
      expect(store.inventory[r.productId]).toBeGreaterThanOrEqual(r.target);
    }
    // Когда запас есть, повторная закупка по прогнозу отклоняется.
    const again = purchaseByForecast(res.state);
    expect(again.ok).toBe(false);
  });

  it('автозаказ по прогнозу: флаг сохраняется, правило срабатывает по цели прогноза и пишет причину', () => {
    const fresh = createInitialState(20261221);
    const zero = setAutomationRule(fresh, { enabled: true, threshold: 0, target: 30, useForecast: true });
    expect(zero.ok).toBe(true);
    if (!zero.ok) return;
    expect(zero.state.automation.useForecast).toBe(true);
    // Даже при нулевом пороге правило по прогнозу закупает под цель не меньше 30 шт.
    const next = simulateDays(zero.state, 1);
    const events = next.automationLog.filter((e) => e.day === 1);
    expect(events.length).toBeGreaterThan(0);
    for (const e of events) expect(e.message).toContain('прогноз');
    expect(next.operations.some((o) => o.type === 'purchase' && o.source === 'auto' && o.note.includes('Автозаказ по прогнозу'))).toBe(true);
    // Выключение флага возвращает обычное правило по порогу.
    const off = setAutomationRule(zero.state, { enabled: true, threshold: 0, target: 1, useForecast: false });
    expect(off.ok && off.state.automation.useForecast).toBe(false);
  });

  it('финансовый отчёт: ОПиУ и ДДС сходятся с операциями и между собой для всех периодов', () => {
    const state = simulateDays(createInitialState(77), 12);
    for (const period of ['all', 'day', '7', '30'] as const) {
      const report = buildFinancialReport(state, period);
      const ops = filterOpsByPeriod(state.operations, period, report.refDay);
      const totals = computeTotals(ops);
      expect(report.pnl.revenue).toBe(totals.revenue);
      expect(report.pnl.cogs).toBe(totals.cogs);
      expect(report.pnl.grossProfit).toBe(totals.grossProfit);
      expect(report.pnl.rent).toBe(totals.rent);
      expect(report.pnl.marketing).toBe(totals.marketing);
      expect(report.pnl.operatingProfit).toBe(totals.operatingProfit);
      expect(report.pnl.expansion).toBe(totals.expansion);
      expect(report.pnl.netProfit).toBe(totals.netProfit);
      expect(report.cashFlow.purchases).toBe(totals.purchases);
      expect(report.cashFlow.withdrawals).toBe(totals.withdrawals);
      expect(report.cashFlow.netChange).toBe(totals.netCashFlow);
      expect(report.cashFlow.cashEnd).toBe(state.cash);
      expect(report.cashFlow.cashStart + report.cashFlow.netChange).toBe(report.cashFlow.cashEnd);
      expect(report.balanced).toBe(true);
      // Разбивка по магазинам сходится с итогами: магазинные статьи и закупки.
      expect(report.stores.reduce((s, st) => s + st.revenue, 0)).toBe(report.pnl.revenue);
      expect(report.stores.reduce((s, st) => s + st.cogs, 0)).toBe(report.pnl.cogs);
      expect(report.stores.reduce((s, st) => s + st.rent, 0)).toBe(report.pnl.rent);
      expect(report.stores.reduce((s, st) => s + st.purchases, 0)).toBe(report.cashFlow.purchases);
      for (const st of report.stores) {
        expect(st.grossProfit).toBe(st.revenue - st.cogs);
        expect(st.operatingProfit).toBe(st.grossProfit - st.rent);
      }
      expect(report.operationsCount).toBe(ops.length);
    }
  });

  it('точка безубыточности: постоянные расходы, маржа и средние за последние дни согласованы', () => {
    const fresh = createInitialState(5);
    const be0 = getBreakEven(fresh);
    expect(be0.hasData).toBe(false);
    expect(be0.fixedDaily).toBe(250);
    expect(be0.marketingDaily).toBe(0);
    expect(be0.breakEvenUnits).toBeGreaterThan(0);
    expect(be0.breakEvenRevenue).toBeCloseTo(be0.fixedDaily / be0.marginRatio, 6);

    const rich: GameState = { ...simulateDays(fresh, 18), cash: 50000 };
    const shop = expandToShop(rich);
    expect(shop.ok).toBe(true);
    if (!shop.ok) return;
    const promo = setMarketingBudget(shop.state, 500);
    expect(promo.ok).toBe(true);
    if (!promo.ok) return;
    const state = simulateDays(promo.state, 9);
    const be = getBreakEven(state);
    expect(be.hasData).toBe(true);
    expect(be.daysUsed).toBe(7);
    expect(be.rentDaily).toBe(600);
    expect(be.marketingDaily).toBe(500);
    expect(be.fixedDaily).toBe(1100);
    expect(be.breakEvenUnits).toBe(Math.ceil(be.fixedDaily / be.contributionPerUnit));
    expect(be.breakEvenRevenue).toBeCloseTo(be.fixedDaily / be.marginRatio, 6);
    const recent = state.days.slice(-7);
    const rev = recent.reduce((s, d) => s + d.revenue, 0);
    const units = recent.reduce((s, d) => s + d.stores.reduce((x, st) => x + st.unitsSold, 0), 0);
    expect(be.currentDailyRevenue).toBeCloseTo(rev / 7, 6);
    expect(be.currentDailyUnits).toBeCloseTo(units / 7, 6);
    expect(be.losingMoney).toBe(recent.reduce((s, d) => s + d.profit, 0) < 0);
  });

  it('сравнение недель: текущие 7 дней против предыдущих, разницы и средний чек считаются верно', () => {
    const five = simulateDays(createInitialState(9), 5);
    const w5 = getWeekComparison(five);
    expect(w5.current.days).toBe(5);
    expect(w5.previous).toBeNull();
    expect(w5.deltas).toBeNull();

    const state = simulateDays(createInitialState(9), 10);
    const w = getWeekComparison(state);
    expect(w.current.days).toBe(7);
    expect(w.previous).not.toBeNull();
    expect(w.previous!.days).toBe(3);
    expect(w.current.fromDay).toBe(4);
    expect(w.current.toDay).toBe(10);
    expect(w.previous!.fromDay).toBe(1);
    expect(w.previous!.toDay).toBe(3);
    expect(w.current.fromDay).toBe(w.previous!.toDay! + 1);
    const sum = (days: typeof state.days, f: (d: (typeof state.days)[number]) => number) => days.reduce((s, d) => s + f(d), 0);
    const cur = state.days.slice(-7);
    const prev = state.days.slice(0, 3);
    expect(w.current.revenue).toBe(sum(cur, (d) => d.revenue));
    expect(w.previous!.revenue).toBe(sum(prev, (d) => d.revenue));
    expect(w.deltas!.revenue).toBe(w.current.revenue - w.previous!.revenue);
    expect(w.deltas!.profit).toBe(w.current.profit - w.previous!.profit);
    expect(w.deltas!.lostRevenue).toBe(w.current.lostRevenue - w.previous!.lostRevenue);
    expect(w.deltas!.units).toBe(w.current.units - w.previous!.units);
    expect(w.deltas!.avgCheck).toBeCloseTo(w.current.avgCheck - w.previous!.avgCheck, 6);
    if (w.current.units > 0) expect(w.current.avgCheck).toBeCloseTo(w.current.revenue / w.current.units, 6);
  });
});

describe('Журнал изменений цен', () => {
  it('изменение цены пишется в журнал, та же цена и ошибки не пишутся, сверка и операции не меняются', () => {
    const fresh = createInitialState(5);
    expect(fresh.priceHistory).toEqual([]);
    const r1 = updatePrice(fresh, 'store-1', 'water', 55);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(fresh.priceHistory).toHaveLength(0); // исходное состояние не мутировано
    expect(fresh.stores[0].prices.water).toBe(40);
    expect(r1.state.priceHistory).toHaveLength(1);
    const ch = r1.state.priceHistory[0];
    expect(ch).toMatchObject({ day: 1, storeId: 'store-1', storeName: 'Ларёк №1', productId: 'water', productName: 'Вода 0,5 л', oldPrice: 40, newPrice: 55 });
    expect(ch.id).toMatch(/^price-\d+$/);
    expect(r1.state.stores[0].prices.water).toBe(55);

    // Журнал – аудит, а не денежная операция: операции и сверка не изменились.
    expect(r1.state.operations).toHaveLength(fresh.operations.length);
    const recBefore = reconcile(fresh, 'all');
    const recAfter = reconcile(r1.state, 'all');
    expect(recAfter.balanced).toBe(true);
    expect(recAfter.totals).toEqual(recBefore.totals);
    expect(recAfter.cashEnd).toBe(recBefore.cashEnd);
    expect(recAfter.cashStart).toBe(recBefore.cashStart);

    // Повтор того же значения – без новой записи и без траты nextId.
    const same = updatePrice(r1.state, 'store-1', 'water', 55);
    expect(same.ok).toBe(true);
    if (same.ok) {
      expect(same.state.priceHistory).toHaveLength(1);
      expect(same.state.nextId).toBe(r1.state.nextId);
    }

    // Ошибочная цена – без записи.
    const bad = updatePrice(r1.state, 'store-1', 'water', 0);
    expect(bad.ok).toBe(false);
    expect(r1.state.priceHistory).toHaveLength(1);

    // Второе изменение и изменение в другом магазине получают новые id и день.
    const next = simulateDays(r1.state, 1);
    const r2 = updatePrice(next, 'store-1', 'water', 48);
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.state.priceHistory).toHaveLength(2);
    expect(r2.state.priceHistory[1]).toMatchObject({ day: 2, oldPrice: 55, newPrice: 48 });
    expect(r2.state.priceHistory[0].id).not.toBe(r2.state.priceHistory[1].id);
    const recChain = reconcile(r2.state, 'all');
    expect(recChain.balanced).toBe(true);
    expect(recChain.totals.revenue).toBeGreaterThan(0);
    // Продажи прошлых дней сохранили старую цену 55, новая цена 48 действует только на будущие дни.
    const day2Sales = r2.state.operations.filter((o) => o.type === 'sale' && o.day === 2 && o.items.some((it) => it.productId === 'water'));
    expect(day2Sales.every((o) => o.items.every((it) => it.productId !== 'water' || it.unitPrice === 55))).toBe(true);
  });

  it('фильтры журнала (период, магазин, товар, направление), неизменность состояния и CSV', () => {
    let state = createInitialState(7);
    const up1 = updatePrice(state, 'store-1', 'water', 55);
    expect(up1.ok).toBe(true);
    if (!up1.ok) return;
    state = up1.state;
    const down1 = updatePrice(state, 'store-1', 'bread', 30);
    expect(down1.ok).toBe(true);
    if (!down1.ok) return;
    state = down1.state;
    state = simulateDays(state, 1); // день 2
    const up2 = updatePrice(state, 'store-1', 'water', 60);
    expect(up2.ok).toBe(true);
    if (!up2.ok) return;
    state = simulateDays(up2.state, 7); // день 9
    const up3 = updatePrice(state, 'store-1', 'water', 65);
    expect(up3.ok).toBe(true);
    if (!up3.ok) return;
    state = up3.state;
    expect(state.day).toBe(9);
    expect(state.priceHistory).toHaveLength(4);

    const snapshot = JSON.stringify(state);
    const all = filterPriceHistory(state);
    expect(all).toHaveLength(4);
    expect(all.map((c) => c.newPrice)).toEqual([65, 60, 30, 55]); // новые записи первыми
    expect(filterPriceHistory(state, { direction: 'up' }).map((c) => c.newPrice)).toEqual([65, 60, 55]);
    expect(filterPriceHistory(state, { direction: 'down' }).map((c) => c.productId)).toEqual(['bread']);
    expect(filterPriceHistory(state, { productId: 'bread' })).toHaveLength(1);
    expect(filterPriceHistory(state, { productId: 'water' })).toHaveLength(3);
    expect(filterPriceHistory(state, { storeId: 'store-1' })).toHaveLength(4);
    expect(filterPriceHistory(state, { storeId: 'store-2' })).toHaveLength(0);
    expect(filterPriceHistory(state, { period: 'day' }).map((c) => c.newPrice)).toEqual([65]);
    expect(filterPriceHistory(state, { period: '7' }).map((c) => c.newPrice)).toEqual([65]);
    expect(filterPriceHistory(state, { period: '30' })).toHaveLength(4);
    expect(filterPriceHistory(state, { period: '7', direction: 'up', productId: 'water' }).map((c) => c.day)).toEqual([9]);
    expect(filterPriceHistory(state, { productId: 'water', direction: 'down' })).toHaveLength(0);
    expect(JSON.stringify(state)).toBe(snapshot); // фильтры ничего не мутируют
    // Журнал не влияет на сверку и не попадает в операции.
    expect(reconcile(state, 'all').balanced).toBe(true);
    expect(state.operations.some((o) => o.id.startsWith('price-'))).toBe(false);

    // CSV: BOM, заголовки, фильтр и строки.
    const csvAll = priceHistoryCsv(state);
    expect(csvAll.charCodeAt(0)).toBe(0xfeff);
    const linesAll = csvAll.trim().split('\r\n');
    expect(linesAll).toHaveLength(1 + 4);
    expect(linesAll[0]).toContain('Цена до, ₽;Цена после, ₽;Изменение, ₽');
    const csvUp = priceHistoryCsv(state, { direction: 'up', period: '7' });
    const linesUp = csvUp.trim().split('\r\n');
    expect(linesUp).toHaveLength(2);
    expect(linesUp[1]).toContain('Вода 0,5 л');
    expect(linesUp[1]).toContain('60;65;5;8,3;Повышение цены');
    const csvDown = priceHistoryCsv(state, { direction: 'down' }).trim().split('\r\n');
    expect(csvDown).toHaveLength(2);
    expect(csvDown[1]).toContain(';35;30;-5;-14,3;Понижение цены');

    // Старое сохранение без priceHistory загружается и получает пустой журнал.
    const legacy = JSON.parse(JSON.stringify(state)) as Record<string, unknown>;
    delete legacy.priceHistory;
    const restored = parseImportedSave(JSON.stringify(legacy));
    expect(restored).not.toBeNull();
    expect(restored!.priceHistory).toEqual([]);
    expect(restored!.operations).toHaveLength(state.operations.length);
    expect(parseImportedSave(JSON.stringify(state))!.priceHistory).toEqual(state.priceHistory);
  });
});
