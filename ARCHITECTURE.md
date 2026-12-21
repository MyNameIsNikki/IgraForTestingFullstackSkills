# Архитектура «От ларька до торговой сети»

Документ описывает устройство прототипа: слои, состояние, конвейер игрового дня, потоки данных и правила, которые нельзя нарушать при доработках. Пошаговая инструкция для игрока и проверяющего – в [README.md](README.md), матрица трассировки требований – в [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md).

## Принципы

1. **Один объект состояния.** Всё, что влияет на игру, лежит в `GameState` (`src/game/types.ts`). Отдельного стейт-менеджера, базы данных и бэкенда нет.
2. **Движок – чистые функции.** `src/game/engine.ts` принимает `GameState` и возвращает новое состояние (`structuredClone` + изменения) либо `ActionResult`. Селекторы и калькуляторы ничего не мутируют.
3. **Операции – только добавление.** Денежные факты хранятся в `state.operations[]` со снимками «до → после». Из них выводятся итоги, сверка, отчёты и графики.
4. **Аудит отдельно от денег.** Журнал изменений цен (`state.priceHistory[]`), журнал автозаказа (`state.automationLog[]`) и журналы адаптации не являются операциями и не влияют на тождество сверки.
5. **Офлайн и детерминизм.** Нет внешних API и ключей; генератор `mulberry32` хранит зерно в состоянии, поэтому одинаковые действия и сид дают одинаковый результат.
6. **Обратная совместимость сохранений.** Новые поля необязательны для старых сохранений и дописываются в `sanitizeLoadedState` (`src/storage.ts`).

## Слои

```
┌─────────────────────────────────────────────────────────────────────┐
│ UI: React 19 + TypeScript strict                                    │
│ App.tsx (состояние, вкладки, шапка, онбординг, тосты, файлы)       │
│   ├── ManageTab      ─ сцена, товары, промо, цель, развитие         │
│   ├── ProductsTab    ─ остатки, маржа, аналитика, калькулятор цены  │
│   ├── OperationsTab  ─ сверка, безубыточность, недели, журналы, CSV │
│   ├── AutomationTab  ─ правило, прогноз закупок, журнал автозаказа  │
│   ├── AdaptationTab  ─ коэффициенты, графики «прогноз/факт»         │
│   └── Modals         ─ закупка, вывод, отчёты дня, победа, ОПиУ/ДДС,│
│                        справка «Как играть»                         │
│ components/ui.tsx, charts.tsx, art.tsx, shared.ts – примитивы       │
└───────────────────────────────┬─────────────────────────────────────┘
                                │ вызовы действий и селекторов
┌───────────────────────────────▼─────────────────────────────────────┐
│ Движок: src/game/engine.ts (чистые функции)                         │
│ действия: updatePrice, manualPurchase, withdraw, setAutomationRule, │
│   setMarketingBudget, expandToShop, openNextStore, resetAdaptation, │
│   simulateDay(s), purchaseByForecast, markGoalCelebrated            │
│ селекторы: reconcile, computeTotals, getGoal, getAchievements,      │
│   getHint, explainDay, getSalesAnalytics, whatIfPrice, getBreakEven,│
│   getWeekComparison, getForecastPurchasePlan, filterPriceHistory,   │
│   buildFinancialReport, getAutomationPreview                        │
│ каталог/форматы/ГПСЧ: catalog.ts, format.ts, rng.ts                 │
└───────────────────────────────┬─────────────────────────────────────┘
                                │ один объект GameState
┌───────────────────────────────▼─────────────────────────────────────┐
│ Хранение и обмен                                                    │
│ storage.ts – localStorage (larek-to-chain-v1), sanitizeLoadedState  │
│ export.ts  – JSON-сохранение, CSV операций/дней/журнала цен, импорт │
│ demo.ts    – демо-сеть из docs/victory-save.json через тот же импорт│
│ public/sw.js + manifest.webmanifest – PWA-оболочка и офлайн-кэш     │
└─────────────────────────────────────────────────────────────────────┘
```

## Карта модулей

| Модуль | Ответственность |
| --- | --- |
| `src/game/types.ts` | Типы `GameState`, `Operation`, `OperationItem`, `PriceChange`, `AutomationRule`, `DaySummary`, `ActionResult` и др. |
| `src/game/catalog.ts` | Товары, этапы, стоимость и условия расширения, константы адаптации и аренды, погода |
| `src/game/rng.ts` | `mulberry32`, нормальный шум, выбор погоды |
| `src/game/engine.ts` | Вся игровая логика и производные показатели |
| `src/game/format.ts` | Форматирование денег и чисел по-русски |
| `src/App.tsx` | Единственный `useState<GameState>`, автосохранение, вкладки, онбординг, импорт/экспорт, тосты |
| `src/storage.ts` | Ключ `larek-to-chain-v1`, мягкая загрузка и починка состояния |
| `src/export.ts` | Скачивание файлов, CSV с BOM и `;`, экранирование формул, парсинг импорта |
| `src/demo.ts` | Готовая демо-сеть, прошедшая `parseImportedSave` |
| `src/components/*` | Экраны и модальные окна; не содержат бизнес-правил, кроме отображения |
| `scripts/screenshots.mjs` | Сценарий проверки интерфейса в Chrome и генерация скриншотов |
| `tests/*.test.ts` | Юнит-тесты движка и тесты свойств (фазз) |

