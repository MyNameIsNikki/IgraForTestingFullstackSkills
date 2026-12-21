import { useEffect, useMemo, useState } from 'react';
import { money } from '../game/format';
import {
  FORECAST_SAFETY,
  getAutomationPreview,
  getForecastPurchasePlan,
  purchaseByForecast,
  setAutomationRule,
  type ForecastPurchaseRow,
} from '../game/engine';
import type { AutomationEvent, GameState } from '../game/types';
import { Icon, ProductGlyph } from './art';
import { runResult, type SetGame, type ToastFn } from './shared';
import { Badge, EmptyState, Pagination, SectionTitle } from './ui';

const STATUS_LABEL: Record<AutomationEvent['status'], string> = {
  ok: 'Выполнено',
  partial: 'Частично',
  skipped: 'Пропущено',
};
const STATUS_TONE: Record<AutomationEvent['status'], 'ok' | 'warn' | 'danger'> = {
  ok: 'ok',
  partial: 'warn',
  skipped: 'danger',
};
const PLAN_STATUS_LABEL: Record<ForecastPurchaseRow['status'], string> = {
  order: 'Заказать',
  partial: 'Частично',
  enough: 'Хватает',
  no_cash: 'Нет денег',
};
const PLAN_STATUS_TONE: Record<ForecastPurchaseRow['status'], 'ok' | 'warn' | 'danger' | 'info'> = {
  order: 'ok',
  partial: 'warn',
  enough: 'info',
  no_cash: 'danger',
};
const JOURNAL_PAGE = 10;

