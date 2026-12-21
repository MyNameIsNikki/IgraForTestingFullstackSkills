import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { STAGES, STAGE_ORDER, WEATHER_LABELS, weekdayOf } from './game/catalog';
import { money, signedMoney } from './game/format';
import {
  createInitialState,
  expandToShop,
  getGoal,
  inventoryValue,
  markGoalCelebrated,
  openNextStore,
  resetAdaptation,
  simulateDays,
  totalRevenue,
  totalWithdrawn,
  type ExpansionOption,
} from './game/engine';
import type { DaySummary, GameState } from './game/types';
import { exportSave, parseImportedSave } from './export';
import { DEMO_STATE } from './demo';
import { AdaptationTab } from './components/AdaptationTab';
import { AutomationTab } from './components/AutomationTab';
import { Icon, LogoMark, WeatherGlyph, type IconName } from './components/art';
import { ManageTab } from './components/ManageTab';
import { BatchReportModal, ConfirmDialog, DayReportModal, HelpModal, PurchaseModal, VictoryModal, WithdrawModal } from './components/Modals';
import { OperationsTab } from './components/OperationsTab';
import { ProductsTab } from './components/ProductsTab';
import type { ToastFn, ToastTone } from './components/shared';
import { Stat } from './components/ui';
import { clearSavedState, loadState, saveState } from './storage';

type Tab = 'manage' | 'products' | 'operations' | 'automation' | 'adaptation';

const TABS: Array<{ id: Tab; label: string; icon: IconName }> = [
  { id: 'manage', label: 'Управление', icon: 'store' },
  { id: 'products', label: 'Товары и остатки', icon: 'box' },
  { id: 'operations', label: 'Операции и сверка', icon: 'ledger' },
  { id: 'automation', label: 'Автоматизация', icon: 'auto' },
  { id: 'adaptation', label: 'Адаптация', icon: 'model' },
];

type ConfirmState =
  | { kind: 'expand'; option: ExpansionOption }
  | { kind: 'reset-progress' }
  | { kind: 'reset-adaptation' }
  | { kind: 'load-demo' };

const ONBOARDED_KEY = 'larek-to-chain-onboarded-v1';

function readOnboarded(): boolean {
  try {
    return window.localStorage.getItem(ONBOARDED_KEY) === '1';
  } catch {
    return true;
  }
}