## Состояние

`GameState` (`version: 1`) содержит:

| Поле | Назначение |
| --- | --- |
| `rngState` | Состояние генератора случайных чисел |
| `day`, `todayWeather` | Текущий (планируемый) день и погода |
| `stage` | `stall` → `shop` → `chain` |
| `cash` | Деньги в кассе (всегда ≥ 0) |
| `stores[]` | Магазины: `id`, `name`, `format`, `openedDay`, `inventory`, `prices` |
| `activeStoreId` | Выбранный магазин в интерфейсе |
| `marketingBudget` | Промо-бюджет в день |
| `automation` | Правило автозаказа: `enabled`, `threshold`, `target`, `useForecast?` |
| `operations[]` | Денежные операции (только добавление) |
| `priceHistory[]` | Аудит-журнал изменений цен (`PriceChange[]`), в сверке не участвует |
| `automationLog[]` | Журнал срабатываний автозаказа (ограничен 2 000 записей) |
| `adaptation` | `weights`, `history` (≤ 400), `demandHistory` (≤ 900), `resetCount`, `lastResetDay` |
| `days[]` | Итоги последних 120 дней, включая `cashEnd` |
| `nextId` | Сквозной счётчик id для операций и записей журнала цен |
| `goalCelebrated?` | Показывался ли экран победы |

Производные данные (цель, достижения, подсказки, аналитика, отчёты, безубыточность, недели, фильтры журнала цен) не хранятся, а считаются функциями движка.

**Совместимость.** `priceHistory` и `goalCelebrated` дописываются при загрузке старых сохранений (`[]` и `false`), `AutomationRule.useForecast` читается как `false`. Поэтому старые файлы и записи localStorage продолжают работать без миграций.

## Конвейер игрового дня

```
simulateDay(state) → simulateDays(state, 1)
  │ structuredClone(state) → draft
  ├─ 1. Промо (этап «Магазин»+): списать min(marketingBudget, cash) → операция marketing
  ├─ 2. Автозаказ (если automation.enabled):
  │      для каждого магазина × доступного товара:
  │        обычный режим: остаток ≤ threshold → цель = target
  │        режим прогноза: цель = max(target, ceil(expectedDemand × 1.5))
  │        купить min(цель − остаток, по деньгам) → операция purchase (source: auto)
  │        запись в automationLog: ok / partial / skipped
  ├─ 3. Продажи по магазинам и товарам:
  │      potentialDemand(цена, погода, день недели, промо, формат, weights)
  │      × логнормальный шум exp(0.1 × N(0,1)) → «желали купить»
  │      продано = min(желали, остаток); нехватка → lost / lostRevenue
  │      каждая продажа → операция sale с unitPrice и unitCost
  ├─ 4. Аренда: списать min(ставка формата, cash) → операция rent
  ├─ 5. Адаптация: по дням без дефицита сдвинуть weights → adaptation.history,
  │      demandHistory
  ├─ 6. Итог дня: DaySummary (revenue, cogs, rent, marketing, profit,
  │      autoEvents, autoSpent, stores[], adaptation[], cashEnd) → draft.days
  └─ 7. draft.day += 1; draft.todayWeather = randomWeather(draft)
```

Каждый шаг пишет изменения только в `draft`, исходный `state` не мутируется. Порядок шагов важен: автозаказ и промо тратят деньги до продаж и аренды, поэтому касса никогда не уходит в минус.

## Потоки действий

```
updatePrice ───► проверки (магазин, товар, этап, целое 1…MAX_PRICE)
                 ├─ oldPrice === price → вернуть клон без записи
                 └─ иначе prices[productId] = price
                          push priceHistory: { id: price-N, day, store, product,
                                               oldPrice, newPrice }

manualPurchase / purchaseByForecast / runAutoOrder
                 └─ проверки остатка и кассы → inventory += qty
                          recordOp(purchase): cashBefore/After, items со снимками

withdraw ───────► проверка суммы → recordOp(withdrawal, storeId: null)

expandToShop / openNextStore
                 └─ проверки условий и кассы → списание → recordOp(expansion)
                          новый магазин с пустым складом и базовыми ценами

resetAdaptation ─► weights = INITIAL_WEIGHTS, очистка истории;
                   operations, stores, prices, cash не меняются
```

`recordOp` – единственное место, где меняется `cash` при денежных действиях: он берёт `cashBefore`, прибавляет знаковую сумму, пишет `cashAfter` и кладёт операцию в `operations[]`.

