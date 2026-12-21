# Матрица трассировки требований

Документ связывает каждый пункт тестового задания и добавленные для заказчика улучшения с конкретным кодом, автоматическими проверками, скриншотами и шагами ручной проверки. Статусы: **сдано** – реализовано и покрыто проверками; **сдано (упрощено)** – реализовано в рамках офлайн-прототипа с осознанным упрощением, описанным в README.

## 1. Требования задания

| Требование | Где в коде | Автопроверка | Скриншот / ручной шаг | Статус |
| --- | --- | --- | --- | --- |
| Товары с закупочной и продажной ценой, несколько категорий | `src/game/catalog.ts` (`PRODUCTS`), `src/game/engine.ts` (`getAvailableProducts`, `updatePrice`) | `tests/engine.test.ts` – цены, спрос, этапы; фазз-тест меняет цены | `09-products.png`; README → «Товары» | сдано |
| Деньги (касса), покупатели, продажи | `src/game/engine.ts` (`simulateOneDay`, `potentialDemand`, `recordOp`) | `tests/engine.test.ts` – расчёт дня; `tests/invariants.test.ts` – фазз, сверка | `02-day-report.png`; шаги 2 и 6 | сдано |
| Развитие: ларёк → магазин → сеть | `src/game/catalog.ts` (`STAGES`, `EXPANSIONS`), `src/game/engine.ts` (`getNextExpansion`, `expandToShop`, `openNextStore`) | `tests/engine.test.ts` – «ларёк превращается в магазин, затем открываются второй и третий магазины» | `11…15-*.png`, `21-victory.png`; шаг 10 | сдано |
| У каждого магазина свои остатки, цены и история | `src/game/types.ts` (`Store`), `src/game/engine.ts` (`selectStore`, `manualPurchase`, `filterOpsByPeriod`) | Фазз-тест: остатки «до → после» по каждому магазину, операции с `storeId` | `14-chain-stage.png`, `17-operations-chain.png`; шаги 6 и 10 | сдано |
| Учёт выручки, расходов, закупок, остатков и кассы | `src/game/engine.ts` (`computeTotals`, `reconcile`, `buildFinancialReport`) | `tests/invariants.test.ts` – сверка во всех периодах, равенство ОПиУ/ДДС операциям | `08-operations-recon.png`, `23-financial-report.png`; шаги 6 и 16 | сдано |
| Вывод денег владельцу отдельно от денег магазина | `src/game/engine.ts` (`withdraw`, `totalWithdrawn`), `src/components/Modals.tsx` (`WithdrawModal`) | `tests/engine.test.ts` – вывод не меняет прибыль; фазз-тест | `04-withdraw-modal.png`; шаг 3 | сдано |
| Итоги сходятся (прибыль, касса, запас) | `src/game/engine.ts` (`reconcile`, `reconciliation` identity) | `tests/invariants.test.ts` – «расхождение 0 ₽» после каждого из 180 случайных действий на каждом сиде | `08-operations-recon.png`, блок «Сверка сошлась»; шаг 6 | сдано |
| Таблицы с поиском и фильтрами | `src/components/OperationsTab.tsx`, `src/components/ProductsTab.tsx`, `src/components/AutomationTab.tsx` | `scripts/screenshots.mjs` – поиск по товарам, фильтр операций «Только автозаказ», фильтр журнала | `09-products.png`, `17-operations-chain.png`, `16-automation-journal.png`; шаги 6–7 | сдано |
| Игровой, адаптивный интерфейс | `src/styles.css`, `src/components/*` | `scripts/screenshots.mjs` – мобильные проверки без горизонтальной прокрутки | `m01…m05-*.png`; шаг 12 | сдано |
| Массовая симуляция нескольких дней | `src/game/engine.ts` (`simulateDays`), `src/components/Modals.tsx` (`BatchReportModal`) | `tests/engine.test.ts`; `scripts/screenshots.mjs` – прогон 7 дней | `06-batch-report.png`; шаг 5 | сдано |
| Настраиваемое правило автозаказа с журналом | `src/game/engine.ts` (`setAutomationRule`, `runAutoOrder`, `getAutomationPreview`), `src/components/AutomationTab.tsx` | `tests/invariants.test.ts` – автозаказ по порогу и по прогнозу; фазз-тест | `05-automation-initial.png`, `16-automation-journal.png`; шаг 4 | сдано |
| Адаптация спроса влияет только на будущие дни | `src/game/engine.ts` (`adaptation` в `simulateOneDay`, `resetAdaptation`), `src/components/AdaptationTab.tsx` | `tests/engine.test.ts` – адаптация и сброс; `tests/invariants.test.ts` – прошлые дни неизменны | `10-adaptation.png`, `19-adaptation-chain.png`, `20-reset-adaptation-confirm.png`; шаг 8 | сдано |
| Сохранение и сброс прогресса | `src/storage.ts` (`loadState`, `saveState`, `sanitizeLoadedState`), шапка в `src/App.tsx` | `tests/invariants.test.ts` – сериализация и загрузка, экспорт/импорт; `scripts/screenshots.mjs` – перезагрузка страницы и импорт | шаг 9; тост о сбросе | сдано |
| Детализация операций: тип, магазин, товар, количество, суммы, остаток «до → после», касса «до → после» | `src/game/types.ts` (`Operation`, `OperationItem`), `src/game/engine.ts` (`recordOp`), `src/components/OperationsTab.tsx` | Фазз-тест проверяет каждую операцию; `scripts/screenshots.mjs` – таблица операций и CSV | `17-operations-chain.png`; шаг 6 | сдано |
| README: запуск, проверка, данные, логика, внешние сервисы, ограничения, решения | `README.md` | `scripts/screenshots.mjs` не требуется; проверяется вручную | README, разделы 1–20 | сдано |
| История работы с AI: сырая выгрузка и очищенная версия | `ai-history/` – 10 частей диалога, `AI_ИСТОРИЯ.md` – обзор | `scan-repo.mjs` при подготовке релиза: `emDash=0`, `piiLines=0` | `ai-history/README.md` | сдано |
| Только бесплатные сервисы, без ключей и внешних API | `package.json`, `vite.config.ts`, `public/`, `.github/workflows/deploy.yml` | `npm ci && npm test && npm run build` без переменных окружения | README → «Внешние сервисы, ключи и приватность» | сдано |

