import { PRODUCT_BY_ID } from '../game/catalog';
import { money, signedMoney } from '../game/format';
import type { DaySummary, DemandPoint } from '../game/types';

/** Короткая подпись оси: 12,5 тыс. / 1,2 млн. */
function shortMoney(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1000000) return `${(n / 1000000).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} млн`;
  if (abs >= 1000) return `${(n / 1000).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} тыс.`;
  return n.toLocaleString('ru-RU', { maximumFractionDigits: 0 });
}

/** «Круглые» деления оси Y. */
function niceTicks(min: number, max: number, count: number): number[] {
  const span = Math.max(1, max - min);
  const rough = span / count;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough) ?? 10 * pow;
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step * 0.001; v += step) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}

const CHART_W = 660;
const CHART_H = 240;
const PAD = { left: 58, right: 14, top: 18, bottom: 34 };

/** Выручка и прибыль по дням: столбики выручки (жёлтые) и прибыли (зелёные / красные при убытке). */
export function RevenueProfitChart({ days }: { days: DaySummary[] }) {
  const rows = days.slice(-30);
  if (rows.length === 0) return null;
  const innerW = CHART_W - PAD.left - PAD.right;
  const innerH = CHART_H - PAD.top - PAD.bottom;
  const ticks = niceTicks(Math.min(0, ...rows.map((d) => d.profit)), Math.max(1, ...rows.map((d) => Math.max(d.revenue, d.profit))), 4);
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const y = (v: number) => PAD.top + innerH * (1 - (v - lo) / (hi - lo));
  const zeroY = y(0);
  const slot = innerW / rows.length;
  const barW = Math.max(2, Math.min(11, slot * 0.32));
  const labelEvery = Math.max(1, Math.ceil(rows.length / 12));

  return (
    <div className="chart-scroll" data-testid="chart-dynamics">
      <svg
        className="chart"
        viewBox={`0 0 ${CHART_W} ${CHART_H}`}
        role="img"
        aria-label={`Выручка и прибыль по дням за последние ${rows.length} дн.`}
        preserveAspectRatio="xMinYMin meet"
        style={{ minWidth: rows.length > 14 ? 580 : 380 }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={CHART_W - PAD.right} y1={y(t)} y2={y(t)} className="chart__grid" />
            <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" className="chart__axis">
              {shortMoney(t)}
            </text>
          </g>
        ))}
        {rows.map((d, i) => {
          const cx = PAD.left + slot * i + slot / 2;
          const rY = y(d.revenue);
          const pY = y(d.profit);
          return (
            <g key={d.day}>
              <rect
                x={cx - barW - 1.5}
                y={rY}
                width={barW}
                height={Math.max(0, zeroY - rY)}
                className="chart__bar chart__bar--revenue"
              >
                <title>{`День ${d.day}: выручка ${money(d.revenue)}`}</title>
              </rect>
              <rect
                x={cx + 1.5}
                y={Math.min(pY, zeroY)}
                width={barW}
                height={Math.max(1, Math.abs(zeroY - pY))}
                className={`chart__bar ${d.profit >= 0 ? 'chart__bar--profit' : 'chart__bar--loss'}`}
              >
                <title>{`День ${d.day}: прибыль ${signedMoney(d.profit)}`}</title>
              </rect>
              {(i % labelEvery === 0 || i === rows.length - 1) && (
                <text x={cx} y={CHART_H - 12} textAnchor="middle" className="chart__axis">
                  {d.day}
                </text>
              )}
            </g>
          );
        })}
        <line x1={PAD.left} x2={CHART_W - PAD.right} y1={zeroY} y2={zeroY} className="chart__zero" />
      </svg>
    </div>
  );
}