## Учёт, сверка и отчёты

Ключевое тождество для любого периода:

```
Δ денег = Прибыль − Δ товарного запаса − Выводы владельцу
```

- `computeTotals(ops)` суммирует операции по типам: выручка, себестоимость, аренда, промо, развитие, закупки, выводы; выводит валовую, операционную и чистую прибыль.
- `reconcile(state, period)` берёт операции периода (`filterOpsByPeriod`), восстанавливает начальную кассу и запас обратным счётом по первому снимку, проверяет расхождение по кассе и по балансу.
- `getBreakEven(state)` оценивает постоянные расходы в день, маржу и средний чек по последним до 7 дням.
- `getWeekComparison(state)` сравнивает последние до 7 прожитых дней с предыдущими до 7.
- `buildFinancialReport(state, period)` строит ОПиУ, ДДС и разбивку по магазинам из тех же операций и проверяет схождение (`balanced`).
- `filterPriceHistory(state, filter)` фильтрует аудит цен по периоду (относительно `state.day`), магазину, товару и направлению; возвращает новые записи первыми и ничего не мутирует. `priceHistoryCsv` выгружает тот же отфильтрованный список в CSV.

Поэтому отчёт, графики, цель, достижения и сверка всегда согласованы между собой: у них один источник – операции и итоги дней.

## Хранение, импорт и офлайн

```
действие игрока → ActionResult → setGame(next)
                                   ├─ setState(next)
                                   ├─ saveState(next) → localStorage[larek-to-chain-v1]
                                   └─ тост об успехе/ошибке

загрузка страницы → loadState() → sanitizeLoadedState(raw)
                      ├─ невалидно → createInitialState(seed)
                      └─ валидно   → починка недостающих полей → игра

«Сохранить файл» → exportSave(state) → JSON
«Загрузить файл» → parseImportedSave(text) → sanitizeLoadedState → setGame → saveState
```

- Все CSV (`operationsCsv`, `daysCsv`, `priceHistoryCsv`) используют общий `toCsv`: UTF-8 BOM, разделитель `;`, CRLF, экранирование ячеек, начинающихся с `=`, `+`, `-`, `@` (кроме чисел).
- `public/sw.js` кэширует оболочку и ассеты; навигация – «сеть → кэш», остальные GET того же origin – «кэш → сеть с дозагрузкой». Регистрация только в production (`src/main.tsx`), с учётом `import.meta.env.BASE_URL`.
- Демо-сеть (`docs/victory-save.json`) подключается как текст и проходит тот же `parseImportedSave`, что и ручной импорт.

## UI и доступность

- `App.tsx` хранит `GameState` в одном `useState`; `runResult` из `components/shared.ts` применяет `ActionResult`, показывает тост и запускает автосохранение.
- Вкладки – `role="tablist"` с управлением стрелками ←/→/Home/End; `Modal` в `components/ui.tsx` удерживает фокус, закрывается по Esc и возвращает фокус на кнопку-источник.
- `aria-live`/`role="status"` сообщают о смене дня и тостах; `prefers-reduced-motion` отключает анимации.
- Графики – собственные SVG (`components/charts.tsx`) с `role="img"` и `<title>`; внешних библиотек графиков и состояния нет.

## Проверки и правила изменений

| Уровень | Инструмент | Что гарантирует |
| --- | --- | --- |
| Типы | `npx tsc --noEmit` (входит в `npm run build`) | Строгая типизация всех модулей |
| Юнит-тесты движка | `tests/engine.test.ts` | Формулы спроса, этапы, адаптация, цель, достижения |
| Свойства и инварианты | `tests/invariants.test.ts` (фазз на трёх сидах) | Сверка 0 ₽ после каждого шага, цепочка кассы, остатки, детерминизм, отчёты, прогноз, журнал цен |
| Интерфейс | `scripts/screenshots.mjs` (`npm run shots`) | Сценарий пользователя в Chrome, 30+ скриншотов, офлайн, доступность, CSV/JSON |
| Чистота репозитория | `scan-repo.mjs` при релизе | Нет длинных тире в текстах, ключей и персональных данных |

Правила при доработках:

1. Новые денежные факты оформляйте операцией через `recordOp` и проверяйте, что `reconcile` сходится во всех периодах.
2. Неденежные журналы (аудит, события) храните отдельными массивами и не включайте в `computeTotals`.
3. Новые поля состояния делайте необязательными или дописывайте в `sanitizeLoadedState`, чтобы старые сохранения открывались.
4. Селекторы и калькуляторы не должны мутировать вход; действия работают с `structuredClone`.
5. Добавляя функцию движка, добавляйте тест свойств или юнит-тест и проверку в сценарий скриншотов, если она видна в интерфейсе.
6. Тексты в репозитории – без длинных тире (используйте `–` или `−`), в интерфейсе – без эмодзи.
