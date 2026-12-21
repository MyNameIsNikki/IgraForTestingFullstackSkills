import { useMemo, useState, type ReactNode } from 'react';
import { PRODUCT_BY_ID, WEATHER_LABELS } from '../game/catalog';
import { money, signedMoney } from '../game/format';
import {
  buildFinancialReport,
  explainDay,
  getAchievementHints,
  getAchievements,
  getForecastPurchasePlan,
  getGoal,
  getMaxAffordable,
  getProduct,
  getStore,
  manualPurchase,
  PERIOD_LABELS,
  totalRevenue,
  totalWithdrawn,
  withdraw,
  type PeriodKey,
} from '../game/engine';
import type { AutomationEvent, DaySummary, GameState } from '../game/types';
import { Icon, ProductGlyph, WeatherGlyph } from './art';
import { RevenueProfitChart } from './charts';
import type { ToastFn } from './shared';
import { Badge, Modal, ProgressBar, Stat } from './ui';

/** Достижения в отчёте: что открылось за эти дни и что осталось до следующих. */
function AchievementsReport({ state, fromDay, toDay }: { state: GameState; fromDay: number; toDay: number }) {
  const unlocked = getAchievements(state).filter((a) => a.unlocked && a.unlockedDay !== null && a.unlockedDay >= fromDay && a.unlockedDay <= toDay);
  const hints = getAchievementHints(state, 3);
  if (unlocked.length === 0 && hints.length === 0) return null;
  return (
    <div className="report-section" data-testid="report-achievements">
      <h3 className="report-h">
        Достижения{' '}
        <span className="muted">
          – {unlocked.length > 0 ? `новых за эти дни: ${unlocked.length}` : toDay > fromDay ? 'новых за эти дни нет' : 'новых нет'}
        </span>
      </h3>
      {unlocked.length > 0 && (
        <ul className="report-ach-list">
          {unlocked.map((a) => (
            <li key={a.id} className="report-ach is-new" data-testid={`ach-new-${a.id}`}>
              <span className="ach__mark" aria-hidden="true">
                <Icon name="check" size={13} />
              </span>
              <span>
                <b>Новое достижение: {a.title}.</b> {a.description}
              </span>
              <Badge tone="ok">день {a.unlockedDay}</Badge>
            </li>
          ))}
        </ul>
      )}
      {hints.length > 0 && (
        <ul className="report-ach-list report-ach-list--hints">
          {hints.map((h) => (
            <li key={h.id} className="report-ach report-ach--hint" data-testid={`ach-hint-${h.id}`}>
              <span className="ach__mark" aria-hidden="true">
                <Icon name="lock" size={11} />
              </span>
              <span className="report-ach__body">
                <b>{h.title}.</b> {h.text}
                <ProgressBar value={h.progress} tone="accent" />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ───────────────────────────── Подтверждение ────────────────────────────────

export function ConfirmDialog({
  title,
  icon,
  children,
  confirmLabel,
  cancelLabel = 'Отмена',
  tone = 'primary',
  onConfirm,
  onClose,
}: {
  title: string;
  icon?: ReactNode;
  children: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      title={title}
      icon={icon}
      tone={tone === 'danger' ? 'red' : 'ink'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${tone === 'danger' ? 'btn--danger' : 'btn--primary'}`}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="confirm-text">{children}</div>
    </Modal>
  );
}

// ───────────────────────────── Закупка ──────────────────────────────────────

export function PurchaseModal({
  state,
  storeId,
  productId,
  onClose,
  onDone,
  toast,
}: {
  state: GameState;
  storeId: string;
  productId: string;
  onClose: () => void;
  onDone: (next: GameState) => void;
  toast: ToastFn;
}) {
  const product = getProduct(productId);
  const store = getStore(state, storeId);
  const stock = store && product ? (store.inventory[productId] ?? 0) : 0;
  const defaultQty = Math.max(10, Math.min(50, state.automation.target - stock));
  const [qtyText, setQtyText] = useState(String(defaultQty));
  const [inlineError, setInlineError] = useState<string | null>(null);

  if (!product || !store) return null;

  const parsed = Number(qtyText.replace(',', '.'));
  const qty = Number.isFinite(parsed) ? Math.floor(parsed) : 0;
  const validQty = qty > 0;
  const total = validQty ? qty * product.cost : 0;
  const maxAffordable = getMaxAffordable(state.cash, product.cost);
  const shortage = total > state.cash ? total - state.cash : 0;
  const insufficient = shortage > 0;
  const cashAfter = state.cash - total;
  const stockAfter = stock + qty;
  const forecastRow = getForecastPurchasePlan(state).find((r) => r.storeId === storeId && r.productId === productId);
  const forecastQty = forecastRow?.recommendQty ?? 0;

  const setQty = (value: number) => {
    setInlineError(null);
    setQtyText(String(Math.max(1, Math.min(999, Math.floor(value)))));
  };

  const buy = (count: number) => {
    const res = manualPurchase(state, storeId, productId, count);
    if (res.ok) {
      onDone(res.state);
      toast(`Поставка: +${count} шт «${product.name}», списано ${money(count * product.cost)}`, 'ok');
      onClose();
    } else {
      setInlineError(res.error);
      toast(res.error, 'error');
    }
  };

  const onPrimary = () => {
    if (!validQty) {
      const msg = 'Укажите целое количество больше нуля.';
      setInlineError(msg);
      toast(msg, 'error');
      return;
    }
    if (insufficient) {
      if (maxAffordable > 0) buy(maxAffordable);
      return;
    }
    buy(qty);
  };

  return (
    <Modal
      title={`Закупка: ${product.name}`}
      subtitle={`${store.name} · закупочная цена ${money(product.cost)} за шт`}
      icon={<ProductGlyph productId={product.id} size={30} />}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={onPrimary}
            disabled={insufficient && maxAffordable === 0}
            data-testid="purchase-confirm"
          >
            {insufficient
              ? maxAffordable > 0
                ? `Купить максимум: ${maxAffordable} шт за ${money(maxAffordable * product.cost)}`
                : 'Недостаточно денег'
              : `Купить ${qty} шт за ${money(total)}`}
          </button>
        </>
      }
    >
      <div className="purchase-facts">
        <div>
          <span>Сейчас на складе</span>
          <strong>{stock} шт</strong>
        </div>
        <div>
          <span>В кассе магазина</span>
          <strong>{money(state.cash)}</strong>
        </div>
        <div>
          <span>Максимум по деньгам</span>
          <strong>{maxAffordable} шт</strong>
        </div>
      </div>

      <div className="purchase-forecast" data-testid="purchase-forecast">
        {forecastRow ? (
          <>
            <div className="purchase-forecast__head">
              <b>Прогноз спроса на день {state.day}:</b> {forecastRow.expectedDemand} шт · цель с запасом ×1.5: {forecastRow.target} шт · на складе: {forecastRow.stock} шт
            </div>
            {forecastQty > 0 ? (
              <>
                <div className="purchase-forecast__line">
                  Рекомендуем заказать <b>{forecastQty} шт</b> за {money(forecastRow.cost)} (сейчас можно купить {forecastRow.affordableQty} шт).
                </div>
                <button
                  type="button"
                  className="btn btn--ghost btn--small"
                  onClick={() => setQty(forecastQty)}
                  data-testid="purchase-forecast-apply"
                >
                  Подставить {forecastQty} шт по прогнозу
                </button>
              </>
            ) : (
              <div className="purchase-forecast__line">Запаса хватает на ожидаемый спрос – по прогнозу докупать не нужно.</div>
            )}
          </>
        ) : (
          <div className="purchase-forecast__line">Товар недоступен для прогноза на текущем этапе.</div>
        )}
      </div>

      <div className="field">
        <label className="field__label" htmlFor="purchase-qty">
          Количество, шт
        </label>
        <div className="qty-row">
          <button type="button" className="btn btn--ghost btn--small" onClick={() => setQty(qty - 10)} aria-label="Уменьшить на 10">
            −10
          </button>
          <button type="button" className="btn btn--ghost btn--small" onClick={() => setQty(qty - 1)} aria-label="Уменьшить на 1">
            −1
          </button>
          <input
            id="purchase-qty"
            className="qty-input"
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            value={qtyText}
            onChange={(e) => {
              setQtyText(e.target.value);
              setInlineError(null);
            }}
          />
          <button type="button" className="btn btn--ghost btn--small" onClick={() => setQty(qty + 1)} aria-label="Увеличить на 1">
            +1
          </button>
          <button type="button" className="btn btn--ghost btn--small" onClick={() => setQty(qty + 10)} aria-label="Увеличить на 10">
            +10
          </button>
          {maxAffordable > 0 && (
            <button type="button" className="btn btn--ghost btn--small" onClick={() => setQty(maxAffordable)}>
              Максимум
            </button>
          )}
        </div>
      </div>

      <div className="purchase-summary">
        <div>
          <span>Стоимость партии</span>
          <strong>{money(total)}</strong>
        </div>
        <div>
          <span>Остаток станет</span>
          <strong>
            {stock} → {stockAfter} шт
          </strong>
        </div>
        <div>
          <span>Деньги после закупки</span>
          <strong className={cashAfter < 0 ? 'neg' : ''}>{money(Math.max(0, cashAfter))}</strong>
        </div>
      </div>

      {insufficient && (
        <div className="notice notice--warn" role="alert">
          <strong>Не хватает {money(shortage)}.</strong> Партия из {qty} шт стоит {money(total)}, а свободных денег {money(state.cash)}. Полностью оплатить заказ
          нельзя, поэтому он не будет проведён.
          {maxAffordable > 0
            ? ` Можно купить максимум ${maxAffordable} шт за ${money(maxAffordable * product.cost)} – нажмите кнопку ниже.`
            : ' Денег не хватает даже на одну штуку.'}
        </div>
      )}
      {!validQty && <div className="notice notice--warn">Количество должно быть целым положительным числом.</div>}
      {inlineError && !insufficient && <div className="notice notice--warn">{inlineError}</div>}
      <p className="hint-line">
        Поставка сразу увеличивает остаток на {qty > 0 ? qty : 0} шт и уменьшает деньги магазина. Операция попадёт в журнал с типом «Поставка».
      </p>
    </Modal>
  );
}

// ───────────────────────────── Вывод владельцу ──────────────────────────────

export function WithdrawModal({
  state,
  onClose,
  onDone,
  toast,
}: {
  state: GameState;
  onClose: () => void;
  onDone: (next: GameState) => void;
  toast: ToastFn;
}) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const parsed = Number(text.replace(',', '.'));
  const amount = Number.isFinite(parsed) ? Math.floor(parsed) : 0;
  const valid = amount > 0;
  const withdrawnAllTime = state.operations.filter((o) => o.type === 'withdrawal').reduce((s, o) => s + -o.amount, 0);

  const submit = () => {
    const res = withdraw(state, valid ? amount : 0);
    if (res.ok) {
      onDone(res.state);
      toast(`Владельцу переведено ${money(amount)}. Эти деньги уже не в кассе магазина.`, 'ok');
      onClose();
    } else {
      setError(res.error);
      toast(res.error, 'error');
    }
  };

  return (
    <Modal
      title="Забрать деньги владельцу"
      subtitle="Личные деньги владельца учитываются отдельно от кассы магазина"
      icon={<Icon name="user" size={24} />}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Отмена
          </button>
          <button type="button" className="btn btn--primary" onClick={submit} disabled={!valid}>
            Забрать {valid ? money(amount) : ''}
          </button>
        </>
      }
    >
      <div className="purchase-facts">
        <div>
          <span>В кассе магазина</span>
          <strong>{money(state.cash)}</strong>
        </div>
        <div>
          <span>Забрано владельцем за всё время</span>
          <strong>{money(withdrawnAllTime)}</strong>
        </div>
        <div>
          <span>Останется в кассе</span>
          <strong>{money(Math.max(0, state.cash - (valid ? amount : 0)))}</strong>
        </div>
      </div>
      <div className="field">
        <label className="field__label" htmlFor="withdraw-amount">
          Сумма, ₽
        </label>
        <div className="qty-row">
          <input
            id="withdraw-amount"
            className="qty-input qty-input--wide"
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            placeholder="Например, 1000"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit();
            }}
          />
          {[500, 1000, 2000].map((v) => (
            <button key={v} type="button" className="btn btn--ghost btn--small" onClick={() => setText(String(v))} disabled={v > state.cash}>
              {v} ₽
            </button>
          ))}
          <button type="button" className="btn btn--ghost btn--small" onClick={() => setText(String(Math.floor(state.cash / 2)))} disabled={state.cash < 2}>
            50%
          </button>
          <button type="button" className="btn btn--ghost btn--small" onClick={() => setText(String(state.cash))} disabled={state.cash < 1}>
            Всё
          </button>
        </div>
      </div>
      {amount > state.cash && (
        <div className="notice notice--warn">
          Нельзя забрать {money(amount)}: в кассе только {money(state.cash)}. Операция не проводится.
        </div>
      )}
      {error && <div className="notice notice--warn">{error}</div>}
      <p className="hint-line">
        Вывод уменьшает деньги магазина, но не является расходом и не уменьшает прибыль периода. В сверке он идёт отдельной строкой «Выводы владельцу».
      </p>
    </Modal>
  );
}

// ───────────────────────────── Отчёт за день ────────────────────────────────

function AutoEventRow({ event }: { event: AutomationEvent }) {
  const tone = event.status === 'ok' ? 'ok' : event.status === 'partial' ? 'warn' : 'danger';
  const label = event.status === 'ok' ? 'Выполнено' : event.status === 'partial' ? 'Частично' : 'Пропущено';
  return (
    <li className="event-row">
      <Badge tone={tone}>{label}</Badge>
      <div>
        <strong>{event.productName}</strong> <span className="muted">· {event.storeName}</span>
        <div className="event-row__msg">{event.message}</div>
      </div>
    </li>
  );
}

export function DayReportModal({
  summary,
  state,
  onClose,
  onShowOperations,
}: {
  summary: DaySummary;
  state: GameState;
  onClose: () => void;
  onShowOperations?: () => void;
}) {
  const weather = WEATHER_LABELS[summary.weather];
  const autoEvents = state.automationLog.filter((e) => e.day === summary.day);
  const adaptation = summary.adaptation;
  const explanation = explainDay(state, summary.day);

  return (
    <Modal
      title={`Итоги дня ${summary.day}`}
      subtitle={`${summary.weekday} · ${weather.label} · ${summary.marketingSpent > 0 ? `промо ${money(summary.marketingSpent)}` : 'без промо'}`}
      icon={<WeatherGlyph weather={summary.weather} size={30} />}
      onClose={onClose}
      wide
      footer={
        <>
          {onShowOperations && (
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                onShowOperations();
                onClose();
              }}
            >
              Показать операции дня
            </button>
          )}
          <button type="button" className="btn btn--primary" onClick={onClose}>
            Продолжить
          </button>
        </>
      }
    >
      <div className="stats-grid stats-grid--5">
        <Stat label="Выручка" value={money(summary.revenue)} tone="ok" />
        <Stat label="Себестоимость продаж" value={money(summary.cogs)} hint={`${summary.stores.reduce((s, st) => s + st.unitsSold, 0)} шт продано`} />
        <Stat label="Аренда" value={money(summary.rent)} />
        <Stat label="Промо" value={money(summary.marketing)} />
        <Stat label="Прибыль дня" value={signedMoney(summary.profit)} tone={summary.profit >= 0 ? 'brand' : 'danger'} hint="выручка − себестоимость − аренда − промо" />
      </div>

      {explanation && (
        <div className={`explain explain--${explanation.tone}`} data-testid="day-explanation">
          <div className="explain__head">
            <span className="explain__icon" aria-hidden="true">
              <Icon name={explanation.tone === 'down' ? 'warn' : explanation.tone === 'flat' ? 'info' : 'check'} size={18} />
            </span>
            <div>
              <div className="explain__kicker">Почему так получилось</div>
              <div className="explain__headline">{explanation.headline}</div>
            </div>
          </div>
          <ul className="explain__drivers">
            {explanation.drivers.map((dr) => (
              <li key={dr.label} className={`explain__driver explain__driver--${dr.tone}`}>
                <b>{dr.label}:</b> {dr.text}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="report-section">
        <h3 className="report-h">Продажи по магазинам</h3>
        {summary.stores.map((sr) => (
          <div key={sr.storeId} className="store-result">
            <div className="store-result__head">
              <strong>{sr.storeName}</strong>
              <span>
                выручка <b>{money(sr.revenue)}</b> · продано <b>{sr.unitsSold} шт</b> · упущено <b className={sr.lostUnits > 0 ? 'neg' : ''}>{sr.lostUnits} шт</b>
                {sr.lostRevenue > 0 ? ` (${money(sr.lostRevenue)})` : ''}
              </span>
            </div>
            <div className="table-wrap">
              <table className="data-table data-table--compact">
                <thead>
                  <tr>
                    <th>Товар</th>
                    <th>Цена</th>
                    <th>Хотели купить</th>
                    <th>Продано</th>
                    <th>Упущено</th>
                    <th>Остаток</th>
                  </tr>
                </thead>
                <tbody>
                  {sr.products.map((pr) => {
                    const p = PRODUCT_BY_ID[pr.productId];
                    return (
                      <tr key={pr.productId} className={pr.lost > 0 ? 'row-warn' : ''}>
                        <td data-label="Товар">
                          <span className="prod-inline">
                            <ProductGlyph productId={pr.productId} size={24} />
                            {p.name}
                          </span>
                        </td>
                        <td data-label="Цена">{money(pr.price)}</td>
                        <td data-label="Хотели купить">{pr.desired} шт</td>
                        <td data-label="Продано">
                          <b>{pr.sold} шт</b>
                        </td>
                        <td data-label="Упущено">{pr.lost > 0 ? <Badge tone="danger">−{pr.lost} шт</Badge> : '–'}</td>
                        <td data-label="Остаток">{pr.stockLeft} шт</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>

      <div className="report-section">
        <h3 className="report-h">
          Автозаказ <span className="muted">– {autoEvents.length === 0 ? 'не срабатывал' : `сработал ${autoEvents.length} раз, списано ${money(summary.autoSpent)}`}</span>
        </h3>
        {autoEvents.length === 0 ? (
          <p className="hint-line">В начале дня все остатки были выше порога либо правило выключено. Настройки и журнал – на вкладке «Автоматизация».</p>
        ) : (
          <ul className="event-list">
            {autoEvents.map((e) => (
              <AutoEventRow key={e.id} event={e} />
            ))}
          </ul>
        )}
      </div>

      <AchievementsReport state={state} fromDay={summary.day} toDay={summary.day} />

      <div className="report-section">
        <h3 className="report-h">
          Что изменилось в модели спроса <span className="muted">– после продаж этого дня</span>
        </h3>
        <ul className="note-list">
          {adaptation.map((note) => (
            <li key={note.productId}>
              <Badge tone={note.status === 'updated' ? 'ok' : note.status === 'skipped' ? 'warn' : 'neutral'}>
                {note.status === 'updated' ? 'Учтено' : note.status === 'skipped' ? 'Исключено' : 'Мало данных'}
              </Badge>
              <span>
                <strong>{PRODUCT_BY_ID[note.productId]?.name ?? note.productId}:</strong> {note.comment}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

// ───────────────────────────── Отчёт за серию дней ───────────────────────────

export function BatchReportModal({
  days,
  state,
  onClose,
  onShowOperations,
}: {
  days: DaySummary[];
  state: GameState;
  onClose: () => void;
  onShowOperations?: () => void;
}) {
  const agg = useMemo(() => {
    const total = { revenue: 0, cogs: 0, rent: 0, marketing: 0, profit: 0, autoEvents: 0, autoSpent: 0, lostUnits: 0, soldUnits: 0, stockoutDays: 0 };
    for (const d of days) {
      total.revenue += d.revenue;
      total.cogs += d.cogs;
      total.rent += d.rent;
      total.marketing += d.marketing;
      total.profit += d.profit;
      total.autoEvents += d.autoEvents;
      total.autoSpent += d.autoSpent;
      total.soldUnits += d.stores.reduce((s, st) => s + st.unitsSold, 0);
      total.lostUnits += d.stores.reduce((s, st) => s + st.lostUnits, 0);
      if (d.stores.some((st) => st.lostUnits > 0)) total.stockoutDays++;
    }
    return total;
  }, [days]);

  if (days.length === 0) return null;
  const first = days[0];
  const last = days[days.length - 1];
  const firstDay = first.day;
  const lastDay = last.day;
  const changes = state.adaptation.history.filter((h) => h.day >= firstDay && h.day <= lastDay).length;

  return (
    <Modal
      title={`Прожито дней: ${days.length}`}
      subtitle={`Дни ${firstDay}–${lastDay} · ${first.weekday}–${last.weekday}`}
      icon={<Icon name="forward" size={24} />}
      onClose={onClose}
      wide
      footer={
        <>
          {onShowOperations && (
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                onShowOperations();
                onClose();
              }}
            >
              Показать операции
            </button>
          )}
          <button type="button" className="btn btn--primary" onClick={onClose}>
            Отлично
          </button>
        </>
      }
    >
      <div className="stats-grid stats-grid--5">
        <Stat label="Выручка" value={money(agg.revenue)} tone="ok" hint={`${agg.soldUnits} шт продано`} />
        <Stat label="Себестоимость" value={money(agg.cogs)} />
        <Stat label="Аренда + промо" value={money(agg.rent + agg.marketing)} hint={`аренда ${money(agg.rent)} · промо ${money(agg.marketing)}`} />
        <Stat label="Прибыль" value={signedMoney(agg.profit)} tone={agg.profit >= 0 ? 'brand' : 'danger'} />
        <Stat label="Автозаказ" value={`${agg.autoEvents} сраб.`} hint={`списано ${money(agg.autoSpent)}`} />
      </div>

      <div className="notice notice--info">
        За эти дни упущено из-за нехватки товара <b>{agg.lostUnits} шт</b> в <b>{agg.stockoutDays}</b> днях; модель спроса скорректирована <b>{changes}</b> раз. Полная сверка
        итогов – на вкладке «Операции и сверка».
      </div>

      <AchievementsReport state={state} fromDay={firstDay} toDay={lastDay} />

      <div className="nav-chart-wrap" data-testid="batch-chart">
        <RevenueProfitChart days={state.days.filter((d) => d.day >= firstDay && d.day <= lastDay)} />
      </div>

      <div className="table-wrap table-wrap--scroll">
        <table className="data-table data-table--compact">
          <thead>
            <tr>
              <th>День</th>
              <th>Погода</th>
              <th>Выручка</th>
              <th>Себестоимость</th>
              <th>Аренда</th>
              <th>Промо</th>
              <th>Прибыль</th>
              <th>Автозаказ</th>
              <th>Упущено</th>
            </tr>
          </thead>
          <tbody>
            {[...days].reverse().map((d) => {
              const w = WEATHER_LABELS[d.weather];
              const lost = d.stores.reduce((s, st) => s + st.lostUnits, 0);
              return (
                <tr key={d.day}>
                  <td data-label="День">
                    <b>{d.day}</b> <span className="muted">{d.weekday}</span>
                  </td>
                  <td data-label="Погода">{w.label}</td>
                  <td data-label="Выручка">{money(d.revenue)}</td>
                  <td data-label="Себестоимость">{money(d.cogs)}</td>
                  <td data-label="Аренда">{money(d.rent)}</td>
                  <td data-label="Промо">{money(d.marketing)}</td>
                  <td data-label="Прибыль" className={d.profit >= 0 ? 'pos' : 'neg'}>
                    {signedMoney(d.profit)}
                  </td>
                  <td data-label="Автозаказ">{d.autoEvents > 0 ? `${d.autoEvents} · ${money(d.autoSpent)}` : '–'}</td>
                  <td data-label="Упущено">{lost > 0 ? <span className="neg">{lost} шт</span> : '–'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="hint-line">
        Прибыль дня = выручка − себестоимость проданных товаров − аренда − промо. Закупки, сделанные в эти дни, увеличили товарный запас и не вычитаются из прибыли.
      </p>
    </Modal>
  );
}

// ───────────────────────────── Экран победы ──────────────────────────────────

export function VictoryModal({
  state,
  onClose,
  onShowOperations,
}: {
  state: GameState;
  onClose: () => void;
  onShowOperations?: () => void;
}) {
  const goal = getGoal(state);
  const achievements = getAchievements(state);
  const unlocked = achievements.filter((a) => a.unlocked);
  const revenue = totalRevenue(state);
  const withdrawn = totalWithdrawn(state);
  const lastDay = state.days[state.days.length - 1]?.day ?? state.day;

  return (
    <Modal
      title="Сеть построена!"
      subtitle="Цель «От ларька до торговой сети» выполнена – но игра продолжается"
      icon={<Icon name="check" size={24} />}
      onClose={onClose}
      wide
      footer={
        <>
          {onShowOperations && (
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                onShowOperations();
                onClose();
              }}
            >
              Показать операции
            </button>
          )}
          <button type="button" className="btn btn--primary" onClick={onClose} data-testid="victory-continue">
            Продолжить игру
          </button>
        </>
      }
    >
      <div className="victory" data-testid="victory-modal">
        <div className="victory__banner" aria-hidden="true">
          <span className="victory__banner-big">ОТ ЛАРЬКА ДО СЕТИ</span>
          <span className="victory__banner-small">задание выполнено</span>
        </div>
        <p className="victory__lead">
          Вы начинали с одного ларька и {money(5000)} в кассе. К дню <b>{lastDay}</b> у вас <b>{goal.stores} магазина</b>, <b>{money(revenue)}</b> накопленной выручки и{' '}
          <b>{money(goal.profit)}</b> операционной прибыли. Так выглядит путь от ларька до торговой сети.
        </p>

        <div className="stats-grid stats-grid--5">
          <Stat label="Дней в деле" value={String(lastDay)} hint={`сейчас идёт день ${state.day}`} />
          <Stat label="Выручка за всё время" value={money(revenue)} tone="ok" />
          <Stat label="Операционная прибыль" value={money(goal.profit)} tone="brand" hint="выручка − себестоимость − аренда − промо" />
          <Stat label="Забрано владельцем" value={money(withdrawn)} hint="личные деньги, не входят в кассу" />
          <Stat label="Достижений" value={`${unlocked.length} из ${achievements.length}`} tone="accent" />
        </div>

        <div className="report-section">
          <h3 className="report-h">
            Достижения <span className="muted">– открыто {unlocked.length} из {achievements.length}</span>
          </h3>
          <ul className="ach-grid">
            {achievements.map((a) => (
              <li key={a.id} className={`ach ${a.unlocked ? 'is-unlocked' : 'is-locked'}`}>
                <span className="ach__mark" aria-hidden="true">
                  {a.unlocked ? <Icon name="check" size={14} /> : <Icon name="lock" size={13} />}
                </span>
                <span className="ach__text">
                  <b>{a.title}</b>
                  <span>
                    {a.description}
                    {a.unlocked && a.unlockedDay !== null ? ` Получено в день ${a.unlockedDay}.` : ''}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <p className="hint-line">
          Игра не заканчивается: можно и дальше проживать дни, следить за адаптацией спроса, ставить новые цели по кассе и прибыли. Сбросить прогресс и начать заново можно
          кнопкой в шапке.
        </p>
      </div>
    </Modal>
  );
}

// ───────────────────────────── Отчёт для печати ──────────────────────────────

export function FinancialReportModal({ state, period, onClose }: { state: GameState; period: PeriodKey; onClose: () => void }) {
  const report = useMemo(() => buildFinancialReport(state, period), [state, period]);
  const pnl = report.pnl;
  const cf = report.cashFlow;
  const cfRows: Array<{ label: string; value: number; sign: string; strong?: boolean }> = [
    { label: 'Деньги в кассе на начало периода', value: cf.cashStart, sign: '' },
    { label: 'Поступления: выручка от продаж', value: cf.revenue, sign: '+' },
    { label: 'Закупка товара', value: cf.purchases, sign: '−' },
    { label: 'Аренда', value: cf.rent, sign: '−' },
    { label: 'Промо', value: cf.marketing, sign: '−' },
    { label: 'Расходы на развитие', value: cf.expansion, sign: '−' },
    { label: 'Выводы владельцу', value: cf.withdrawals, sign: '−' },
    { label: 'Чистое изменение денег за период', value: cf.netChange, sign: '=', strong: true },
    { label: 'Деньги в кассе на конец периода', value: cf.cashEnd, sign: '=', strong: true },
  ];

  return (
    <Modal
      title="Отчёт о прибылях и убытках и движении денег"
      subtitle={`${PERIOD_LABELS[period]} · дни ${report.fromDay}–${report.toDay} · операций: ${report.operationsCount}`}
      icon={<Icon name="ledger" size={24} />}
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose} data-testid="report-close">
            Закрыть
          </button>
          <button type="button" className="btn btn--primary" onClick={() => window.print()} data-testid="print-report">
            Печать / PDF
          </button>
        </>
      }
    >
      <div className="print-report" data-testid="financial-report">
        <div className="print-report__head">
          <div>
            <div className="print-report__brand">От ларька до торговой сети</div>
            <h3 className="print-report__title">Отчёт о прибылях и убытках и движении денег</h3>
          </div>
          <div className="print-report__meta">
            <div>
              Период: <b>{PERIOD_LABELS[period]}</b>
            </div>
            <div>
              Дни: <b>{report.fromDay}–{report.toDay}</b> · прожито дней: {report.daysCount}
            </div>
            <div>Сформировано на день {report.generatedAtDay} · операций: {report.operationsCount}</div>
          </div>
        </div>

        <div className="print-report__grid">
          <section>
            <h4 className="print-report__h">Отчёт о прибылях и убытках (ОПиУ)</h4>
            <table className="print-table" data-testid="report-pnl">
              <tbody>
                <tr>
                  <td>Выручка от продаж</td>
                  <td className="num">{money(pnl.revenue)}</td>
                </tr>
                <tr>
                  <td>− Себестоимость проданных товаров</td>
                  <td className="num">{signedMoney(-pnl.cogs)}</td>
                </tr>
                <tr className="print-table__sub">
                  <td>= Валовая прибыль</td>
                  <td className="num">{signedMoney(pnl.grossProfit)}</td>
                </tr>
                <tr>
                  <td>− Аренда</td>
                  <td className="num">{signedMoney(-pnl.rent)}</td>
                </tr>
                <tr>
                  <td>− Промо</td>
                  <td className="num">{signedMoney(-pnl.marketing)}</td>
                </tr>
                <tr className="print-table__sub">
                  <td>= Операционная прибыль</td>
                  <td className="num">{signedMoney(pnl.operatingProfit)}</td>
                </tr>
                <tr>
                  <td>− Расходы на развитие (открытие точек)</td>
                  <td className="num">{signedMoney(-pnl.expansion)}</td>
                </tr>
                <tr className="print-table__total">
                  <td>= Чистая прибыль периода</td>
                  <td className={`num ${pnl.netProfit >= 0 ? 'pos' : 'neg'}`}>{signedMoney(pnl.netProfit)}</td>
                </tr>
              </tbody>
            </table>
            <p className="print-report__note">
              Закупки товара и выводы владельцу не уменьшают прибыль: закупки превращаются в товарный запас, а вывод – распределение уже заработанной прибыли.
            </p>
          </section>

          <section>
            <h4 className="print-report__h">Отчёт о движении денег (ДДС)</h4>
            <table className="print-table" data-testid="report-cashflow">
              <tbody>
                {cfRows.map((r) => (
                  <tr key={r.label} className={r.strong ? 'print-table__total' : ''}>
                    <td>
                      {r.sign ? `${r.sign} ` : ''}
                      {r.label}
                    </td>
                    <td className="num">{money(Math.abs(r.value))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className={`print-report__check ${report.balanced ? 'is-ok' : 'is-bad'}`}>
              {report.balanced
                ? 'Проверка: касса на конец = касса на начало + чистое изменение денег. Расхождение 0 ₽.'
                : 'Проверка не сошлась: проверьте операции периода.'}
            </p>
          </section>
        </div>

        <section>
          <h4 className="print-report__h">Разбивка по магазинам</h4>
          {report.stores.length === 0 ? (
            <p className="print-report__note">В периоде ещё не было операций по магазинам.</p>
          ) : (
            <table className="print-table" data-testid="report-stores">
              <thead>
                <tr>
                  <th>Магазин</th>
                  <th className="num">Выручка</th>
                  <th className="num">Себестоимость</th>
                  <th className="num">Валовая прибыль</th>
                  <th className="num">Аренда</th>
                  <th className="num">Операционная прибыль</th>
                  <th className="num">Закупки</th>
                </tr>
              </thead>
              <tbody>
                {report.stores.map((s) => (
                  <tr key={s.storeId}>
                    <td>{s.storeName}</td>
                    <td className="num">{money(s.revenue)}</td>
                    <td className="num">{money(s.cogs)}</td>
                    <td className="num">{signedMoney(s.grossProfit)}</td>
                    <td className="num">{money(s.rent)}</td>
                    <td className={`num ${s.operatingProfit >= 0 ? 'pos' : 'neg'}`}>{signedMoney(s.operatingProfit)}</td>
                    <td className="num">{money(s.purchases)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Итого</td>
                  <td className="num">{money(pnl.revenue)}</td>
                  <td className="num">{money(pnl.cogs)}</td>
                  <td className="num">{signedMoney(pnl.grossProfit)}</td>
                  <td className="num">{money(pnl.rent)}</td>
                  <td className="num">{signedMoney(pnl.operatingProfit)}</td>
                  <td className="num">{money(cf.purchases)}</td>
                </tr>
              </tfoot>
            </table>
          )}
          <p className="print-report__note">
            Промо ({money(pnl.marketing)}) и расходы на развитие ({money(pnl.expansion)}) относятся ко всей сети и в разбивке по магазинам не распределяются. Итоги таблицы
            сходятся с ОПиУ и ДДС.
          </p>
        </section>
      </div>
    </Modal>
  );
}

// ───────────────────────────── Справка «Как играть» ───────────────────────────

export function HelpModal({ onClose }: { onClose: () => void }) {
  const items: Array<{ icon: ReactNode; title: string; text: ReactNode }> = [
    {
      icon: <Icon name="store" size={20} />,
      title: 'Цель',
      text: (
        <>
          Пройти путь от одного ларька до сети из <b>3 магазинов</b> и накопить <b>60 000 ₽</b> операционной прибыли. Прибыль – это выручка минус себестоимость
          проданных товаров, аренда и промо; закупки и выводы владельцу её не уменьшают. После победы игра продолжается.
        </>
      ),
    },
    {
      icon: <Icon name="play" size={20} />,
      title: 'Как идёт день',
      text: (
        <>
          Нажмите «Открыть день»: сначала спишется промо, затем сработает автозаказ, потом пройдут продажи по каждому магазину и товару, в конце – аренда и адаптация спроса.
          Погода, день недели, цена, промо и популярность товара влияют на спрос, а случайный шум делает день немного непредсказуемым.
        </>
      ),
    },
    {
      icon: <Icon name="box" size={20} />,
      title: 'Закупка и цена',
      text: (
        <>
          Закупка пополняет остаток на складе выбранного магазина и сразу списывает деньги. Цена задаётся в карточке товара на вкладке «Магазин». Слишком высокая цена
          снижает спрос, слишком низкая – оставляет мало маржи. Упущенные продажи – это спрос, на который не хватило остатка.
        </>
      ),
    },
    {
      icon: <Icon name="coin" size={20} />,
      title: 'Прогноз и автозаказ',
      text: (
        <>
          На вкладке «Автоматизация» блок «Закупка по прогнозу спроса» показывает, сколько докупить под ожидаемый спрос следующего дня с запасом ×1.5, и умеет заказать всё
          одной кнопкой. Правило автозаказа работает по порогу или по прогнозу – тогда цель заказа равна max(целевой остаток; спрос × 1.5).
        </>
      ),
    },
    {
      icon: <Icon name="ledger" size={20} />,
      title: 'Отчёты и аналитика',
      text: (
        <>
          «Операции» – сверка прибыли и денег, графики, безубыточность, сравнение недель и отчёт ОПиУ/ДДС для печати или сохранения в PDF. «Товары» – маржа, наценка,
          продажи и упущенное за период, сравнение магазинов и калькулятор цены «что если».
        </>
      ),
    },
    {
      icon: <Icon name="arrow" size={20} />,
      title: 'Развитие и владелец',
      text: (
        <>
          Ларёк расширяется до магазина, затем открываются второй и третий магазины – кнопки в карточке «Развитие». Вывод владельцу забирает деньги из кассы в личные
          деньги владельца: они учитываются отдельно и в кассу не возвращаются.
        </>
      ),
    },
    {
      icon: <Icon name="info" size={20} />,
      title: 'Клавиатура и доступность',
      text: (
        <>
          Вкладки переключаются стрелками ←/→ и клавишами Home/End. В окнах фокус остаётся внутри: Tab и Shift+Tab ходят по элементам окна, Esc закрывает его и возвращает
          фокус на кнопку, которая окно открыла. Ссылка «Перейти к содержимому» в начале страницы пропускает шапку.
        </>
      ),
    },
    {
      icon: <Icon name="play" size={20} />,
      title: 'Демо-сеть и сохранения',
      text: (
        <>
          В стартовом окне кнопка «Открыть демо-сеть» загружает сохранение с тремя магазинами (день 29) и открывает экран победы; текущий прогресс заменяется после
          подтверждения. Скачать и вернуть своё сохранение можно кнопками «Сохранить файл» и «Загрузить файл» в шапке, а сбросить всё – кнопкой «Сбросить прогресс».
        </>
      ),
    },
  ];

  return (
    <Modal
      title="Как играть"
      subtitle="Короткая справка: цель, день, закупка, прогноз, отчёты и клавиатура"
      icon={<Icon name="info" size={24} />}
      onClose={onClose}
      wide
      footer={
        <button type="button" className="btn btn--primary" onClick={onClose} data-testid="help-close">
          Понятно, играю
        </button>
      }
    >
      <div className="help" data-testid="help-modal">
        <div className="help__grid">
          {items.map((it) => (
            <section key={it.title} className="help__card">
              <div className="help__card-head">
                <span className="help__icon" aria-hidden="true">
                  {it.icon}
                </span>
                <h3>{it.title}</h3>
              </div>
              <p>{it.text}</p>
            </section>
          ))}
        </div>
      </div>
    </Modal>
  );
}