## 2. Дополнительные возможности для заказчика

| Возможность | Где в коде | Автопроверка | Скриншот / ручной шаг | Статус |
| --- | --- | --- | --- | --- |
| Справка «Как играть» в шапке | `src/App.tsx` (`helpOpen`, кнопка `open-help`), `src/components/Modals.tsx` (`HelpModal`) | `scripts/screenshots.mjs` – «Справка „Как играть“: 8 карточек» + закрытие | `25-help.png`; шаг 17 | сдано |
| Отчёт ОПиУ и ДДС за период с разбивкой по магазинам | `src/game/engine.ts` (`buildFinancialReport`), `src/components/Modals.tsx` (`FinancialReportModal`), `src/styles.css` (`@media print`) | `tests/invariants.test.ts` – ОПиУ/ДДС сходятся с операциями для всех периодов; `scripts/screenshots.mjs` – отчёт для печати | `23-financial-report.png`; шаг 16 | сдано |
| Печать и сохранение в PDF | `window.print()` в `FinancialReportModal`, `@media print` в `src/styles.css` | `scripts/screenshots.mjs` – кнопка «Печать / PDF» присутствует | `23-financial-report.png`; шаг 16 | сдано (упрощено): используется системный диалог печати браузера, PDF формирует сам браузер |
| Прогноз закупок «рекомендуем заказать на следующий день» | `src/game/engine.ts` (`getForecastPurchasePlan`, `FORECAST_SAFETY = 1.5`) | `tests/invariants.test.ts` – рекомендация = цель − остаток, цель = max(target, спрос × 1.5), деньги учитываются последовательно | `24-forecast-purchase.png`; шаг 4 | сдано |
| Кнопка «Заказать по прогнозу» | `src/game/engine.ts` (`purchaseByForecast`), `src/components/AutomationTab.tsx` | `tests/invariants.test.ts` – закупка пополняет остатки, тратит кассу, повторно не срабатывает; `scripts/screenshots.mjs` – кнопка и поставки | `24-forecast-purchase.png`; шаг 4 | сдано |
| Рекомендация по прогнозу в окне закупки | `src/components/Modals.tsx` (`PurchaseModal`, `purchase-forecast`) | `scripts/screenshots.mjs` – «Закупка: показан прогноз спроса и рекомендация» | `03-purchase-modal.png`; шаг 3 | сдано |
| Автозаказ с учётом прогноза спроса | `src/game/types.ts` (`AutomationRule.useForecast`), `src/game/engine.ts` (`runAutoOrder`, `getAutomationPreview`), `src/components/AutomationTab.tsx` (`auto-forecast`) | `tests/invariants.test.ts` – флаг сохраняется, заказ идёт до цели по прогнозу, причина пишется в журнал; `scripts/screenshots.mjs` – включение/выключение | `05-automation-initial.png`, `16-automation-journal.png`; шаг 4 | сдано |
| Точка безубыточности | `src/game/engine.ts` (`getBreakEven`), `src/components/OperationsTab.tsx` (`breakeven`) | `tests/invariants.test.ts` – постоянные расходы, маржа, нужные штуки и выручка, средние за 7 дней | `08-operations-recon.png`; шаг 16 | сдано (упрощено): маржа и средний чек берутся по последним 7 дням, постоянные расходы – по текущим магазинам и промо-бюджету |
| Сравнение недели к неделе | `src/game/engine.ts` (`getWeekComparison`), `src/components/OperationsTab.tsx` (`week-table`) | `tests/invariants.test.ts` – границы недель, суммы и разницы, средний чек | `08-operations-recon.png`; шаг 16 | сдано |
| Журнал изменений цен с фильтрами и выгрузкой CSV | `src/game/types.ts` (`PriceChange`, `priceHistory`), `src/game/engine.ts` (`updatePrice`, `filterPriceHistory`), `src/components/OperationsTab.tsx` (`price-history-panel`), `src/export.ts` (`priceHistoryCsv`), `src/storage.ts` (`sanitizeLoadedState`) | `tests/invariants.test.ts` – запись при изменении цены, отсутствие записи при том же значении и ошибке, неизменность операций и сверки, фильтры по периоду, магазину, товару и направлению, CSV, старое сохранение без журнала; `scripts/screenshots.mjs` – две правки цены в демо-сети, таблица, фильтры, CSV | `26-price-journal.png`; шаг 18 | сдано |
| Документ архитектуры | `ARCHITECTURE.md` | проверяется вручную | README → «Структура проекта» | сдано |
| Пояснение итогов дня «Почему так получилось» | `src/game/engine.ts` (`explainDay`), `src/components/Modals.tsx` (`DayReportModal`) | `tests/invariants.test.ts` – объяснение присутствует и согласовано с итогами | `02-day-report.png`; шаг 2 | сдано |
| Цель игры, экран победы, 10 достижений и подсказки | `src/game/engine.ts` (`GOAL`, `getGoal`, `getAchievements`, `getAchievementHints`), `src/components/Modals.tsx` (`VictoryModal`) | `tests/invariants.test.ts` – цель, достижения, подсказки; `scripts/screenshots.mjs` – экран победы | `21-victory.png`; шаг 11 | сдано |
| Графики без внешних библиотек | `src/components/charts.tsx` | `scripts/screenshots.mjs` – наличие SVG-графиков | `08-operations-recon.png`, `10-adaptation.png` | сдано |
| Аналитика продаж по товарам и магазинам, маржа и наценка | `src/game/engine.ts` (`getSalesAnalytics`), `src/components/ProductsTab.tsx` | `tests/invariants.test.ts` – аналитика сходится с итогами операций | `09-products.png`, `18-products-chain.png`; шаг 7 | сдано |
| Калькулятор цены «что если» | `src/game/engine.ts` (`whatIfPrice`), `src/components/ProductsTab.tsx` | `tests/invariants.test.ts` – рост цены снижает спрос, состояние не мутируется | `09-products.png`; шаг 7 | сдано (упрощено): ожидаемый спрос без случайного шума |
| Экспорт и импорт JSON, CSV операций, итогов дней и журнала цен | `src/export.ts`, `src/App.tsx`, `src/components/OperationsTab.tsx` | `tests/invariants.test.ts` – CSV и импорт/валидация; `scripts/screenshots.mjs` – скачивание файлов | шаг 9, шаг 18 | сдано |
| PWA и офлайн-режим | `public/sw.js`, `public/manifest.webmanifest`, `src/main.tsx` | `scripts/screenshots.mjs` – service worker, офлайн-загрузка | шаг 13 | сдано |
| Доступность: фокус-ловушка, Esc, стрелки вкладок, skip-link, `aria-live`, `prefers-reduced-motion` | `src/components/ui.tsx`, `src/App.tsx`, `src/styles.css` | `scripts/screenshots.mjs` – доступность и клавиатура | шаг 14 | сдано (упрощено): без полного аудита axe/Lighthouse и проверки скринридером |
| Демо-сеть из онбординга | `src/demo.ts`, `docs/victory-save.json`, `src/App.tsx` | `tests/invariants.test.ts` – демо-сохранение проходит `sanitizeLoadedState`; `scripts/screenshots.mjs` – загрузка демо | `22-demo-network.png`; шаг 1 | сдано |

## 3. Что сознательно не делалось

- Бэкенд, аккаунты, облачные сохранения, онлайн-лидерборды.
- ИИ-советник и платные API.
- Внешние библиотеки графиков и управления состоянием.
- Случайные события, апгрейды точек, сезонность и тренды в модели спроса.
- Локализация на другие языки, звук, мультиплеер.
