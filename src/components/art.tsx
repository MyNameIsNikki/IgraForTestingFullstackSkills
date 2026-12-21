import type { ReactNode } from 'react';
import type { StoreFormat, Weather } from '../game/types';

/* ────────────────────────────  Пиктограммы интерфейса  ───────────────────── */

export type IconName =
  | 'store'
  | 'box'
  | 'ledger'
  | 'auto'
  | 'model'
  | 'reset'
  | 'play'
  | 'forward'
  | 'user'
  | 'plus'
  | 'close'
  | 'check'
  | 'warn'
  | 'info'
  | 'lock'
  | 'arrow'
  | 'coin'
  | 'clock';

const PATHS: Record<IconName, ReactNode> = {
  store: (
    <>
      <path d="M4 9.5 5.6 4.5h12.8L20 9.5" />
      <path d="M4 9.5h16v2.2a2.6 2.6 0 0 1-5.2 0 2.7 2.7 0 0 1-5.6 0 2.6 2.6 0 0 1-5.2 0Z" />
      <path d="M5.5 14v5.5h13V14M10 19.5V15h4v4.5" />
    </>
  ),
  box: (
    <>
      <path d="M3.5 7.5 12 3.5l8.5 4v9L12 20.5l-8.5-4Z" />
      <path d="M3.5 7.5 12 11.5l8.5-4M12 11.5v9" />
    </>
  ),
  ledger: (
    <>
      <path d="M6 3.5h12v17l-3-2-3 2-3-2-3 2Z" />
      <path d="M9 8.5h6M9 12h6M9 15.5h3.5" />
    </>
  ),
  auto: (
    <>
      <path d="M4.5 8.5h9M10.5 5.5l3 3-3 3" />
      <path d="M19.5 15.5h-9M13.5 12.5l-3 3 3 3" />
    </>
  ),
  model: (
    <>
      <path d="M4 19.5V4.5M4 19.5h16" />
      <path d="m7.5 15 3.5-4 3 2.5 5-6.5" />
      <path d="M16 7h3v3" />
    </>
  ),
  reset: (
    <>
      <path d="M5 12a7 7 0 1 0 2.3-5.2" />
      <path d="M5 4.5v4h4" />
    </>
  ),
  play: <path d="M8 5.5v13l10.5-6.5Z" fill="currentColor" stroke="none" />,
  forward: (
    <>
      <path d="M4 6.5v11l7-5.5Z" fill="currentColor" />
      <path d="M12.5 6.5v11l7-5.5Z" fill="currentColor" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="3.6" />
      <path d="M4.5 20c.6-4 3.6-6 7.5-6s6.9 2 7.5 6" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  check: <path d="m5 12.5 4.5 4.5L19 7" />,
  warn: (
    <>
      <path d="M12 4 21 19.5H3Z" />
      <path d="M12 10v4.5M12 17.2v.3" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.5M12 7.8v.3" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="9.5" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    </>
  ),
  arrow: <path d="M4 12h15M13.5 6.5 19 12l-5.5 5.5" />,
  coin: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.5 9.5h4M9.5 12h4M9.5 14.5h4M14.7 8v8" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
};

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}

/* ────────────────────────────  Товары  ───────────────────────────────────── */

const GLYPH_STROKE = '#14150f';

