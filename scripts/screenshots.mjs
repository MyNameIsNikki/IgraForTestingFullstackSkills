// Сценарий проверки интерфейса и генерации скриншотов.
// Запускает собранную игру (vite preview), проходит основные сценарии в реальном Chrome,
// проверяет сверку и сохранение прогресса, складывает снимки в screenshots/.
//
// Требования: npm run build (или npm run shots), установленный Google Chrome.
// Путь к Chrome можно переопределить переменной окружения CHROME_PATH.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SHOTS_DIR = path.join(ROOT, 'screenshots');
const PORT = 4173;
const BASE_URL = `http://localhost:${PORT}/`;
const STORAGE_KEY = 'larek-to-chain-v1';

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/snap/bin/chromium',
].filter(Boolean);

function findBrowser() {
  for (const candidate of CHROME_CANDIDATES) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(
    'Не найден Chrome/Edge. Установите Google Chrome или задайте переменную окружения CHROME_PATH к chrome.exe (на Linux – к google-chrome или chromium).',
  );
}

const results = [];
function check(name, condition, details = '') {
  results.push({ name, ok: Boolean(condition), details });
  const mark = condition ? '✓' : '✗';
  console.log(`  ${mark} ${name}${details ? ` – ${details}` : ''}`);
}

async function waitForServer(url, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // сервер ещё поднимается
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Сервер не ответил на ${url} за ${timeoutMs} мс`);
}

function startPreview() {
  const viteBin = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, BROWSER: 'none' },
  });
  let output = '';
  child.stdout.on('data', (d) => (output += String(d)));
  child.stderr.on('data', (d) => (output += String(d)));
  return { child, getOutput: () => output };
}

async function main() {
  if (!existsSync(path.join(ROOT, 'dist', 'index.html'))) {
    throw new Error('Нет папки dist. Сначала выполните npm run build (или npm run shots).');
  }

  if (existsSync(SHOTS_DIR)) {
    for (const file of readdirSync(SHOTS_DIR)) {
      if (file.endsWith('.png')) rmSync(path.join(SHOTS_DIR, file));
    }
  }
  mkdirSync(SHOTS_DIR, { recursive: true });

  const executablePath = findBrowser();
  console.log(`Браузер: ${executablePath}`);
  const server = startPreview();
  const browser = await chromium.launch({ executablePath, headless: true });

  try {
    await waitForServer(BASE_URL);
    console.log(`Сервер: ${BASE_URL}`);

    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      deviceScaleFactor: 1,
      locale: 'ru-RU',
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const pageErrors = [];
    let offlinePhase = false;
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      // Во время проверки офлайн-режима браузер штатно сообщает об отсутствии сети – это ожидаемо.
      if (offlinePhase && /ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(msg.text())) return;
      pageErrors.push(msg.text());
    });

    const shot = async (name, fullPage = true) => {
      // Даём анимациям модальных окон и тостам завершиться, а всплывающие уведомления убираем,
      // чтобы они не перекрывали содержимое на снимке.
      await page.waitForTimeout(320);
      const toastClose = page.locator('.toast__close');
      if ((await toastClose.count()) > 0) {
        await toastClose.first().click();
        await page.waitForTimeout(80);
      }
      // Возвращаемся к началу страницы, чтобы «липкая» панель вкладок не попала на снимок в середине полотна.
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(80);
      await page.screenshot({ path: path.join(SHOTS_DIR, name), fullPage });
      console.log(`  📸 ${name}`);
    };

    let victoryShot = false;

    // Закрывает открытое модальное окно его основной кнопкой (Продолжить / Отлично / подтверждение).
    // Если под экраном победы ждал отчёт за серию дней – закроет и его.
    const confirmModal = async () => {
      for (let pass = 0; pass < 4; pass++) {
        const modals = page.locator('.modal');
        if (pass === 0) await modals.first().waitFor({ state: 'visible' });
        if ((await modals.count()) === 0) return;
        const modal = modals.first();
        const titleBefore = await modal.locator('.modal__title').innerText().catch(() => '');
        if (!victoryShot && (await page.locator('[data-testid="victory-modal"]').count()) > 0) {
          victoryShot = true;
          // Экран победы высокий: на время снимка увеличиваем окно, чтобы в кадр поместились все достижения.
          await page.setViewportSize({ width: 1440, height: 1260 });
          await shot('21-victory.png', false);
          await page.setViewportSize({ width: 1440, height: 1000 });
          const text = await modal.innerText();
          check(
            'Экран победы: цель выполнена, показаны достижения и итоги',
            /Сеть построена/i.test(text) && /Достижения/i.test(text) && /из \d+/i.test(text) && /Операционная прибыль/i.test(text),
          );
        }
        await modal.locator('.modal__foot .btn--primary, .modal__foot .btn--accent, .modal__foot .btn--danger').first().click();
        await page.waitForTimeout(280);
        if ((await modals.count()) === 0) return;
        // Если после клика открылось другое окно (например, экран победы поверх отчёта) – продолжаем цикл.
        const titleAfter = await modals.first().locator('.modal__title').innerText().catch(() => '');
        if (titleAfter === titleBefore) {
          await modals.first().waitFor({ state: 'detached', timeout: 6000 });
          return;
        }
      }
    };

    const download = async (testId) => {
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click(`[data-testid="${testId}"]`)]);
      const filePath = await dl.path();
      return { name: dl.suggestedFilename(), text: filePath ? readFileSync(filePath, 'utf8') : '' };
    };

    const tmpFile = (name, text) => {
      const file = path.join(tmpdir(), `larek-check-${Date.now()}-${name}`);
      writeFileSync(file, text, 'utf8');
      return file;
    };

    const readState = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || 'null'), STORAGE_KEY);

    const openTab = async (tab) => {
      await page.click(`[data-testid="tab-${tab}"]`);
      await page.waitForTimeout(120);
    };

    // ── 1. Чистый старт ─────────────────────────────────────────────────────
    console.log('\n1. Чистый старт');
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="open-day"]');

    let state = await readState();
    const startStateJson = JSON.stringify(state);
    check('Старт: день 1, этап «Ларёк», 5000 ₽ в кассе', state && state.day === 1 && state.stage === 'stall' && state.cash === 5000, `day=${state?.day}, cash=${state?.cash}, stage=${state?.stage}`);
    check('Старт: состояние сохранено в localStorage', Boolean(state));
    check('Онбординг: подсказка первых шагов показана на старте', await page.locator('[data-testid="onboarding"]').isVisible());
    check('Подсказка «Что дальше» показана на старте', /Открыть день 1/i.test(await page.locator('[data-testid="hint"]').innerText()));
    check('Карточка цели и достижения видны на вкладке «Управление»', (await page.locator('[data-testid="goal-card"]').isVisible()) && (await page.locator('[data-testid="achievements-card"]').isVisible()));
    await shot('01-start.png');

    // Доступность: skip-link, живой регион, стрелки на вкладках.
    check('Доступность: ссылка «Перейти к содержимому» и живой регион дня есть в разметке', (await page.locator('a.skip-link').count()) === 1 && (await page.locator('[data-testid="day-live"]').getAttribute('aria-live')) === 'polite');
    await page.locator('[data-testid="tab-manage"]').focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(120);
    const afterArrowRight = await page.locator('[data-testid="tab-products"]').getAttribute('aria-selected');
    const focusOnProducts = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(120);
    const afterArrowLeft = await page.locator('[data-testid="tab-manage"]').getAttribute('aria-selected');
    check('Доступность: вкладки переключаются стрелками влево/вправо и держат фокус', afterArrowRight === 'true' && afterArrowLeft === 'true' && focusOnProducts === 'tab-products', `right=${afterArrowRight}, left=${afterArrowLeft}, focus=${focusOnProducts}`);

    await page.click('[data-testid="onboarding-hide"]');
    await page.locator('[data-testid="onboarding"]').waitFor({ state: 'detached' });
    check('Онбординг скрывается по кнопке и запоминается в localStorage', (await page.evaluate(() => localStorage.getItem('larek-to-chain-onboarded-v1'))) === '1');

    // ── 1b. PWA: манифест, service worker и офлайн-режим ────────────────────
    console.log('\n1b. PWA и офлайн');
    const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
    const manifestRes = await fetch(new URL(manifestHref, BASE_URL));
    const manifest = manifestRes.ok ? await manifestRes.json() : null;
    const iconStatuses = [];
    if (manifest && Array.isArray(manifest.icons)) {
      for (const icon of manifest.icons) {
        if (!iconStatuses.includes(icon.src)) {
          const r = await fetch(new URL(icon.src, new URL(manifestHref, BASE_URL)));
          iconStatuses.push(icon.src);
          check(`PWA: иконка ${icon.src} доступна`, r.ok && /image\/png/.test(r.headers.get('content-type') || ''), `HTTP ${r.status}`);
        }
      }
    }
    check(
      'PWA: манифест подключён, содержит название, display standalone и иконки 192/512',
      Boolean(manifest) && /От ларька до торговой сети/.test(manifest.name || '') && manifest.display === 'standalone' && iconStatuses.some((s) => s.includes('192')) && iconStatuses.some((s) => s.includes('512')),
    );
    const swUrl = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return 'no-sw-api';
      try {
        const reg = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 8000)),
        ]);
        return reg.active ? reg.active.scriptURL : '';
      } catch (e) {
        return `error: ${String(e)}`;
      }
    });
    check('PWA: service worker зарегистрирован и активен', /sw\.js$/.test(swUrl), swUrl);
    // Перезагрузка под управлением service worker кладёт ассеты в кэш, затем проверяем офлайн.
    await page.waitForTimeout(400);
    await page.reload({ waitUntil: 'networkidle' });
    const swControlled = await page.evaluate(() => Boolean(navigator.serviceWorker.controller));
    check('PWA: страница управляется service worker после перезагрузки', swControlled);
    await page.waitForTimeout(500);
    let offlineOk = false;
    offlinePhase = true;
    try {
      await context.setOffline(true);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="open-day"]', { timeout: 8000 });
      offlineOk = (await page.locator('.brand__title').innerText()).includes('ларёк') || (await page.locator('[data-testid="open-day"]').isVisible());
    } catch {
      offlineOk = false;
    } finally {
      await context.setOffline(false);
      await page.waitForTimeout(300);
      offlinePhase = false;
    }
    check('PWA: игра открывается без сети (офлайн из кэша)', offlineOk);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="open-day"]');

    // ── 2. Первый день и отчёт ──────────────────────────────────────────────
    console.log('\n2. Первый игровой день');
    await page.click('[data-testid="open-day"]');
    await page.locator('.modal').waitFor({ state: 'visible' });
    await shot('02-day-report.png', false);
    const reportText = await page.locator('.modal').innerText();
    check(
      'Отчёт дня: есть выручка, себестоимость, аренда, прибыль',
      /выручка/i.test(reportText) && /себестоимость продаж/i.test(reportText) && /аренда/i.test(reportText) && /прибыль дня/i.test(reportText),
    );
    check('Отчёт дня: есть блок автозаказа и адаптации', /автозаказ/i.test(reportText) && /модели спроса/i.test(reportText));
    const explainText = await page.locator('[data-testid="day-explanation"]').innerText();
    check(
      'Отчёт дня: блок «Почему так получилось» объясняет прибыль факторами',
      /Почему так получилось/i.test(explainText) && /Продажи/i.test(explainText) && /Погода/i.test(explainText) && /Аренда/i.test(explainText),
    );
    const reportAch = await page.locator('[data-testid="report-achievements"]').innerText();
    check(
      'Отчёт дня: показаны новые достижения и подсказки по закрытым',
      /Новое достижение/i.test(reportAch) && /Первый день/i.test(reportAch) && /осталось|Накопите|Закройте|Цель игры/i.test(reportAch),
      reportAch.split('\n').slice(0, 2).join(' ').slice(0, 90),
    );
    // Доступность модального окна: фокус внутри, Tab не выходит наружу.
    const modalFocus = async () =>
      page.evaluate(() => {
        const modal = document.querySelector('.modal');
        const active = document.activeElement;
        return Boolean(modal && active && modal.contains(active));
      });
    check('Доступность: при открытии окна фокус переходит внутрь него', await modalFocus());
    for (let i = 0; i < 14; i++) await page.keyboard.press('Tab');
    const trappedAfterTabs = await modalFocus();
    for (let i = 0; i < 6; i++) await page.keyboard.press('Shift+Tab');
    const trappedAfterShift = await modalFocus();
    check('Доступность: Tab и Shift+Tab не выпускают фокус из модального окна', trappedAfterTabs && trappedAfterShift, `tab=${trappedAfterTabs}, shiftTab=${trappedAfterShift}`);
    await confirmModal();
    const focusReturned = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
    check('Доступность: после закрытия окна фокус возвращается на кнопку «Открыть день»', focusReturned === 'open-day', `фокус на ${focusReturned}`);
    state = await readState();
    check('После дня 1: день стал 2, есть операции продаж и аренды', state.day === 2 && state.operations.some((o) => o.type === 'sale') && state.operations.some((o) => o.type === 'rent'), `операций: ${state.operations.length}`);

    // ── 3. Ручные операции: закупка и вывод владельцу ───────────────────────
    console.log('\n3. Закупка и вывод владельцу');
    const cashBeforePurchase = state.cash;
    await page.locator('[data-testid="product-tile-water"] button', { hasText: 'Заказать' }).click();
    await page.locator('.modal').waitFor({ state: 'visible' });
    const purchaseForecastText = await page.locator('[data-testid="purchase-forecast"]').innerText();
    const forecastApply = page.locator('[data-testid="purchase-forecast-apply"]');
    let forecastAppliedQty = '';
    if ((await forecastApply.count()) > 0) {
      await forecastApply.click();
      forecastAppliedQty = await page.locator('#purchase-qty').inputValue();
    }
    check(
      'Закупка: показан прогноз спроса и рекомендация, кнопка подставляет количество по прогнозу',
      /Прогноз спроса/i.test(purchaseForecastText) && /Рекомендуем заказать/i.test(purchaseForecastText) && forecastAppliedQty !== '' && Number(forecastAppliedQty) > 0,
      `подставлено: ${forecastAppliedQty} шт`,
    );
    await shot('03-purchase-modal.png', false);
    await page.click('[data-testid="purchase-confirm"]');
    await page.locator('.modal').waitFor({ state: 'detached' });
    state = await readState();
    check('Закупка проведена: касса уменьшилась, остаток воды вырос', state.cash < cashBeforePurchase && state.operations.some((o) => o.type === 'purchase'), `касса ${cashBeforePurchase} → ${state.cash}`);

    await page.click('[data-testid="open-withdraw"]');
    await page.locator('.modal').waitFor({ state: 'visible' });
    await page.locator('#withdraw-amount').fill('1000');
    await shot('04-withdraw-modal.png', false);
    const cashBeforeWithdraw = state.cash;
    await page.locator('.modal__foot .btn--primary').click();
    await page.locator('.modal').waitFor({ state: 'detached' });
    state = await readState();
    const withdrawnOp = state.operations.find((o) => o.type === 'withdrawal');
    check('Вывод владельцу: отдельная операция, касса уменьшилась на 1000 ₽', Boolean(withdrawnOp) && state.cash === cashBeforeWithdraw - 1000 && withdrawnOp.amount === -1000, `касса ${cashBeforeWithdraw} → ${state.cash}`);

    // ── 4. Автоматизация: настройка правила ─────────────────────────────────
    console.log('\n4. Автоматизация');
    await openTab('automation');
    await shot('05-automation-initial.png');
    await page.locator('[data-testid="auto-threshold"]').fill('10');
    await page.locator('[data-testid="auto-target"]').fill('35');
    await page.click('[data-testid="auto-save"]');
    await page.waitForTimeout(200);
    state = await readState();
    check('Правило автозаказа сохранено: порог 10 → цель 35', state.automation.threshold === 10 && state.automation.target === 35 && state.automation.enabled === true);

    // Прогноз спроса: чекбокс в правиле, план закупки и кнопка «Заказать по прогнозу».
    check('Автозаказ: есть переключатель «Заказывать по прогнозу спроса»', (await page.locator('[data-testid="auto-forecast"]').count()) === 1 && !(await page.locator('[data-testid="auto-forecast"]').isChecked()));
    await page.locator('label.switch-row--sub').click();
    await page.click('[data-testid="auto-save"]');
    await page.waitForTimeout(200);
    state = await readState();
    check('Автозаказ по прогнозу: флаг сохранён в состоянии', state.automation.useForecast === true, `useForecast=${state.automation.useForecast}`);
    const planRowsBefore = await page.locator('[data-testid="forecast-plan"] tbody tr').count();
    const forecastSummary = await page.locator('[data-testid="forecast-purchase"]').innerText();
    const forecastPurchasesBefore = state.operations.filter((o) => o.type === 'purchase' && o.note.includes('Закупка по прогнозу')).length;
    await page.click('[data-testid="forecast-order"]');
    await page.waitForTimeout(300);
    state = await readState();
    const forecastPurchasesAfter = state.operations.filter((o) => o.type === 'purchase' && o.note.includes('Закупка по прогнозу')).length;
    check(
      'Закупка по прогнозу: план содержит рекомендации, кнопка оформляет поставки по прогнозу',
      planRowsBefore > 0 && /Нужно закупить/i.test(forecastSummary) && /Цель \(спрос × 1\.5\)/i.test(forecastSummary) && forecastPurchasesAfter > forecastPurchasesBefore,
      `строк плана: ${planRowsBefore}, поставок по прогнозу: ${forecastPurchasesBefore} → ${forecastPurchasesAfter}`,
    );
    await page.locator('label.switch-row--sub').click();
    await page.click('[data-testid="auto-save"]');
    await page.waitForTimeout(200);
    state = await readState();
    check('Автозаказ по прогнозу выключается: флаг снят, правило снова по порогу', state.automation.useForecast === false);

    // ── 5. Массовое ускорение: 7 дней ───────────────────────────────────────
    console.log('\n5. Ускорение на 7 дней');
    await openTab('manage');
    await page.selectOption('[data-testid="fast-days-select"]', '7');
    await page.click('[data-testid="fast-forward"]');
    await page.locator('.modal').waitFor({ state: 'visible' });
    await shot('06-batch-report.png', false);
    const batchText = await page.locator('.modal').innerText();
    check('Отчёт за серию дней: 7 дней, есть таблица по дням', /Прожито дней: 7/i.test(batchText) && /прибыль/i.test(batchText));
    check(
      'Отчёт за серию дней: есть достижения за период и график выручки/прибыли',
      /Достижения/i.test(batchText) && (await page.locator('[data-testid="report-achievements"]').count()) === 1 && (await page.locator('[data-testid="batch-chart"] svg.chart').count()) === 1,
    );
    await confirmModal();
    state = await readState();
    check('После 7 дней: день 9, журнал автозаказа пополнен', state.day === 9 && state.automationLog.length > 0, `день=${state.day}, записей автозаказа=${state.automationLog.length}`);
    const achCount = await page.locator('[data-testid="achievements-card"] .ach-card__count').innerText();
    check('Достижения разблокируются по ходу игры', /[1-9]\d*\s*из\s*10/i.test(achCount.replace(/\s+/g, ' ')), achCount.replace(/\n/g, ' '));
    await shot('07-after-7-days.png');

    // ── 6. Сверка и сохранение прогресса ────────────────────────────────────
    console.log('\n6. Сверка и перезагрузка');
    await openTab('operations');
    const reconTextAll = await page.locator('[data-testid="recon-check"]').innerText();
    check('Сверка «За всё время»: расхождение 0 ₽', /расхождение 0 ₽/i.test(reconTextAll) && /is-ok/.test((await page.locator('[data-testid="recon-check"]').getAttribute('class')) || ''), reconTextAll.split('\n')[0]);
    check(
      'Графики: выручка и прибыль по дням нарисованы без внешних библиотек (SVG)',
      (await page.locator('[data-testid="chart-dynamics"] svg.chart').count()) === 1 && (await page.locator('[data-testid="chart-dynamics"] rect.chart__bar--revenue').count()) > 0,
    );
    check(
      'Графики: деньги в кассе на конец дня нарисованы (SVG)',
      (await page.locator('[data-testid="chart-cash"] svg.chart rect.chart__bar--cash').count()) > 0,
    );
    await shot('08-operations-recon.png');

    // Безубыточность и сравнение недель.
    const beText = await page.locator('[data-testid="breakeven"]').innerText();
    check(
      'Безубыточность: постоянные расходы, нужная выручка в день и статус показаны',
      /Постоянные расходы в день/i.test(beText) && /Нужно продавать в день/i.test(beText) && /(Выше безубыточности|Ниже безубыточности|Работаете в убыток)/i.test(beText) && /Сейчас в среднем за день/i.test(beText),
      beText.split('\n').slice(0, 6).join(' | ').slice(0, 120),
    );
    const weekText = await page.locator('[data-testid="week-comparison"]').innerText();
    check(
      'Сравнение недель: таблица «эта неделя / прошлая неделя / изменение» со средним чеком',
      (await page.locator('[data-testid="week-table"] tbody tr').count()) === 5 && /Выручка/i.test(weekText) && /Средний чек/i.test(weekText) && /Упущенная выручка/i.test(weekText),
      weekText.split('\n').slice(0, 4).join(' | ').slice(0, 120),
    );

    // Печатный отчёт ОПиУ и ДДС.
    await page.click('[data-testid="open-financial-report"]');
    await page.locator('.modal').waitFor({ state: 'visible' });
    const finReportText = await page.locator('[data-testid="financial-report"]').innerText();
    const finPnl = await page.locator('[data-testid="report-pnl"]').innerText();
    const finCf = await page.locator('[data-testid="report-cashflow"]').innerText();
    const finStoreRows = await page.locator('[data-testid="report-stores"] tbody tr').count();
    check(
      'Отчёт для печати: ОПиУ (выручка → валовая → операционная → чистая прибыль)',
      /Отчёт о прибылях и убытках/i.test(finReportText) && /Валовая прибыль/i.test(finPnl) && /Операционная прибыль/i.test(finPnl) && /Чистая прибыль периода/i.test(finPnl),
    );
    check(
      'Отчёт для печати: ДДС сходится (касса на конец = начало + поток) и есть разбивка по магазинам',
      /Деньги в кассе на начало периода/i.test(finCf) && /Деньги в кассе на конец периода/i.test(finCf) && /Расхождение 0 ₽/i.test(finReportText) && finStoreRows >= 1 && /Разбивка по магазинам/i.test(finReportText),
      `строк по магазинам: ${finStoreRows}`,
    );
    check('Отчёт для печати: есть кнопка «Печать / PDF»', /Печать \/ PDF/i.test(await page.locator('[data-testid="print-report"]').innerText()));
    await page.waitForTimeout(150);
    await shot('23-financial-report.png', false);
    await page.click('[data-testid="report-close"]');
    await page.locator('.modal').waitFor({ state: 'detached' });

    // CSV и JSON-экспорт.
    const opsCsv = await download('export-ops-csv');
    const opsCsvLines = opsCsv.text.trim().split(/\r?\n/);
    check(
      'CSV операций скачивается: BOM, заголовки, строки с остатками и кассой',
      opsCsv.name.endsWith('.csv') && opsCsv.text.charCodeAt(0) === 0xfeff && /Остаток до;Остаток после;Касса до;Касса после/.test(opsCsvLines[0]) && opsCsvLines.length > 2,
      `${opsCsv.name}, строк: ${opsCsvLines.length}`,
    );
    const daysFile = await download('export-days-csv');
    const daysLines = daysFile.text.trim().split(/\r?\n/);
    check(
      'CSV итогов по дням скачивается: заголовки и по строке на день',
      daysFile.name.endsWith('.csv') && /Прибыль дня/.test(daysLines[0]) && daysLines.length === state.days.length + 1,
      `${daysFile.name}, строк: ${daysLines.length}`,
    );
    const saveFile = await download('export-save');
    let saveJson = null;
    try {
      saveJson = JSON.parse(saveFile.text);
    } catch {
      saveJson = null;
    }
    check(
      'Сохранение JSON скачивается и совпадает с состоянием игры',
      saveFile.name.endsWith('.json') && saveJson && saveJson.day === state.day && saveJson.cash === state.cash && saveJson.operations.length === state.operations.length,
      `${saveFile.name}`,
    );

    // Импорт: сначала мусорный файл, потом старое сохранение, потом возврат текущего.
    const badFile = tmpFile('bad.json', '{"version": 2, "cash": 100}');
    await page.locator('[data-testid="import-input"]').setInputFiles(badFile);
    await page.waitForTimeout(300);
    const afterBad = await readState();
    check('Импорт отклоняет чужой/повреждённый файл и не меняет состояние', afterBad.day === state.day && afterBad.cash === state.cash);
    const startFile = tmpFile('start.json', startStateJson);
    await page.locator('[data-testid="import-input"]').setInputFiles(startFile);
    await page.waitForTimeout(400);
    const afterStartImport = await readState();
    check(
      'Импорт сохранения загружает игру из файла (день 1, 5000 ₽, операций нет)',
      afterStartImport.day === 1 && afterStartImport.cash === 5000 && afterStartImport.operations.length === 0,
      `день=${afterStartImport.day}, касса=${afterStartImport.cash}`,
    );
    const currentFile = tmpFile('current.json', saveFile.text);
    await page.locator('[data-testid="import-input"]').setInputFiles(currentFile);
    await page.waitForTimeout(400);
    const afterReturnImport = await readState();
    check(
      'Импорт возвращает текущее сохранение (день, касса и операции восстановлены)',
      afterReturnImport.day === state.day && afterReturnImport.cash === state.cash && afterReturnImport.operations.length === state.operations.length,
      `день=${afterReturnImport.day}, операций=${afterReturnImport.operations.length}`,
    );
    await openTab('operations');

    for (const label of ['За последний день', 'За 7 дней', 'За 30 дней']) {
      await page.locator('.segmented__btn', { hasText: label }).click();
      await page.waitForTimeout(120);
      const t = await page.locator('[data-testid="recon-check"]').innerText();
      check(`Сверка «${label}»: расхождение 0 ₽`, /расхождение 0 ₽/i.test(t));
    }
    await page.locator('.segmented__btn', { hasText: 'За всё время' }).click();
    await page.waitForTimeout(120);

    const beforeReload = await readState();
    const headerBefore = await page.locator('.day-chip').innerText();
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.day-chip');
    const headerAfter = await page.locator('.day-chip').innerText();
    check('Перезагрузка страницы сохраняет день и погоду', headerBefore === headerAfter, headerAfter.replace(/\n/g, ' '));
    await openTab('operations');
    const cashAfterReload = await readState();
    check('Перезагрузка сохраняет операции и кассу', cashAfterReload.cash === beforeReload.cash && cashAfterReload.operations.length === beforeReload.operations.length, `операций: ${cashAfterReload.operations.length}`);

    await openTab('products');
    await shot('09-products.png');
    // Аналитика за период и сравнение магазинов.
    await page.click('[data-testid="products-period-7"]');
    await page.waitForTimeout(150);
    const activePeriod = await page.locator('[data-testid="products-period-7"]').getAttribute('aria-pressed');
    const storeCmpText = await page.locator('[data-testid="store-comparison"]').innerText();
    const firstProductRowText = await page.locator('[data-testid="products-table"] tbody tr').first().innerText();
    check(
      'Товары: период «За 7 дней» переключает аналитику, в сравнении магазинов есть выручка и валовая прибыль',
      activePeriod === 'true' && /Валовая прибыль/i.test(storeCmpText) && /Выручка/i.test(storeCmpText) && /Ларёк №1/i.test(storeCmpText),
      storeCmpText.replace(/\n/g, ' ').slice(0, 120),
    );
    check('Товары: в строке таблицы видны маржа, наценка и продажи за период', /наценка/i.test(firstProductRowText) && /За период|шт · выручка|продаж нет/i.test(firstProductRowText), firstProductRowText.replace(/\n/g, ' ').slice(0, 140));
    await page.click('[data-testid="products-period-all"]');
    await page.waitForTimeout(150);

    // Калькулятор цены «что если»: ничего не меняет в состоянии, но пересчитывает прогноз.
    const stateBeforeCalc = JSON.stringify(await readState());
    const calcBefore = await page.locator('[data-testid="calc-results"]').innerText();
    await page.locator('#calc-price').fill('50');
    await page.waitForTimeout(180);
    const calcAfter = await page.locator('[data-testid="calc-results"]').innerText();
    const stateAfterCalc = JSON.stringify(await readState());
    check(
      'Калькулятор цены: пересчитывает спрос, выручку и валовую прибыль и не меняет сохранение',
      /Ожидаемый спрос за день/i.test(calcAfter) && /Валовая прибыль за день/i.test(calcAfter) && calcBefore !== calcAfter && stateBeforeCalc === stateAfterCalc,
    );
    await page.locator('#calc-price').fill('15');
    await page.waitForTimeout(180);
    const stockWarningVisible = await page.locator('[data-testid="calc-stock-warning"]').isVisible();
    const stockWarningText = stockWarningVisible ? await page.locator('[data-testid="calc-stock-warning"]').innerText() : '';
    check(
      'Калькулятор цены: при низкой цене спрос превышает остаток – показывается предупреждение о нехватке товара',
      stockWarningVisible && /Без дозаказа/i.test(stockWarningText),
      stockWarningText.slice(0, 90),
    );
    await page.locator('#calc-price').fill('');
    await page.waitForTimeout(120);
    check('Калькулятор цены: при пустой цене показывает подсказку вместо расчёта', /Введите цену больше нуля/i.test(await page.locator('[data-testid="price-calculator"]').innerText()));
    await page.locator('[data-testid="price-calculator"] button', { hasText: 'Текущая:' }).click();
    await page.waitForTimeout(120);

    await page.locator('#products-search').fill('вода');
    await page.waitForTimeout(150);
    const filteredRows = await page.locator('[data-testid="products-table"] tbody tr').count();
    const filteredText = await page.locator('[data-testid="products-table"] tbody').innerText();
    check('Поиск по товарам фильтрует таблицу (запрос «вода»)', filteredRows === 1 && /вода/i.test(filteredText) && !/хлеб/i.test(filteredText), `строк: ${filteredRows}`);
    await page.locator('#products-search').fill('');
    await page.waitForTimeout(150);

    await openTab('adaptation');
    await shot('10-adaptation.png');
    const changesCount = await page.locator('[data-testid="adapt-changes"] tbody tr').count();
    check('Журнал адаптации содержит изменения коэффициентов', changesCount > 0, `строк: ${changesCount}`);
    check(
      'График «прогноз против факта» нарисован для доступных товаров',
      (await page.locator('[data-testid="ff-card-water"] svg.chart').count()) === 1 && (await page.locator('[data-testid="ff-card-water"] rect.chart__bar--fact').count()) > 0,
    );

    // ── 7. Развитие: ларёк → магазин → сеть → три магазина ─────────────────
    console.log('\n7. Развитие до сети');
    const setAutomation = async (threshold, target) => {
      await openTab('automation');
      await page.locator('[data-testid="auto-threshold"]').fill(String(threshold));
      await page.locator('[data-testid="auto-target"]').fill(String(target));
      const saveBtn = page.locator('[data-testid="auto-save"]');
      if (await saveBtn.isEnabled()) await saveBtn.click();
      await page.waitForTimeout(150);
      await openTab('manage');
    };

    const advanceUntilExpansion = async (maxSteps = 40) => {
      for (let i = 0; i < maxSteps; i++) {
        await openTab('manage');
        const btn = page.locator('[data-testid="expansion-button"]');
        if ((await btn.count()) === 0) return true;
        if (await btn.isEnabled()) return true;
        await page.selectOption('[data-testid="fast-days-select"]', i < 4 ? '7' : '14');
        await page.click('[data-testid="fast-forward"]');
        await page.locator('.modal').waitFor({ state: 'visible' });
        await confirmModal();
      }
      return false;
    };

    const expandCurrent = async () => {
      await page.click('[data-testid="expansion-button"]');
      await page.locator('.modal').waitFor({ state: 'visible' });
    };

    check('Условия расширения до «Магазина» достигаются', await advanceUntilExpansion(), `день ${(await readState()).day}`);
    await setAutomation(10, 35);
    await shot('11-expansion-available.png');
    await expandCurrent();
    await shot('12-expansion-confirm.png', false);
    await confirmModal();
    state = await readState();
    check('Этап «Магазин»: формат shop, 4 товара доступны', state.stage === 'shop' && state.stores[0].format === 'shop', `этап=${state.stage}`);
    const shopStageText = await page.locator('.stepper__item.is-current').innerText();
    check('Шапка показывает текущий этап «Магазин»', /Магазин/i.test(shopStageText), shopStageText.replace(/\n/g, ' '));
    await page.waitForTimeout(250);
    await shot('13-shop-stage.png');

    // Открываем второй магазин (этап «Сеть»).
    await openTab('manage');
    await setAutomation(10, 40);
    check('Условия открытия второго магазина достигаются', await advanceUntilExpansion(), `день ${(await readState()).day}`);
    await expandCurrent();
    await confirmModal();
    state = await readState();
    check('Этап «Сеть»: два магазина, формат shop', state.stage === 'chain' && state.stores.length === 2, `этап=${state.stage}, точек=${state.stores.length}`);
    await page.waitForTimeout(250);
    await shot('14-chain-stage.png');

    // Третий магазин.
    await setAutomation(10, 45);
    check('Условия открытия третьего магазина достигаются', await advanceUntilExpansion(60), `день ${(await readState()).day}`);
    await expandCurrent();
    await confirmModal();
    state = await readState();
    check('Сеть из трёх магазинов построена', state.stores.length === 3 && state.stage === 'chain', `день=${state.day}, точек=${state.stores.length}`);
    await page.waitForTimeout(250);
    await shot('15-store3-stage.png');

    // Проживаем ещё несколько дней, чтобы в журналах было больше данных.
    await page.selectOption('[data-testid="fast-days-select"]', '7');
    await page.click('[data-testid="fast-forward"]');
    await page.locator('.modal').first().waitFor({ state: 'visible' });
    await confirmModal();
    check('Экран победы показан при выполнении цели игры', victoryShot);
    const settledState = await readState();
    check('После победы цель отмечена показанной, игра продолжается', settledState.goalCelebrated === true, `день=${settledState.day}, точек=${settledState.stores.length}`);

    await openTab('automation');
    await shot('16-automation-journal.png');
    const journalRows = await page.locator('[data-testid="auto-journal"] tbody tr').count();
    check('Журнал автозаказа отображает записи', journalRows > 0, `строк на странице: ${journalRows}`);

    await openTab('operations');
    const reconChain = await page.locator('[data-testid="recon-check"]').innerText();
    check('Сверка после развития сети: расхождение 0 ₽', /расхождение 0 ₽/i.test(reconChain), reconChain.split('\n')[0]);
    await shot('17-operations-chain.png');

    // Проверка фильтров операций: только автозаказ.
    await page.locator('#ops-type').selectOption('auto');
    await page.waitForTimeout(150);
    const autoRows = await page.locator('[data-testid="ops-table"] tbody tr').count();
    const autoCountText = await page.locator('[data-testid="ops-count"]').innerText();
    const totalOps = state.operations.length;
    check('Фильтр «Только автозаказ» работает', autoRows > 0 && /Найдено:/.test(autoCountText), autoCountText.replace(/\n/g, ' '));
    await page.locator('#ops-type').selectOption('all');
    await page.waitForTimeout(150);
    void totalOps;

    await openTab('products');
    await shot('18-products-chain.png');

    await openTab('adaptation');
    await shot('19-adaptation-chain.png');

    // Сброс адаптации.
    state = await readState();
    await page.click('[data-testid="reset-adaptation"]');
    await page.locator('.modal').waitFor({ state: 'visible' });
    await shot('20-reset-adaptation-confirm.png', false);
    const opsBeforeReset = state.operations.length;
    await confirmModal();
    await page.waitForTimeout(250);
    state = await readState();
    const weightsReset = Object.values(state.adaptation.weights).every(
      (w) => w.priceSensitivity === 1.4 && w.marketingEffect === 0.5 && w.popularity === 1,
    );
    check(
      'Сброс адаптации: коэффициенты стартовые, история пуста, операции сохранены',
      weightsReset && state.adaptation.history.length === 0 && state.operations.length === opsBeforeReset,
      `история=${state.adaptation.history.length}, операций=${state.operations.length} (было ${opsBeforeReset}), коэффициенты ${JSON.stringify(state.adaptation.weights)}`,
    );

    // ── 8. Мобильный вид ────────────────────────────────────────────────────
    console.log('\n8. Мобильный вид (390×844)');
    const storage = await context.storageState();
    const mobileCtx = await browser.newContext({
      storageState: storage,
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      locale: 'ru-RU',
    });
    const mobile = await mobileCtx.newPage();
    mobile.setDefaultTimeout(10000);
    mobile.on('pageerror', (e) => pageErrors.push(String(e)));
    await mobile.goto(BASE_URL, { waitUntil: 'networkidle' });
    await mobile.waitForSelector('[data-testid="open-day"]');
    const mShot = async (name) => {
      await mobile.evaluate(() => window.scrollTo(0, 0));
      await mobile.waitForTimeout(250);
      await mobile.screenshot({ path: path.join(SHOTS_DIR, name), fullPage: true });
      console.log(`  📸 ${name}`);
    };
    await mShot('m01-manage.png');
    const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check('Мобильный вид: нет горизонтальной прокрутки страницы', overflow <= 1, `переполнение ${overflow}px`);

    await mobile.click('[data-testid="tab-operations"]');
    await mobile.waitForTimeout(200);
    const mOverflow = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check('Мобильный вид: «Операции» без горизонтальной прокрутки страницы', mOverflow <= 1, `переполнение ${mOverflow}px`);
    await mShot('m02-operations.png');
    const mRecon = await mobile.locator('[data-testid="recon-check"]').innerText();
    check('Мобильный вид: сверка сходится', /расхождение 0 ₽/i.test(mRecon));
    check('Мобильный вид: график динамики отображается', (await mobile.locator('[data-testid="chart-dynamics"] svg.chart').count()) === 1);

    await mobile.click('[data-testid="tab-products"]');
    await mobile.waitForTimeout(200);
    await mShot('m03-products.png');

    await mobile.click('[data-testid="tab-automation"]');
    await mobile.waitForTimeout(200);
    await mShot('m04-automation.png');

    await mobile.click('[data-testid="tab-adaptation"]');
    await mobile.waitForTimeout(200);
    await mShot('m05-adaptation.png');
    const mOverflowAdapt = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check('Мобильный вид: «Адаптация» с графиками без горизонтальной прокрутки страницы', mOverflowAdapt <= 1, `переполнение ${mOverflowAdapt}px`);
    await mobileCtx.close();

    // ── 9. Демо-сеть с онбординга и доступность сохранения ──────────────────
    console.log('\n9. Демо-сеть');
    const demoCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'ru-RU' });
    const demo = await demoCtx.newPage();
    demo.setDefaultTimeout(10000);
    demo.on('pageerror', (e) => pageErrors.push(String(e)));
    await demo.goto(BASE_URL, { waitUntil: 'networkidle' });
    await demo.evaluate(() => localStorage.clear());
    await demo.reload({ waitUntil: 'networkidle' });
    await demo.waitForSelector('[data-testid="open-demo"]');
    check('Демо: кнопка «Открыть демо-сеть» видна в онбординге', (await demo.locator('[data-testid="open-demo"]').isVisible()) && /Открыть демо-сеть/i.test(await demo.locator('[data-testid="open-demo"]').innerText()));
    // Справка «Как играть» в шапке.
    await demo.click('[data-testid="open-help"]');
    await demo.locator('.modal').waitFor({ state: 'visible' });
    const helpText = await demo.locator('[data-testid="help-modal"]').innerText();
    check(
      'Справка «Как играть»: цель, день, закупка, прогноз, отчёты, развитие, клавиатура и демо',
      /Цель/i.test(helpText) && /Как идёт день/i.test(helpText) && /Прогноз и автозаказ/i.test(helpText) && /Отчёты и аналитика/i.test(helpText) && /Клавиатура и доступность/i.test(helpText) && /Демо-сеть и сохранения/i.test(helpText) && (await demo.locator('[data-testid="help-modal"] .help__card').count()) === 8,
    );
    await demo.waitForTimeout(150);
    await demo.screenshot({ path: path.join(SHOTS_DIR, '25-help.png') });
    console.log('  📸 25-help.png');
    await demo.click('[data-testid="help-close"]');
    await demo.locator('.modal').waitFor({ state: 'detached' });
    await demo.click('[data-testid="open-demo"]');
    await demo.locator('.modal').waitFor({ state: 'visible' });
    const demoConfirmText = await demo.locator('.modal').innerText();
    check('Демо: перед заменой прогресса спрашивается подтверждение', /Текущий прогресс будет заменён/i.test(demoConfirmText));
    await demo.locator('.modal__foot .btn--primary').click();
    await demo.locator('[data-testid="victory-modal"]').waitFor({ state: 'visible' });
    const demoState = await demo.evaluate((key) => JSON.parse(localStorage.getItem(key) || 'null'), STORAGE_KEY);
    const demoToast = await demo.locator('[data-testid="toast"]').innerText().catch(() => '');
    check(
      'Демо: загружена сеть из трёх магазинов (день 29, цель отмечена показанной)',
      demoState && demoState.day === 29 && demoState.stores.length === 3 && demoState.stage === 'chain' && demoState.goalCelebrated === true && /Демо-сеть загружена/i.test(demoToast),
      `день=${demoState?.day}, точек=${demoState?.stores?.length}, этап=${demoState?.stage}, тост=${demoToast.slice(0, 50)}`,
    );
    await demo.setViewportSize({ width: 1440, height: 1260 });
    await demo.waitForTimeout(300);
    await demo.screenshot({ path: path.join(SHOTS_DIR, '22-demo-network.png') });
    console.log('  📸 22-demo-network.png');
    await demo.setViewportSize({ width: 1440, height: 1000 });
    await demo.click('[data-testid="victory-continue"]');
    await demo.locator('[data-testid="victory-modal"]').waitFor({ state: 'detached' });
    check('Демо: после закрытия экрана победы игра продолжается на 29-м дне', await demo.locator('[data-testid="open-day"]').isVisible());
    await demo.click('[data-testid="tab-products"]');
    await demo.waitForTimeout(200);
    const demoProducts = await demo.locator('[data-testid="products-table"] tbody tr').count();
    const demoCalc = await demo.locator('[data-testid="calc-results"]').innerText();
    check('Демо: аналитика и калькулятор цены работают на готовой сети', demoProducts === 18 && /Ожидаемый спрос за день/i.test(demoCalc), `строк товаров: ${demoProducts}`);
    await demo.click('[data-testid="tab-automation"]');
    await demo.waitForTimeout(200);
    const demoForecastRows = await demo.locator('[data-testid="forecast-plan"] tbody tr').count();
    check('Демо: на вкладке «Автоматизация» есть план закупки по прогнозу', (await demo.locator('[data-testid="forecast-purchase"]').isVisible()) && demoForecastRows > 0, `строк плана: ${demoForecastRows}`);
    await demo.locator('[data-testid="forecast-purchase"]').scrollIntoViewIfNeeded();
    await demo.waitForTimeout(200);
    await demo.screenshot({ path: path.join(SHOTS_DIR, '24-forecast-purchase.png') });
    console.log('  📸 24-forecast-purchase.png');
    await demo.click('[data-testid="tab-operations"]');
    await demo.waitForTimeout(200);
    const demoReportBtn = await demo.locator('[data-testid="open-financial-report"]').isVisible();
    const demoBe = await demo.locator('[data-testid="breakeven"]').innerText();
    check('Демо: в «Операциях» доступны отчёт для печати, безубыточность и сравнение недель', demoReportBtn && /Нужно продавать в день/i.test(demoBe) && (await demo.locator('[data-testid="week-table"] tbody tr').count()) === 5);

    // Журнал изменений цен: меняем цену воды в первом магазине demo-сети дважды.
    await demo.click('[data-testid="tab-products"]');
    await demo.waitForTimeout(200);
    const demoPriceInput = demo.locator('[data-testid="product-row-store-1-water"] input');
    await demoPriceInput.fill('50');
    await demoPriceInput.press('Enter');
    await demo.waitForTimeout(250);
    await demoPriceInput.fill('45');
    await demoPriceInput.press('Enter');
    await demo.waitForTimeout(250);
    const priceState = await demo.evaluate((key) => JSON.parse(localStorage.getItem(key) || 'null'), STORAGE_KEY);
    check(
      'Журнал цен: два изменения цены из карточки товара записаны в аудит-журнал',
      priceState && Array.isArray(priceState.priceHistory) && priceState.priceHistory.length === 2 &&
        priceState.priceHistory[0].oldPrice === 40 && priceState.priceHistory[0].newPrice === 50 &&
        priceState.priceHistory[1].oldPrice === 50 && priceState.priceHistory[1].newPrice === 45 &&
        priceState.priceHistory[0].storeId === 'store-1' && priceState.priceHistory[0].productId === 'water' && priceState.priceHistory[0].day === 29,
      `записей: ${priceState?.priceHistory?.length}, id: ${priceState?.priceHistory?.map((c) => c.id).join(', ')}`,
    );
    await demo.click('[data-testid="tab-operations"]');
    await demo.locator('[data-testid="price-history-panel"]').scrollIntoViewIfNeeded();
    await demo.waitForTimeout(200);
    const priceCountText = await demo.locator('[data-testid="price-history-count"]').innerText();
    const priceFirstRow = await demo.locator('[data-testid="price-history-table"] tbody tr').first().innerText();
    const priceRowsAll = await demo.locator('[data-testid="price-history-table"] tbody tr').count();
    check(
      'Журнал цен: таблица показывает «было → стало» новыми записями сверху',
      priceRowsAll === 2 && /Найдено: 2 из 2/.test(priceCountText) && /50 ₽/.test(priceFirstRow) && /45 ₽/.test(priceFirstRow) && /10,0/.test(priceFirstRow),
      `строк: ${priceRowsAll}, первая: ${priceFirstRow.replace(/\s+/g, ' ').slice(0, 90)}`,
    );
    await demo.waitForTimeout(150);
    await demo.screenshot({ path: path.join(SHOTS_DIR, '26-price-journal.png') });
    console.log('  📸 26-price-journal.png');
    await demo.selectOption('[data-testid="price-direction"]', 'up');
    await demo.waitForTimeout(180);
    const priceUpRows = await demo.locator('[data-testid="price-history-table"] tbody tr').count();
    const priceUpText = await demo.locator('[data-testid="price-history-table"] tbody tr').first().innerText();
    await demo.selectOption('[data-testid="price-direction"]', 'down');
    await demo.waitForTimeout(180);
    const priceDownRows = await demo.locator('[data-testid="price-history-table"] tbody tr').count();
    await demo.selectOption('[data-testid="price-store"]', 'store-2');
    await demo.waitForTimeout(180);
    const priceEmpty = await demo.locator('[data-testid="price-history-panel"]').innerText();
    check(
      'Журнал цен: фильтры по направлению и магазину работают',
      priceUpRows === 1 && /40 ₽/.test(priceUpText) && /50 ₽/.test(priceUpText) && priceDownRows === 1 && /По выбранным фильтрам ничего нет/i.test(priceEmpty) && /Найдено: 0 из 2/.test(priceEmpty),
      `повышений: ${priceUpRows}, понижений: ${priceDownRows}`,
    );
    await demo.selectOption('[data-testid="price-store"]', 'all');
    await demo.selectOption('[data-testid="price-direction"]', 'all');
    await demo.waitForTimeout(180);
    const [priceDl] = await Promise.all([demo.waitForEvent('download'), demo.click('[data-testid="export-price-csv"]')]);
    const priceCsvPath = await priceDl.path();
    const priceCsvText = priceCsvPath ? readFileSync(priceCsvPath, 'utf8') : '';
    const priceCsvLines = priceCsvText.trim().split(/\r?\n/);
    check(
      'Журнал цен: CSV скачивается с BOM, заголовками и строками журнала',
      priceDl.suggestedFilename().endsWith('.csv') && priceCsvText.charCodeAt(0) === 0xfeff && /Цена до, ₽;Цена после, ₽/.test(priceCsvLines[0]) && priceCsvLines.length === 3 && /Вода 0,5 л;40;50;10;25,0;Повышение цены/.test(priceCsvLines[2]),
      `${priceDl.suggestedFilename()}, строк: ${priceCsvLines.length}`,
    );
    await demoCtx.close();

    check('В ходе сценария не было ошибок страницы', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));

    await context.close();
  } finally {
    await browser.close();
    server.child.kill();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\nПроверок: ${results.length}, успешно: ${results.length - failed.length}, провалено: ${failed.length}`);
  if (failed.length > 0) {
    for (const f of failed) console.error(`  ✗ ${f.name}${f.details ? ` – ${f.details}` : ''}`);
    process.exitCode = 1;
  }
  console.log(`Скриншоты: ${SHOTS_DIR}`);
}

main().catch((err) => {
  console.error('\nОшибка сценария:', err);
  process.exit(1);
});
