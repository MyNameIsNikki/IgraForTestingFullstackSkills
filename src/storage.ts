import { INITIAL_WEIGHTS, PRODUCTS } from './game/catalog';
import type { GameState } from './game/types';

export const STORAGE_KEY = 'larek-to-chain-v1';

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Мягкая проверка и починка загруженного состояния. */
export function sanitizeLoadedState(raw: unknown): GameState | null {
  if (!isObject(raw)) return null;
  if (raw.version !== 1) return null;
  if (typeof raw.cash !== 'number' || !Number.isFinite(raw.cash) || raw.cash < 0) return null;
  if (typeof raw.day !== 'number' || !Number.isInteger(raw.day) || raw.day < 1) return null;
  if (!Array.isArray(raw.stores) || raw.stores.length === 0) return null;
  if (!Array.isArray(raw.operations) || !Array.isArray(raw.automationLog) || !Array.isArray(raw.days)) return null;
  if (!Array.isArray(raw.automationLog)) return null;
  const state = raw as unknown as GameState;
  // Аудит-журнал цен появился позже остальных полей: старые сохранения получают пустой журнал.
  if (!Array.isArray(state.priceHistory)) state.priceHistory = [];

  // Активный магазин должен существовать.
  if (!state.stores.some((s) => s.id === state.activeStoreId)) state.activeStoreId = state.stores[0].id;

  // Добавляем недостающие ключи товаров (на случай изменения каталога).
  for (const store of state.stores) {
    store.inventory ??= {};
    store.prices ??= {};
    for (const p of PRODUCTS) {
      if (typeof store.inventory[p.id] !== 'number') store.inventory[p.id] = 0;
      if (typeof store.prices[p.id] !== 'number') store.prices[p.id] = p.basePrice;
    }
  }

  // Адаптация.
  if (!isObject(state.adaptation)) return null;
  state.adaptation.weights ??= {};
  for (const p of PRODUCTS) {
    const w = state.adaptation.weights[p.id];
    if (!isObject(w) || typeof w.priceSensitivity !== 'number' || typeof w.marketingEffect !== 'number' || typeof w.popularity !== 'number') {
      state.adaptation.weights[p.id] = { ...INITIAL_WEIGHTS };
    }
  }
  state.adaptation.history ??= [];
  state.adaptation.demandHistory ??= [];
  state.adaptation.resetCount ??= 0;
  state.adaptation.lastResetDay ??= null;

  // Настройки и счётчики.
  state.automation ??= { enabled: true, threshold: 10, target: 30 };
  if (typeof state.marketingBudget !== 'number') state.marketingBudget = 0;
  if (typeof state.nextId !== 'number') state.nextId = state.operations.length + state.automationLog.length + 1;
  if (typeof state.rngState !== 'number') state.rngState = 20261221;
  if (!state.todayWeather) state.todayWeather = 'cloudy';
  if (typeof state.goalCelebrated !== 'boolean') state.goalCelebrated = false;
  if (state.stage !== 'stall' && state.stage !== 'shop' && state.stage !== 'chain') return null;
  return state;
}

export function loadState(): GameState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return sanitizeLoadedState(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveState(state: GameState): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function clearSavedState(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Хранилище недоступно – просто игнорируем, состояние всё равно сброшено в памяти.
  }
}
