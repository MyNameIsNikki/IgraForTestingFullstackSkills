import type { AdaptParam, ProductWeights, Stage, StoreFormat, Weather } from './types';

export interface Product {
  id: string;
  name: string;
  shortName: string;
  emoji: string;
  basePrice: number;
  cost: number;
  /** Базовый спрос в сутки для ларька при базовой цене. */
  baseDemand: number;
  /** Минимальный этап: 0 – ларёк, 1 – магазин, 2 – сеть. */
  minStage: 0 | 1 | 2;
  color: string;
}

export const PRODUCTS: Product[] = [
  { id: 'water', name: 'Вода 0,5 л', shortName: 'Вода', emoji: '💧', basePrice: 40, cost: 22, baseDemand: 26, minStage: 0, color: '#dff1ff' },
  { id: 'bread', name: 'Хлеб', shortName: 'Хлеб', emoji: '🍞', basePrice: 35, cost: 20, baseDemand: 22, minStage: 0, color: '#f8e7c4' },
  { id: 'chocolate', name: 'Шоколад', shortName: 'Шоколад', emoji: '🍫', basePrice: 70, cost: 42, baseDemand: 12, minStage: 0, color: '#ecd7cf' },
  { id: 'milk', name: 'Молоко 1 л', shortName: 'Молоко', emoji: '🥛', basePrice: 65, cost: 40, baseDemand: 16, minStage: 1, color: '#eef1ff' },
  { id: 'chips', name: 'Чипсы', shortName: 'Чипсы', emoji: '🍟', basePrice: 85, cost: 52, baseDemand: 11, minStage: 1, color: '#fff1c7' },
  { id: 'coffee', name: 'Кофе с собой', shortName: 'Кофе', emoji: '☕', basePrice: 120, cost: 68, baseDemand: 9, minStage: 2, color: '#e9dccf' },
];

export const PRODUCT_BY_ID: Record<string, Product> = Object.fromEntries(PRODUCTS.map((p) => [p.id, p]));

export interface StageDef {
  key: Stage;
  index: number;
  name: string;
  icon: string;
  /** Бонус трафика, действующий на все точки на этом этапе. */
  trafficBonus: number;
  marketing: boolean;
  summary: string;
  description: string;
}

export const STAGES: Record<Stage, StageDef> = {
  stall: {
    key: 'stall',
    index: 0,
    name: 'Ларёк',
    icon: '🛎️',
    trafficBonus: 1,
    marketing: false,
    summary: 'Одна точка у дома: 3 товара, ручные закупки.',
    description: 'Стартовый формат: один ларёк, товары «Вода», «Хлеб» и «Шоколад». Промо пока недоступно.',
  },
  shop: {
    key: 'shop',
    index: 1,
    name: 'Магазин',
    icon: '🏪',
    trafficBonus: 1,
    marketing: true,
    summary: 'Трафик ×1,7, +2 товара и промо-бюджет.',
    description: 'После расширения ларёк становится магазином: покупателей в 1,7 раза больше, открываются «Молоко», «Чипсы» и промо-бюджет.',
  },
  chain: {
    key: 'chain',
    index: 2,
    name: 'Сеть',
    icon: '🏬',
    trafficBonus: 1.15,
    marketing: true,
    summary: 'От 2 магазинов: +15% трафика, «Кофе», до 3 точек.',
    description: 'Сеть – это два и более магазина. Узнаваемость добавляет +15% трафика всем точкам, открывается «Кофе с собой», а автозаказ работает сразу по всем магазинам.',
  },
};

export const STAGE_ORDER: Stage[] = ['stall', 'shop', 'chain'];

export const FORMAT_TRAFFIC: Record<StoreFormat, number> = { stall: 1, shop: 1.7 };
export const FORMAT_RENT: Record<StoreFormat, number> = { stall: 250, shop: 600 };

/** Условия и стоимость развития. */
export const EXPANSIONS = {
  toShop: { cost: 7000, minRevenue: 10000 },
  store2: { cost: 24000, minRevenue: 40000 },
  store3: { cost: 45000, minRevenue: 100000 },
} as const;

export const MAX_STORES = 3;
export const INITIAL_CASH = 5000;
export const INITIAL_INVENTORY: Record<string, number> = { water: 40, bread: 30, chocolate: 20 };
export const INITIAL_AUTOMATION = { enabled: true, threshold: 10, target: 30 };
export const MAX_MARKETING_BUDGET = 2000;
export const MAX_PRICE = 100000;

export const INITIAL_WEIGHTS: ProductWeights = {
  priceSensitivity: 1.4,
  marketingEffect: 0.5,
  popularity: 1,
};

/** Параметры онлайн-подстройки модели спроса. */
export const ADAPT = {
  priceLr: 0.7,
  popLr: 0.12,
  marketingLr: 0.45,
  priceMin: 0.3,
  priceMax: 3,
  popularityMin: 0.55,
  popularityMax: 1.7,
  marketingMin: 0,
  marketingMax: 1.5,
  noiseSigma: 0.1,
  minPriceGap: 0.03,
  minMarketingTerm: 0.05,
  /** Товар без остатка: ошибка ограничена ±100%. */
  errorClamp: 1,
  maxHistory: 400,
  maxDemandHistory: 900,
} as const;

export const PARAM_LABELS: Record<AdaptParam, string> = {
  priceSensitivity: 'Ценовая чувствительность',
  marketingEffect: 'Эффект промо',
  popularity: 'Популярность (индекс спроса)',
};

export const PARAM_SHORT: Record<AdaptParam, string> = {
  priceSensitivity: 'Цена',
  marketingEffect: 'Промо',
  popularity: 'Спрос',
};

export const PARAM_HINTS: Record<AdaptParam, string> = {
  priceSensitivity: 'На сколько % падает спрос при росте цены на 1% сверх базовой. Больше – покупатели чувствительнее к цене.',
  marketingEffect: 'Максимальная прибавка к спросу при промо-бюджете 1000 ₽/день. Больше – промо работает сильнее.',
  popularity: 'Множитель базового спроса по накопленным продажам. Больше 1 – товар продаётся лучше исходной модели.',
};

export const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

export const WEATHER_LABELS: Record<Weather, { label: string; emoji: string }> = {
  sunny: { label: 'Солнечно', emoji: '☀️' },
  cloudy: { label: 'Облачно', emoji: '☁️' },
  rain: { label: 'Дождь', emoji: '🌧️' },
  hot: { label: 'Жара', emoji: '🔥' },
};

/** Влияние погоды на спрос конкретного товара. */
export function weatherFactor(productId: string, weather: Weather): number {
  switch (weather) {
    case 'rain':
      return productId === 'coffee' ? 1.15 : 0.8;
    case 'hot':
      if (productId === 'water') return 1.4;
      if (productId === 'coffee') return 0.85;
      if (productId === 'chocolate') return 0.9;
      return 1;
    case 'sunny':
      if (productId === 'water') return 1.1;
      if (productId === 'coffee') return 1.05;
      return 1.03;
    default:
      return 1;
  }
}

export function weekdayOf(day: number): string {
  return WEEKDAYS[Math.max(0, day - 1) % 7];
}

export function isWeekend(day: number): boolean {
  return Math.max(0, day - 1) % 7 >= 5;
}

export function stageIndex(stage: Stage): number {
  return STAGES[stage].index;
}