export default function App() {
  const [state, setState] = useState<GameState>(() => loadState() ?? createInitialState());
  const [tab, setTab] = useState<Tab>('manage');
  const [fastDays, setFastDays] = useState(7);
  const [purchaseTarget, setPurchaseTarget] = useState<{ storeId: string; productId: string } | null>(null);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [reportDay, setReportDay] = useState<number | null>(null);
  const [batchReport, setBatchReport] = useState<DaySummary[] | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [victoryOpen, setVictoryOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [onboarded, setOnboarded] = useState(readOnboarded);
  const [toast, setToast] = useState<{ id: number; text: string; tone: ToastTone } | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const toastTimer = useRef<number | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // Сохранение прогресса после каждого изменения состояния.
  useEffect(() => {
    const ok = saveState(state);
    setSaveFailed(!ok);
  }, [state]);

  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    },
    [],
  );

  const showToast = useCallback<ToastFn>((text, tone = 'info') => {
    setToast({ id: Date.now(), text, tone });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), tone === 'error' ? 6500 : 4500);
  }, []);

  const lastSummary = state.days[state.days.length - 1];
  const lifetimeRevenue = useMemo(() => totalRevenue(state), [state]);
  const withdrawn = useMemo(() => totalWithdrawn(state), [state]);
  const stockValue = useMemo(() => inventoryValue(state), [state]);

  /** Применяет новое состояние; если цель только что достигнута – открывает экран победы. */
  const commit = (next: GameState) => {
    if (getGoal(next).reached && !next.goalCelebrated) {
      setVictoryOpen(true);
      setState(markGoalCelebrated(next));
    } else {
      setState(next);
    }
  };

  const openDay = () => {
    const next = simulateDays(state, 1);
    const summary = next.days[next.days.length - 1];
    if (summary) setReportDay(summary.day);
    commit(next);
  };

  const fastForward = () => {
    const lastOldDay = state.days.length > 0 ? state.days[state.days.length - 1].day : 0;
    const next = simulateDays(state, fastDays);
    setBatchReport(next.days.filter((d) => d.day > lastOldDay));
    commit(next);
  };

  const hideOnboarding = () => {
    setOnboarded(true);
    try {
      window.localStorage.setItem(ONBOARDED_KEY, '1');
    } catch {
      // Хранилище недоступно – подсказка просто скроется до перезагрузки.
    }
  };

  /** Загружает готовую демо-сеть и сразу показывает экран победы. */
  const applyDemo = () => {
    if (!DEMO_STATE) {
      showToast('Демо-сохранение не найдено в сборке. Загрузите docs/victory-save.json вручную кнопкой «Загрузить файл».', 'error');
      return;
    }
    const demo = structuredClone(DEMO_STATE);
    hideOnboarding();
    setReportDay(null);
    setBatchReport(null);
    setPurchaseTarget(null);
    setWithdrawOpen(false);
    setTab('manage');
    const next = demo.goalCelebrated ? demo : markGoalCelebrated(demo);
    setState(next);
    setVictoryOpen(true);
    showToast(`Демо-сеть загружена: день ${demo.day}, магазинов ${demo.stores.length}, в кассе ${money(demo.cash)}.`, 'ok');
  };

  const handleExportSave = () => {
    exportSave(state);
    showToast('Сохранение скачано в JSON. Его можно загрузить обратно кнопкой «Загрузить файл» или перенести в другой браузер.', 'ok');
  };

  const handleImportFile = async (file: File) => {
    let text = '';
    try {
      text = await file.text();
    } catch {
      showToast('Не удалось прочитать файл.', 'error');
      return;
    }
    const next = parseImportedSave(text);
    if (!next) {
      showToast('Это не сохранение «От ларька до торговой сети» или файл повреждён: нужен JSON, скачанный кнопкой «Сохранить файл».', 'error');
      return;
    }
    setVictoryOpen(false);
    setReportDay(null);
    setBatchReport(null);
    setConfirm(null);
    setPurchaseTarget(null);
    setWithdrawOpen(false);
    setState(next);
    setTab('manage');
    showToast(`Сохранение загружено: день ${next.day}, в кассе ${money(next.cash)}.`, 'ok');
  };

  const requestExpansion = (option: ExpansionOption) => setConfirm({ kind: 'expand', option });

  const doResetProgress = () => {
    const seed = ((Date.now() & 0x7fffffff) ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
    clearSavedState();
    setState(createInitialState(seed));
    setTab('manage');
    setReportDay(null);
    setBatchReport(null);
    setVictoryOpen(false);
    showToast('Прогресс сброшен: новый день 1, стартовые деньги, запас, цены и коэффициенты.', 'ok');
  };

  const doResetAdaptation = () => {
    const next = resetAdaptation(state);
    setState(next);
    showToast('Адаптация сброшена: коэффициенты вернулись к стартовым (1,4 / 0,5 / 1,0). Проведённые операции не изменились.', 'ok');
  };

  const confirmExpansion = (option: ExpansionOption) => {
    const res = option.id === 'toShop' ? expandToShop(state) : openNextStore(state);
    const msg =
      option.id === 'toShop'
        ? 'Ларёк превращён в Магазин №1. Открыты «Молоко», «Чипсы» и промо-бюджет.'
        : option.id === 'store2'
          ? 'Открыт Магазин №2: вы на этапе «Сеть». Доступны «Кофе с собой» и бонус +15% трафика.'
          : 'Открыт Магазин №3: сеть из трёх магазинов построена.';
    if (res.ok) {
      commit(res.state);
      showToast(msg, 'ok');
    } else {
      showToast(res.error, 'error');
    }
  };

  const reportSummary = reportDay !== null ? state.days.find((d) => d.day === reportDay) : undefined;

  const onTabKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    const idx = TABS.findIndex((t) => t.id === tab);
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = TABS.length - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    const nextTab = TABS[nextIdx];
    setTab(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  };

  return (
    <div className="app">
      <a
        href="#main-content"
        className="skip-link"
        onClick={(e) => {
          e.preventDefault();
          const main = document.getElementById('main-content');
          main?.focus();
          main?.scrollIntoView({ block: 'start' });
        }}
      >
        Перейти к содержимому
      </a>
      <div className="sr-only" role="status" aria-live="polite" data-testid="day-live">
        {state.days.length > 0 ? `Наступил день ${state.day}. Последний итог: день ${state.days[state.days.length - 1].day}, прибыль ${signedMoney(state.days[state.days.length - 1].profit)}.` : `День ${state.day}.`}
      </div>
      <header className="app-header">
        <div className="app-header__inner">
          <div className="brand">
            <LogoMark size={50} />
            <div className="brand__text">
              <div className="brand__title">
                От ларька
                <br />
                до сети
              </div>
              <div className="brand__sub">игра-симулятор торговли</div>
            </div>
          </div>

          <ol className="stepper" aria-label="Этапы развития">
            {STAGE_ORDER.map((key, i) => {
              const st = STAGES[key];
              const current = state.stage === key;
              const done = STAGES[state.stage].index > st.index;
              return (
                <li
                  key={key}
                  className={`stepper__item ${current ? 'is-current' : ''} ${done ? 'is-done' : ''}`}
                  aria-current={current ? 'step' : undefined}
                >
                  <span className="stepper__num">{done ? <Icon name="check" size={14} /> : i + 1}</span>
                  <span className="stepper__text">
                    <span className="stepper__name">{st.name}</span>
                    <span className="stepper__sum">{st.summary}</span>
                  </span>
                </li>
              );
            })}
          </ol>

          <div className="app-header__side">
            <div className="day-chip" title={`Погода на день ${state.day}`}>
              <span className="day-chip__icon" aria-hidden="true">
                <WeatherGlyph weather={state.todayWeather} size={26} />
              </span>
              <span className="day-chip__text">
                <b>День {state.day}</b>
                <span>
                  {weekdayOf(state.day)} · {WEATHER_LABELS[state.todayWeather].label}
                </span>
              </span>
            </div>
            <div className="app-header__actions">
              <button
                type="button"
                className="btn btn--header-ghost btn--small"
                onClick={() => setHelpOpen(true)}
                data-testid="open-help"
                title="Короткая справка: цель, день, закупка, прогноз, отчёты и клавиатура"
              >
                <Icon name="info" size={14} />
                Как играть
              </button>
              <button type="button" className="btn btn--header-ghost btn--small" onClick={handleExportSave} data-testid="export-save" title="Скачать сохранение в JSON">
                Сохранить файл
              </button>
              <button
                type="button"
                className="btn btn--header-ghost btn--small"
                onClick={() => importInputRef.current?.click()}
                data-testid="import-file"
                title="Загрузить сохранение из JSON"
              >
                Загрузить файл
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept=".json,application/json"
                className="visually-hidden"
                tabIndex={-1}
                aria-hidden="true"
                data-testid="import-input"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void handleImportFile(file);
                }}
              />
              <button type="button" className="btn btn--header-ghost btn--small" onClick={() => setConfirm({ kind: 'reset-progress' })}>
                <Icon name="reset" size={14} />
                Сбросить прогресс
              </button>
            </div>
          </div>
        </div>
      </header>

      <div className="app-shell">
        <section className="kpi-strip" aria-label="Ключевые показатели">
          <Stat
            label="Деньги магазина"
            value={money(state.cash)}
            hint="касса · деньги владельца отдельно"
            tone="brand"
          />
          <Stat
            label="Выручка за всё время"
            value={money(lifetimeRevenue)}
            hint={lastSummary ? `день ${lastSummary.day}: ${money(lastSummary.revenue)} · прибыль ${signedMoney(lastSummary.profit)}` : 'откройте первый день'}
            tone="ok"
          />
          <Stat label="Забрано владельцем" value={money(withdrawn)} hint="личные деньги, не входят в кассу" />
          <Stat label="Товарный запас" value={money(stockValue)} hint={`по себестоимости · точек: ${state.stores.length}`} />
          <Stat label="Капитал бизнеса" value={money(state.cash + stockValue)} hint="деньги + товарный запас" tone="accent" />
        </section>

        <nav className="tabs" role="tablist" aria-label="Разделы игры" onKeyDown={onTabKeyDown}>
          {TABS.map((t) => (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current[t.id] = el;
              }}
              id={`tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              aria-controls="main-content"
              tabIndex={tab === t.id ? 0 : -1}
              className={`tab ${tab === t.id ? 'is-active' : ''}`}
              onClick={() => setTab(t.id)}
              data-testid={`tab-${t.id}`}
            >
              <Icon name={t.icon} size={17} />
              {t.label}
              {t.id === 'automation' && state.automationLog.length > 0 && <span className="tab__count">{state.automationLog.length}</span>}
            </button>
          ))}
        </nav>

        {!onboarded && tab === 'manage' && (
          <section className="onboarding" data-testid="onboarding" aria-label="С чего начать">
            <div className="onboarding__head">
              <div className="kicker">Первые шаги</div>
              <h2 className="onboarding__title">Три шага – и ларёк открыт</h2>
            </div>
            <ol className="onboarding__steps">
              <li>
                <span className="onboarding__num">1</span>
                <span>
                  <b>Проверьте запас и цены.</b> Нажмите «Заказать» у товара, которого мало: запас – это деньги, вложенные в товар, а цена задаёт будущую выручку.
                </span>
              </li>
              <li>
                <span className="onboarding__num">2</span>
                <span>
                  <b>Нажмите «Открыть день 1».</b> Покупатели придут сами: пройдут автозаказ, продажи и аренда, а в отчёте будет видно, что и почему получилось.
                </span>
              </li>
              <li>
                <span className="onboarding__num">3</span>
                <span>
                  <b>Сверяйте деньги и копите на развитие.</b> Вкладка «Операции и сверка» докажет, что расхождение 0 ₽, а «Адаптация» покажет, как модель спроса учится на продажах.
                </span>
              </li>
            </ol>
            <div className="onboarding__foot">
              <span className="hint-line">После каждого дня подсказка «Что дальше» подскажет следующий шаг. Хотите сразу посмотреть на готовую сеть – нажмите «Открыть демо-сеть».</span>
              <div className="onboarding__actions">
                <button type="button" className="btn btn--accent btn--small" onClick={() => setConfirm({ kind: 'load-demo' })} data-testid="open-demo">
                  Открыть демо-сеть
                </button>
                <button type="button" className="btn btn--primary btn--small" onClick={hideOnboarding} data-testid="onboarding-hide">
                  Понятно, начать играть
                </button>
              </div>
            </div>
          </section>
        )}

        {saveFailed && (
          <div className="notice notice--warn" role="alert">
            Не удалось сохранить прогресс в localStorage (хранилище браузера недоступно или переполнено). Игра продолжит работать, но после перезагрузки прогресс
            может потеряться.
          </div>
        )}

        <main className="app-main" id="main-content" role="tabpanel" aria-labelledby={`tab-${tab}`} tabIndex={-1}>
          {tab === 'manage' && (
            <ManageTab
              state={state}
              setGame={setState}
              toast={showToast}
              fastDays={fastDays}
              onFastDaysChange={setFastDays}
              onOpenDay={openDay}
              onFastForward={fastForward}
              onShowLastDay={() => lastSummary && setReportDay(lastSummary.day)}
              onOpenPurchase={(storeId, productId) => setPurchaseTarget({ storeId, productId })}
              onOpenWithdraw={() => setWithdrawOpen(true)}
              onRequestExpansion={requestExpansion}
            />
          )}
          {tab === 'products' && (
            <ProductsTab state={state} setGame={setState} toast={showToast} onOpenPurchase={(storeId, productId) => setPurchaseTarget({ storeId, productId })} />
          )}
          {tab === 'operations' && <OperationsTab state={state} />}
          {tab === 'automation' && <AutomationTab state={state} setGame={setState} toast={showToast} />}
          {tab === 'adaptation' && <AdaptationTab state={state} setGame={setState} onRequestReset={() => setConfirm({ kind: 'reset-adaptation' })} />}
        </main>

        <footer className="app-footer">
          <span>
            Прогресс сохраняется в localStorage браузера (ключ <code>larek-to-chain-v1</code>) после каждого действия; сохранение можно скачать и загрузить файлом в шапке.
          </span>
          <span>Тестовое задание · 2026</span>
        </footer>
      </div>

      {!victoryOpen && (
        <>
          {helpOpen && <HelpModal onClose={() => setHelpOpen(false)} />}
          {purchaseTarget && (
        <PurchaseModal
          key={`${purchaseTarget.storeId}-${purchaseTarget.productId}`}
          state={state}
          storeId={purchaseTarget.storeId}
          productId={purchaseTarget.productId}
          onClose={() => setPurchaseTarget(null)}
          onDone={setState}
          toast={showToast}
        />
      )}
      {withdrawOpen && <WithdrawModal state={state} onClose={() => setWithdrawOpen(false)} onDone={setState} toast={showToast} />}
      {reportSummary && (
        <DayReportModal summary={reportSummary} state={state} onClose={() => setReportDay(null)} onShowOperations={() => setTab('operations')} />
      )}
      {batchReport && batchReport.length > 0 && (
        <BatchReportModal days={batchReport} state={state} onClose={() => setBatchReport(null)} onShowOperations={() => setTab('operations')} />
      )}

      {confirm && confirm.kind === 'expand' && (
        <ConfirmDialog
          title={confirm.option.title}
          icon={<Icon name="store" size={24} />}
          confirmLabel={confirm.option.actionLabel}
          onClose={() => setConfirm(null)}
          onConfirm={() => confirmExpansion(confirm.option)}
        >
          <p>
            Стоимость расширения <b>{money(confirm.option.cost)}</b> спишется из кассы магазина сразу и попадёт в операции как «Развитие».
          </p>
          <ul className="benefits">
            {confirm.option.benefits.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
          <p>{confirm.option.resultNote}</p>
          <p className="hint-line">Проведённые операции и коэффициенты адаптации при этом не меняются.</p>
        </ConfirmDialog>
      )}
      {confirm && confirm.kind === 'reset-adaptation' && (
        <ConfirmDialog
          title="Сбросить адаптацию?"
          icon={<Icon name="reset" size={24} />}
          confirmLabel="Сбросить коэффициенты"
          tone="danger"
          onClose={() => setConfirm(null)}
          onConfirm={doResetAdaptation}
        >
          <p>
            Коэффициенты всех товаров вернутся к стартовым значениям: ценовая чувствительность <b>1,4</b>, эффект промо <b>0,5</b>, популярность <b>1,0</b>.
          </p>
          <p>История наблюдений и изменений коэффициентов будет очищена, после чего адаптация начнёт накапливаться заново.</p>
          <p>
            <b>Проведённые операции, остатки, цены, деньги и прогресс развития не изменятся.</b>
          </p>
        </ConfirmDialog>
      )}
      {confirm && confirm.kind === 'reset-progress' && (
        <ConfirmDialog
          title="Сбросить весь прогресс?"
          icon={<Icon name="warn" size={24} />}
          confirmLabel="Начать новую игру"
          tone="danger"
          onClose={() => setConfirm(null)}
          onConfirm={doResetProgress}
        >
          <p>
            Будут удалены все операции, магазины, деньги, настройки автозаказа и промо, а также накопленная адаптация. Игра начнётся заново с ларька, {money(5000)} в
            кассе и стартового запаса.
          </p>
          <p>Это действие нельзя отменить.</p>
        </ConfirmDialog>
      )}
      {confirm && confirm.kind === 'load-demo' && (
        <ConfirmDialog
          title="Открыть демо-сеть?"
          icon={<Icon name="store" size={24} />}
          confirmLabel="Загрузить демо-сеть"
          onClose={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null);
            applyDemo();
          }}
        >
          <p>
            Загрузится готовое сохранение: день 29, три магазина, 351 операция и выполненные условия цели. Сразу откроется экран победы с достижениями, а игру можно будет
            продолжить со следующего дня.
          </p>
          <p>
            <b>Текущий прогресс будет заменён.</b> Если он нужен, сначала скачайте его кнопкой «Сохранить файл» в шапке – потом вернёте кнопкой «Загрузить файл».
          </p>
        </ConfirmDialog>
      )}
        </>
      )}

      {victoryOpen && (
        <VictoryModal
          state={state}
          onClose={() => setVictoryOpen(false)}
          onShowOperations={() => {
            setTab('operations');
            setVictoryOpen(false);
          }}
        />
      )}

      {toast && (
        <div className={`toast toast--${toast.tone}`} role={toast.tone === 'error' ? 'alert' : 'status'} data-testid="toast" key={toast.id}>
          <span className="toast__icon" aria-hidden="true">
            <Icon name={toast.tone === 'error' ? 'warn' : toast.tone === 'ok' ? 'check' : 'info'} size={18} />
          </span>
          <span className="toast__text">{toast.text}</span>
          <button type="button" className="toast__close" onClick={() => setToast(null)} aria-label="Закрыть уведомление">
            <Icon name="close" size={12} />
          </button>
        </div>
      )}
    </div>
  );
}
