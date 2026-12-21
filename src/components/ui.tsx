import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Icon } from './art';

export type BadgeTone = 'ok' | 'warn' | 'danger' | 'info' | 'neutral' | 'accent' | 'auto' | 'coffee' | 'ink';

export function Badge({ tone = 'neutral', children, title }: { tone?: BadgeTone; children: ReactNode; title?: string }) {
  return (
    <span className={`badge badge--${tone}`} title={title}>
      {children}
    </span>
  );
}

export function Stat({
  label,
  value,
  hint,
  icon,
  tone,
  testId,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: 'accent' | 'ok' | 'danger' | 'brand';
  testId?: string;
}) {
  return (
    <div className={`stat ${tone ? `stat--${tone}` : ''}`} data-testid={testId}>
      <div className="stat__label">
        {icon && <span className="stat__icon">{icon}</span>}
        {label}
      </div>
      <div className="stat__value">{value}</div>
      {hint && <div className="stat__hint">{hint}</div>}
    </div>
  );
}

export function ProgressBar({ value, tone = 'brand' }: { value: number; tone?: 'brand' | 'accent' | 'ok' | 'danger' }) {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div className={`progress progress--${tone}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
      <div className="progress__fill" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Modal({
  title,
  subtitle,
  icon,
  tone = 'ink',
  onClose,
  children,
  footer,
  wide = false,
}: {
  title: string;
  subtitle?: ReactNode;
  icon?: ReactNode;
  tone?: 'ink' | 'red';
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  // onClose может меняться на каждом рендере (inline-стрелка), поэтому держим его в ref,
  // а ловушку фокуса ставим один раз за время жизни окна.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const dialog = dialogRef.current;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusable = () =>
      dialog
        ? Array.from(
            dialog.querySelectorAll<HTMLElement>(
              'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ),
          ).filter((el) => el.offsetParent !== null || el === document.activeElement)
        : [];

    // Фокус внутрь окна: на первый элемент или на само окно.
    const initial = focusable()[0] ?? dialog;
    initial?.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab' || !dialog) return;
      // Ловушка фокуса: Tab и Shift+Tab ходят только по элементам открытого окна.
      const items = focusable();
      if (items.length === 0) {
        e.preventDefault();
        dialog.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (active === first || active === dialog || !dialog.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !dialog.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
      // Возврат фокуса туда, откуда окно открыли.
      if (previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, []);

  return (
    <div
      className="modal-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={dialogRef} tabIndex={-1} className={`modal modal--${tone} ${wide ? 'modal--wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="modal__head">
          <div className="modal__heading">
            {icon && <span className="modal__icon">{icon}</span>}
            <div>
              <h2 id={titleId} className="modal__title">
                {title}
              </h2>
              {subtitle && <div className="modal__subtitle">{subtitle}</div>}
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Закрыть окно">
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="modal__body">{children}</div>
        {footer && <div className="modal__foot">{footer}</div>}
      </div>
    </div>
  );
}

/**
 * Целочисленный ввод цены: применяет значение по Enter/blur,
 * при ошибке возвращает прежнее значение (ошибку показывает родитель через тост).
 */
export function PriceInput({
  value,
  onCommit,
  label,
}: {
  value: number;
  onCommit: (next: number) => boolean;
  label: string;
}) {
  const [text, setText] = useState(String(value));

  useEffect(() => {
    setText(String(value));
  }, [value]);

  const commit = () => {
    const parsed = Number(text.replace(',', '.'));
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 1) {
      setText(String(value));
      return;
    }
    if (parsed === value) return;
    const success = onCommit(parsed);
    if (!success) setText(String(value));
  };

  return (
    <span className="price-input">
      <input
        type="number"
        inputMode="numeric"
        min={1}
        step={1}
        value={text}
        aria-label={label}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setText(String(value));
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      <span className="price-input__unit">₽</span>
    </span>
  );
}

export function Pagination({
  page,
  totalPages,
  onChange,
  note,
}: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
  note?: ReactNode;
}) {
  if (totalPages <= 1 && !note) return null;
  return (
    <div className="pagination">
      <div className="pagination__note">{note}</div>
      {totalPages > 1 && (
        <div className="pagination__controls">
          <button type="button" className="btn btn--small btn--ghost" disabled={page <= 1} onClick={() => onChange(page - 1)}>
            ← Назад
          </button>
          <span className="pagination__pages">
            Стр. {page} из {totalPages}
          </span>
          <button type="button" className="btn btn--small btn--ghost" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>
            Вперёд →
          </button>
        </div>
      )}
    </div>
  );
}

export function EmptyState({ icon, title, text }: { icon?: ReactNode; title: string; text?: ReactNode }) {
  return (
    <div className="empty">
      {icon && <div className="empty__icon">{icon}</div>}
      <div className="empty__title">{title}</div>
      {text && <div className="empty__text">{text}</div>}
    </div>
  );
}

export function SectionTitle({
  icon,
  title,
  subtitle,
  right,
}: {
  icon?: ReactNode;
  title: string;
  subtitle?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div className="section-title">
      <div className="section-title__main">
        <h2 className="section-title__h">
          {icon && <span className="section-title__icon">{icon}</span>}
          {title}
        </h2>
        {subtitle && <p className="section-title__sub">{subtitle}</p>}
      </div>
      {right && <div className="section-title__right">{right}</div>}
    </div>
  );
}
