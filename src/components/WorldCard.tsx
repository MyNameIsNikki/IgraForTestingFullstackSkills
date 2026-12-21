import { STAGES, WEATHER_LABELS, weekdayOf, type Product } from '../game/catalog';
import { money } from '../game/format';
import { getAvailableProducts, getLastActiveDay, type ExpansionOption } from '../game/engine';
import type { GameState, Store } from '../game/types';
import { Icon, ShopArt, WeatherGlyph } from './art';
import { ProgressBar } from './ui';

export function WorldCard({
  state,
  fastDays,
  onFastDaysChange,
  onOpenDay,
  onFastForward,
  onSelectStore,
  onShowLastDay,
}: {
  state: GameState;
  fastDays: number;
  onFastDaysChange: (n: number) => void;
  onOpenDay: () => void;
  onFastForward: () => void;
  onSelectStore: (id: string) => void;
  onShowLastDay: () => void;
}) {
  const weather = WEATHER_LABELS[state.todayWeather];
  const stage = STAGES[state.stage];
  const products = getAvailableProducts(state.stage);
  const lastSummary = state.days[state.days.length - 1];
  const lastActive = getLastActiveDay(state);

  return (
    <section className="world-card" aria-label="Игровой мир">
      <div className={`world-scene weather-${state.todayWeather}`}>
        <div className="scene-deco" aria-hidden="true">
          {state.todayWeather === 'sunny' && <span className="scene-disc scene-disc--sun" />}
          {state.todayWeather === 'hot' && <span className="scene-disc scene-disc--heat" />}
          {state.todayWeather === 'rain' && <span className="scene-rain" />}
          {state.todayWeather === 'cloudy' && (
            <>
              <span className="scene-cloud scene-cloud--a" />
              <span className="scene-cloud scene-cloud--b" />
            </>
          )}
        </div>

        <div className="scene-poster">
          <div className="scene-poster__top">
            <span className="scene-poster__kicker">День</span>
            <span className="scene-poster__meta">
              {weekdayOf(state.day)} · {weather.label}
            </span>
          </div>
          <div className="scene-poster__day">{state.day}</div>
          <div className="scene-poster__stage">
            {stage.name} · {state.stores.length} {state.stores.length === 1 ? 'точка' : 'точки'}
          </div>
        </div>

        <div className="scene-weather">
          <WeatherGlyph weather={state.todayWeather} size={64} />
        </div>

        <div className="world-lineup">
          {state.stores.map((store) => (
            <Shop key={store.id} store={store} products={products} active={state.activeStoreId === store.id} onClick={() => onSelectStore(store.id)} />
          ))}
        </div>

        <div className="street">
          <div className="street__lane" />
          <div className="street__tag">
            {lastSummary
              ? `В день ${lastSummary.day} обслужено ${lastSummary.stores.reduce((s, st) => s + st.unitsSold, 0)} покупок`
              : 'Покупатели ждут открытия'}
          </div>
        </div>
      </div>

      <div className="day-bar">
        <div className="day-bar__info">
          <div className="day-bar__title">
            {stage.name}
            <span className="dot">/</span>
            <span className="muted">
              день {state.day}, {weekdayOf(state.day)}
            </span>
          </div>
          <div className="day-bar__hint">
            Порядок дня: промо → автозаказ → продажи → аренда → адаптация спроса.
            {lastSummary && lastActive > lastSummary.day ? ' В текущем дне уже есть ручные операции.' : ''}
          </div>
        </div>
        <div className="day-bar__actions">
          <button type="button" className="btn btn--primary btn--big" onClick={onOpenDay} data-testid="open-day">
            <Icon name="play" size={16} />
            Открыть день {state.day}
          </button>
          <div className="fast-forward">
            <span className="fast-forward__label">Сразу</span>
            <select
              aria-label="Сколько дней прожить"
              value={fastDays}
              onChange={(e) => onFastDaysChange(Number(e.target.value))}
              data-testid="fast-days-select"
            >
              {[3, 7, 14, 30].map((n) => (
                <option key={n} value={n}>
                  {n} дней
                </option>
              ))}
            </select>
            <button type="button" className="btn btn--secondary" onClick={onFastForward} data-testid="fast-forward">
              <Icon name="forward" size={15} />
              Прогнать {fastDays}
            </button>
          </div>
        </div>
      </div>

      {lastSummary && (
        <div className="last-day-ribbon">
          <span>
            <b>День {lastSummary.day}:</b> выручка <b className="pos">{money(lastSummary.revenue)}</b>, прибыль{' '}
            <b className={lastSummary.profit >= 0 ? 'pos' : 'neg'}>{money(lastSummary.profit)}</b>, автозаказ: {lastSummary.autoEvents} сраб.
          </span>
          <button type="button" className="btn btn--link" onClick={onShowLastDay}>
            Итоги дня
          </button>
        </div>
      )}
    </section>
  );
}

