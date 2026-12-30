// Use the real popup with a fixed clock and the sample data from the public demo.
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const base = process.env.PREVIEW_URL || 'http://127.0.0.1:8871/tests/popup-preview.html';
const themes = ['blue', 'ocean', 'forest', 'violet', 'rose', 'graphite'];
const output = path.join(root, 'output');

async function compareThemes(browser, samples) {
  const page = await browser.newPage({ viewport: { width: 848, height: 980 }, deviceScaleFactor: 1.5 });
  const rows = themes.map(theme => {
    const { name, color, light, dark } = samples[theme];
    return `<strong><i style="background:${color}"></i>${name}</strong><img src="${light}"><img src="${dark}">`;
  });
  await page.setContent(`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
    <style>
      * { box-sizing: border-box; }
      body { margin: 0; display: grid; grid-template-columns: 76px 338px 338px; gap: 14px 16px;
        padding: 24px 32px 32px; align-items: center; color: #18233c; font: 16px system-ui, sans-serif; }
      header { grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between; }
      b { font-size: 23px; letter-spacing: -.6px; } small { color: #566580; }
      strong { display: flex; align-items: center; gap: 9px; font-weight: 600; }
      i { width: 17px; height: 17px; border-radius: 50%; }
      img { width: 338px; display: block; border-radius: 8px; }
    </style><body>
    <header><b>Citation Tracker</b><small>v${require('../package.json').version}</small></header>
    <small>主题色</small><strong>浅色</strong><strong>深色</strong>${rows.join('')}
  </body></html>`);
  await page.evaluate(() => Promise.all([...document.images].map(image => image.decode())));
  await page.locator('body').screenshot({ path: path.join(output, 'citation-tracker-themes.png') });
  await page.close();
}

async function compareViews(browser, labels, name) {
  const page = await browser.newPage({ viewport: { width: 792, height: 520 } });
  const images = labels.map(label =>
    '<img alt="" src="data:image/png;base64,' + fs.readFileSync(path.join(output, 'citation-tracker-' + label + '.png')).toString('base64') + '">');
  await page.setContent('<!doctype html><style>body { background:#f2f4f8; margin:20px; display:flex; gap:16px }' +
    'img { display:block; width:368px; height:480px; border-radius:10px; box-shadow:0 0 0 1px #15244912,0 5px 12px #15244909 }</style>' + images.join(''));
  await page.evaluate(() => Promise.all([...document.images].map(image => image.decode())));
  await page.screenshot({ path: path.join(output, 'citation-tracker-' + name + '.png') });
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const errors = [];
  const samples = {};
  fs.mkdirSync(output, { recursive: true });
  try {
    for (const wide of [false, true]) {
      const page = await browser.newPage({
        viewport: wide ? { width: 1280, height: 850 } : { width: 368, height: 480 },
        deviceScaleFactor: wide ? 1 : 2, timezoneId: 'Asia/Shanghai', reducedMotion: 'reduce'
      });
      page.on('pageerror', error => errors.push(error.message));
      await page.clock.setFixedTime(new Date('2026-12-29T10:42:00Z'));
      for (const colorScheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme });
        for (const theme of themes) {
          for (const lang of ['zh', 'en']) {
            const query = new URLSearchParams({ lang, mode: 'showcase', theme });
            if (wide) query.set('workspace', '1');
            await page.goto(base + '?' + query);
            await page.waitForSelector('.profile-card', { timeout: 6000 });
            await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map(image => image.decode())]));
            const group = wide ? 'workspace' + (theme === 'blue' ? '' : '-' + theme) : theme;
            const name = group + (colorScheme === 'dark' ? '-dark' : '') + '-' + lang + (wide ? '' : '@2x') + '.png';
            await page.screenshot({ path: path.join(root, 'website/screenshots', name) });
            if (!wide && lang === 'zh') {
              const swatch = page.locator('[name=accent]:checked');
              samples[theme] ||= {
                name: await swatch.getAttribute('aria-label'),
                color: await swatch.evaluate(input => getComputedStyle(input.nextElementSibling).backgroundColor)
              };
              const summary = await page.locator('.summary-block').screenshot();
              samples[theme][colorScheme] = 'data:image/png;base64,' + summary.toString('base64');
              if (theme === 'blue' && colorScheme === 'light') {
                const capture = async (target, label) => {
                  await page.mouse.move(1, 1);
                  await target.screenshot({ path: path.join(output, 'citation-tracker-' + label + '.png'), scale: 'css' });
                };
                await capture(page, 'compact');
                await page.locator('#heroPortrait .avatar-button').click();
                await capture(page, 'avatar');
                await page.locator('#avatarMonogram').click();
                await page.fill('#avatarText', '小林');
                await page.click('[name=avatarColor][value=violet]');
                await capture(page, 'monogram');
                await page.locator('#avatarCancel').click();
                await page.locator('#insightsTab').click();
                await page.locator('#compareButton').click();
                await capture(page, 'compare');
                await page.locator('#compareRelative').click();
                await capture(page, 'relative');
                await page.locator('#compareButton').click();
                await page.locator('#profilesTab').click();
                await page.locator('#themeButton').click();
                await capture(page, 'appearance');
                await capture(page.locator('#themePanel'), 'theme-picker');
                await page.locator('#accountsTab').click();
                await capture(page, 'profiles');
                await page.locator('#generalTab').click();
                await capture(page, 'general');
                await page.locator('#settingsBack').click();
                for (const limited of [false, true]) {
                  await page.evaluate(limited => {
                    const error = CitationI18n.messages[limited ? 'rateLimited' : 'browserVerification'][0];
                    renderState({
                      ...currentState, lastUpdateError: error, lastAttemptedAt: new Date().toISOString(),
                      syncNotBefore: limited ? Date.now() + 3600000 : null,
                      citationProfiles: orderedProfiles.map(profile => ({
                        ...profile, error, articlesComplete: false, lastSyncedAt: currentState.lastUpdated
                      }))
                    });
                  }, limited);
                  await capture(page, limited ? 'limited' : 'verification');
                }
              }
            }
            console.log(name);
          }
        }
      }
      await page.close();
    }
    if (errors.length) throw new Error(errors.join('\n'));
    await compareThemes(browser, samples);
    await compareViews(browser, ['compact', 'appearance'], 'preview');
    await compareViews(browser, ['avatar', 'compare'], 'personal');
    await compareViews(browser, ['avatar', 'monogram'], 'portraits');
    await compareViews(browser, ['verification', 'limited'], 'sync');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