export function ProductGlyph({ productId, size = 32 }: { productId: string; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 32 32',
    'aria-hidden': true as const,
    focusable: 'false' as const,
    className: 'glyph',
  };
  switch (productId) {
    case 'water':
      return (
        <svg {...common}>
          <rect x="13.5" y="3" width="5" height="3" fill="#d8352a" stroke={GLYPH_STROKE} strokeWidth="1.4" />
          <rect x="14" y="6" width="4" height="4" fill="#f8f6ee" stroke={GLYPH_STROKE} strokeWidth="1.4" />
          <rect x="10" y="10" width="12" height="19" fill="#9fd0f2" stroke={GLYPH_STROKE} strokeWidth="1.6" />
          <rect x="10" y="16" width="12" height="7" fill="#f8f6ee" stroke={GLYPH_STROKE} strokeWidth="1.4" />
          <path d="M12.5 19.5h7M12.5 21.5h4.5" stroke={GLYPH_STROKE} strokeWidth="1.3" />
          <path d="M13 12.5v2.5" stroke="#fff" strokeWidth="1.6" />
        </svg>
      );
    case 'bread':
      return (
        <svg {...common}>
          <path d="M4 17.5c0-5.5 4-9.5 12-9.5s12 4 12 9.5V24H4Z" fill="#e2a54a" stroke={GLYPH_STROKE} strokeWidth="1.6" />
          <path d="M8 24v3h16v-3" fill="#f8f6ee" stroke={GLYPH_STROKE} strokeWidth="1.4" />
          <path d="M9.5 14.5c1.8-1.5 3.6-2.2 5.5-2.4M15.5 14.5c1.8-1.5 3.6-2.2 5.5-2.4M21 14.5c1-.8 2-1.3 2.8-1.5" stroke={GLYPH_STROKE} strokeWidth="1.4" fill="none" />
        </svg>
      );
    case 'chocolate':
      return (
        <svg {...common}>
          <rect x="8" y="4" width="16" height="23" fill="#6b3d24" stroke={GLYPH_STROKE} strokeWidth="1.6" />
          <path d="M8 9.5h16M8 15h16M8 20.5h16M14 4v16.5" stroke={GLYPH_STROKE} strokeWidth="1.2" />
          <rect x="8" y="20.5" width="16" height="4" fill="#d8352a" stroke={GLYPH_STROKE} strokeWidth="1.4" />
          <rect x="11" y="21.7" width="7" height="1.6" fill="#f8f6ee" />
        </svg>
      );
    case 'milk':
      return (
        <svg {...common}>
          <path d="M10 11 16 4l6 7v17H10Z" fill="#f8f6ee" stroke={GLYPH_STROKE} strokeWidth="1.6" />
          <path d="M10 11h12" stroke={GLYPH_STROKE} strokeWidth="1.4" />
          <path d="M10 17h12v6H10Z" fill="#1e4fa3" stroke={GLYPH_STROKE} strokeWidth="1.4" />
          <path d="M12.5 20h7" stroke="#f8f6ee" strokeWidth="1.5" />
        </svg>
      );
    case 'chips':
      return (
        <svg {...common}>
          <path d="M8 5.5 11 3l2.5 2L16 3l2.5 2L21 3l3 2.5-1.5 23-4-1.5-3.2 1.5-3.2-1.5-4 1.5Z" fill="#f0b93a" stroke={GLYPH_STROKE} strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M8 12.5h17v8H8Z" fill="#d8352a" stroke={GLYPH_STROKE} strokeWidth="1.4" />
          <circle cx="16.5" cy="16.5" r="2.4" fill="#f8f6ee" stroke={GLYPH_STROKE} strokeWidth="1.2" />
        </svg>
      );
    case 'coffee':
      return (
        <svg {...common}>
          <path d="M8 10h16l-2 18H10Z" fill="#f8f6ee" stroke={GLYPH_STROKE} strokeWidth="1.6" />
          <rect x="6.5" y="6.5" width="19" height="3.5" fill="#14150f" />
          <path d="M9 15h14l-1 8H10Z" fill="#6b3d24" stroke={GLYPH_STROKE} strokeWidth="1.4" />
          <path d="M13 3.5c-1-1 1-1.5 0-2.5M18 3.5c-1-1 1-1.5 0-2.5" stroke={GLYPH_STROKE} strokeWidth="1.2" fill="none" transform="translate(0 1.5)" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <rect x="5" y="5" width="22" height="22" fill="#e4e1d6" stroke={GLYPH_STROKE} strokeWidth="1.6" />
        </svg>
      );
  }
}

/* ────────────────────────────  Погода  ───────────────────────────────────── */

