export function money(n: number): string {
  const rounded = Math.round(n);
  const sign = rounded < 0 ? '−' : '';
  return `${sign}${Math.abs(rounded).toLocaleString('ru-RU')} ₽`;
}

export function signedMoney(n: number): string {
  const rounded = Math.round(n);
  if (rounded === 0) return '0 ₽';
  return `${rounded > 0 ? '+' : '−'}${Math.abs(rounded).toLocaleString('ru-RU')} ₽`;
}

export function num(n: number, digits = 1): string {
  return n.toLocaleString('ru-RU', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

export function signedNum(n: number, digits = 1): string {
  const rounded = Number(n.toFixed(digits));
  if (rounded === 0) return num(0, digits);
  return `${rounded > 0 ? '+' : '−'}${num(Math.abs(rounded), digits)}`;
}

export function percent(n: number, digits = 0): string {
  return `${n.toLocaleString('ru-RU', { maximumFractionDigits: digits, minimumFractionDigits: digits })}%`;
}
