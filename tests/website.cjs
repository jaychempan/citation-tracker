// Serve the repository root locally after running scripts/prepare-site.py.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.SITE_URL || 'http://127.0.0.1:8871/output/site/';
const version = require('../package.json').version;

async function run(browser) {
  const context = await browser.newContext({ locale: 'zh-CN', reducedMotion: 'reduce', acceptDownloads: true });
  context.setDefaultTimeout(6500);
  const errors = [];
  const origin = new URL(base).origin;
  await context.route('**/*', route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    errors.push(route.request().url());
    return route.abort();
  });
  context.on('page', page => {
    page.on('pageerror', err => errors.push(err.message));
    page.on('response', res => { if (res.status() >= 400) errors.push(res.url()); });
  });
  const page = await context.newPage();
  await page.goto(base);
  const sample = page.frameLocator('#livePreview');
  const app = selector => sample.locator(selector);
  await app('#profiles .profile-card').first().waitFor();
  assert.equal(await app('#totalValue').innerText(), '12,486');
  assert.equal(await app('html').getAttribute('data-theme'), 'blue');
  assert.equal(await app('.profile-card .avatar img').count(), 2);
  await app('#heroPortrait .avatar-button').click();
  await app('#avatarDialog').waitFor();
  await app('#avatarMonogram').click();
  await app('#avatarSave').click();
  assert.equal(await app('#heroPortrait .avatar').innerText(), 'LC');
  await app('#heroPortrait .avatar-button').click();
  await app('#avatarAuto').click();
  await app('#avatarSave').click();
  await app('#heroPortrait img').waitFor();
  await app('#insightsTab').click();
  await app('#compareButton').click();
  assert.deepEqual(await app('.compare-readout strong').allTextContents(), ['2,653', '502']);
  await app('#compareRelative').click();
  await app('.compare-hit').first().click();
  assert.equal(await app('.compare-readout strong').last().innerText(), '—');
  await app('#compareButton').click();
  await app('#profilesTab').click();
  for (const theme of ['blue', 'ocean', 'forest', 'violet', 'rose', 'graphite']) {
    await page.locator('[data-preview-theme="' + theme + '"]').click();
    await app('html[data-theme="' + theme + '"]').waitFor();
    assert.equal(await page.locator('.theme-picker [aria-pressed=true]').count(), 1);
    assert.ok(await page.locator('.theme-picker [aria-pressed=true]').getAttribute('aria-label'));
  }
  await page.locator('#previewAppearance').selectOption('dark');
  await app('html[data-appearance=dark]').waitFor();
  const policy = await context.newPage();
  await policy.emulateMedia({ colorScheme: 'light' });
  await policy.goto(base + 'privacy.html');
  await policy.locator('html[data-theme=graphite][data-appearance=dark]').waitFor();
  assert.equal(await policy.locator('meta[name=theme-color]').getAttribute('content'), '#101520');
  await page.bringToFront();
  await app('#themeButton').click();
  await app('[name=density][value=relaxed]').click();
  await page.locator('.preview-wrap[data-density="relaxed"]').waitFor();
  assert.equal(await page.locator('#livePreview').evaluate(el => el.clientHeight), 550);
  await app('[name=density][value=compact]').click();
  await page.locator('.preview-wrap[data-density="compact"]').waitFor();
  assert.equal(await page.locator('#livePreview').evaluate(el => el.clientHeight), 480);
  await app('[name=accent][value=forest]').click();
  await page.locator('[data-preview-theme="forest"][aria-pressed="true"]').waitFor();
  await app('[name=appearance][value=light]').click();
  await page.locator('html[data-appearance="light"]').waitFor();
  await policy.locator('html[data-theme=forest][data-appearance=light]').waitFor();
  assert.equal(await policy.locator('meta[name=theme-color]').getAttribute('content'), '#f6f8fd');
  await policy.close();
  await page.emulateMedia({ forcedColors: 'active' });
  const sampleColors = await app('#themePanel .swatches span').evaluateAll(nodes => nodes.map(el => getComputedStyle(el).backgroundColor));
  assert.equal(new Set(sampleColors).size, 6);
  assert.deepEqual(await page.locator('.theme-picker button').evaluateAll(nodes =>
    nodes.map(el => getComputedStyle(el, '::before').backgroundColor)), sampleColors);
  await page.emulateMedia({ forcedColors: 'none' });
  await page.keyboard.press('Escape');
  await page.locator('#previewAppearance').selectOption('system');
  await app('html[data-appearance=system]').waitFor();
  await app('#themeButton').click();
  await app('#generalTab').click();
  await app('#languageButton').selectOption('en');
  await app('#settingsBack').click();
  await page.locator('html[lang="en"]').waitFor();
  await app('#changedButton').click();
  assert.equal(await app('.paper-item').count(), 3);
  await app('.favorite-button').first().click();
  assert.equal(await app('#favoriteCount').innerText(), '2');
  await app('#favoritesOnly').click();
  assert.equal(await app('.paper-item').count(), 2);
  await app('#paperSearch').fill('Learning');
  const firstPaper = await app('.paper-item').first().elementHandle();
  await page.locator('[data-preview-theme="blue"]').click();
  await app('html[data-theme="blue"]').waitFor();
  assert.equal(await firstPaper.evaluate(el => el.isConnected), true, 'a palette change preserves the list in place');
  await page.locator('[data-preview-theme="forest"]').click();
  await app('html[data-theme="forest"]').waitFor();
  const [filtered] = await Promise.all([context.waitForEvent('page'), app('#workspaceLink').click()]);
  await filtered.locator('body.wide #favoritesOnly[aria-pressed=true]').waitFor({ timeout: 5000 });
  assert.equal(await filtered.locator('#favoriteCount').innerText(), '2');
  assert.equal(await filtered.locator('#paperSearch').inputValue(), 'Learning');
  assert.equal(await filtered.locator('.paper-item').count(), 1);
  assert.equal(filtered.url().includes('Learning'), false);
  assert.equal(filtered.url().includes('resume'), false);
  await filtered.close();
  await app('#paperSearch').fill('');
  await app('.paper-history').first().click();
  assert.equal(await app('.activity-item').count(), 2);
  await app('#activityRange').selectOption('7');
  assert.equal(await app('.activity-item').count(), 1);
  await app('#backToPapers').click();
  assert.equal(await app('.paper-item').count(), 2);
  await app('#activityTab').click();
  await app('#byPaper').click();
  assert.equal(await app('.paper-group').count(), 8);
  assert.equal(await app('.paper-group .event-delta').first().innerText(), '+11');
  await app('.paper-group summary').first().click();
  await app('.group-history').waitFor();
  assert.equal(await app('.group-history li').count(), 2);
  assert.equal(await app('.event-star').getAttribute('aria-pressed'), 'true');
  await app('.event-star').click();
  assert.equal(await app('#favoriteCount').innerText(), '1');
  await app('#undoButton').click();
  assert.equal(await app('.event-star').getAttribute('aria-pressed'), 'true');
  assert.equal(await app('#favoriteCount').innerText(), '2');
  await app('.paper-group .event-read').click();
  assert.equal(await app('#unreadCount').innerText(), '2');
  await app('#undoButton').click();
  assert.equal(await app('#unreadCount').innerText(), '3');
  await app('#byTime').click();
  await app('#activityRange').selectOption('7');
  assert.equal(await app('.activity-item').count(), 5);
  assert.equal(await app('.daily-bar').count(), 7);
  await app('.daily-bar').last().click();
  assert.equal(await app('.activity-item').count(), 3);
  assert.match(await app('#activityTotals').innerText(), /7 citations gained/);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  assert.equal(await app('.activity-item').count(), 1);
  assert.match(await app('#activityTotals').innerText(), /3 citations gained/);
  await page.keyboard.press('Enter');
  assert.equal(await app('.activity-item').count(), 5);
  assert.equal(await app('.daily-bar[aria-pressed=true]').count(), 0);
  assert.equal(await app('.daily-bar[tabindex="0"]').count(), 1);
  assert.match(await app('#dayReadout').innerText(), /Select a bar/);
  await page.keyboard.press('Enter');
  await app('#allDays').click();
  assert.equal(await app('.activity-item').count(), 5);
  await app('#activityRange').selectOption('30');
  assert.equal(await app('.daily-bar').count(), 30);
  assert.equal(await app('.activity-item').count(), 8);
  await app('#activityRange').selectOption('7');
  await app('#activityFavorites').click();
  assert.equal(await app('.activity-item').count(), 2);
  await app('#activityFavorites').click();
  assert.equal(await app('.activity-item').count(), 5);
  await app('#markRead').click();
  await app('#unreadCount').waitFor({ state: 'hidden' });
  await app('.activity-item summary').first().click();
  await page.locator('.lang-toggle').click();
  await app('html[lang="zh-CN"] .activity-item[open]').waitFor();
  assert.equal(await app('#activityRange').inputValue(), '7');

  const [expanded] = await Promise.all([context.waitForEvent('page'), page.locator('#fullDemo').click()]);
  await expanded.locator('body.wide .annual-column').first().waitFor();
  assert.equal(await expanded.locator('html').getAttribute('lang'), 'zh-CN');
  assert.equal(await expanded.locator('html').getAttribute('data-theme'), 'forest');
  for (const [width, height] of [[850, 640], [900, 720], [850, 742], [1024, 660], [1280, 720], [1366, 768], [1280, 850]]) {
    await expanded.setViewportSize({ width, height });
    await expanded.evaluate(() => document.fonts.ready);
    assert.ok(await expanded.evaluate(() => {
      const mid = id => {
        const { top, height } = document.getElementById(id).getBoundingClientRect();
        return top + height / 2;
      };
      return Math.abs(mid('totalDelta') - mid('totalValue')) < 2;
    }), 'the gain fits beside the total at ' + width + '×' + height);
    assert.ok(await expanded.evaluate(() => {
      const bottom = selector => document.querySelector(selector).getBoundingClientRect().bottom;
      return bottom('.profile-card:last-child .profile-tools') <= bottom('.overview') + 1;
    }), 'both profiles fit at ' + width + '×' + height);
    if (height >= 660) {
      assert.ok(await expanded.evaluate(() => {
        const bottom = selector => document.querySelector(selector).getBoundingClientRect().bottom;
        return bottom('.radar-values') <= bottom('#insightsView') + 1;
      }), 'all the radar metrics fit at ' + width + '×' + height);
    }
  }
  await expanded.close();

  // Exercise both copy outcomes without writing to the host clipboard.
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
    configurable: true, value: { writeText: async value => { window.lastCopied = value; } }
  }));
  await page.locator('#copyAddress').click();
  assert.equal(await page.evaluate(() => window.lastCopied), 'chrome://extensions');
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('Unavailable'); }; });
  await page.locator('#copyAddress').click();
  assert.equal(await page.evaluate(() => window.getSelection().toString()), 'chrome://extensions');

  for (const selector of ['.hero .button[download]', '.install .checksum']) {
    const [file] = await Promise.all([page.waitForEvent('download'), page.locator(selector).click()]);
    assert.ok(file.suggestedFilename().includes('citation-tracker-' + version + '.zip'));
    assert.equal(await file.failure(), null);
  }

  for (const [language, colorScheme] of [['zh-CN', 'light'], ['en', 'dark']]) {
    await page.emulateMedia({ colorScheme });
    if (await page.locator('html').getAttribute('lang') !== language) await page.locator('.lang-toggle').click();
    for (const width of [320, 360, 390, 540, 768, 850, 860, 1024, 1366, 1600]) {
      await page.setViewportSize({ width, height: 810 });
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, language + ' at ' + width);
      const overflow = await app('main').evaluate(main => main.scrollWidth - main.clientWidth);
      assert.equal(overflow, 0, 'Preview overflow at ' + width);
    }
    await page.locator('#workspaceShot').scrollIntoViewIfNeeded();
    await page.waitForFunction(() => [...document.images].every(img => img.complete && img.naturalWidth));
  }

  await page.setViewportSize({ width: 375, height: 730 });
  for (const url of [base, base + 'privacy.html']) {
    await page.goto(url);
    const toggle = page.locator('.nav-toggle');
    assert.equal(await toggle.locator('span').count(), 3);
    await toggle.click();
    assert.equal(await page.locator('.nav-links').isVisible(), true);
    await page.keyboard.press('Escape');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.evaluate(() => document.activeElement.className), 'nav-toggle');
    await page.locator('.lang-toggle').click();
    await toggle.click();
    await page.locator('.nav-links a').first().click();
    await page.locator('.nav-links').waitFor({ state: 'hidden' });
  }
  const staticPage = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 320, height: 740 } });
  await staticPage.goto(base);
  assert.ok(await staticPage.locator('#productPreview').isVisible());
  assert.ok(await staticPage.locator('.hero .button[download]').isVisible());
  assert.equal(await staticPage.evaluate(() => document.documentElement.scrollWidth), 320);
  await staticPage.close();
  const offline = await browser.newPage({ locale: 'zh-CN', offline: true });
  offline.setDefaultTimeout(5000);
  offline.on('pageerror', err => errors.push(err.message));
  offline.on('request', req => {
    if (/^https?:/.test(req.url())) errors.push(req.url());
  });
  await offline.goto(pathToFileURL(path.join(__dirname, '../output/citation-tracker-demo.html')).href);
  await offline.locator('body.wide .annual-column').first().waitFor();
  assert.ok(await offline.evaluate(async () => {
    const faces = await document.fonts.load('550 13px "Noto Sans SC"', '收藏管理粘贴导出');
    return faces.length > 0 && faces.every(face => face.status === 'loaded');
  }), 'Offline preview loads the embedded Chinese interface font');
  assert.equal(await offline.locator('.app-bar .own-badge').innerText(), '示例数据');
  assert.ok(await offline.locator('#papersTab svg use').evaluate(el => el.getBBox().width > 0));
  assert.equal(await offline.locator('.annual-value').nth(8).innerText(), '2,653');
  await offline.locator('#papersTab').click();
  await offline.locator('#paperSearch').fill('visual Chen');
  assert.equal(await offline.locator('.paper-item').count(), 2);
  await offline.locator('#themeButton').click();
  await offline.locator('#generalTab').click();
  await offline.locator('#languageButton').selectOption('en');
  await offline.locator('#settingsClose').click();
  assert.equal(await offline.locator('.app-bar .own-badge').innerText(), 'Sample data');
  await offline.close();

  const compact = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1120, height: 740 } });
  compact.on('pageerror', error => errors.push(error.message));
  await compact.route(/^https?:/, route => { errors.push(route.request().url()); return route.abort(); });
  await compact.goto(pathToFileURL(path.join(__dirname, '../output/citation-tracker-popup.html')).href);
  await compact.locator('.profile-card').first().waitFor();
  const size = () => compact.locator('body').evaluate(el => [el.offsetWidth, el.offsetHeight]);
  assert.deepEqual(await size(), [368, 480]);
  await compact.locator('#heroPortrait .avatar-button').click();
  await compact.locator('#avatarMonogram').click();
  await compact.locator('#avatarText').fill('小林');
  await compact.locator('[name=avatarColor][value=rose]').click();
  await compact.locator('#avatarSave').click();
  assert.equal(await compact.locator('#heroPortrait .avatar[data-tone="rose"]').innerText(), '小林');
  await compact.locator('#summaryBars > span').nth(8).click();
  assert.match(await compact.locator('.annual-readout').innerText(), /2,653/);
  await compact.locator('#compareButton').click();
  assert.equal(await compact.locator('#insightsPortrait .avatar').innerText(), '小林');
  await compact.reload();
  await compact.locator('#heroPortrait img').waitFor();
  assert.equal(await compact.locator('#heroPortrait .avatar[data-tone="rose"]').count(), 0);
  await compact.locator('#themeButton').click();
  await compact.locator('[name=density][value=relaxed]').click();
  assert.deepEqual(await size(), [412, 550]);
  await compact.locator('#showAvatars').click();
  await compact.locator('#settingsBack').click();
  assert.equal(await compact.locator('.own-card .avatar').isVisible(), false);
  const [wider] = await Promise.all([compact.waitForEvent('popup'), compact.locator('#workspaceLink').click()]);
  await wider.locator('body.wide #insightsView').waitFor({ timeout: 5000 });
  await wider.close();
  await compact.close();
  assert.deepEqual(errors, []);
  await context.close();
  console.log('Site passed bilingual responsive layouts, live demo, expanded preview, downloads, mobile navigation and static fallback.');
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  try { await run(browser); } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