/** Деньги в кассе на конец каждого дня (если в истории есть cashEnd). */
export function CashChart({ days }: { days: DaySummary[] }) {
  const rows = days.filter((d) => typeof d.cashEnd === 'number').slice(-30);
  if (rows.length === 0) return null;
  const innerW = CHART_W - PAD.left - PAD.right;
  const innerH = CHART_H - PAD.top - PAD.bottom;
  const ticks = niceTicks(0, Math.max(1, ...rows.map((d) => d.cashEnd ?? 0)), 4);
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const y = (v: number) => PAD.top + innerH * (1 - (v - lo) / (hi - lo));
  const zeroY = y(0);
  const slot = innerW / rows.length;
  const barW = Math.max(3, Math.min(20, slot * 0.62));
  const labelEvery = Math.max(1, Math.ceil(rows.length / 12));

  return (
    <div className="chart-scroll" data-testid="chart-cash">
      <svg
        className="chart"
        viewBox={`0 0 ${CHART_W} ${CHART_H}`}
        role="img"
        aria-label={`Деньги в кассе на конец дня за последние ${rows.length} дн.`}
        preserveAspectRatio="xMinYMin meet"
        style={{ minWidth: rows.length > 14 ? 580 : 380 }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={CHART_W - PAD.right} y1={y(t)} y2={y(t)} className="chart__grid" />
            <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" className="chart__axis">
              {shortMoney(t)}
            </text>
          </g>
        ))}
        {rows.map((d, i) => {
          const cx = PAD.left + slot * i + slot / 2;
          const v = d.cashEnd ?? 0;
          const top = y(v);
          return (
            <g key={d.day}>
              <rect x={cx - barW / 2} y={top} width={barW} height={Math.max(1, zeroY - top)} className="chart__bar chart__bar--cash">
                <title>{`День ${d.day}: в кассе ${money(v)}`}</title>
              </rect>
              {(i % labelEvery === 0 || i === rows.length - 1) && (
                <text x={cx} y={CHART_H - 12} textAnchor="middle" className="chart__axis">
                  {d.day}
                </text>
              )}
            </g>
          );
        })}
        <line x1={PAD.left} x2={CHART_W - PAD.right} y1={zeroY} y2={zeroY} className="chart__zero" />
      </svg>
    </div>
  );
}

/** Прогноз против факта по одному товару: тёмные столбики – ожидаемый спрос, синие – реальные продажи. */
export function ForecastFactChart({ productId, points }: { productId: string; points: DemandPoint[] }) {
  const rows = points.filter((p) => p.productId === productId).slice(-14);
  const W = 320;
  const H = 170;
  const left = 26;
  const right = 8;
  const top = 14;
  const bottom = 24;
  const innerW = W - left - right;
  const innerH = H - top - bottom;
  const product = PRODUCT_BY_ID[productId];
  const maxV = Math.max(4, ...rows.map((p) => Math.max(p.expected, p.actual)));
  const step = niceTicks(0, maxV, 3);
  const hi = step[step.length - 1];
  const y = (v: number) => top + innerH * (1 - v / hi);
  const slot = innerW / Math.max(1, rows.length);
  const barW = Math.max(2, Math.min(9, slot * 0.3));
  const labelEvery = Math.max(1, Math.ceil(rows.length / 5));

  if (rows.length === 0) {
    return <p className="hint-line">Наблюдений пока нет: проживите день, чтобы увидеть сравнение прогноза и факта.</p>;
  }

  return (
    <div className="ff-chart">
      <svg
        className="chart"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Прогноз и факт продаж: ${product?.name ?? productId}`}
        preserveAspectRatio="xMidYMid meet"
      >
        {step.map((t) => (
          <g key={t}>
            <line x1={left} x2={W - right} y1={y(t)} y2={y(t)} className="chart__grid" />
            <text x={left - 5} y={y(t) + 3.5} textAnchor="end" className="chart__axis chart__axis--small">
              {Math.round(t)}
            </text>
          </g>
        ))}
        {rows.map((p, i) => {
          const cx = left + slot * i + slot / 2;
          const eY = y(p.expected);
          const aY = y(p.actual);
          const base = y(0);
          return (
            <g key={`${p.day}-${i}`}>
              {p.stockout && <rect x={cx - slot / 2 + 1} y={top} width={slot - 2} height={innerH} className="chart__band--stockout" />}
              <rect x={cx - barW - 0.5} y={eY} width={barW} height={Math.max(1, base - eY)} className="chart__bar chart__bar--expected">
                <title>{`День ${p.day}: прогноз ${p.expected.toFixed(1)} шт.`}</title>
              </rect>
              <rect x={cx + 0.5} y={aY} width={barW} height={Math.max(1, base - aY)} className="chart__bar chart__bar--fact">
                <title>{`День ${p.day}: продано ${p.actual} шт.${p.stockout ? ' (не хватило товара)' : ''}`}</title>
              </rect>
              {(i % labelEvery === 0 || i === rows.length - 1) && (
                <text x={cx} y={H - 8} textAnchor="middle" className="chart__axis chart__axis--small">
                  {p.day}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div className="ff-chart__legend">
        <span>
          <i className="lg lg--expected" /> прогноз
        </span>
        <span>
          <i className="lg lg--fact" /> продано
        </span>
        <span>
          <i className="lg lg--stockout" /> нехватка
        </span>
      </div>
    </div>
  );
}
