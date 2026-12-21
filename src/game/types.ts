export type Stage = 'stall' | 'shop' | 'chain';
export type StoreFormat = 'stall' | 'shop';
export type Weather = 'sunny' | 'cloudy' | 'rain' | 'hot';
export type OpType = 'sale' | 'purchase' | 'rent' | 'marketing' | 'expansion' | 'withdrawal';
export type OpSource = 'manual' | 'auto' | 'system';

export interface OperationItem {
  productId: string;
  qty: number;
  /** Цена продажи (для sale) или закупочная цена за шт (для purchase). */
  unitPrice: number;
  /** Себестоимость единицы (для sale – списанная себестоимость). */
  unitCost: number;
  /** Сумма по строке: выручка для sale, стоимость закупки для purchase. */
  amount: number;
  /** Себестоимость проданного товара (только для sale). */
  cost?: number;
  stockBefore: number;
  stockAfter: number;
}

export interface Operation {
  id: string;
  day: number;
  type: OpType;
  source: OpSource;
  storeId: string | null;
  storeName: string;
  items: OperationItem[];
  /** Знаковая величина изменения денег: + приток, − отток. */
  amount: number;
  cashBefore: number;
  cashAfter: number;
  note: string;
}

export type AutoStatus = 'ok' | 'partial' | 'skipped';

export interface AutomationEvent {
  id: string;
  day: number;
  storeId: string;
  storeName: string;
  productId: string;
  productName: string;
  status: AutoStatus;
  wantQty: number;
  boughtQty: number;
  cost: number;
  missingCash: number;
  cashBefore: number;
  cashAfter: number;
  stockBefore: number;
  stockAfter: number;
  message: string;
}

export interface AutomationRule {
  enabled: boolean;
  /** Заказать, если остаток ≤ threshold. */
  threshold: number;
  /** Заказать до остатка target. */
  target: number;
  /** Учитывать прогноз спроса: целевой остаток = max(target, прогноз × 1,5). */
  useForecast?: boolean;
}

export type AdaptParam = 'priceSensitivity' | 'marketingEffect' | 'popularity';

export interface ProductWeights {
  priceSensitivity: number;
  marketingEffect: number;
  popularity: number;
}

export interface AdaptationChange {
  id: string;
  day: number;
  productId: string;
  param: AdaptParam;
  oldValue: number;
  newValue: number;
  signal: string;
}

export interface DemandPoint {
  day: number;
  productId: string;
  expected: number;
  actual: number;
  stockout: boolean;
}

export interface AdaptationState {
  weights: Record<string, ProductWeights>;
  history: AdaptationChange[];
  demandHistory: DemandPoint[];
  resetCount: number;
  lastResetDay: number | null;
}

export interface Store {
  id: string;
  name: string;
  format: StoreFormat;
  openedDay: number;
  inventory: Record<string, number>;
  prices: Record<string, number>;
}

export interface DayProductResult {
  productId: string;
  potential: number;
  desired: number;
  sold: number;
  lost: number;
  stockBefore: number;
  stockLeft: number;
  price: number;
}

export interface DayStoreResult {
  storeId: string;
  storeName: string;
  revenue: number;
  cogs: number;
  unitsSold: number;
  lostUnits: number;
  lostRevenue: number;
  rent: number;
  rentDue: number;
  products: DayProductResult[];
}

export interface AdaptationNote {
  productId: string;
  status: 'updated' | 'skipped' | 'no_data';
  comment: string;
}

export interface DaySummary {
  day: number;
  weekday: string;
  weather: Weather;
  marketingSpent: number;
  stores: DayStoreResult[];
  revenue: number;
  cogs: number;
  rent: number;
  marketing: number;
  /** Прибыль дня = выручка − себестоимость продаж − аренда − промо. */
  profit: number;
  autoEvents: number;
  autoSpent: number;
  adaptation: AdaptationNote[];
  /** Деньги в кассе на конец этого дня (по последней операции дня). */
  cashEnd?: number;
}

/** Запись аудит-журнала изменений цен. Не является денежной операцией и не влияет на сверку. */
export interface PriceChange {
  id: string;
  day: number;
  storeId: string;
  storeName: string;
  productId: string;
  productName: string;
  oldPrice: number;
  newPrice: number;
}

export type PriceDirection = 'all' | 'up' | 'down';

export interface PriceHistoryFilter {
  period: 'all' | 'day' | '7' | '30';
  storeId: 'all' | string;
  productId: 'all' | string;
  direction: PriceDirection;
}

export interface GameState {
  version: 1;
  rngState: number;
  /** Текущий (планируемый) игровой день. Стартует с 1. */
  day: number;
  todayWeather: Weather;
  stage: Stage;
  cash: number;
  stores: Store[];
  activeStoreId: string;
  marketingBudget: number;
  automation: AutomationRule;
  adaptation: AdaptationState;
  operations: Operation[];
  /** Аудит-журнал изменений цен (хронологический, только добавление; в сверке не участвует). */
  priceHistory: PriceChange[];
  automationLog: AutomationEvent[];
  days: DaySummary[];
  nextId: number;
  /** Показывался ли игроку экран победы (цель достигнута). */
  goalCelebrated?: boolean;
}

export type ActionResult =
  | { ok: true; state: GameState }
  | { ok: false; error: string };
