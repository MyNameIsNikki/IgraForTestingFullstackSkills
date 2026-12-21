import { useEffect, useState } from 'react';
import { FORMAT_RENT, MAX_MARKETING_BUDGET, STAGES, stageIndex } from '../game/catalog';
import { money, num } from '../game/format';
import {
  GOAL,
  forecastUpcomingDay,
  getAchievements,
  getActiveStore,
  getAvailableProducts,
  getGoal,
  getHint,
  getNextExpansion,
  selectStore,
  setMarketingBudget,
  updatePrice,
  type ExpansionOption,
} from '../game/engine';
import type { GameState } from '../game/types';
import { Icon, ProductGlyph } from './art';
import { runResult, type OpenPurchase, type SetGame, type ToastFn } from './shared';
import { Badge, PriceInput, ProgressBar } from './ui';
import { ExpansionCard, WorldCard } from './WorldCard';

export function ManageTab({
  state,
  setGame,
  toast,
  fastDays,
  onFastDaysChange,
  onOpenDay,
  onFastForward,
  onShowLastDay,
  onOpenPurchase,
  onOpenWithdraw,
  onRequestExpansion,
}: {
  state: GameState;
  setGame: SetGame;
  toast: ToastFn;
  fastDays: number;
  onFastDaysChange: (n: number) => void;
  onOpenDay: () => void;
  onFastForward: () => void;
  onShowLastDay: () => void;
  onOpenPurchase: OpenPurchase;
  onOpenWithdraw: () => void;
  onRequestExpansion: (option: ExpansionOption) => void;
}) {
  const store = getActiveStore(state);
  const products = getAvailableProducts(state.stage);
  const forecast = forecastUpcomingDay(state);
  const withdrawn = state.operations.filter((o) => o.type === 'withdrawal').reduce((s, o) => s + -o.amount, 0);
  const storeStockValue = products.reduce((s, p) => s + (store.inventory[p.id] ?? 0) * p.cost, 0);
  const nextExpansion = getNextExpansion(state);
  const avgSensitivity = products.reduce((s, p) => s + (state.adaptation.weights[p.id]?.priceSensitivity ?? 1.4), 0) / Math.max(1, products.length);
  const hint = getHint(state);

  return (
    <div className="tab-stack">
      <WorldCard
        state={state}
        fastDays={fastDays}
        onFastDaysChange={onFastDaysChange}
        onOpenDay={onOpenDay}
        onFastForward={onFastForward}
        onSelectStore={(id) => setGame(selectStore(state, id))}
        onShowLastDay={onShowLastDay}
      />

      {hint && (
        <div className="hint-banner" data-testid="hint" role="status">
          <span className="hint-banner__icon" aria-hidden="true">
            <Icon name="info" size={18} />
          </span>
          <span>
            <b>Что дальше:</b> {hint}
          </span>
        </div>
      )}

      <div className="manage-grid">
        <section className="panel store-panel" aria-label="Управление магазином">
          <div className="store-tabs" role="tablist" aria-label="Магазины">
            {state.stores.map((st) => (
              <button
                key={st.id}
                type="button"
                role="tab"
                aria-selected={st.id === store.id}
                className={`store-tab ${st.id === store.id ? 'is-active' : ''}`}
                onClick={() => setGame(selectStore(state, st.id))}
              >
                <span className="store-tab__name">{st.name}</span>
                <span className="store-tab__meta">
                  {st.format === 'stall' ? 'ларёк' : 'магазин'} · аренда {money(FORMAT_RENT[st.format])}/день
                </span>
              </button>
            ))}
          </div>

          <div className="store-panel__head">
            <div>
              <h2 className="panel-title">{store.name}: цены, остатки, закупка</h2>
              <p className="hint-line">
                Рост цены на 10% снижает ожидаемый спрос примерно на {num(avgSensitivity * 10, 0)}% (чувствительность каждого товара – на вкладке «Адаптация»).
                Прогноз – на день {state.day} с учётом погоды.
              </p>
            </div>
            <div className="stock-value">
              <span>Запас по себестоимости</span>
              <strong>{money(storeStockValue)}</strong>
            </div>
          </div>

          <div className="product-tiles" data-testid="product-tiles">
            {products.map((p) => {
              const qty = store.inventory[p.id] ?? 0;
              const price = store.prices[p.id] ?? p.basePrice;
              const margin = price - p.cost;
              const fc = forecast.find((f) => f.productId === p.id)?.byStore[store.id] ?? 0;
              const stockBadge = qty === 0 ? <Badge tone="danger">нет в наличии</Badge> : qty <= 10 ? <Badge tone="warn">мало</Badge> : <Badge tone="ok">в наличии</Badge>;
              return (
                <div className="product-tile" key={p.id} data-testid={`product-tile-${p.id}`}>
                  <div className="product-tile__icon" aria-hidden="true">
                    <ProductGlyph productId={p.id} size={38} />
                  </div>
                  <div className="product-tile__info">
                    <div className="product-tile__name">
                      {p.name}
                      {stockBadge}
                    </div>
                    <div className="product-tile__stock">
                      <b>{qty} шт</b> на складе
                    </div>
                    <div className="product-tile__meta">
                      закупка {money(p.cost)} · базовая цена {money(p.basePrice)} · маржа <b className={margin > 0 ? 'pos' : 'neg'}>{money(margin)}</b> · прогноз на
                      сегодня ≈ {num(Math.max(0, fc), 0)} шт
                    </div>
                  </div>
                  <div className="product-tile__price">
                    <span className="product-tile__price-label">Цена продажи</span>
                    <PriceInput
                      value={price}
                      label={`Цена: ${p.name}, ${store.name}`}
                      onCommit={(next) =>
                        runResult(
                          updatePrice(state, store.id, p.id, next),
                          setGame,
                          toast,
                          `${store.name}: цена «${p.shortName}» ${money(price)} → ${money(next)}${next > price ? ' (рост цены может снизить спрос)' : next < price ? ' (скидка может поднять спрос)' : ''}`,
                        )
                      }
                    />
                  </div>
                  <button type="button" className="btn btn--secondary btn--small product-tile__order" onClick={() => onOpenPurchase(store.id, p.id)}>
                    <Icon name="plus" size={14} />
                    Заказать
                  </button>
                </div>
              );
            })}
          </div>

          {products.length < 6 && (
            <div className="locked-note">
              <Icon name="lock" size={15} />
              <span>
                Ещё товары откроются по мере роста:{' '}
                {stageIndex(state.stage) < 1 ? '«Молоко 1 л» и «Чипсы» – на этапе «Магазин»; ' : ''}
                {stageIndex(state.stage) < 2 ? '«Кофе с собой» – на этапе «Сеть».' : ''}
              </span>
            </div>
          )}

          <PromoControl state={state} setGame={setGame} toast={toast} />

          <div className="store-panel__foot">
            <span className="hint-line">Цена применяется по Enter или клику мимо поля. Целое число рублей, не меньше 1 ₽.</span>
            <span className="hint-line">
              {store.format === 'stall'
                ? `Ларёк: аренда ${money(FORMAT_RENT.stall)}/день, трафик ×1.`
                : `Магазин: аренда ${money(FORMAT_RENT.shop)}/день, трафик ×1,7${state.stage === 'chain' ? ', бонус сети +15%' : ''}.`}
            </span>
          </div>
        </section>

        <aside className="side-stack">
          <GoalCard state={state} />
          <ExpansionCard option={nextExpansion} onRequestExpansion={onRequestExpansion} />
          <AchievementsCard state={state} />

          <section className="panel withdraw-card">
            <div className="kicker">Деньги владельца</div>
            <div className="withdraw-card__row">
              <div>
                <div className="withdraw-card__label">Забрано за всё время</div>
                <div className="withdraw-card__sum">{money(withdrawn)}</div>
              </div>
              <div className="withdraw-card__cash">
                <span>В кассе магазина</span>
                <strong>{money(state.cash)}</strong>
              </div>
            </div>
            <button type="button" className="btn btn--ghost btn--block" onClick={onOpenWithdraw} data-testid="open-withdraw">
              <Icon name="user" size={16} />
              Забрать деньги владельцу
            </button>
            <p className="hint-line">
              Пока вы не забрали деньги, они принадлежат магазину. Вывод уменьшает кассу, но не считается расходом и не меняет прибыль.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}

function GoalCard({ state }: { state: GameState }) {
  const goal = getGoal(state);
  return (
    <section className={`panel goal-card ${goal.reached ? 'goal-card--done' : ''}`} data-testid="goal-card">
      <div className="kicker">Цель игры</div>
      <h3 className="goal-card__title">От ларька до торговой сети</h3>
      <p className="hint-line">
        Постройте сеть из трёх магазинов и накопите {money(GOAL.operatingProfit)} операционной прибыли. После этого игра продолжится – цель можно перекрыть с запасом.
      </p>
      <ProgressBar value={goal.progress} tone={goal.reached ? 'ok' : 'brand'} />
      <ul className="goal-list">
        {goal.conditions.map((c) => (
          <li key={c.id} className={c.done ? 'is-done' : ''}>
            <span className="goal-list__mark" aria-hidden="true">
              {c.done ? <Icon name="check" size={13} /> : <Icon name="lock" size={12} />}
            </span>
            <span>
              <b>{c.label}:</b> {c.current} <span className="muted">(нужно {c.need})</span>
            </span>
          </li>
        ))}
      </ul>
      {goal.reached && <Badge tone="ok">Цель выполнена – можно продолжать</Badge>}
    </section>
  );
}

function AchievementsCard({ state }: { state: GameState }) {
  const items = getAchievements(state);
  const unlocked = items.filter((a) => a.unlocked).length;
  return (
    <section className="panel ach-card" data-testid="achievements-card">
      <div className="kicker">Достижения</div>
      <div className="ach-card__count">
        {unlocked} <span>из {items.length}</span>
      </div>
      <ProgressBar value={unlocked / items.length} tone="accent" />
      <ul className="ach-list">
        {items.map((a) => (
          <li key={a.id} className={a.unlocked ? 'is-unlocked' : ''} title={a.description}>
            <span className="ach__mark" aria-hidden="true">
              {a.unlocked ? <Icon name="check" size={12} /> : <Icon name="lock" size={11} />}
            </span>
            <span className="ach-list__text">
              <b>{a.title}</b>
              {a.unlocked && a.unlockedDay !== null ? <span className="muted"> · день {a.unlockedDay}</span> : null}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PromoControl({ state, setGame, toast }: { state: GameState; setGame: SetGame; toast: ToastFn }) {
  const [budgetText, setBudgetText] = useState(String(state.marketingBudget));
  const allowed = STAGES[state.stage].marketing;

  useEffect(() => {
    setBudgetText(String(state.marketingBudget));
  }, [state.marketingBudget, state.stage]);

  if (!allowed) {
    return (
      <div className="promo-locked">
        <span className="promo-locked__mark">
          <Icon name="lock" size={16} />
        </span>
        <div>
          <b>Промо-бюджет закрыт до этапа «Магазин».</b> После расширения можно будет тратить до {money(MAX_MARKETING_BUDGET)} в день, чтобы поднять спрос. Эффективность
          промо начнёт подстраиваться под фактические продажи.
        </div>
      </div>
    );
  }

  const parsed = Number(budgetText.replace(',', '.'));
  const valid = Number.isInteger(parsed) && parsed >= 0 && parsed <= MAX_MARKETING_BUDGET;
  const spend = valid ? parsed : state.marketingBudget;

  const apply = () => {
    if (!valid) {
      toast(`Промо-бюджет – целое число от 0 до ${money(MAX_MARKETING_BUDGET)} в день.`, 'error');
      return;
    }
    runResult(
      setMarketingBudget(state, parsed),
      setGame,
      toast,
      parsed === 0 ? 'Промо-бюджет отключён: со следующего дня списаний не будет.' : `Промо-бюджет на день: ${money(parsed)}. Он будет списываться в начале каждого дня.`,
    );
  };

  return (
    <div className="promo-control" data-testid="promo-control">
      <div className="promo-control__head">
        <div>
          <div className="promo-control__title">Промо-бюджет на день</div>
          <div className="hint-line">
            Действует на все магазины сети. Доля промо = бюджет / 1000 ₽ (не больше 1): при 1000 ₽ спрос растёт на «эффект промо» из модели спроса.
          </div>
        </div>
        <div className="promo-control__current">
          <span>Применено</span>
          <strong>{state.marketingBudget > 0 ? `${money(state.marketingBudget)} в день` : 'выключено'}</strong>
        </div>
      </div>
      <div className="promo-control__row">
        <div className="qty-row">
          {[0, 500, 1000, 1500, 2000].map((v) => (
            <button
              key={v}
              type="button"
              className={`btn btn--small ${budgetText === String(v) ? 'btn--primary' : 'btn--ghost'}`}
              onClick={() => setBudgetText(String(v))}
            >
              {v === 0 ? 'Выкл' : `${v} ₽`}
            </button>
          ))}
        </div>
        <div className="promo-control__apply">
          <input
            className="qty-input qty-input--wide"
            type="number"
            min={0}
            max={MAX_MARKETING_BUDGET}
            step={50}
            inputMode="numeric"
            aria-label="Промо-бюджет в день, рублей"
            value={budgetText}
            onChange={(e) => setBudgetText(e.target.value)}
          />
          <button type="button" className="btn btn--secondary btn--small" onClick={apply} disabled={!valid || spend === state.marketingBudget}>
            Применить
          </button>
        </div>
      </div>
    </div>
  );
}