function Shop({
  store,
  products,
  active,
  onClick,
}: {
  store: Store;
  products: Product[];
  active: boolean;
  onClick: () => void;
}) {
  const ids = products.map((p) => p.id);
  return (
    <button
      type="button"
      className={`shop shop--${store.format} ${active ? 'is-active' : ''}`}
      onClick={onClick}
      aria-label={`Выбрать магазин ${store.name}`}
      aria-pressed={active}
    >
      <ShopArt format={store.format} uid={store.id} products={ids} label={`${store.name}${store.format === 'stall' ? ' · ларёк' : ''}`} />
      {active && <span className="shop__flag">выбран</span>}
    </button>
  );
}

export function ExpansionCard({
  option,
  onRequestExpansion,
}: {
  option: ExpansionOption | null;
  onRequestExpansion: (option: ExpansionOption) => void;
}) {
  if (!option) {
    return (
      <section className="panel expansion-card expansion-card--done">
        <div className="expansion-card__icon">
          <Icon name="store" size={26} />
        </div>
        <h3>Сеть из трёх магазинов построена</h3>
        <p className="hint-line">
          Дальше – только управление: цены, промо и автозаказ. Модель спроса продолжит подстраиваться под ваши решения, а сверка покажет, откуда взялась
          каждая тысяча.
        </p>
      </section>
    );
  }
  const revProgress = option.minRevenue > 0 ? option.revenue / option.minRevenue : 1;
  const cashProgress = option.cost > 0 ? option.cash / option.cost : 1;
  return (
    <section className="panel expansion-card" data-testid="expansion-card">
      <div className="expansion-card__head">
        <div className="expansion-card__titles">
          <div className="kicker">Следующий шаг</div>
          <h3>{option.title}</h3>
        </div>
        <span className="price-tag">{money(option.cost)}</span>
      </div>

      <ul className="benefits">
        {option.benefits.map((b) => (
          <li key={b}>{b}</li>
        ))}
      </ul>

      <div className="conditions">
        {option.conditions.map((c, i) => (
          <div className={`condition ${c.done ? 'is-done' : ''}`} key={c.label}>
            <span className="condition__mark" aria-hidden="true">
              {c.done ? <Icon name="check" size={13} /> : null}
            </span>
            <div className="condition__body">
              <div className="condition__head">
                <span>{c.label}</span>
                <span className="condition__nums">
                  {c.current} <span className="muted">/ нужно {c.need}</span>
                </span>
              </div>
              <ProgressBar value={i === 0 ? revProgress : cashProgress} tone={c.done ? 'ok' : 'accent'} />
            </div>
          </div>
        ))}
      </div>

      <button
        type="button"
        className="btn btn--accent btn--block"
        disabled={!option.available}
        onClick={() => onRequestExpansion(option)}
        data-testid="expansion-button"
      >
        {option.available ? option.actionLabel : 'Условия пока не выполнены'}
      </button>
      <p className="hint-line">{option.resultNote}</p>
    </section>
  );
}
