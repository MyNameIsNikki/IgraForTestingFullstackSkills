import { useEffect, useMemo, useState } from 'react';
import { PRODUCT_BY_ID } from '../game/catalog';
import { money, signedMoney } from '../game/format';
import {
  OP_TYPE_LABELS,
  PERIOD_LABELS,
  PRICE_DIRECTION_LABELS,
  filterOpsByPeriod,
  filterPriceHistory,
  getAvailableProducts,
  getBreakEven,
  getWeekComparison,
  reconcile,
  type PeriodKey,
} from '../game/engine';
import type { GameState, OpType, PriceDirection, PriceHistoryFilter } from '../game/types';
import { daysCsv, downloadText, operationsCsv, priceHistoryCsv } from '../export';
import { Icon, ProductGlyph, type IconName } from './art';
import { CashChart, RevenueProfitChart } from './charts';
import { FinancialReportModal } from './Modals';
import { Badge, EmptyState, Pagination, SectionTitle, type BadgeTone } from './ui';

const PERIODS: PeriodKey[] = ['all', 'day', '7', '30'];
const PAGE_SIZE = 15;

const TYPE_TONES: Record<OpType, BadgeTone> = {
  sale: 'ok',
  purchase: 'info',
  rent: 'neutral',
  marketing: 'accent',
  expansion: 'warn',
  withdrawal: 'coffee',
};

const TYPE_ICON: Record<OpType, IconName> = {
  sale: 'coin',
  purchase: 'box',
  rent: 'store',
  marketing: 'arrow',
  expansion: 'store',
  withdrawal: 'user',
};

