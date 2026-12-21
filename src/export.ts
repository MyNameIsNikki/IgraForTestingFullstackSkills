import { WEATHER_LABELS } from './game/catalog';
import { OP_TYPE_LABELS, PRICE_DIRECTION_LABELS, filterPriceHistory } from './game/engine';
import type { GameState, PriceHistoryFilter } from './game/types';
import { sanitizeLoadedState } from './storage';

/** Скачать текст как файл (JSON или CSV). */
export function downloadText(filename: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** Сохранение целиком в JSON – чтобы перенести игру или показать конкретный сценарий. */
export function exportSave(state: GameState): void {
  downloadText(`larek-to-chain-day-${state.day}.json`, JSON.stringify(state, null, 2), 'application/json');
}

function csvCell(value: unknown): string {
  let s = String(value ?? '');
  // Защита от формул в Excel: ячейки, начинающиеся с =, +, -, @, экранируются апострофом.
  if (/^[=+\-@]/.test(s) && !/^[−+-]?\d/.test(s)) s = `'${s}`;
  if (/[";\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

function toCsv(rows: unknown[][]): string {
  // BOM в начале – чтобы Excel корректно открыл кириллицу.
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(';')).join('\r\n')}\r\n`;
}

/** Все операции по строкам товаров: день, тип, магазин, товар, количества, суммы, остатки и касса до/после. */
export function operationsCsv(state: GameState): string {
  const header = [
    'ID операции',
    'День',
    'Тип',
    'Источник',
    'Магазин',
    'Товар',
    'Количество',
    'Цена за шт',
    'Себестоимость за шт',
    'Сумма по строке',
    'Себестоимость продажи',
    'Остаток до',
    'Остаток после',
    'Касса до',
    'Касса после',
    'Изменение денег',
    'Примечание',
  ];
  const rows: unknown[][] = [header];
  for (const op of state.operations) {
    const base = [op.id, op.day, OP_TYPE_LABELS[op.type], op.source, op.storeName];
    const tail = [op.cashBefore, op.cashAfter, op.amount, op.note];
    if (op.items.length === 0) {
      rows.push([...base, '', '', '', '', '', '', '', '', '', ...tail]);
    } else {
      for (const item of op.items) {
        rows.push([
          ...base,
          item.productId,
          item.qty,
          item.unitPrice,
          item.unitCost,
          item.amount,
          item.cost ?? '',
          item.stockBefore,
          item.stockAfter,
          ...tail,
        ]);
      }
    }
  }
  return toCsv(rows);
}

/** Итоги по дням: выручка, расходы, прибыль, деньги в кассе, проданные и упущенные единицы. */
export function daysCsv(state: GameState): string {
  const header = [
    'День',
    'День недели',
    'Погода',
    'Выручка',
    'Себестоимость продаж',
    'Аренда',
    'Промо',
    'Прибыль дня',
    'Потрачено автозаказом',
    'Событий автозаказа',
    'Деньги в кассе на конец дня',
    'Продано шт.',
    'Упущено шт.',
    'Упущенная выручка',
  ];
  const rows: unknown[][] = [header];
  for (const d of state.days) {
    const unitsSold = d.stores.reduce((s, st) => s + st.unitsSold, 0);
    const lostUnits = d.stores.reduce((s, st) => s + st.lostUnits, 0);
    const lostRevenue = d.stores.reduce((s, st) => s + st.lostRevenue, 0);
    rows.push([
      d.day,
      d.weekday,
      WEATHER_LABELS[d.weather].label,
      d.revenue,
      d.cogs,
      d.rent,
      d.marketingSpent,
      d.profit,
      d.autoSpent,
      d.autoEvents,
      d.cashEnd ?? '',
      unitsSold,
      lostUnits,
      lostRevenue,
    ]);
  }
  return toCsv(rows);
}

/** Аудит-журнал цен: день, магазин, товар, было/стало, изменение в рублях и процентах, направление. */
export function priceHistoryCsv(state: GameState, filter: Partial<PriceHistoryFilter> = {}): string {
  const header = ['День', 'Магазин', 'Товар', 'Цена до, ₽', 'Цена после, ₽', 'Изменение, ₽', 'Изменение, %', 'Направление'];
  const rows: unknown[][] = [header];
  for (const ch of filterPriceHistory(state, filter)) {
    const delta = ch.newPrice - ch.oldPrice;
    const pct = ch.oldPrice > 0 ? (Math.round((delta / ch.oldPrice) * 1000) / 10).toFixed(1).replace('.', ',') : '';
    rows.push([
      ch.day,
      ch.storeName,
      ch.productName,
      ch.oldPrice,
      ch.newPrice,
      delta,
      pct,
      ch.newPrice > ch.oldPrice ? PRICE_DIRECTION_LABELS.up : PRICE_DIRECTION_LABELS.down,
    ]);
  }
  return toCsv(rows);
}

/** Разбор импортируемого сохранения с той же мягкой проверкой, что и при загрузке из localStorage. */
export function parseImportedSave(text: string): GameState | null {
  try {
    return sanitizeLoadedState(JSON.parse(text));
  } catch {
    return null;
  }
}
