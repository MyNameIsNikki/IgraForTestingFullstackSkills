import demoRaw from '../docs/victory-save.json?raw';
import { parseImportedSave } from './export';
import type { GameState } from './game/types';

/**
 * Готовая демо-сеть из docs/victory-save.json: 29 прожитых дней, три магазина,
 * цель по прибыли уже выполнена. Файл – то же самое сохранение, которое можно
 * скачать кнопкой «Сохранить файл», поэтому демо всегда проходит ту же проверку.
 */
export const DEMO_STATE: GameState | null = parseImportedSave(demoRaw);
