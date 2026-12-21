import type { Weather } from './types';

/**
 * Детерминированный ГПСЧ (mulberry32). Состояние хранится прямо в GameState,
 * поэтому после перезагрузки страницы последовательность «случайностей» продолжается.
 */
export function nextRandom(state: { rngState: number }): number {
  let t = (state.rngState = (state.rngState + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function randomWeather(state: { rngState: number }): Weather {
  const r = nextRandom(state);
  if (r < 0.28) return 'sunny';
  if (r < 0.55) return 'cloudy';
  if (r < 0.85) return 'rain';
  return 'hot';
}

/** Нормально распределённая величина (Box–Muller). */
export function gaussian(state: { rngState: number }): number {
  const u = Math.max(nextRandom(state), 1e-9);
  const v = nextRandom(state);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