export function AutomationTab({ state, setGame, toast }: { state: GameState; setGame: SetGame; toast: ToastFn }) {
  const [enabled, setEnabled] = useState(state.automation.enabled);
  const [thresholdText, setThresholdText] = useState(String(state.automation.threshold));
  const [targetText, setTargetText] = useState(String(state.automation.target));
  const [useForecast, setUseForecast] = useState(!!state.automation.useForecast);
  const [statusFilter, setStatusFilter] = useState<'all' | AutomationEvent['status']>('all');
  const [page, setPage] = useState(1);

  useEffect(() => {
    setEnabled(state.automation.enabled);
    setThresholdText(String(state.automation.threshold));
    setTargetText(String(state.automation.target));
    setUseForecast(!!state.automation.useForecast);
  }, [state.automation.enabled, state.automation.threshold, state.automation.target, state.automation.useForecast]);

  const threshold = Number(thresholdText);
  const target = Number(targetText);
  const errors: string[] = [];
  if (!Number.isInteger(threshold) || threshold < 0 || threshold > 500) errors.push('Порог срабатывания – целое число от 0 до 500 шт.');
  if (!Number.isInteger(target) || target < 1 || target > 1000) errors.push('Целевой остаток – целое число от 1 до 1000 шт.');
  if (errors.length === 0 && target <= threshold) errors.push('Целевой остаток должен быть больше порога, иначе правило не сможет пополнить запас.');
  const valid = errors.length === 0;
  const draftRule = { enabled, threshold, target, useForecast };
  const dirty =
    enabled !== state.automation.enabled ||
    threshold !== state.automation.threshold ||
    target !== state.automation.target ||
    useForecast !== !!state.automation.useForecast;

  const preview = useMemo(
    () => getAutomationPreview({ ...state, automation: valid ? draftRule : state.automation }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, valid, enabled, threshold, target, useForecast],
  );

  const plan = useMemo(() => getForecastPurchasePlan(state), [state]);
  const planRows = plan.filter((r) => r.recommendQty > 0);
  const planTotals = useMemo(() => {
    const out = { qty: 0, cost: 0, affordable: 0 };
    for (const r of plan) {
      out.qty += r.recommendQty;
      out.cost += r.cost;
      out.affordable += r.affordableQty;
    }
    return out;
  }, [plan]);

  const orderByForecast = () => {
    runResult(
      purchaseByForecast(state),
      setGame,
      toast,
      'Закупка по прогнозу выполнена: остатки пополнены под ожидаемый спрос следующего дня.',
    );
  };

  const save = () => {
    if (!valid) {
      toast(errors[0], 'error');
      return;
    }
    runResult(
      setAutomationRule(state, draftRule),
      setGame,
      toast,
      enabled
        ? useForecast
          ? `Правило сохранено: если остаток ниже цели по прогнозу (прогноз спроса × ${FORECAST_SAFETY}, но не меньше ${target} шт), заказать до этой цели. Оно сработает при следующем открытии дня.`
          : `Правило сохранено: при остатке ≤ ${threshold} шт заказывать до ${target} шт. Оно сработает при следующем открытии дня.`
        : 'Автозаказ выключен. Правило не будет срабатывать при открытии дня.',
    );
  };

  const events = useMemo(() => {
    const list = state.automationLog.filter((e) => statusFilter === 'all' || e.status === statusFilter);
    return [...list].reverse();
  }, [state.automationLog, statusFilter]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter]);

  const totalPages = Math.max(1, Math.ceil(events.length / JOURNAL_PAGE));
  const safePage = Math.min(page, totalPages);
  const pageEvents = events.slice((safePage - 1) * JOURNAL_PAGE, safePage * JOURNAL_PAGE);

  const counts = useMemo(() => {
    const c = { ok: 0, partial: 0, skipped: 0, spent: 0 };
    for (const e of state.automationLog) {
      c[e.status] += 1;
      c.spent += e.cost;
    }
    return c;
  }, [state.automationLog]);

  return (
    <div className="tab-stack">
      <section className="panel">
        <SectionTitle
          icon={<Icon name="auto" size={22} />}
          title="Автозаказ товара"
          subtitle="Правило выполняется в начале каждого игрового дня – до продаж – для каждого магазина и каждого доступного товара."
        />

        <div className="automation-layout">
          <div className="automation-form">
            <label className="switch-row">
              <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} data-testid="auto-enabled" />
              <span className="switch" aria-hidden="true" />
              <span>
                <b>Автозаказ включён</b>
                <span className="cell-sub">Если выключить, правило не будет создавать поставки и записи в журнале.</span>
              </span>
            </label>

            <div className="automation-inputs">
              <div className="field">
                <label className="field__label" htmlFor="auto-threshold">
                  Если остаток ≤, шт
                </label>
                <input
                  id="auto-threshold"
                  className="text-input"
                  type="number"
                  min={0}
                  max={500}
                  step={1}
                  value={thresholdText}
                  onChange={(e) => setThresholdText(e.target.value)}
                  data-testid="auto-threshold"
                />
              </div>
              <div className="field">
                <label className="field__label" htmlFor="auto-target">
                  Заказать до остатка, шт
                </label>
                <input
                  id="auto-target"
                  className="text-input"
                  type="number"
                  min={1}
                  max={1000}
                  step={1}
                  value={targetText}
                  onChange={(e) => setTargetText(e.target.value)}
                  data-testid="auto-target"
                />
              </div>
            </div>

            <label className="switch-row switch-row--sub">
              <input type="checkbox" checked={useForecast} onChange={(e) => setUseForecast(e.target.checked)} data-testid="auto-forecast" />
              <span className="switch" aria-hidden="true" />
              <span>
                <b>Заказывать по прогнозу спроса</b>
                <span className="cell-sub">
                  Цель заказа станет max({valid ? target : '…'} шт; ожидаемый спрос на следующий день × {FORECAST_SAFETY}). Порог в этом режиме не используется: заказ
                  срабатывает, когда остаток ниже цели по прогнозу.
                </span>
              </span>
            </label>

            <div className="rule-example">
              {useForecast ? (
                <>
                  <b>Как читать правило.</b> Перед открытием дня система считает ожидаемый спрос на завтра по текущей цене, погоде, дню недели и промо. Цель – ожидаемый спрос ×{' '}
                  {FORECAST_SAFETY}, но не меньше {valid ? target : '…'} шт. Если остаток ниже цели, система докупит до цели (сколько позволят деньги). Прогноз не
                  учитывает случайный шум, поэтому запас × {FORECAST_SAFETY} страхует от всплесков.
                </>
              ) : (
                <>
                  <b>Как читать правило.</b> Если в магазине осталось {valid ? threshold : '…'} шт товара или меньше, система закупит столько, чтобы остаток стал{' '}
                  {valid ? target : '…'} шт. Например, при остатке {valid ? Math.max(0, threshold - 2) : '…'} шт будет заказано{' '}
                  {valid ? target - Math.max(0, threshold - 2) : '…'} шт.
                </>
              )}
            </div>

            {errors.length > 0 && (
              <div className="notice notice--warn" role="alert">
                {errors.map((e) => (
                  <div key={e}>{e}</div>
                ))}
              </div>
            )}
            {errors.length === 0 && valid && preview.some((r) => r.status !== 'ok') && (
              <div className="notice notice--warn">
                Денег не хватает на все заказы: часть поставок будет выполнена частично или пропущена. Точный расчёт – в таблице «Что сделает правило сейчас».
              </div>
            )}

            <div className="automation-actions">
              <button type="button" className="btn btn--primary" onClick={save} disabled={!valid || !dirty} data-testid="auto-save">
                {dirty ? 'Сохранить правило' : 'Правило сохранено'}
              </button>
              {dirty && (
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => {
                    setEnabled(state.automation.enabled);
                    setThresholdText(String(state.automation.threshold));
                    setTargetText(String(state.automation.target));
                    setUseForecast(!!state.automation.useForecast);
                  }}
                >
                  Вернуть текущие настройки
                </button>
              )}
              <span className="muted automation-actions__now">
                Сейчас:{' '}
                {state.automation.enabled
                  ? `вкл, ${state.automation.useForecast ? `по прогнозу (не меньше ${state.automation.target} шт)` : `порог ${state.automation.threshold} шт → цель ${state.automation.target} шт`}`
                  : 'выключено'}
              </span>
            </div>
          </div>

          <div className="automation-preview">
            <h3 className="recon-card__title">Что сделает правило сейчас</h3>
            <p className="hint-line">
              Расчёт по текущим остаткам и деньгам в кассе: так пройдёт автозаказ при открытии дня {state.day}. Деньги тратятся последовательно: сначала «Вода» в
              каждом магазине, затем «Хлеб» и так далее по каталогу.
            </p>
            {!enabled ? (
              <EmptyState icon={<Icon name="auto" size={28} />} title="Автозаказ выключен" text="Включите переключатель и сохраните правило, чтобы увидеть расчёт." />
            ) : preview.length === 0 ? (
              <EmptyState
                icon={<Icon name="check" size={28} />}
                title="Сейчас правило не сработает"
                text={
                  state.automation.useForecast
                    ? 'Во всех магазинах остатков хватает до цели по прогнозу спроса.'
                    : `Во всех магазинах остатки выше порога ${valid ? threshold : state.automation.threshold} шт.`
                }
              />
            ) : (
              <div className="table-wrap">
                <table className="data-table data-table--compact" data-testid="auto-preview">
                  <thead>
                    <tr>
                      <th>Магазин / товар</th>
                      <th>Остаток → цель</th>
                      <th>Будет заказано</th>
                      <th>Спишется</th>
                      <th>Статус</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.map((r) => (
                      <tr key={`${r.storeId}-${r.productId}`}>
                        <td data-label="Магазин / товар">
                          <span className="prod-inline">
                            <ProductGlyph productId={r.productId} size={24} />
                            <span>
                              <b>{r.productName}</b>
                              <span className="cell-sub">{r.storeName}</span>
                            </span>
                          </span>
                        </td>
                        <td data-label="Остаток → цель">
                          {r.stock} → {r.stock + r.plannedQty} шт
                          <span className="cell-sub">цель {r.wantQty + r.stock} шт</span>
                        </td>
                        <td data-label="Будет заказано">
                          <b>{r.plannedQty} шт</b>
                          <span className="cell-sub">нужно {r.wantQty} шт</span>
                        </td>
                        <td data-label="Спишется">{money(r.cost)}</td>
                        <td data-label="Статус">
                          <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
                          {r.missingCash > 0 && <span className="cell-sub">не хватает {money(r.missingCash)}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="panel" data-testid="forecast-purchase">
        <SectionTitle
          icon={<Icon name="coin" size={22} />}
          title="Закупка по прогнозу спроса"
          subtitle={`Рекомендация на день ${state.day}: ожидаемый спрос × ${FORECAST_SAFETY} (запас прочности) минус остаток. Спрос считается по текущим ценам, погоде, дню недели и промо, без случайного шума.`}
          right={
            <button
              type="button"
              className="btn btn--primary"
              onClick={orderByForecast}
              disabled={planTotals.affordable === 0}
              data-testid="forecast-order"
              title="Купить рекомендованные партии по всем магазинам и товарам, пока хватает денег"
            >
              Заказать по прогнозу
            </button>
          }
        />

        <div className="summary-chips forecast-summary">
          <span className="chip">Нужно закупить: {planTotals.qty} шт</span>
          <span className="chip">Стоимость: {money(planTotals.cost)}</span>
          <span className="chip">Можно купить сейчас: {planTotals.affordable} шт</span>
          <span className="chip">В кассе: {money(state.cash)}</span>
        </div>

        {planRows.length === 0 ? (
          <EmptyState
            icon={<Icon name="check" size={28} />}
            title="Закупать по прогнозу нечего"
            text="Остатков в магазинах хватает на ожидаемый спрос следующего дня с запасом прочности. Можно открыть день или снизить цены, чтобы спрос вырос."
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table data-table--compact forecast-table" data-testid="forecast-plan">
                <thead>
                  <tr>
                    <th>Магазин / товар</th>
                    <th>Остаток</th>
                    <th>Спрос на день {state.day}</th>
                    <th>Цель (спрос × {FORECAST_SAFETY})</th>
                    <th>Рекомендуем заказать</th>
                    <th>Стоимость</th>
                    <th>Можно купить</th>
                    <th>Статус</th>
                  </tr>
                </thead>
                <tbody>
                  {planRows.map((r) => (
                    <tr key={`${r.storeId}-${r.productId}`} data-testid={`forecast-row-${r.productId}`}>
                      <td data-label="Магазин / товар">
                        <span className="prod-inline">
                          <ProductGlyph productId={r.productId} size={24} />
                          <span>
                            <b>{r.productName}</b>
                            <span className="cell-sub">{r.storeName}</span>
                          </span>
                        </span>
                      </td>
                      <td data-label="Остаток">{r.stock} шт</td>
                      <td data-label="Спрос">{r.expectedDemand} шт</td>
                      <td data-label="Цель">{r.target} шт</td>
                      <td data-label="Рекомендуем заказать">
                        <b>{r.recommendQty} шт</b>
                      </td>
                      <td data-label="Стоимость">{money(r.cost)}</td>
                      <td data-label="Можно купить">
                        <b>{r.affordableQty} шт</b>
                        {r.affordableQty < r.recommendQty && <span className="cell-sub">не хватает {money((r.recommendQty - r.affordableQty) * r.unitCost)}</span>}
                      </td>
                      <td data-label="Статус">
                        <Badge tone={PLAN_STATUS_TONE[r.status]}>{PLAN_STATUS_LABEL[r.status]}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="hint-line">
              Кнопка «Заказать по прогнозу» оформляет ручные поставки по всем строкам, где есть рекомендация, в порядке каталога и магазинов. Если денег не хватает, партии
              урезаются по остатку кассы; каждая поставка попадает в историю операций с пометкой «Закупка по прогнозу». Чтобы автозаказ сам учитывал прогноз, включите
              «Заказывать по прогнозу спроса» в правиле выше.
            </p>
          </>
        )}
      </section>

      <section className="panel">
        <SectionTitle
          icon={<Icon name="clock" size={22} />}
          title="Журнал автозаказа"
          subtitle="Каждая запись отвечает, когда правило сработало и что именно изменилось: остаток, деньги и причина."
          right={
            <div className="summary-chips">
              <span className="chip">Срабатываний: {state.automationLog.length}</span>
              <span className="chip">Выполнено: {counts.ok}</span>
              <span className="chip">Частично: {counts.partial}</span>
              <span className="chip">Пропущено: {counts.skipped}</span>
              <span className="chip">Списано: {money(counts.spent)}</span>
            </div>
          }
        />

        <div className="filters">
          <div className="field">
            <label className="field__label" htmlFor="auto-status">
              Статус срабатывания
            </label>
            <select id="auto-status" className="select-input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}>
              <option value="all">Все статусы</option>
              <option value="ok">Выполнено</option>
              <option value="partial">Частично</option>
              <option value="skipped">Пропущено</option>
            </select>
          </div>
          <div className="filters__count">
            Найдено: <b>{events.length}</b> из {state.automationLog.length}
          </div>
        </div>

        {pageEvents.length === 0 ? (
          <EmptyState
            icon={<Icon name="auto" size={28} />}
            title={state.automationLog.length === 0 ? 'Автозаказ ещё не срабатывал' : 'С таким статусом записей нет'}
            text={
              state.automationLog.length === 0
                ? 'Откройте день, когда остаток какого-либо товара опустится до порога или ниже, – здесь появится запись с расчётом.'
                : 'Выберите другой статус.'
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table journal-table" data-testid="auto-journal">
                <thead>
                  <tr>
                    <th>День</th>
                    <th>Магазин / товар</th>
                    <th>Статус</th>
                    <th>Нужно → куплено</th>
                    <th>Списано</th>
                    <th>Остаток</th>
                    <th>Деньги в кассе</th>
                    <th>Что произошло</th>
                  </tr>
                </thead>
                <tbody>
                  {pageEvents.map((e) => (
                    <tr key={e.id}>
                      <td data-label="День">
                        <b>{e.day}</b>
                      </td>
                      <td data-label="Магазин / товар">
                        <span className="prod-inline">
                          <ProductGlyph productId={e.productId} size={24} />
                          <span>
                            <b>{e.productName}</b>
                            <span className="cell-sub">{e.storeName}</span>
                          </span>
                        </span>
                      </td>
                      <td data-label="Статус">
                        <Badge tone={STATUS_TONE[e.status]}>{STATUS_LABEL[e.status]}</Badge>
                      </td>
                      <td data-label="Нужно → куплено">
                        {e.wantQty} → <b>{e.boughtQty} шт</b>
                      </td>
                      <td data-label="Списано">{money(e.cost)}</td>
                      <td data-label="Остаток" className="nowrap">
                        {e.stockBefore} → <b>{e.stockAfter} шт</b>
                      </td>
                      <td data-label="Деньги в кассе" className="nowrap">
                        {money(e.cashBefore)} → <b>{money(e.cashAfter)}</b>
                      </td>
                      <td data-label="Что произошло" className="journal-msg">
                        {e.message}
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
              note={`Показано ${(safePage - 1) * JOURNAL_PAGE + 1}–${Math.min(safePage * JOURNAL_PAGE, events.length)} из ${events.length}`}
            />
          </>
        )}
      </section>
    </div>
  );
}
