import { useMemo, useState } from 'react';
import { ADAPT, INITIAL_WEIGHTS, PARAM_HINTS, PARAM_LABELS, PRODUCT_BY_ID, WEATHER_LABELS, weekdayOf, type Product } from '../game/catalog';
import { money, num, signedNum } from '../game/format';
import { forecastUpcomingDay, getAvailableProducts } from '../game/engine';
import type { AdaptParam, GameState, ProductWeights } from '../game/types';
import { Icon, ProductGlyph } from './art';
import { ForecastFactChart } from './charts';
import type { SetGame } from './shared';
import { Badge, EmptyState, SectionTitle } from './ui';

const PARAMS: AdaptParam[] = ['priceSensitivity', 'marketingEffect', 'popularity'];
const RANGES: Record<AdaptParam, [number, number]> = {
  priceSensitivity: [ADAPT.priceMin, ADAPT.priceMax],
  marketingEffect: [ADAPT.marketingMin, ADAPT.marketingMax],
  popularity: [ADAPT.popularityMin, ADAPT.popularityMax],
};
const FORMAT_THRESHOLD = 0.005;

export function AdaptationTab({
  state,
  setGame: _setGame,
  onRequestReset,
}: {
  state: GameState;
  setGame: SetGame;
  onRequestReset: () => void;
}) {
  const [productFilter, setProductFilter] = useState<'all' | string>('all');
  const products = getAvailableProducts(state.stage);
  const forecast = forecastUpcomingDay(state);
  const weather = WEATHER_LABELS[state.todayWeather];
  const adaptation = state.adaptation;

  const changes = useMemo(
    () => [...adaptation.history].reverse().filter((h) => productFilter === 'all' || h.productId === productFilter),
    [adaptation.history, productFilter],
  );
  const observations = useMemo(
    () => [...adaptation.demandHistory].reverse().filter((d) => productFilter === 'all' || d.productId === productFilter),
    [adaptation.demandHistory, productFilter],
  );

  const forecastFor = (productId: string) => forecast.find((f) => f.productId === productId)?.expectedTotal ?? 0;

  return (
    <div className="tab-stack">
      <section className="panel">
        <SectionTitle
          icon={<Icon name="model" size={22} />}
          title="Адаптация модели спроса"
          subtitle="Система не переобучается с нуля, а после каждого дня плавно корректирует коэффициенты по ошибке прогноза. Это влияет на будущие продажи и никогда не меняет уже проведённые операции."
          right={
            <button type="button" className="btn btn--danger-outline" onClick={onRequestReset} data-testid="reset-adaptation">
              <Icon name="reset" size={15} />
              Сбросить адаптацию
            </button>
          }
        />

        <div className="adapt-grid">
          <div className="adapt-card">
            <h3 className="recon-card__title">Формула ожидаемого спроса</h3>
            <div className="formula">
              <span>базовый спрос</span>
              <span className="formula__op">×</span>
              <span>трафик (формат × бонус этапа)</span>
              <span className="formula__op">×</span>
              <span>день недели (выходные +20%)</span>
              <span className="formula__op">×</span>
              <span>погода</span>
              <span className="formula__op">×</span>
              <span className="formula__mark">ценовая реакция</span>
              <span className="formula__op">×</span>
              <span className="formula__mark">популярность</span>
              <span className="formula__op">×</span>
              <span className="formula__mark">промо-реакция</span>
            </div>
            <ul className="rule-list">
              <li>
                <b>Ценовая реакция</b> = max(0,15; 1 − чувствительность × (цена / базовая цена − 1)). Рост цены на 10% снижает спрос на{' '}
                {num(INITIAL_WEIGHTS.priceSensitivity * 10, 0)}% при стартовой чувствительности {INITIAL_WEIGHTS.priceSensitivity}.
              </li>
              <li>
                <b>Промо-реакция</b> = 1 + эффект промо × min(1; бюджет / 1000 ₽). При 1000 ₽/день и стартовом эффекте {INITIAL_WEIGHTS.marketingEffect} спрос выше на{' '}
                {num(INITIAL_WEIGHTS.marketingEffect * 100, 0)}%.
              </li>
              <li>
                <b>Погода:</b> дождь снижает спрос (кроме кофе), жара поднимает спрос на воду на 40% и ослабляет кофе и шоколад; выходные дают +20%. Погода
                следующего дня известна заранее.
              </li>
              <li>В начале продаж к ожидаемому спросу добавляется случайный шум (σ = {ADAPT.noiseSigma}), поэтому факт почти никогда не равен прогнозу точно.</li>
            </ul>
          </div>

          <div className="adapt-card">
            <h3 className="recon-card__title">Правила изменения коэффициентов</h3>
            <p className="hint-line">
              После продаж дня считается ошибка <b>e = (факт − прогноз) / прогноз</b> по каждому товару (в пределах ±100%). День не учитывается, если товара не хватило:
              факт ограничен остатком и занизил бы спрос. Затем три коэффициента товара сдвигаются на один шаг:
            </p>
            <ul className="rule-list">
              <li>
                <b>Популярность (спрос):</b> P ← P × (1 + {ADAPT.popLr} × e), границы {ADAPT.popularityMin}…{ADAPT.popularityMax}. Продал больше прогноза – популярность
                растёт, меньше – падает. Старт {INITIAL_WEIGHTS.popularity}.
              </li>
              <li>
                <b>Ценовая чувствительность:</b> W ← W − {ADAPT.priceLr} × e × Δцены, границы {ADAPT.priceMin}…{ADAPT.priceMax}. Учитывается, только если цена
                отклонялась от базовой хотя бы на {Math.round(ADAPT.minPriceGap * 100)}%. Если при завышенной цене продажи провалились – W растёт. Старт{' '}
                {INITIAL_WEIGHTS.priceSensitivity}.
              </li>
              <li>
                <b>Эффект промо:</b> M ← M + {ADAPT.marketingLr} × e × доля_промо, границы {ADAPT.marketingMin}…{ADAPT.marketingMax}. Учитывается только в дни с промо
                (доля ≥ {ADAPT.minMarketingTerm}). Продажи на промо оказались выше прогноза – M растёт. Старт {INITIAL_WEIGHTS.marketingEffect}.
              </li>
              <li>
                <b>Сброс</b> возвращает все коэффициенты к стартовым и очищает историю наблюдений и изменений. Проведённые операции, остатки, цены и деньги не меняются;
                адаптация снова начнёт накапливаться с нуля.
              </li>
            </ul>
            {adaptation.lastResetDay !== null && (
              <p className="hint-line">
                Сбросов адаптации: <b>{adaptation.resetCount}</b>, последний – в день {adaptation.lastResetDay}. Сейчас в истории изменений <b>{adaptation.history.length}</b>{' '}
                записей.
              </p>
            )}
          </div>
        </div>
      </section>

      <section className="panel">
        <SectionTitle
          icon={<Icon name="model" size={22} />}
          title="Текущие коэффициенты и прогноз"
          subtitle={`Прогноз на день ${state.day} (${weekdayOf(state.day)}, ${weather.label}) при текущих ценах, промо и остатках – суммарно по всем магазинам.`}
        />

        <div className="weight-grid">
          {products.map((p) => {
            const w = adaptation.weights[p.id];
            const fc = forecastFor(p.id);
            const count = adaptation.history.filter((h) => h.productId === p.id).length;
            return <ProductWeightCard key={p.id} product={p} weights={w} forecast={fc} changesCount={count} day={state.day} />;
          })}
        </div>
      </section>

      <section className="panel" data-testid="forecast-charts">
        <SectionTitle
          icon={<Icon name="model" size={22} />}
          title="Прогноз против факта по дням"
          subtitle="Светлые столбики – ожидаемый спрос, синие – реальные продажи. Красная полоса – день, когда товара не хватило: он исключён из обучения."
        />
        {adaptation.demandHistory.length === 0 ? (
          <p className="hint-line">Проживите первый день – здесь появится сравнение прогноза и факта по каждому товару.</p>
        ) : (
          <div className="ff-grid">
            {products.map((p) => (
              <article className="ff-card" key={p.id} data-testid={`ff-card-${p.id}`}>
                <div className="ff-card__head">
                  <span className="ff-card__glyph">
                    <ProductGlyph productId={p.id} size={28} />
                  </span>
                  <div>
                    <b>{p.name}</b>
                    <div className="cell-sub">последние 14 дней с продажами</div>
                  </div>
                </div>
                <ForecastFactChart productId={p.id} points={adaptation.demandHistory} />
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="panel">
        <SectionTitle
          icon={<Icon name="ledger" size={22} />}
          title="Данные, которые меняют поведение"
          subtitle="Наблюдения «прогноз против факта» и журнал корректировок коэффициентов."
          right={
            <div className="field field--inline">
              <label className="field__label" htmlFor="adapt-product">
                Товар
              </label>
              <select id="adapt-product" className="select-input" value={productFilter} onChange={(e) => setProductFilter(e.target.value)}>
                <option value="all">Все товары</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          }
        />

        <div className="adapt-tables">
          <div>
            <h3 className="recon-card__title">Наблюдения по дням</h3>
            {observations.length === 0 ? (
              <EmptyState icon={<Icon name="model" size={28} />} title="Наблюдений пока нет" text="Откройте хотя бы один день – продажи и прогноз появятся здесь." />
            ) : (
              <div className="table-wrap">
                <table className="data-table data-table--compact" data-testid="adapt-observations">
                  <thead>
                    <tr>
                      <th>День</th>
                      <th>Товар</th>
                      <th>Прогноз</th>
                      <th>Факт</th>
                      <th>Отклонение</th>
                      <th>Статус</th>
                    </tr>
                  </thead>
                  <tbody>
                    {observations.slice(0, 12).map((d) => {
                      const p = PRODUCT_BY_ID[d.productId];
                      const dev = d.expected > 0 ? ((d.actual - d.expected) / d.expected) * 100 : 0;
                      return (
                        <tr key={`${d.day}-${d.productId}`} className={d.stockout ? 'row-warn' : ''}>
                          <td data-label="День">
                            <b>{d.day}</b>
                          </td>
                          <td data-label="Товар">
                            <span className="prod-inline">
                              <ProductGlyph productId={d.productId} size={22} />
                              {p.shortName}
                            </span>
                          </td>
                          <td data-label="Прогноз">{num(d.expected, 1)} шт</td>
                          <td data-label="Факт">
                            <b>{d.actual} шт</b>
                          </td>
                          <td data-label="Отклонение" className={dev >= 0 ? 'pos' : 'neg'}>
                            {signedNum(dev, 0)}%
                          </td>
                          <td data-label="Статус">{d.stockout ? <Badge tone="warn">Исключено: нехватка</Badge> : <Badge tone="ok">Учтено</Badge>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <p className="hint-line">
              Показаны последние {Math.min(12, observations.length)} из {observations.length} наблюдений. Строки «Исключено» не меняют коэффициенты.
            </p>
          </div>

          <div>
            <h3 className="recon-card__title">Журнал изменений коэффициентов</h3>
            {changes.length === 0 ? (
              <EmptyState
                icon={<Icon name="model" size={28} />}
                title="Коэффициенты ещё не менялись"
                text="Изменения появляются после дней, где фактические продажи отклонились от прогноза (и товара хватило)."
              />
            ) : (
              <div className="table-wrap">
                <table className="data-table data-table--compact changes-table" data-testid="adapt-changes">
                  <thead>
                    <tr>
                      <th>День</th>
                      <th>Товар / параметр</th>
                      <th>Было → стало</th>
                      <th>Сигнал (данные дня)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {changes.slice(0, 15).map((h) => {
                      const p = PRODUCT_BY_ID[h.productId];
                      return (
                        <tr key={h.id}>
                          <td data-label="День">
                            <b>{h.day}</b>
                          </td>
                          <td data-label="Товар / параметр">
                            <span className="prod-inline">
                              <ProductGlyph productId={h.productId} size={22} />
                              <span>
                                {p.shortName}
                                <span className="cell-sub">{PARAM_LABELS[h.param]}</span>
                              </span>
                            </span>
                          </td>
                          <td data-label="Было → стало" className="nowrap">
                            {num(h.oldValue, 3)} → <b>{num(h.newValue, 3)}</b>
                            <span className={`cell-sub ${h.newValue > h.oldValue ? 'pos' : 'neg'}`}>{signedNum(h.newValue - h.oldValue, 3)}</span>
                          </td>
                          <td data-label="Сигнал" className="signal-cell">
                            {h.signal}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <p className="hint-line">
              Показаны последние {Math.min(15, changes.length)} из {changes.length} изменений. Полный журнал хранится в состоянии игры (до {ADAPT.maxHistory} записей).
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

function ProductWeightCard({
  product,
  weights,
  forecast,
  changesCount,
  day,
}: {
  product: Product;
  weights: ProductWeights;
  forecast: number;
  changesCount: number;
  day: number;
}) {
  return (
    <article className="weight-card" data-testid={`weight-card-${product.id}`}>
      <div className="weight-card__head">
        <span className="weight-card__glyph">
          <ProductGlyph productId={product.id} size={36} />
        </span>
        <div>
          <div className="weight-card__name">{product.name}</div>
          <div className="cell-sub">
            базовая цена {money(product.basePrice)} · базовый спрос {product.baseDemand} шт/день (ларёк)
          </div>
        </div>
      </div>
      <div className="weight-card__forecast">
        <span>Прогноз на день {day}</span>
        <strong>≈ {num(forecast, 1)} шт</strong>
        <span className="muted">по сети</span>
      </div>
      <div className="weight-list">
        {PARAMS.map((param) => {
          const value = weights[param];
          const initial = INITIAL_WEIGHTS[param];
          const delta = value - initial;
          const [min, max] = RANGES[param];
          const pct = ((value - min) / (max - min)) * 100;
          const initPct = ((initial - min) / (max - min)) * 100;
          const deltaTone = delta > FORMAT_THRESHOLD ? 'ok' : delta < -FORMAT_THRESHOLD ? 'info' : 'neutral';
          return (
            <div className="weight-row" key={param} title={PARAM_HINTS[param]}>
              <div className="weight-row__head">
                <span className="weight-row__label">{PARAM_LABELS[param]}</span>
                <span className="weight-row__values">
                  <b>{num(value, 3)}</b>
                  <span className="muted">старт {num(initial, 2)}</span>
                  <Badge tone={deltaTone}>{signedNum(delta, 3)}</Badge>
                </span>
              </div>
              <div className="weight-bar" aria-hidden="true">
                <div className="weight-bar__fill" style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
                <div className="weight-bar__initial" style={{ left: `${initPct}%` }} title={`Старт: ${initial}`} />
              </div>
            </div>
          );
        })}
      </div>
      <div className="hint-line weight-card__foot">Корректировок по товару: {changesCount}</div>
    </article>
  );
}
