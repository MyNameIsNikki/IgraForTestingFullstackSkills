import { useEffect, useMemo, useState } from 'react';
import { PRODUCT_BY_ID } from '../game/catalog';
import { money, signedMoney } from '../game/format';
import {
  PERIOD_LABELS,
  forecastUpcomingDay,
  getAvailableProducts,
  getSalesAnalytics,
  updatePrice,
  whatIfPrice,
  type PeriodKey,
} from '../game/engine';
import type { GameState } from '../game/types';
import { Icon, ProductGlyph } from './art';
import { runResult, type OpenPurchase, type SetGame, type ToastFn } from './shared';
import { Badge, EmptyState, PriceInput, SectionTitle } from './ui';

type StockFilter = 'all' | 'in' | 'low' | 'out';
const LOW_STOCK = 10;
const PERIODS: PeriodKey[] = ['all', 'day', '7', '30'];

export function ProductsTab({
  state,
  setGame,
  toast,
  onOpenPurchase,
}: {
  state: GameState;
  setGame: SetGame;
  toast: ToastFn;
  onOpenPurchase: OpenPurchase;
}) {
  const [search, setSearch] = useState('');
  const [storeFilter, setStoreFilter] = useState<'all' | string>('all');
  const [status, setStatus] = useState<StockFilter>('all');
  const [period, setPeriod] = useState<PeriodKey>('all');
  const products = useMemo(() => getAvailableProducts(state.stage), [state.stage]);
  const analytics = useMemo(() => getSalesAnalytics(state, period), [state, period]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list: Array<{ storeId: string; storeName: string; productId: string }> = [];
    for (const store of state.stores) {
      if (storeFilter !== 'all' && store.id !== storeFilter) continue;
      for (const p of products) {
        const qty = store.inventory[p.id] ?? 0;
        if (status === 'in' && qty <= 0) continue;
        if (status === 'low' && !(qty > 0 && qty <= LOW_STOCK)) continue;
        if (status === 'out' && qty !== 0) continue;
        if (q && !`${p.name} ${store.name} ${p.shortName}`.toLowerCase().includes(q)) continue;
        list.push({ storeId: store.id, storeName: store.name, productId: p.id });
      }
    }
    return list;
  }, [state.stores, products, search, storeFilter, status]);

  const filteredValue = rows.reduce((sum, r) => {
    const store = state.stores.find((s) => s.id === r.storeId)!;
    const product = products.find((p) => p.id === r.productId)!;
    return sum + (store.inventory[r.productId] ?? 0) * product.cost;
  }, 0);
  const totalPositions = state.stores.length * products.length;

  // ── Калькулятор цены «что если» ────────────────────────────────────────────
  const [calcStoreId, setCalcStoreId] = useState<string>(state.activeStoreId || state.stores[0]?.id || '');
  const [calcProductId, setCalcProductId] = useState<string>('water');
  const calcStore = state.stores.find((s) => s.id === calcStoreId) ?? state.stores[0];
  const calcProduct = PRODUCT_BY_ID[calcProductId];
  const calcCurrentPrice = calcStore && calcProduct ? (calcStore.prices[calcProduct.id] ?? calcProduct.basePrice) : 0;
  const [calcPriceText, setCalcPriceText] = useState(String(calcCurrentPrice));

  // При смене магазина, товара или их текущей цены подставляем актуальную цену.
  useEffect(() => {
    setCalcPriceText(String(calcCurrentPrice));
  }, [calcStoreId, calcProductId, calcCurrentPrice]);

  // Если магазин или товар стали недоступны (сброс прогресса, этап), возвращаем корректные значения.
  useEffect(() => {
    if (!state.stores.some((s) => s.id === calcStoreId) && state.stores[0]) setCalcStoreId(state.stores[0].id);
    if (!products.some((p) => p.id === calcProductId) && products[0]) setCalcProductId(products[0].id);
  }, [state.stores, products, calcStoreId, calcProductId]);

  const calcPriceRaw = Number(calcPriceText.replace(',', '.'));
  const calcPrice = Number.isFinite(calcPriceRaw) && calcPriceRaw > 0 ? Math.round(calcPriceRaw) : 0;
  const whatIf = calcStore && calcProduct && calcPrice > 0 ? whatIfPrice(state, calcStore.id, calcProduct.id, calcPrice) : null;
  const demandDelta = whatIf ? whatIf.demand - whatIf.currentDemand : 0;
  const grossDelta = whatIf ? whatIf.grossProfit - whatIf.currentGrossProfit : 0;
  // Ожидаемый спрос по всем товарам на планируемый день – чтобы показать, сколько всего «просят» покупатели.
  const forecastTotal = useMemo(() => {
    const forecast = forecastUpcomingDay(state);
    return forecast.reduce((s, r) => s + r.expectedTotal, 0);
  }, [state]);

  return (
    <div className="tab-stack">
      <section className="panel">
        <SectionTitle
          icon={<Icon name="box" size={22} />}
          title="Товары и остатки"
          subtitle="Цены и количество хранятся отдельно по каждому магазину. Цену можно изменить прямо в таблице – она начнёт действовать со следующего открытия дня."
          right={
            <div className="summary-chips">
              <span className="chip">
                Позиций: {rows.length} из {totalPositions}
              </span>
              <span className="chip">Запас по себестоимости: {money(filteredValue)}</span>
            </div>
          }
        />

        <div className="filters">
          <div className="field field--grow">
            <label className="field__label" htmlFor="products-search">
              Поиск по товару или магазину
            </label>
            <input
              id="products-search"
              className="text-input"
              type="search"
              placeholder="Например, «вода» или «Магазин №2»"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="field__label" htmlFor="products-store">
              Магазин
            </label>
            <select id="products-store" className="select-input" value={storeFilter} onChange={(e) => setStoreFilter(e.target.value)}>
              <option value="all">Все магазины</option>
              {state.stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="field__label" htmlFor="products-status">
              Остаток
            </label>
            <select id="products-status" className="select-input" value={status} onChange={(e) => setStatus(e.target.value as StockFilter)}>
              <option value="all">Любой</option>
              <option value="in">Есть в наличии</option>
              <option value="low">Мало (1–{LOW_STOCK} шт)</option>
              <option value="out">Закончился (0 шт)</option>
            </select>
          </div>
          {(search || storeFilter !== 'all' || status !== 'all') && (
            <button
              type="button"
              className="btn btn--ghost btn--small filters__reset"
              onClick={() => {
                setSearch('');
                setStoreFilter('all');
                setStatus('all');
              }}
            >
              Сбросить фильтры
            </button>
          )}
        </div>

        <div className="period-row" data-testid="products-period">
          <span className="period-row__label">Прибыль и продажи за период:</span>
          <div className="segmented" role="group" aria-label="Период аналитики">
            {PERIODS.map((p) => (
              <button
                key={p}
                type="button"
                className={`segmented__btn ${period === p ? 'is-active' : ''}`}
                aria-pressed={period === p}
                onClick={() => setPeriod(p)}
                data-testid={`products-period-${p}`}
              >
                {PERIOD_LABELS[p]}
              </button>
            ))}
          </div>
          <span className="muted period-row__note">
            {analytics.daysCount > 0 ? `дни ${analytics.fromDay}–${analytics.toDay}` : 'продаж ещё не было'}
          </span>
        </div>

        {rows.length === 0 ? (
          <EmptyState icon={<Icon name="box" size={30} />} title="Ничего не найдено" text="Измените поисковый запрос или сбросьте фильтры." />
        ) : (
          <div className="table-wrap">
            <table className="data-table" data-testid="products-table">
              <thead>
                <tr>
                  <th>Магазин</th>
                  <th>Товар</th>
                  <th>Цена продажи</th>
                  <th>Закупка</th>
                  <th>Остаток</th>
                  <th>Статус</th>
                  <th>Маржа и наценка</th>
                  <th>За период</th>
                  <th>
                    <span className="sr-only">Действие</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const store = state.stores.find((s) => s.id === r.storeId)!;
                  const p = products.find((x) => x.id === r.productId)!;
                  const qty = store.inventory[r.productId] ?? 0;
                  const price = store.prices[r.productId] ?? p.basePrice;
                  const margin = price - p.cost;
                  const marginPct = price > 0 ? (margin / price) * 100 : 0;
                  const markupPct = p.cost > 0 ? (margin / p.cost) * 100 : 0;
                  const stats = analytics.byStoreProduct[`${r.storeId}|${r.productId}`];
                  const statusBadge =
                    qty === 0 ? <Badge tone="danger">Закончился</Badge> : qty <= LOW_STOCK ? <Badge tone="warn">Мало</Badge> : <Badge tone="ok">В наличии</Badge>;
                  return (
                    <tr key={`${r.storeId}-${r.productId}`} data-testid={`product-row-${r.storeId}-${r.productId}`}>
                      <td data-label="Магазин">
                        <span className="muted">{r.storeName}</span>
                      </td>
                      <td data-label="Товар">
                        <span className="prod-inline">
                          <span className="prod-glyph">
                            <ProductGlyph productId={p.id} size={30} />
                          </span>
                          <span>
                            <b>{p.name}</b>
                            <span className="cell-sub">базовая цена {money(p.basePrice)}</span>
                          </span>
                        </span>
                      </td>
                      <td data-label="Цена продажи">
                        <PriceInput
                          value={price}
                          label={`Цена: ${p.name}, ${store.name}`}
                          onCommit={(next) =>
                            runResult(updatePrice(state, store.id, p.id, next), setGame, toast, `${store.name}: цена «${p.shortName}» ${money(price)} → ${money(next)}`)
                          }
                        />
                      </td>
                      <td data-label="Закупка">{money(p.cost)}</td>
                      <td data-label="Остаток">
                        <b>{qty} шт</b>
                      </td>
                      <td data-label="Статус">{statusBadge}</td>
                      <td data-label="Маржа и наценка">
                        <b className={margin > 0 ? 'pos' : 'neg'}>{money(margin)}</b>
                        <span className="cell-sub">
                          маржа {marginPct.toFixed(0)}% · наценка {markupPct.toFixed(0)}%
                        </span>
                      </td>
                      <td data-label="За период">
                        {stats && stats.units > 0 ? (
                          <>
                            <b className={stats.grossProfit >= 0 ? 'pos' : 'neg'}>{signedMoney(stats.grossProfit)}</b>
                            <span className="cell-sub">
                              {stats.units} шт · выручка {money(stats.revenue)}
                            </span>
                            {stats.lostUnits > 0 && <span className="cell-sub neg">упущено {stats.lostUnits} шт на {money(stats.lostRevenue)}</span>}
                          </>
                        ) : (
                          <>
                            <span className="muted">продаж нет</span>
                            {stats && stats.lostUnits > 0 && <span className="cell-sub neg">упущено {stats.lostUnits} шт на {money(stats.lostRevenue)}</span>}
                          </>
                        )}
                      </td>
                      <td data-label="Действие" className="cell-action">
                        <button type="button" className="btn btn--secondary btn--small" onClick={() => onOpenPurchase(store.id, p.id)}>
                          <Icon name="plus" size={13} />
                          Заказать
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="hint-line">
          Статус «Мало» – остаток от 1 до {LOW_STOCK} шт. При включённом автозаказе именно такие позиции (и позиции с нулём) попадают под правило, если порог правила не
          ниже остатка. Маржа – доля валовой прибыли в цене, наценка – валовая прибыль к закупочной цене. Валовая прибыль за период = выручка продаж − себестоимость
          проданного товара, без аренды и промо.
        </p>
      </section>

      <section className="panel" data-testid="store-comparison">
        <SectionTitle
          icon={<Icon name="store" size={22} />}
          title="Сравнение магазинов за период"
          subtitle={`${PERIOD_LABELS[period]} · выручка, валовая прибыль, аренда и упущенные продажи по каждой точке. Промо – общий расход сети.`}
        />
        <div className="table-wrap">
          <table className="data-table data-table--compact">
            <thead>
              <tr>
                <th>Магазин</th>
                <th>Продано</th>
                <th>Выручка</th>
                <th>Себестоимость</th>
                <th>Валовая прибыль</th>
                <th>Аренда</th>
                <th>Упущено</th>
              </tr>
            </thead>
            <tbody>
              {analytics.stores.map((s) => (
                <tr key={s.storeId} data-testid={`store-cmp-${s.storeId}`}>
                  <td data-label="Магазин">
                    <b>{s.storeName}</b>
                  </td>
                  <td data-label="Продано">{s.units} шт</td>
                  <td data-label="Выручка">{money(s.revenue)}</td>
                  <td data-label="Себестоимость">{money(s.cogs)}</td>
                  <td data-label="Валовая прибыль">
                    <b className={s.grossProfit >= 0 ? 'pos' : 'neg'}>{signedMoney(s.grossProfit)}</b>
                  </td>
                  <td data-label="Аренда">{money(s.rent)}</td>
                  <td data-label="Упущено" className={s.lostUnits > 0 ? 'neg' : ''}>
                    {s.lostUnits > 0 ? `${s.lostUnits} шт · ${money(s.lostRevenue)}` : '–'}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td data-label="Итого">
                  <b>Вся сеть</b>
                </td>
                <td data-label="Продано">
                  <b>{analytics.total.units} шт</b>
                </td>
                <td data-label="Выручка">
                  <b>{money(analytics.total.revenue)}</b>
                </td>
                <td data-label="Себестоимость">
                  <b>{money(analytics.total.cogs)}</b>
                </td>
                <td data-label="Валовая прибыль">
                  <b className={analytics.total.grossProfit >= 0 ? 'pos' : 'neg'}>{signedMoney(analytics.total.grossProfit)}</b>
                </td>
                <td data-label="Аренда + промо">
                  <b>{money(analytics.stores.reduce((sum, s) => sum + s.rent, 0) + analytics.marketing)}</b>
                  {analytics.marketing > 0 && <span className="cell-sub">в т.ч. промо {money(analytics.marketing)}</span>}
                </td>
                <td data-label="Упущено" className={analytics.total.lostUnits > 0 ? 'neg' : ''}>
                  {analytics.total.lostUnits > 0 ? `${analytics.total.lostUnits} шт · ${money(analytics.total.lostRevenue)}` : '–'}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        {analytics.stores.length > 1 && analytics.total.revenue > 0 && (
          <div className="cmp-bars" aria-label="Доля выручки по магазинам">
            {analytics.stores.map((s) => {
              const share = analytics.total.revenue > 0 ? (s.revenue / analytics.total.revenue) * 100 : 0;
              return (
                <div className="cmp-bar" key={s.storeId}>
                  <span className="cmp-bar__label">
                    {s.storeName} <b>{share.toFixed(0)}%</b>
                  </span>
                  <div className="cmp-bar__track">
                    <div className="cmp-bar__fill" style={{ width: `${share}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {analytics.total.revenue === 0 && (
          <p className="hint-line">За выбранный период продаж ещё не было: откройте день, чтобы увидеть сравнение магазинов.</p>
        )}
      </section>

      <section className="panel" data-testid="price-calculator">
        <SectionTitle
          icon={<Icon name="model" size={22} />}
          title="Калькулятор цены: «что если»"
          subtitle="Показывает ожидаемый спрос, выручку и валовую прибыль за планируемый день при другой цене – по той же формуле, по которой покупают покупатели. Погода, день недели, промо и выученные коэффициенты уже учтены."
        />
        <div className="calc-grid">
          <div className="field">
            <label className="field__label" htmlFor="calc-store">
              Магазин
            </label>
            <select id="calc-store" className="select-input" value={calcStore?.id ?? ''} onChange={(e) => setCalcStoreId(e.target.value)}>
              {state.stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="field__label" htmlFor="calc-product">
              Товар
            </label>
            <select id="calc-product" className="select-input" value={calcProduct?.id ?? ''} onChange={(e) => setCalcProductId(e.target.value)}>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="field__label" htmlFor="calc-price">
              Цена, ₽
            </label>
            <div className="calc-price">
              <input
                id="calc-price"
                className="text-input"
                type="number"
                inputMode="numeric"
                min={1}
                max={100000}
                step={1}
                value={calcPriceText}
                onChange={(e) => setCalcPriceText(e.target.value)}
                aria-describedby="calc-price-hint"
              />
              <button type="button" className="btn btn--ghost btn--small" onClick={() => setCalcPriceText(String(calcCurrentPrice))}>
                Текущая: {money(calcCurrentPrice)}
              </button>
            </div>
            <span id="calc-price-hint" className="field__hint">
              Закупка {calcProduct ? money(calcProduct.cost) : '–'} · на полке {whatIf ? whatIf.stock : 0} шт · базовая цена {calcProduct ? money(calcProduct.basePrice) : '–'}
            </span>
          </div>
        </div>

        {!whatIf || !calcProduct ? (
          <p className="hint-line">Введите цену больше нуля, чтобы увидеть прогноз.</p>
        ) : (
          <>
            <div className="stats-grid stats-grid--4 calc-results" data-testid="calc-results">
              <div className="stat">
                <div className="stat__label">Ожидаемый спрос за день</div>
                <div className="stat__value">{whatIf.demand} шт</div>
                <div className="stat__hint">
                  при текущей цене {money(whatIf.currentPrice)} – {whatIf.currentDemand} шт{' '}
                  {demandDelta !== 0 && (
                    <b className={demandDelta > 0 ? 'pos' : 'neg'}>
                      ({signedUnits(demandDelta)})
                    </b>
                  )}
                </div>
              </div>
              <div className="stat">
                <div className="stat__label">Выручка за день</div>
                <div className="stat__value">{money(whatIf.revenue)}</div>
                <div className="stat__hint">при текущей цене – {money(whatIf.currentRevenue)}</div>
              </div>
              <div className="stat">
                <div className="stat__label">Себестоимость продаж</div>
                <div className="stat__value">{money(whatIf.cogs)}</div>
                <div className="stat__hint">
                  наценка к цене {whatIf.price > 0 ? Math.round(((whatIf.price - calcProduct.cost) / whatIf.price) * 100) : 0}% · наценка к закупке{' '}
                  {Math.round(((whatIf.price - calcProduct.cost) / calcProduct.cost) * 100)}%
                </div>
              </div>
              <div className="stat stat--ok">
                <div className="stat__label">Валовая прибыль за день</div>
                <div className="stat__value">{signedMoney(whatIf.grossProfit)}</div>
                <div className="stat__hint">
                  при текущей цене – {signedMoney(whatIf.currentGrossProfit)}{' '}
                  {grossDelta !== 0 && (
                    <b className={grossDelta > 0 ? 'pos' : 'neg'}>
                      ({signedMoney(grossDelta)})
                    </b>
                  )}
                </div>
              </div>
            </div>
            {whatIf.demand > whatIf.stock && (
              <p className="notice notice--warn" data-testid="calc-stock-warning">
                На полке сейчас {whatIt(whatIf.stock, 'шт')}, а спрос ожидается {whatIf.demand} шт. Без дозаказа часть покупателей уйдёт: продастся не больше{' '}
                {whatIf.stock} шт, выручка будет {money(whatIf.stock * whatIf.price)}. Загляните в автозаказ или закажите товар заранее.
              </p>
            )}
            <p className="hint-line">
              Расчёт без случайного шума и без аренды: фактический спрос за день может отклониться примерно на ±{(10).toFixed(0)}% (модель шума), а аренда и промо
              вычитаются из общей прибыли дня. Сегодняшний суммарный прогноз спроса по всем товарам – {Math.round(forecastTotal)} шт.
            </p>
          </>
        )}
      </section>
    </div>
  );
}

function signedUnits(n: number): string {
  return n > 0 ? `+${n} шт` : `−${Math.abs(n)} шт`;
}

/** «1 шт», «2 шт», «5 шт» – короткая форма для подсказки. */
function whatIt(n: number, unit: string): string {
  return `${n} ${unit}`;
}