export function WeatherGlyph({ weather, size = 40 }: { weather: Weather; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 48 48',
    'aria-hidden': true as const,
    focusable: 'false' as const,
    className: 'glyph',
  };
  if (weather === 'sunny') {
    return (
      <svg {...common}>
        <circle cx="24" cy="24" r="9" fill="#f0b93a" stroke={GLYPH_STROKE} strokeWidth="2.4" />
        {Array.from({ length: 8 }).map((_, i) => {
          const a = (i * Math.PI) / 4;
          return (
            <line
              key={i}
              x1={24 + Math.cos(a) * 13.5}
              y1={24 + Math.sin(a) * 13.5}
              x2={24 + Math.cos(a) * 19}
              y2={24 + Math.sin(a) * 19}
              stroke={GLYPH_STROKE}
              strokeWidth="2.6"
              strokeLinecap="square"
            />
          );
        })}
      </svg>
    );
  }
  if (weather === 'hot') {
    return (
      <svg {...common}>
        <circle cx="24" cy="20" r="11" fill="#f8f6ee" stroke={GLYPH_STROKE} strokeWidth="2.4" />
        <path d="M10 38c3-4 6-4 9 0s6 4 9 0 6-4 9 0M10 44c3-4 6-4 9 0s6 4 9 0 6-4 9 0" fill="none" stroke={GLYPH_STROKE} strokeWidth="2.4" />
      </svg>
    );
  }
  if (weather === 'rain') {
    return (
      <svg {...common}>
        <path d="M12 26a7 7 0 0 1 2-13.5 10 10 0 0 1 19 2A6.5 6.5 0 0 1 36 27H12Z" fill="#f8f6ee" stroke={GLYPH_STROKE} strokeWidth="2.4" />
        <path d="m15 33-3 8M24 33l-3 8M33 33l-3 8" stroke="#f8f6ee" strokeWidth="3" strokeLinecap="square" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M12 28a7 7 0 0 1 2-13.5 10 10 0 0 1 19 2A6.5 6.5 0 0 1 36 29H12Z" fill="#f8f6ee" stroke={GLYPH_STROKE} strokeWidth="2.4" />
      <path d="M25 33a6 6 0 0 1 2-11.5 8.5 8.5 0 0 1 16 1.5A5.5 5.5 0 0 1 41 34H25Z" fill="#d7dde0" stroke={GLYPH_STROKE} strokeWidth="2.4" />
    </svg>
  );
}

/* ────────────────────────────  Магазин (плоская графика)  ────────────────── */

export function ShopArt({
  format,
  uid,
  products,
  label,
}: {
  format: StoreFormat;
  uid: string;
  products: string[];
  label?: string;
}) {
  const stripes = format === 'stall' ? ['#f0b93a', '#f8f6ee'] : ['#d8352a', '#f8f6ee'];
  const w = format === 'stall' ? 156 : 196;
  const h = 186;
  const awningY = 30;
  const stripeW = 16;
  const stripesCount = Math.ceil(w / stripeW);
  const scallops = Array.from({ length: stripesCount }, (_, i) => (
    <circle key={i} cx={i * stripeW + stripeW / 2 + (w % stripeW) / 2} cy={awningY + 22} r={stripeW / 2 + 0.4} fill={stripes[i % 2]} />
  ));
  const clipId = `awn-${uid}`;
  return (
    <svg
      className="shop-art"
      viewBox={`0 0 ${w} ${h}`}
      width={w}
      height={h}
      role="presentation"
      aria-hidden="true"
      focusable="false"
      style={{ overflow: 'visible' }}
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="0" y={awningY} width={w} height="22" />
          {Array.from({ length: stripesCount }, (_, i) => (
            <circle key={i} cx={i * stripeW + stripeW / 2 + (w % stripeW) / 2} cy={awningY + 22} r={stripeW / 2} />
          ))}
        </clipPath>
      </defs>

      {label && (
        <g>
          <rect x={w / 2 - 62} y="2" width="124" height="20" fill="#14150f" />
          <rect x={w / 2 - 62} y="2" width="7" height="20" fill="#d8352a" />
          <text x={w / 2 + 3} y="16.5" textAnchor="middle" fontFamily="'Oswald', sans-serif" fontWeight="700" fontSize="12.5" letterSpacing="0.04em" fill="#f8f6ee">
            {label}
          </text>
        </g>
      )}

      {/* Навес в полоску */}
      <g clipPath={`url(#${clipId})`}>
        {Array.from({ length: stripesCount }, (_, i) => (
          <rect key={i} x={i * stripeW + (w % stripeW) / 2} y={awningY} width={stripeW + 0.6} height="44" fill={stripes[i % 2]} />
        ))}
      </g>
      <rect x="0" y={awningY} width={w} height="22" fill="none" stroke="#14150f" strokeWidth="2.6" />
      {scallops}

      {/* Корпус */}
      {format === 'stall' ? (
        <>
          <rect x="10" y="52" width={w - 20} height="108" fill="#e9e2d0" stroke="#14150f" strokeWidth="2.8" />
          <rect x="22" y="62" width={w - 44} height="56" fill="#9fd0f2" stroke="#14150f" strokeWidth="2.6" />
          <g>
            {products.slice(0, 3).map((id, i) => (
              <svg key={id} x={34 + i * 32} y={72} width={30} height={30} viewBox="0 0 32 32">
                <ProductGlyph productId={id} size={30} />
              </svg>
            ))}
          </g>
          {/* Прилавок */}
          <rect x="4" y="118" width={w - 8} height="12" fill="#14150f" />
          <rect x="10" y="130" width={w - 20} height="30" fill="#f8f6ee" stroke="#14150f" strokeWidth="2.8" />
          <path d="M24 140h30M24 147h20M96 140h34" stroke="#14150f" strokeWidth="2.4" />
          <rect x="34" y="160" width="12" height="20" fill="#14150f" />
          <rect x={w - 46} y="160" width="12" height="20" fill="#14150f" />
        </>
      ) : (
        <>
          <rect x="8" y="52" width={w - 16} height="124" fill="#f8f6ee" stroke="#14150f" strokeWidth="2.8" />
          {/* Витрина */}
          <rect x="20" y="98" width="100" height="62" fill="#9fd0f2" stroke="#14150f" strokeWidth="2.6" />
          <path d="M20 130h100" stroke="#14150f" strokeWidth="2.2" />
          <g>
            {products.slice(0, 6).map((id, i) => (
              <svg key={id} x={27 + i * 15.5} y={104} width={22} height={22} viewBox="0 0 32 32">
                <ProductGlyph productId={id} size={22} />
              </svg>
            ))}
          </g>
          <g>
            {products.slice(0, 5).map((id, i) => (
              <svg key={id} x={30 + i * 17} y={134} width={20} height={20} viewBox="0 0 32 32">
                <ProductGlyph productId={id} size={20} />
              </svg>
            ))}
          </g>
          {/* Дверь */}
          <rect x="130" y="98" width="44" height="78" fill="#d8352a" stroke="#14150f" strokeWidth="2.6" />
          <rect x="138" y="106" width="28" height="34" fill="#9fd0f2" stroke="#14150f" strokeWidth="2.2" />
          <rect x="166" y="142" width="5" height="14" fill="#f0b93a" stroke="#14150f" strokeWidth="1.6" />
          {/* Цоколь */}
          <rect x="4" y="174" width={w - 8} height="10" fill="#14150f" />
        </>
      )}
    </svg>
  );
}

export function LogoMark({ size = 46 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <rect x="2" y="2" width="44" height="44" fill="#d8352a" stroke="#14150f" strokeWidth="3" />
      <path d="M9 20 12 10h24l3 10Z" fill="#f8f6ee" stroke="#14150f" strokeWidth="2.6" strokeLinejoin="round" />
      <path d="M9 20h30v3a5 5 0 0 1-10 0 5 5 0 0 1-10 0 5 5 0 0 1-10 0Z" fill="#f0b93a" stroke="#14150f" strokeWidth="2.6" strokeLinejoin="round" />
      <rect x="12" y="24" width="24" height="15" fill="#f8f6ee" stroke="#14150f" strokeWidth="2.6" />
      <rect x="16" y="28" width="8" height="7" fill="#1e4fa3" stroke="#14150f" strokeWidth="2" />
      <rect x="28" y="28" width="4" height="11" fill="#14150f" />
    </svg>
  );
}