export function OperationsTab({ state }: { state: GameState }) {
  const [period, setPeriod] = useState<PeriodKey>('all');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'auto' | OpType>('all');
  const [storeFilter, setStoreFilter] = useState<'all' | 'network' | string>('all');
  const [page, setPage] = useState(1);
  const [reportOpen, setReportOpen] = useState(false);
  const [pricePeriod, setPricePeriod] = useState<PeriodKey>('all');
  const [priceStore, setPriceStore] = useState<'all' | string>('all');
  const [priceProduct, setPriceProduct] = useState<'all' | string>('all');
  const [priceDirection, setPriceDirection] = useState<PriceDirection>('all');

  const rec = useMemo(() => reconcile(state, period), [state, period]);
  const t = rec.totals;
  const breakEven = useMemo(() => getBreakEven(state), [state]);
  const week = useMemo(() => getWeekComparison(state), [state]);
  const priceFilter = useMemo<Partial<PriceHistoryFilter>>(
    () => ({ period: pricePeriod, storeId: priceStore, productId: priceProduct, direction: priceDirection }),
    [pricePeriod, priceStore, priceProduct, priceDirection],
  );
  const priceHistory = state.priceHistory ?? [];
  const priceChanges = useMemo(() => filterPriceHistory(state, priceFilter), [state, priceFilter]);
  const priceProducts = useMemo(() => getAvailableProducts(state.stage), [state.stage]);
  const priceUps = priceChanges.filter((ch) => ch.newPrice > ch.oldPrice).length;
  const priceDowns = priceChanges.length - priceUps;
  const fmtPct = (value: number) => `${(value * 100).toFixed(1).replace('.', ',')}%`;
  const money0 = (value: number) => `${Math.round(value).toLocaleString('ru-RU')} ₽`;
  const deltaPct = (delta: number, base: number) => (base === 0 ? '–' : `${delta > 0 ? '+' : ''}${Math.round((delta / Math.abs(base)) * 100)}%`);

  const baseOps = useMemo(() => filterOpsByPeriod(state.operations, period, rec.refDay), [state.operations, period, rec.refDay]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = baseOps.filter((op) => {
      if (typeFilter === 'auto') {
        if (op.source !== 'auto') return false;
      } else if (typeFilter !== 'all' && op.type !== typeFilter) {
        return false;
      }
      if (storeFilter === 'network') {
        if (op.storeId !== null) return false;
      } else if (storeFilter !== 'all' && op.storeId !== storeFilter) {
        return false;
      }
      if (q) {
        const haystack = [
          OP_TYPE_LABELS[op.type],
          op.storeName,
          op.note,
          op.source === 'auto' ? 'авто автозаказ' : '',
          ...op.items.map((it) => PRODUCT_BY_ID[it.productId]?.name ?? it.productId),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
    return list.reverse(); // новые операции сверху
  }, [baseOps, search, typeFilter, storeFilter]);

  useEffect(() => {
    setPage(1);
  }, [period, search, typeFilter, storeFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageOps = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const showDays = period === 'all' ? (state.operations.length > 0 ? `дни ${rec.fromDay}–${rec.toDay}` : 'операций пока нет') : `дни ${rec.fromDay}–${rec.toDay}`;
  const weekRows =
    week.previous && week.deltas
      ? [
          { label: 'Выручка', cur: week.current.revenue, prev: week.previous.revenue, delta: week.deltas.revenue, fmt: money, goodUp: true },
          { label: 'Прибыль', cur: week.current.profit, prev: week.previous.profit, delta: week.deltas.profit, fmt: signedMoney, goodUp: true },
          { label: 'Упущенная выручка', cur: week.current.lostRevenue, prev: week.previous.lostRevenue, delta: week.deltas.lostRevenue, fmt: money, goodUp: false },
          { label: 'Продано, шт', cur: week.current.units, prev: week.previous.units, delta: week.deltas.units, fmt: (v: number) => `${v} шт`, goodUp: true },
          { label: 'Средний чек', cur: week.current.avgCheck, prev: week.previous.avgCheck, delta: week.deltas.avgCheck, fmt: money, goodUp: true },
        ]
      : [];

  return (
    <>
    <div className="tab-stack">
      <section className="panel">
        <SectionTitle
          icon={<Icon name="ledger" size={22} />}
          title="Сверка итогов"
          subtitle="Итоги считаются только по сохранённым операциям. Деньги магазина и деньги, забранные владельцем, показаны раздельно."
          right={
            <div className="export-actions">
              <div className="segmented" role="group" aria-label="Период сверки">
                {PERIODS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className={`segmented__btn ${period === p ? 'is-active' : ''}`}
                    onClick={() => setPeriod(p)}
                    aria-pressed={period === p}
                  >
                    {PERIOD_LABELS[p]}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="btn btn--primary btn--small"
                onClick={() => setReportOpen(true)}
                data-testid="open-financial-report"
                title="Открыть отчёт о прибылях и убытках и движении денег для печати или сохранения в PDF"
              >
                Отчёт для печати
              </button>
            </div>
          }
        />

        <div className="recon-period-line">
          Период: <b>{PERIOD_LABELS[period]}</b> · {showDays} · операций в периоде: <b>{t.count}</b>
        </div>

        <div className="recon-grid">
          <div className="recon-card">
            <h3 className="recon-card__title">Как получилась прибыль</h3>
            <dl className="recon-list">
              <div>
                <dt>Выручка от продаж</dt>
                <dd className="pos">{signedMoney(t.revenue)}</dd>
              </div>
              <div>
                <dt>− Себестоимость проданных товаров</dt>
                <dd className={t.cogs ? 'neg' : ''}>{signedMoney(-t.cogs)}</dd>
              </div>
              <div className="recon-list__sub">
                <dt>= Валовая прибыль</dt>
                <dd>{signedMoney(t.grossProfit)}</dd>
              </div>
              <div>
                <dt>− Аренда</dt>
                <dd className={t.rent ? 'neg' : ''}>{signedMoney(-t.rent)}</dd>
              </div>
              <div>
                <dt>− Промо</dt>
                <dd className={t.marketing ? 'neg' : ''}>{signedMoney(-t.marketing)}</dd>
              </div>
              <div className="recon-list__sub">
                <dt>= Операционная прибыль</dt>
                <dd>{signedMoney(t.operatingProfit)}</dd>
              </div>
              <div>
                <dt>− Расходы на развитие (открытие точек)</dt>
                <dd className={t.expansion ? 'neg' : ''}>{signedMoney(-t.expansion)}</dd>
              </div>
              <div className="recon-list__total">
                <dt>= Чистая прибыль периода</dt>
                <dd className={t.netProfit >= 0 ? 'pos' : 'neg'}>{signedMoney(t.netProfit)}</dd>
              </div>
            </dl>
            <p className="hint-line">
              Закупки ({money(t.purchases)}) и выводы владельцу ({money(t.withdrawals)}) не вычитаются из прибыли: закупки превращаются в товарный запас, а вывод – это
              распределение уже заработанной прибыли.
            </p>
          </div>

          <div className="recon-card">
            <h3 className="recon-card__title">Куда пришли деньги</h3>
            <dl className="recon-list recon-list--cash">
              <div>
                <dt>Деньги на начало периода</dt>
                <dd>{money(rec.cashStart)}</dd>
              </div>
              <div>
                <dt>+ Выручка</dt>
                <dd className={t.revenue ? 'pos' : ''}>{signedMoney(t.revenue)}</dd>
              </div>
              <div>
                <dt>− Закупки товара</dt>
                <dd className={t.purchases ? 'neg' : ''}>{signedMoney(-t.purchases)}</dd>
              </div>
              <div>
                <dt>− Аренда</dt>
                <dd className={t.rent ? 'neg' : ''}>{signedMoney(-t.rent)}</dd>
              </div>
              <div>
                <dt>− Промо</dt>
                <dd className={t.marketing ? 'neg' : ''}>{signedMoney(-t.marketing)}</dd>
              </div>
              <div>
                <dt>− Расходы на развитие</dt>
                <dd className={t.expansion ? 'neg' : ''}>{signedMoney(-t.expansion)}</dd>
              </div>
              <div>
                <dt>− Выводы владельцу</dt>
                <dd className={t.withdrawals ? 'neg' : ''}>{signedMoney(-t.withdrawals)}</dd>
              </div>
              <div className="recon-list__total">
                <dt>= Деньги на конец периода</dt>
                <dd>{money(rec.cashEnd)}</dd>
              </div>
            </dl>
            <p className="hint-line">
              В кассе магазина сейчас: <b>{money(state.cash)}</b>. Забрано владельцем за всё время: <b>{money(rec.lifetimeWithdrawn)}</b> – это личные деньги владельца, они
              не входят в кассу.
            </p>
          </div>
        </div>

        <div className={`recon-check ${rec.balanced ? 'is-ok' : 'is-bad'}`} data-testid="recon-check">
          <div className="recon-check__stamp" aria-hidden="true">
            <span>{rec.balanced ? 'Сверка сошлась' : 'Есть расхождение'}</span>
            <small>{rec.balanced ? 'расхождение 0 ₽' : `${signedMoney(rec.identityDiscrepancy)} ₽`}</small>
          </div>
          <div className="recon-check__text">
            <b>{rec.balanced ? 'Сверка сходится: расхождение 0 ₽' : 'Обнаружено расхождение!'}</b>
            <div className="recon-check__formula">
              Δ денег ({signedMoney(rec.cashDelta)}) = Прибыль ({signedMoney(t.netProfit)}) − Δ товарного запаса ({signedMoney(rec.inventoryDelta)}) − Выводы владельцу (
              {signedMoney(t.withdrawals)})
            </div>
            <div className="recon-check__meta">
              Товарный запас: {money(rec.inventoryStart)} → {money(rec.inventoryEnd)} · Капитал (деньги + запас): {money(rec.capitalStart)} → {money(rec.capitalEnd)} ·
              Расхождение по кассе: {signedMoney(rec.cashDiscrepancy)} ₽ · по балансу: {signedMoney(rec.identityDiscrepancy)} ₽
            </div>
          </div>
        </div>
        <p className="hint-line">
          Почему прибыль не равна изменению денег: закупка партии уменьшает кассу, но увеличивает запас на ту же сумму. При продаже запас уменьшается на себестоимость
          и признаётся расходом. Цены и себестоимость фиксируются в момент операции, поэтому прошлые записи не меняются.
        </p>
      </section>

      <section className="panel" data-testid="breakeven-panel">
        <SectionTitle
          icon={<Icon name="coin" size={22} />}
          title="Безубыточность и сравнение недель"
          subtitle="Сколько нужно продавать в день, чтобы покрыть аренду и промо, и что изменилось по сравнению с прошлой неделей."
        />
        <div className="recon-grid">
          <div className="recon-card" data-testid="breakeven">
            <h3 className="recon-card__title">Точка безубыточности</h3>
            <dl className="recon-list">
              <div>
                <dt>Постоянные расходы в день</dt>
                <dd>
                  {money(breakEven.fixedDaily)}
                  <span className="cell-sub">
                    аренда {money(breakEven.rentDaily)} + промо {money(breakEven.marketingDaily)}
                  </span>
                </dd>
              </div>
              <div>
                <dt>Средняя маржа после себестоимости</dt>
                <dd>{fmtPct(breakEven.marginRatio)}</dd>
              </div>
              <div className="recon-list__sub">
                <dt>Нужно продавать в день</dt>
                <dd>
                  {breakEven.breakEvenUnits} шт · {money0(breakEven.breakEvenRevenue)}
                </dd>
              </div>
              <div>
                <dt>Сейчас в среднем за день {breakEven.hasData ? `(дней: ${breakEven.daysUsed})` : '(прогноз по ценам каталога)'}</dt>
                <dd>
                  {breakEven.hasData ? `${money0(breakEven.currentDailyRevenue)} · ${breakEven.currentDailyUnits.toFixed(1).replace('.', ',')} шт` : '–'}
                </dd>
              </div>
              <div className="recon-list__total">
                <dt>Прибыль в среднем за день</dt>
                <dd className={breakEven.currentDailyProfit >= 0 ? 'pos' : 'neg'}>
                  {breakEven.hasData ? signedMoney(breakEven.currentDailyProfit) : '–'}
                </dd>
              </div>
            </dl>
            {!breakEven.hasData ? (
              <p className="hint-line">Проживите хотя бы один день – появятся средняя маржа, средний чек и фактическая выручка в день.</p>
            ) : breakEven.currentDailyRevenue >= breakEven.breakEvenRevenue && !breakEven.losingMoney ? (
              <p className="hint-line">
                <Badge tone="ok">Выше безубыточности</Badge> Средняя выручка {money0(breakEven.currentDailyRevenue)} в день покрывает постоянные расходы. Средний чек –{' '}
                {money(breakEven.avgCheck)}.
              </p>
            ) : (
              <p className="hint-line">
                <Badge tone={breakEven.losingMoney ? 'danger' : 'warn'}>{breakEven.losingMoney ? 'Работаете в убыток' : 'Ниже безубыточности'}</Badge> Чтобы выйти в ноль, нужно
                около {breakEven.breakEvenUnits} шт в день (выручка {money0(breakEven.breakEvenRevenue)}) – это на{' '}
                {Math.max(0, breakEven.breakEvenUnits - Math.round(breakEven.currentDailyUnits))} шт больше текущего среднего. Помогут рост цен в разумных пределах, закупка
                под прогноз спроса и промо.
              </p>
            )}
          </div>

          <div className="recon-card" data-testid="week-comparison">
            <h3 className="recon-card__title">Неделя к неделе</h3>
            {week.current.days === 0 ? (
              <p className="hint-line">Проживите первые дни – здесь появится сравнение последних 7 дней с предыдущими 7.</p>
            ) : !week.previous || !week.deltas ? (
              <>
                <p className="hint-line">
                  Прожито дней: <b>{week.current.days}</b> (дни {week.current.fromDay}–{week.current.toDay}). Для сравнения с прошлой неделей нужно хотя бы 8 прожитых дней.
                </p>
                <dl className="recon-list">
                  <div>
                    <dt>Выручка</dt>
                    <dd>{money(week.current.revenue)}</dd>
                  </div>
                  <div>
                    <dt>Прибыль</dt>
                    <dd className={week.current.profit >= 0 ? 'pos' : 'neg'}>{signedMoney(week.current.profit)}</dd>
                  </div>
                  <div>
                    <dt>Упущенная выручка</dt>
                    <dd>{money(week.current.lostRevenue)}</dd>
                  </div>
                  <div>
                    <dt>Средний чек</dt>
                    <dd>{money(week.current.avgCheck)}</dd>
                  </div>
                </dl>
              </>
            ) : (
              <>
                <div className="table-wrap">
                  <table className="data-table data-table--compact week-table" data-testid="week-table">
                    <thead>
                      <tr>
                        <th>Показатель</th>
                        <th>
                          Дни {week.current.fromDay}–{week.current.toDay}
                        </th>
                        <th>
                          Дни {week.previous.fromDay}–{week.previous.toDay}
                        </th>
                        <th>Изменение</th>
                      </tr>
                    </thead>
                    <tbody>
                      {weekRows.map((r) => {
                        const good = r.delta === 0 ? null : r.goodUp ? r.delta > 0 : r.delta < 0;
                        const cls = good === null ? '' : good ? 'pos' : 'neg';
                        return (
                          <tr key={r.label}>
                            <td data-label="Показатель">
                              <b>{r.label}</b>
                            </td>
                            <td data-label="Эта неделя">{r.fmt(r.cur)}</td>
                            <td data-label="Прошлая неделя">{r.fmt(r.prev)}</td>
                            <td data-label="Изменение" className={cls}>
                              <b>
                                {r.fmt === money || r.fmt === signedMoney ? signedMoney(r.delta) : `${r.delta > 0 ? '+' : ''}${r.delta.toFixed(1).replace('.', ',')} шт`}
                              </b>
                              <span className="cell-sub">{deltaPct(r.delta, r.prev)}</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="hint-line">
                  «Эта неделя» – последние {week.current.days} прожитых дней, «прошлая» – {week.previous.days} дней перед ними. Зелёным показано улучшение, красным –
                  ухудшение: рост упущенной выручки – это плохо.
                </p>
              </>
            )}
          </div>
        </div>
      </section>

      <section className="panel" data-testid="dynamics-panel">
        <SectionTitle
          icon={<Icon name="arrow" size={22} />}
          title="Динамика по дням"
          subtitle="Выручка, прибыль и деньги в кассе на конец каждого дня – по последним 30 прожитым дням. Наведите курсор на столбик, чтобы увидеть точную сумму."
        />
        {state.days.length === 0 ? (
          <p className="hint-line">Проживите первый день – здесь появятся графики выручки, прибыли и денег в кассе.</p>
        ) : (
          <div className="charts-grid">
            <div className="chart-card">
              <div className="chart-card__head">
                <h3 className="chart-card__title">Выручка и прибыль по дням</h3>
                <div className="chart-card__legend">
                  <span>
                    <i className="lg lg--revenue" /> выручка
                  </span>
                  <span>
                    <i className="lg lg--profit" /> прибыль
                  </span>
                  <span>
                    <i className="lg lg--loss" /> убыток
                  </span>
                </div>
              </div>
              <RevenueProfitChart days={state.days} />
            </div>
            {state.days.some((d) => typeof d.cashEnd === 'number') && (
              <div className="chart-card">
                <div className="chart-card__head">
                  <h3 className="chart-card__title">Деньги в кассе на конец дня</h3>
                  <div className="chart-card__legend">
                    <span>
                      <i className="lg lg--cash" /> касса
                    </span>
                  </div>
                </div>
                <CashChart days={state.days} />
              </div>
            )}
          </div>
        )}
      </section>

      <section className="panel">
        <SectionTitle
          icon={<Icon name="clock" size={22} />}
          title="История операций"
          subtitle="Каждая строка показывает, как операция изменила остатки товаров и деньги в кассе."
          right={
            <div className="export-actions">
              <button
                type="button"
                className="btn btn--ghost btn--small"
                onClick={() => downloadText(`larek-to-chain-operations-day-${state.day}.csv`, operationsCsv(state), 'text/csv')}
                data-testid="export-ops-csv"
                title="Скачать все операции в CSV для Excel"
              >
                CSV операций
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--small"
                onClick={() => downloadText(`larek-to-chain-days-day-${state.day}.csv`, daysCsv(state), 'text/csv')}
                data-testid="export-days-csv"
                title="Скачать итоги по дням в CSV для Excel"
              >
                CSV итогов по дням
              </button>
            </div>
          }
        />

        <div className="filters">
          <div className="field field--grow">
            <label className="field__label" htmlFor="ops-search">
              Поиск
            </label>
            <input
              id="ops-search"
              className="text-input"
              type="search"
              placeholder="Товар, магазин, заметка…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="field__label" htmlFor="ops-type">
              Тип операции
            </label>
            <select id="ops-type" className="select-input" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}>
              <option value="all">Все типы</option>
              <option value="auto">Только автозаказ</option>
              {(Object.keys(OP_TYPE_LABELS) as OpType[]).map((tp) => (
                <option key={tp} value={tp}>
                  {OP_TYPE_LABELS[tp]}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="field__label" htmlFor="ops-store">
              Магазин
            </label>
            <select id="ops-store" className="select-input" value={storeFilter} onChange={(e) => setStoreFilter(e.target.value)}>
              <option value="all">Все магазины</option>
              {state.stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
              <option value="network">Вся сеть / владелец</option>
            </select>
          </div>
          <div className="filters__count" data-testid="ops-count">
            Найдено: <b>{filtered.length}</b> из {baseOps.length} за период
          </div>
        </div>

        {pageOps.length === 0 ? (
          <EmptyState
            icon={<Icon name="ledger" size={30} />}
            title={state.operations.length === 0 ? 'Операций пока нет' : 'По выбранным фильтрам ничего нет'}
            text={
              state.operations.length === 0
                ? 'Сделайте первую закупку или откройте день – здесь появятся поставки, продажи, аренда и другие операции.'
                : 'Измените запрос, тип, магазин или период сверки.'
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table ops-table" data-testid="ops-table">
                <thead>
                  <tr>
                    <th>День</th>
                    <th>Тип</th>
                    <th>Магазин</th>
                    <th>Товары, количество и остатки</th>
                    <th>Сумма</th>
                    <th>Деньги в кассе</th>
                  </tr>
                </thead>
                <tbody>
                  {pageOps.map((op) => (
                    <tr key={op.id} data-testid={`op-row-${op.id}`}>
                      <td data-label="День">
                        <b>{op.day}</b>
                      </td>
                      <td data-label="Тип">
                        <span className="op-type-cell">
                          <Badge tone={TYPE_TONES[op.type]}>
                            <Icon name={TYPE_ICON[op.type]} size={12} />
                            {OP_TYPE_LABELS[op.type]}
                          </Badge>
                          {op.source === 'auto' && <Badge tone="auto">Авто</Badge>}
                        </span>
                      </td>
                      <td data-label="Магазин">{op.storeId ? <b>{op.storeName}</b> : <span className="muted">{op.storeName}</span>}</td>
                      <td data-label="Товары и остатки">
                        {op.items.length > 0 ? (
                          <div className="op-items">
                            {op.items.map((it) => {
                              const p = PRODUCT_BY_ID[it.productId];
                              return (
                                <div className="op-item" key={it.productId}>
                                  <span className="op-item__glyph">
                                    <ProductGlyph productId={it.productId} size={22} />
                                  </span>
                                  <span>
                                    <b>{p?.name ?? it.productId}</b>: {it.qty} шт × {money(it.unitPrice)}
                                    {op.type === 'sale' && it.cost !== undefined ? ` · себестоимость ${money(it.cost)}` : ''} · остаток{' '}
                                    <span className="nowrap">
                                      {it.stockBefore} → <b>{it.stockAfter}</b> шт
                                    </span>
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="muted">{op.note}</span>
                        )}
                      </td>
                      <td data-label="Сумма" className={`nowrap ${op.amount >= 0 ? 'pos' : 'neg'}`}>
                        <b>{signedMoney(op.amount)}</b>
                      </td>
                      <td data-label="Деньги в кассе">
                        <span className="cash-change nowrap">
                          {money(op.cashBefore)} → <b>{money(op.cashAfter)}</b>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={safePage}
              totalPages={totalPages}
              onChange={setPage}
              note={`Показано ${(safePage - 1) * PAGE_SIZE + 1}–${Math.min(safePage * PAGE_SIZE, filtered.length)} из ${filtered.length} · всего операций за всё время: ${state.operations.length}`}
            />
          </>
        )}
      </section>

      <section className="panel" data-testid="price-history-panel">
        <SectionTitle
          icon={<Icon name="ledger" size={22} />}
          title="Журнал изменений цен"
          subtitle="Аудит цен: кто, где и когда менял цену. Записи журнала не являются денежными операциями и не влияют на прибыль и сверку."
          right={
            <div className="export-actions">
              <button
                type="button"
                className="btn btn--ghost btn--small"
                onClick={() => downloadText(`larek-to-chain-price-history-day-${state.day}.csv`, priceHistoryCsv(state, priceFilter), 'text/csv')}
                data-testid="export-price-csv"
                title="Скачать записи журнала цен (с учётом выбранных фильтров) в CSV для Excel"
              >
                CSV журнала цен
              </button>
            </div>
          }
        />

        <div className="filters">
          <div className="field">
            <label className="field__label" htmlFor="price-period">
              Период
            </label>
            <select id="price-period" className="select-input" value={pricePeriod} onChange={(e) => setPricePeriod(e.target.value as PeriodKey)} data-testid="price-period">
              {PERIODS.map((p) => (
                <option key={p} value={p}>
                  {PERIOD_LABELS[p]}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="field__label" htmlFor="price-store">
              Магазин
            </label>
            <select id="price-store" className="select-input" value={priceStore} onChange={(e) => setPriceStore(e.target.value)} data-testid="price-store">
              <option value="all">Все магазины</option>
              {state.stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="field__label" htmlFor="price-product">
              Товар
            </label>
            <select id="price-product" className="select-input" value={priceProduct} onChange={(e) => setPriceProduct(e.target.value)} data-testid="price-product">
              <option value="all">Все товары</option>
              {priceProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="field__label" htmlFor="price-direction">
              Направление
            </label>
            <select
              id="price-direction"
              className="select-input"
              value={priceDirection}
              onChange={(e) => setPriceDirection(e.target.value as PriceDirection)}
              data-testid="price-direction"
            >
              {(Object.keys(PRICE_DIRECTION_LABELS) as PriceDirection[]).map((d) => (
                <option key={d} value={d}>
                  {PRICE_DIRECTION_LABELS[d]}
                </option>
              ))}
            </select>
          </div>
          <div className="filters__count" data-testid="price-history-count">
            Найдено: <b>{priceChanges.length}</b> из {priceHistory.length} · повышений {priceUps} · понижений {priceDowns}
          </div>
        </div>

        {priceChanges.length === 0 ? (
          <EmptyState
            icon={<Icon name="ledger" size={30} />}
            title={priceHistory.length === 0 ? 'Цены ещё не менялись' : 'По выбранным фильтрам ничего нет'}
            text={
              priceHistory.length === 0
                ? 'Измените цену товара на вкладке «Управление» или «Товары и остатки» – здесь появится запись «было → стало» с днём, магазином и товаром.'
                : 'Измените период, магазин, товар или направление изменения.'
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table ops-table price-table" data-testid="price-history-table">
                <thead>
                  <tr>
                    <th>День</th>
                    <th>Магазин</th>
                    <th>Товар</th>
                    <th>Цена</th>
                    <th>Изменение</th>
                  </tr>
                </thead>
                <tbody>
                  {priceChanges.map((ch) => {
                    const delta = ch.newPrice - ch.oldPrice;
                    const pct = ch.oldPrice > 0 ? Math.round((delta / ch.oldPrice) * 1000) / 10 : 0;
                    return (
                      <tr key={ch.id} data-testid={`price-row-${ch.id}`}>
                        <td data-label="День">
                          <b>{ch.day}</b>
                        </td>
                        <td data-label="Магазин">
                          <b>{ch.storeName}</b>
                        </td>
                        <td data-label="Товар">
                          <span className="prod-inline">
                            <span className="prod-glyph">
                              <ProductGlyph productId={ch.productId} size={24} />
                            </span>
                            <b>{ch.productName}</b>
                          </span>
                        </td>
                        <td data-label="Цена">
                          <span className="cash-change nowrap">
                            {money(ch.oldPrice)} → <b>{money(ch.newPrice)}</b>
                          </span>
                        </td>
                        <td data-label="Изменение">
                          <Badge tone={delta > 0 ? 'info' : 'accent'}>
                            {signedMoney(delta)} · {pct > 0 ? '+' : ''}
                            {pct.toFixed(1).replace('.', ',')}%
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {priceChanges.length > 1 && (
              <p className="hint-line" data-testid="price-history-shown">
                Показаны все найденные записи: {priceChanges.length} · всего изменений цен за всё время: {priceHistory.length}
              </p>
            )}
          </>
        )}
        <p className="hint-line">
          Изменение цены не создаёт денежную операцию: прибыль и сверка считаются по ценам, зафиксированным в уже проданных товарах, поэтому прошлые записи не
          пересчитываются. В старых сохранениях журнал начинается с первого изменения цены после обновления.
        </p>
      </section>
    </div>
    {reportOpen && <FinancialReportModal state={state} period={period} onClose={() => setReportOpen(false)} />}
    </>
  );
}
