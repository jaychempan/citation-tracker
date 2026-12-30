// Optional end-to-end smoke test. Run with Playwright and a Chromium browser
// supporting Extensions.loadUnpacked. No user profile or live Scholar data is used.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const version = require('../package.json').version;
const archive = path.join(root, 'website/downloads', 'citation-tracker-' + version + '.zip');

const previousVersion = ['1.9', '1.8', '1.7', '1.6', '1.4', '1.3'].find(value => process.argv.includes('--upgrade-' + value))?.concat('.0') || '1.5.0';
const upgrade = process.argv.includes('--upgrade') || previousVersion !== '1.5.0';
const oldSources = {
  '1.3.0': '013021b5315737a5ee0274c6239aceb42d4ca2da',
  '1.4.0': '079e862d8d2da2e9fdee567166de50afb417d138'
};
const predatesFavorites = previousVersion === '1.5.0' || Boolean(oldSources[previousVersion]);

async function mockScholar(worker) {
  await worker.evaluate(() => {
    globalThis.checkNumber = 0;
    globalThis.accessTest = null;
    globalThis.requests = [];
    globalThis.photoRequests = [];
    globalThis.photoRevisions = { me: 5, peer: 5 };
    globalThis.fetch = async (url, options) => {
      const profile = new URL(url).searchParams.get('user');
      const revision = globalThis.photoRevisions[profile];
      if (new URL(url).searchParams.get('view_op') === 'view_photo') {
        globalThis.photoRequests.push([profile, options.credentials, options.redirect, options.referrerPolicy]);
        if (revision === 7) return new Response('<html>Unavailable</html>', { headers: { 'Content-Type': 'text/html' } });
        const canvas = new OffscreenCanvas(128, 164);
        const pen = canvas.getContext('2d');
        pen.fillStyle = revision === 6 ? '#ffcabc' : profile === 'me' ? '#3454d6' : '#7234b1';
        pen.fillRect(0, 0, 128, 164);
        return new Response(await canvas.convertToBlob());
      }
      globalThis.requests.push(profile);
      if (globalThis.checkNumber === -1) throw new Error('Offline');
      if (globalThis.accessTest === 'redirect') return { type: 'opaqueredirect', status: 0 };
      if (globalThis.accessTest === 'verifyPeer' && profile === 'peer') return new Response('<html>unusual traffic</html>');
      if (globalThis.accessTest === 'limit') return new Response('', { status: 429, headers: { 'Retry-After': '3600' } });
      const own = profile === 'me';
      const gain = globalThis.checkNumber > 0 ? globalThis.checkNumber * (own ? 3 : 2) : 0;
      const name = own ? 'Alex Chen' : 'Rae Patel';
      const rows = Array.from({ length: own ? 24 : 1 }, (_, i) => {
        const title = i === 0 ? 'Citations, &quot;quoted&quot; ' + name
          : i === 1 ? '=1+1' : 'Study ' + i + ' ' + 'A'.repeat(i === 3 ? 140 : 0);
        return '<tr class="gsc_a_tr"><td><a class="gsc_a_at" href="/citations?user=' + profile +
          '&amp;citation_for_view=' + profile + ':p' + i + '">' + title + '</a>' +
          '<div class="gs_gray">' + name + '</div><div class="gs_gray">Test Journal</div></td>' +
          '<td><a class="gsc_a_ac" href="/scholar?cites=' + i + '">' + (i === 0 ? 30 + gain : 1) +
          '</a></td><td class="gsc_a_y">2025</td></tr>';
      });
      const history = Array.from({ length: 15 }, (_, i) => '<span class="gsc_g_t">' +
        (new Date().getFullYear() - 14 + i) + '</span><span class="gsc_g_al">' + (i + 1) + '</span>');
      const photoSrc = revision === null ? '/citations/images/avatar_scholar_128.png' :
        '/citations?view_op=view_photo&amp;user=' + profile + '&amp;citpid=' + revision;
      const html = '<img id="gsc_prf_pup-img" src="' + photoSrc + '">' +
        '<div id="gsc_prf_in">' + name + '</div><table><tr><td>Citations</td><td>' +
        ((own ? 53 : 30) + gain) + '</td></tr><tr><td>h-index</td><td>1</td></tr>' +
        '<tr><td>i10-index</td><td>1</td></tr>' + rows.join('') +
        '</table>' + history.join('') + '<button id="gsc_bpf_more" disabled>More</button>';
      return { ok: true, text: async () => html };
    };
  });
}

// The host resolver is disabled. All tab navigations below are local fixtures,
// and the worker gets synthetic responses from mockScholar.
async function checkAutoResume(context, worker, url) {
  await mockScholar(worker);
  // Backdate the previous attempt. Chrome should wake the extension on a
  // real alarm once, with no extension UI present and no live requests.
  const catchUp = await worker.evaluate(async () => {
    await chrome.storage.local.clear();
    const previous = new Date(Date.now() - 3600000).toISOString();
    await chrome.storage.local.set({ syncInterval: 0, ownScholarId: 'me', scholarIds: ['me'], lastAttemptedAt: previous });
    const until = async (predicate, timeout) => {
      const start = Date.now();
      while (Date.now() - start < timeout) {
        if (await predicate()) return;
        await new Promise(resolve => setTimeout(resolve, 80));
      }
      throw new Error('Timed out waiting for auto sync');
    };
    const alarm = () => chrome.alarms.get('periodicUpdate');
    await until(async () => !await alarm(), 2500);
    const manualCount = globalThis.requests.length;
    await chrome.storage.local.set({ syncInterval: 30 });
    await until(async () => (await alarm())?.periodInMinutes === 30, 2500);
    await until(async () => (await chrome.storage.local.get('ownCitationTotal')).ownCitationTotal === 53, 40000);
    await until(async () => (await alarm())?.scheduledTime > Date.now() + 29 * 60000, 2500);
    return { manualCount, automatic: [...globalThis.requests] };
  });
  assert.deepEqual(catchUp, { manualCount: 0, automatic: ['me'] });
  console.log('Chrome alarm caught up a missed check once with the popup closed.');
  await worker.evaluate(async () => {
    await chrome.storage.local.clear();
    await chrome.storage.session.clear();
    await chrome.storage.local.set({ uiLanguage: 'zh-CN', syncInterval: 30 });
    await handleMessage({ type: 'saveScholarConfig', ownScholarId: 'me', trackedScholarIds: ['peer'] });
    globalThis.checkNumber = 1;
    globalThis.accessTest = 'redirect';
    await handleMessage({ type: 'refreshCitations' });
  });
  const state = () => worker.evaluate(() => chrome.storage.local.get(['citationProfiles', 'lastUpdateError',
    'ownCitationTotal', 'syncNotBefore', 'lastAttemptedAt', 'articleCitationEvents']));
  const requests = () => worker.evaluate(() => globalThis.requests.length);
  const cached = await state();
  assert.equal(cached.ownCitationTotal, 53);
  assert.match(cached.lastUpdateError, /redirected/);
  const before = await requests();
  const origin = 'https://scholar.google.com';
  let pending = true;
  await context.route(origin + '/**', async route => {
    const target = new URL(route.request().url());
    if (pending && target.pathname === '/citations' && target.searchParams.get('user') === 'me') {
      // Client-side navigation keeps the entire redirect inside the route fixture.
      await route.fulfill({ contentType: 'text/html', body: '<script>location.replace("/sorry/index")</script>' });
    } else {
      await route.fulfill({ contentType: 'text/html', body: '<html><title>Local fixture</title></html>' });
    }
  });
  const popup = await context.newPage();
  await popup.goto(url);
  await popup.locator('#verifyLink').waitFor({ timeout: 5000 });
  assert.equal(new URL(await popup.locator('#verifyLink').getAttribute('href')).searchParams.get('user'), 'me');
  assert.match(await popup.locator('#accessDetail').innerText(), /自动同步/);
  const [normalTab] = await Promise.all([
    context.waitForEvent('page'), popup.locator('#verifyLink').click()
  ]);
  await normalTab.waitForURL('**/sorry/index', { timeout: 5000 });
  assert.equal(await normalTab.title(), 'Local fixture');
  await popup.close();
  await normalTab.goto(origin + '/citations?user=other');
  await normalTab.goto(origin + '/citations?user=me&view_op=view_citation');
  assert.equal(await requests(), before);
  // A regular tab returning to the correct profile resumes even after the popup closed.
  pending = false;
  await worker.evaluate(() => { globalThis.accessTest = null; });
  await normalTab.goto(origin + '/citations?user=me&hl=zh-CN');
  const waitUntil = async predicate => {
    for (let i = 0; i < 60; ++i) {
      if (predicate(await state())) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.fail('Timed out waiting for automatic sync, worker requests: ' + await requests());
  };
  await waitUntil(data => data.ownCitationTotal === 56 && !data.lastUpdateError);
  assert.equal((await state()).articleCitationEvents.length, 2);
  assert.equal(await requests(), before + 2);
  await normalTab.reload();
  const dashboard = await context.newPage();
  await dashboard.goto(url + '?workspace');
  await dashboard.locator('.profile-card').first().waitFor({ timeout: 5000 });
  assert.equal(await dashboard.locator('#accessNotice').isVisible(), false);
  assert.equal(await requests(), before + 2);
  // If only a tracked profile failed, its link is offered instead of the owner's.
  await worker.evaluate(async () => {
    globalThis.checkNumber = 2;
    globalThis.accessTest = 'verifyPeer';
    await handleMessage({ type: 'refreshCitations' });
  });
  await dashboard.locator('#verifyLink').waitFor({ timeout: 5000 });
  assert.equal(new URL(await dashboard.locator('#verifyLink').getAttribute('href')).searchParams.get('user'), 'peer');
  const partial = await requests();
  await worker.evaluate(() => { globalThis.accessTest = null; });
  await normalTab.goto(origin + '/citations?user=peer&hl=en');
  await waitUntil(data => data.citationProfiles[1].citationsNumber === 34 && !data.citationProfiles[1].error);
  await dashboard.locator('#accessNotice').waitFor({ state: 'hidden', timeout: 5000 });
  assert.equal(await requests(), partial + 1);
  assert.equal((await state()).articleCitationEvents.length, 4);
  const latest = await worker.evaluate(() => chrome.storage.local.get(['ownCitationDelta', 'citationDelta', 'latestArticleChanges']));
  assert.equal(latest.ownCitationDelta, 3);
  assert.equal(latest.citationDelta, 5);
  assert.equal(latest.latestArticleChanges.length, 2);
  // A quick repeat in the same tab should wait once, then recover without
  // asking the user to open it again. Simulate 55 seconds already elapsed.
  await worker.evaluate(async () => {
    globalThis.checkNumber = 3;
    globalThis.accessTest = 'verifyPeer';
    await handleMessage({ type: 'refreshCitations' });
    await chrome.storage.local.set({ syncInterval: 0 });
    globalThis.accessTest = null;
  });
  await dashboard.waitForFunction(async () => !await chrome.alarms.get('periodicUpdate') &&
    document.querySelector('#accessDetail').innerText.includes('手动模式'));
  const manual = await requests();
  await normalTab.reload();
  await dashboard.waitForFunction(() => document.querySelector('#nextSync').hidden);
  assert.equal(await requests(), manual);
  await worker.evaluate(async () => {
    await chrome.storage.local.set({ syncInterval: 30 });
    await chrome.storage.session.set({ lastResumeAt: Date.now() - 55000 });
  });
  await dashboard.waitForFunction(async () => (await chrome.alarms.get('periodicUpdate'))?.periodInMinutes === 30);
  await normalTab.reload();
  await dashboard.waitForFunction(async () => Boolean(await chrome.alarms.get('retryPendingAccess')), null, { timeout: 3500 });
  await normalTab.reload();
  assert.equal(await requests(), manual);
  await dashboard.locator('#accessNotice').waitFor({ state: 'hidden', timeout: 40000 });
  assert.equal(await requests(), manual + 1);
  assert.equal((await state()).citationProfiles[1].citationsNumber, 36);
  assert.equal(await worker.evaluate(() => chrome.alarms.get('retryPendingAccess')), undefined);
  // Respect persisted Retry-After even if a profile tab is open or a manual refresh is sent.
  await worker.evaluate(async () => {
    globalThis.accessTest = 'limit';
    await handleMessage({ type: 'refreshCitations' });
  });
  const throttled = await requests();
  assert.ok((await state()).syncNotBefore > Date.now() + 3500000);
  await dashboard.locator('#accessNotice').waitFor({ timeout: 5000 });
  assert.equal(await dashboard.locator('#verifyLink').isVisible(), false);
  assert.equal(await dashboard.locator('#refreshButton').isDisabled(), true);
  await normalTab.reload();
  await worker.evaluate(async () => { await handleMessage({ type: 'refreshCitations' }); });
  assert.equal(await requests(), throttled);
  await normalTab.close();
  await dashboard.close();
  console.log('Verified closed-popup and partial profile recovery, cached values, throttle and live updates in local tabs.');
}

// Test a local crop against known pixels and two real extension windows.
async function checkPortraits(context, worker, url) {
  await mockScholar(worker);
  await worker.evaluate(async () => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set({ uiLanguage: 'zh-CN', syncInterval: 0 });
    await handleMessage({ type: 'saveScholarConfig', ownScholarId: 'me', trackedScholarIds: ['peer'] });
  });
  const page = await context.newPage();
  const tab = await context.newPage();
  for (const target of [page, tab]) target.setDefaultTimeout(5500);
  await tab.setViewportSize({ width: 1280, height: 820 });
  await Promise.all([page.goto(url), tab.goto(url + '?workspace')]);
  const state = () => worker.evaluate(() => chrome.storage.local.get(['avatarOverrides', 'citationProfiles', 'ownCitationTotal']));
  const calls = () => worker.evaluate(() => [globalThis.requests.length, globalThis.photoRequests.length]);
  const button = '#heroPortrait .avatar-button';
  const image = '#heroPortrait .avatar img';
  const gallery = page.locator('#avatarDialog');
  await page.locator(image).waitFor();
  const source = (await state()).citationProfiles[0].photo.data;
  const fixture = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 300;
    const pen = canvas.getContext('2d');
    pen.fillStyle = '#ff3030'; pen.fillRect(0, 0, 300, 300);
    pen.fillStyle = '#102afa'; pen.fillRect(300, 0, 300, 300);
    return canvas.toDataURL('image/png');
  });
  const file = { name: 'private-portrait.png', mimeType: 'image/png', buffer: Buffer.from(fixture.split(',')[1], 'base64') };
  const enterImage = (selector, method) => page.locator(selector).evaluate((element, { method, fixture }) => {
    const bytes = Uint8Array.from(atob(fixture.split(',')[1]), char => char.charCodeAt(0));
    const files = new DataTransfer();
    files.items.add(new File([bytes], 'sample.png', { type: 'image/png' }));
    if (method === 'paste') {
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: files, bubbles: true, cancelable: true }));
    } else {
      for (const type of ['dragover', 'drop']) {
        element.dispatchEvent(new DragEvent(type, { dataTransfer: files, bubbles: true, cancelable: true }));
      }
    }
  }, { method, fixture });
  const pixels = selector => page.locator(selector).evaluate(async image => {
    if (image.decode) await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 100;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, 100, 100);
    return [[20, 20], [80, 20], [20, 80], [80, 80]].map(([x, y]) => {
      const [red, , blue] = ctx.getImageData(x, y, 1, 1).data;
      return red > 210 && blue < 95 ? 'r' : blue > 210 && red < 95 ? 'b' : 'other';
    }).join('');
  });
  await page.click('#insightsTab');
  await page.click('#compareButton');
  assert.equal(await page.locator('.compare-hit').count(), 12);
  assert.equal(await page.locator('#compareProfileFilter').inputValue(), 'peer');
  assert.equal(await page.locator('#comparePortrait img').count(), 1);
  assert.deepEqual(await page.locator('.compare-readout strong').allTextContents(), ['14', '14']);
  await page.locator('.compare-hit[aria-pressed=true]').focus();
  await page.keyboard.press('ArrowLeft');
  assert.deepEqual(await page.locator('.compare-readout strong').allTextContents(), ['13', '13']);
  await page.click('#compareRelative');
  const selectedYear = await page.locator('.compare-date').innerText();
  const [wider] = await Promise.all([context.waitForEvent('page'), page.click('#workspaceLink')]);
  await wider.setViewportSize({ width: 1100, height: 720 });
  await wider.locator('body.wide #comparisonView:not([hidden])').waitFor({ timeout: 5500 });
  assert.equal(await wider.locator('.compare-date').innerText(), selectedYear);
  assert.equal(await wider.locator('#compareRelative').getAttribute('aria-pressed'), 'true');
  await wider.selectOption('#insightsProfileFilter', 'peer');
  assert.equal(await wider.inputValue('#compareProfileFilter'), 'me');
  await wider.locator('#comparisonMetrics .text-action').first().click();
  assert.equal(await wider.inputValue('#paperProfileFilter'), 'peer');
  assert.equal(await wider.locator('.paper-item').count(), 1);
  await wider.close();
  await page.bringToFront();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#comparisonView').isVisible(), false);
  await page.click('#profilesTab');
  await page.click(button);
  await gallery.waitFor();
  assert.equal(await page.locator('#avatarPreview img').getAttribute('src'), source);
  assert.equal(await page.locator('#avatarSave').isDisabled(), true);
  assert.match(await page.locator('#avatarName').innerText(), /Alex Chen/);
  await page.click('#avatarMonogram');
  assert.equal(await page.locator('#avatarPreview').innerText(), 'AC');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator(image).getAttribute('src'), source);
  assert.equal(await page.evaluate(() => document.activeElement.closest('#heroPortrait') !== null), true);

  await page.click(button);
  for (const bad of [
    { name: 'unsafe.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') },
    { name: 'corrupt.png', mimeType: 'image/png', buffer: Buffer.from('not a PNG') }
  ]) {
    await page.setInputFiles('#avatarFile', bad);
    await page.locator('#avatarError').waitFor();
    assert.equal(await page.locator('#avatarSave').isDisabled(), true);
    assert.equal(await page.locator('#avatarPreview img').getAttribute('src'), source);
  }
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.click('#avatarPick')]);
  await picker.setFiles(file);
  await page.locator('#cropCanvas').waitFor();
  assert.equal(await pixels('#cropCanvas'), 'rbrb');
  await page.click('#cropRotate');
  assert.equal(await pixels('#cropCanvas'), 'rrbb');
  await page.click('#cropPlus');
  assert.equal(await page.inputValue('#cropScale'), '120');
  await page.locator('#cropCanvas').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.click('#cropReset');
  assert.equal(await page.inputValue('#cropScale'), '100');
  const rect = await page.locator('#cropCanvas').boundingBox();
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width * 1.15, rect.y + rect.height / 2, { steps: 5 });
  await page.mouse.up();
  assert.equal(await pixels('#cropCanvas'), 'rrrr');
  await tab.click('#manageButton');
  await tab.fill('#scholarIds', 'keep-my-draft');
  await page.click('#avatarSave');
  await gallery.waitFor({ state: 'hidden' });
  const custom = (await state()).avatarOverrides.me;
  assert.equal(await page.locator('#avatarPreview .avatar').count(), 0);
  assert.equal(await page.locator('#cropCanvas').evaluate(canvas =>
    canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some(Boolean)), false);
  assert.ok(custom.startsWith('data:image/webp;base64,') && custom.length <= 32800);
  assert.equal(await pixels(image), 'rrrr');
  assert.deepEqual(await page.locator(image).evaluate(img => [img.naturalWidth, img.naturalHeight]), [160, 160]);
  assert.equal(await page.locator('.own-card .avatar img').getAttribute('src'), custom);
  await tab.waitForFunction(data => document.querySelector('#ownProfileRow img')?.src === data, custom);
  assert.equal(await tab.inputValue('#scholarIds'), 'keep-my-draft');
  assert.equal(await page.locator('.paper-byline img').first().getAttribute('src'), custom);
  assert.equal(await page.locator('#insightsPortrait img').getAttribute('src'), custom);
  assert.deepEqual(await calls(), [2, 2]);
  await page.reload();
  await page.locator(image).waitFor();
  assert.equal(await page.locator(image).getAttribute('src'), custom);

  // Replacing the Scholar photo does not disturb the chosen local portrait.
  await worker.evaluate(async () => {
    globalThis.photoRevisions.me = 6;
    await handleMessage({ type: 'refreshCitations' });
  });
  const remote = (await state()).citationProfiles[0].photo.data;
  assert.notEqual(remote, source);
  assert.equal(await page.locator(image).getAttribute('src'), custom);
  await worker.evaluate(async () => {
    globalThis.photoRevisions.me = 7;
    await handleMessage({ type: 'refreshCitations' });
  });
  assert.equal((await state()).citationProfiles[0].photo.data, remote);
  const before = await calls();
  await page.click(button);
  await tab.click('#ownProfileRow .avatar-button');
  await tab.click('#avatarMonogram');
  await tab.click('#avatarSave');
  await tab.locator('#avatarDialog').waitFor({ state: 'hidden' });
  assert.equal(await tab.locator('#settingsDialog').isVisible(), true);
  await page.click('#avatarAuto');
  await page.click('#avatarSave');
  await page.locator('#avatarError').waitFor();
  assert.match(await page.locator('#avatarError').innerText(), /其他窗口/);
  assert.equal((await state()).avatarOverrides.me, 'initials');
  await page.click('#avatarCancel');
  assert.equal(await page.locator('#heroPortrait .avatar').innerText(), 'AC');
  await page.click(button);
  await page.fill('#avatarText', 'ABC');
  assert.equal(await page.locator('#avatarSave').isDisabled(), true);
  assert.equal(await page.locator('#avatarError').isVisible(), true);
  await page.fill('#avatarText', '小林');
  await page.click('[name=avatarColor][value=violet]');
  assert.equal(await page.locator('#avatarPreview .avatar').innerText(), '小林');
  assert.equal(await page.locator('#avatarPreview .avatar').getAttribute('data-tone'), 'violet');
  assert.equal(await page.locator('#avatarError').isVisible(), false);
  const themeBeforeSave = await page.locator('html').getAttribute('data-theme');
  await page.locator('#avatarText').press('Enter');
  await gallery.waitFor({ state: 'hidden' });
  assert.equal((await state()).avatarOverrides.me, 'initials:violet:小林');
  await tab.locator('#ownProfileRow .avatar[data-tone=violet]').waitFor();
  await page.reload();
  await page.locator('#heroPortrait .avatar[data-tone=violet]').waitFor();
  assert.equal(await page.locator('html').getAttribute('data-theme'), themeBeforeSave);
  assert.equal(await page.locator('#heroPortrait .avatar').innerText(), '小林');
  assert.equal(await page.locator('.paper-byline .avatar').first().textContent(), '小林');
  await page.click(button);
  assert.equal(await page.inputValue('#avatarText'), '小林');
  assert.equal(await page.locator('[name=avatarColor]:checked').inputValue(), 'violet');
  assert.equal(await page.locator('#avatarSave').isDisabled(), true);
  await page.click('#avatarAuto');
  await page.click('#avatarSave');
  await gallery.waitFor({ state: 'hidden' });
  assert.equal(await page.locator(image).getAttribute('src'), remote);
  assert.deepEqual((await state()).avatarOverrides, {});
  await tab.close();

  await page.setViewportSize({ width: 320, height: 400 });
  await enterImage('.profile-card:last-child .avatar-button', 'drop');
  await page.locator('#cropCanvas').waitFor();
  assert.equal(await page.locator('#avatarName').innerText(), 'Rae Patel');
  assert.equal(await gallery.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
  await page.click('#avatarCancel');
  await enterImage(button, 'paste');
  await page.locator('#cropCanvas').waitFor();
  assert.equal(await page.locator('#avatarName').innerText(), 'Alex Chen');
  await page.keyboard.press('Escape');
  assert.deepEqual((await state()).avatarOverrides, {});
  assert.deepEqual(await calls(), before);
  // A folder updated in place may still have its old worker in memory.
  // It ignores new messages and doesn't include custom photos in getState.
  await worker.evaluate(() => {
    globalThis.currentHandler = handleMessage;
    handleMessage = async message => {
      if (message.type === 'setAvatarOverride') return { ok: false };
      const result = await globalThis.currentHandler(message);
      if (message.type === 'getState') delete result.avatarOverrides;
      return result;
    };
  });
  try {
    const noisy = await page.evaluate(() => {
      const bitmap = document.createElement('canvas');
      bitmap.width = bitmap.height = 320;
      const pen = bitmap.getContext('2d');
      const pixels = pen.createImageData(320, 320);
      let sample = 12;
      for (let i = 0; i < pixels.data.length; i++) {
        sample = (Math.imul(sample, 1664525) + 1013904223) >>> 0;
        pixels.data[i] = sample >>> 24;
      }
      pen.putImageData(pixels, 0, 0);
      return bitmap.toDataURL('image/png');
    });
    await page.click(button);
    await page.setInputFiles('#avatarFile', { name: 'alpha.png', mimeType: 'image/png', buffer: Buffer.from(noisy.split(',')[1], 'base64') });
    await page.locator('#cropCanvas').waitFor();
    await page.click('#avatarSave');
    await gallery.waitFor({ state: 'hidden' });
    const reduced = (await state()).avatarOverrides.me;
    assert.ok(reduced.startsWith('data:image/webp;base64,') && reduced.length <= 32800);
    await page.reload();
    await page.locator(image).waitFor();
    assert.equal(await page.locator(image).getAttribute('src'), reduced);
    assert.ok(await page.locator(image).evaluate(el => el.naturalWidth > 0 && el.naturalWidth <= 160));
    assert.deepEqual(await calls(), before);
  } finally {
    await worker.evaluate(() => { handleMessage = globalThis.currentHandler; delete globalThis.currentHandler; });
  }
  await page.close();
  console.log('Portrait picker, crop pixels, rotation, paste, drop, custom initials, colors, reset, cross-tab changes and offline photo fallback passed.');
}

async function seedLibrary(worker) {
  await worker.evaluate(async () => {
    const at = new Date().toISOString();
    const base = await chrome.storage.local.get(['citationProfiles', 'articleSnapshots']);
    const ids = ['me', 'coauthor', 'group'];
    const favoritePaperKeys = [];
    const articleSnapshots = {};
    const citationProfiles = ids.map((id, index) => {
      const name = 'Surname'.repeat(10) + ' ' + index;
      const articles = Array.from({ length: 500 }, (_, i) => {
        const articleId = id + ':p' + i;
        if (i % 2 === 0) favoritePaperKeys.push(id + '|' + articleId);
        return {
          ...base.articleSnapshots.me.articles[0], id: articleId,
          title: (i === 0 ? 'Analytics'.repeat(16) : 'Methods') + ' index' + index + '-' + i,
          authors: name, publication: 'VeryLongName'.repeat(10),
          citations: 1234567 - i, year: '2025'
        };
      });
      articleSnapshots[id] = { profileId: id, profileName: name, capturedAt: at, articles };
      return {
        ...base.citationProfiles[0], id, name, isOwn: index === 0, citations: '12,345,678',
        citationsNumber: 12345678, hIndex: '268', i10Index: '1,200', trackedArticles: 500,
        articleCount: 500, changedArticles: 4, articleCitationGain: 12, articlesComplete: true,
        error: null, articleFetchError: null
      };
    });
    const events = Array.from({ length: 200 }, (_, i) => {
      const profileId = ids[i % 3];
      const article = articleSnapshots[profileId].articles[Math.floor(i / 3)];
      return {
        ...article, id: at + '|' + profileId + '|' + article.id, articleId: article.id,
        detectedAt: new Date(Date.now() - i * 3600000).toISOString(), isOwn: profileId === 'me',
        profileName: article.authors, profileId, unread: i < 110, delta: 3,
        previousCitations: article.citations - 3, currentCitations: article.citations
      };
    });
    await chrome.storage.local.set({
      ownScholarId: ids[0], trackedScholarIds: ids.slice(1), scholarIds: ids,
      favoritePaperKeys, articleSnapshots, citationProfiles, lastUpdated: at, lastUpdateError: null,
      ownCitations: '12,345,678', ownCitationTotal: 12345678, ownCitationDelta: 12345, citationDelta: 37035,
      articleCitationEvents: events, latestArticleChanges: events.slice(0, 12),
      articleMonitorSummary: { baselineReady: true, trackedArticles: 1500, changedArticles: 12, citationGain: 36 }
    });
  });
}

// A tab at the popup's preferred dimensions cannot reproduce the height limit
// imposed by the toolbar. Check Chrome's actual action popup as well.
async function checkActionPopup(page, selector, expectedWidth = 368) {
  await page.bringToFront();
  await page.evaluate(() => chrome.action.openPopup());
  await page.waitForFunction(selector => {
    const popup = chrome.extension.getViews({ type: 'popup' })[0];
    return popup?.document.querySelector(selector)?.offsetWidth && popup.innerHeight > 350;
  }, selector);
  const { width, height, body, navigation, reachable, pickerFits, portraitFits } = await page.evaluate(selector => {
    const popup = chrome.extension.getViews({ type: 'popup' })[0];
    const doc = popup.document;
    const target = doc.querySelector(selector).getBoundingClientRect();
    const tabs = doc.querySelector('#tabs').getBoundingClientRect();
    const limit = tabs.top || popup.innerHeight;
    let portraitFits = true;
    if (doc.querySelector('#heroPortrait .avatar-button')?.offsetWidth) {
      doc.querySelector('#heroPortrait .avatar-button').click();
      doc.querySelector('#avatarMonogram').click();
      doc.querySelector('[name=avatarColor][value=rose]').click();
      const editor = doc.querySelector('#avatarDialog');
      const save = doc.querySelector('#avatarSave').getBoundingClientRect();
      const preview = doc.querySelector('#avatarPreview .avatar');
      portraitFits = editor.open && preview.dataset.tone === 'rose' && editor.scrollWidth <= editor.clientWidth + 1
        && save.top > 0 && save.bottom <= popup.innerHeight;
      doc.querySelector('#avatarCancel').click();
    }
    doc.querySelector('#themeButton').click();
    const picker = doc.querySelector('#themePanel').getBoundingClientRect();
    const result = {
      width: popup.innerWidth, height: popup.innerHeight, body: doc.body.offsetWidth, navigation: tabs.bottom, portraitFits,
      reachable: target.top >= 0 && target.bottom <= limit + 1,
      pickerFits: picker.height > 280 && picker.top >= 0 && picker.bottom <= popup.innerHeight + 1
        && picker.left >= 0 && picker.right <= popup.innerWidth
    };
    popup.close();
    return result;
  }, selector);
  assert.equal(body, expectedWidth);
  assert.ok(width >= body && width <= body + 18);
  assert.ok(navigation <= height + 1, 'Navigation clipped at ' + width + ' × ' + height);
  assert.ok(pickerFits, 'Appearance panel is clipped in the action popup');
  assert.ok(portraitFits, 'Portrait editor is clipped in the action popup');
  if (height >= 470) assert.ok(reachable, selector + ' clipped at ' + height);
  await page.waitForFunction(() => !chrome.extension.getViews({ type: 'popup' }).length);
  console.log('Toolbar at ' + width + ' × ' + height + ' fits ' + selector + ' and navigation.');
}

async function run(extensionPath, tmp) {
  const context = await chromium.launchPersistentContext('', {
    executablePath: process.env.CHROME_PATH || undefined,
    channel: process.env.CHROME_PATH ? undefined : 'chromium',
    headless: true,
    locale: 'en-US',
    acceptDownloads: true,
    viewport: { width: 368, height: 480 },
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-extensions', '--enable-unsafe-extension-debugging', '--disable-background-networking', '--no-proxy-server',
      '--host-resolver-rules=MAP scholar.google.com ~NOTFOUND']
  });
  try {
    const errors = [];
    context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
    const cdp = await context.browser().newBrowserCDPSession();
    const { id } = await cdp.send('Extensions.loadUnpacked', { path: extensionPath });
    let worker = context.serviceWorkers().find(item => item.url().includes(id))
      || await context.waitForEvent('serviceworker', { predicate: item => item.url().includes(id), timeout: 10000 });
    const url = 'chrome-extension://' + id + '/popup.html';
    if (process.argv.includes('--avatars')) {
      await checkPortraits(context, worker, url);
      assert.deepEqual(errors, []);
      return;
    }
    if (process.argv.includes('--sync')) {
      await checkAutoResume(context, worker, url);
      assert.deepEqual(errors, []);
      return;
    }
    if (upgrade) {
      await mockScholar(worker);
      const previous = await context.newPage();
      await previous.goto(url);
      if (predatesFavorites) {
        await previous.waitForFunction(async () => Boolean((await chrome.storage.local.get('ownScholarId')).ownScholarId));
      } else {
        await previous.locator('#ownScholarId').waitFor();
      }
      assert.equal(await previous.evaluate(() => chrome.runtime.getManifest().version), previousVersion);
      await previous.evaluate(async () => {
        await chrome.storage.local.set({ uiLanguage: 'zh-CN', uiTheme: 'graphite' });
        await chrome.runtime.sendMessage({ type: 'saveScholarConfig', ownScholarId: 'me', trackedScholarIds: ['peer'] });
      });
      await worker.evaluate(() => { globalThis.checkNumber = 1; });
      await previous.evaluate(() => chrome.runtime.sendMessage({ type: 'refreshCitations' }));
      if (!predatesFavorites) {
        await previous.evaluate(async () => {
          const data = await chrome.runtime.sendMessage({ type: 'getState' });
          await chrome.runtime.sendMessage({ type: 'markActivityRead', ids: [data.articleCitationEvents[0].id] });
          await chrome.runtime.sendMessage({ type: 'setPaperFavorite', favorite: true,
            profileId: 'me', articleId: data.articleSnapshots.me.articles[0].id });
        });
      }
      if (previousVersion === '1.7.0') {
        // Reproduce the persisted redirect from 1.7 itself, not an invented
        // error label. The new version must offer recovery without editing IDs.
        await worker.evaluate(() => { globalThis.accessTest = 'redirect'; });
        await previous.evaluate(() => chrome.runtime.sendMessage({ type: 'refreshCitations' }));
      }
      const baseline = await previous.evaluate(() => chrome.runtime.sendMessage({ type: 'getState' }));
      if (previousVersion === '1.7.0') assert.match(baseline.lastUpdateError, /redirected this request to Google verification/);
      assert.equal(baseline.ownCitationTotal, 56);
      assert.equal(baseline.articleCitationEvents.length, 2);
      await previous.close();

      // Keep the unpacked path (and thus the extension ID and local storage) fixed.
      execFileSync('python3', ['-m', 'zipfile', '-e', archive, extensionPath]);
      const reload = await cdp.send('Extensions.loadUnpacked', { path: extensionPath });
      assert.equal(reload.id, id);
      // Chromium may reuse a worker target while replacing its execution context.
      for (let attempt = 0; attempt < 60; ++attempt) {
        worker = context.serviceWorkers().find(item => item.url().includes(id));
        if (worker && await worker.evaluate(() => chrome.runtime.getManifest().version).catch(() => null) === version) break;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      assert.ok(worker);
      assert.equal(await worker.evaluate(() => chrome.runtime.getManifest().version), version);
      await mockScholar(worker);
      await worker.evaluate(() => { globalThis.checkNumber = 2; });
      const upgraded = await context.newPage();
      await upgraded.goto(url);
      await upgraded.locator('html[lang="zh-CN"][data-theme=graphite] .profile-card').first().waitFor();
      assert.equal(await upgraded.evaluate(() => chrome.runtime.getManifest().version), version);
      const state = () => upgraded.evaluate(() => chrome.runtime.sendMessage({ type: 'getState' }));
      const restored = await state();
      for (const key of ['scholarIds', 'ownCitationTotal', 'articleSnapshots', 'articleCitationEvents', 'lastUpdated']) {
        assert.deepEqual(restored[key], baseline[key], key);
      }
      const previousUnread = predatesFavorites ? 0 : 1;
      assert.equal(await upgraded.locator('#unreadCount').isVisible(), Boolean(previousUnread));
      if (previousUnread) {
        assert.equal(restored.favoritePaperKeys.length, 1);
        assert.deepEqual(restored.favoritePaperKeys, baseline.favoritePaperKeys);
      }
      assert.equal(await upgraded.locator('[name=appearance]:checked').inputValue(), 'system');
      if (previousVersion === '1.7.0') {
        await upgraded.locator('#verifyLink').waitFor({ timeout: 5000 });
        assert.equal(await upgraded.locator('#syncIssue').isVisible(), false);
        assert.match(await upgraded.locator('#accessDetail').innerText(), /自动同步/);
        assert.equal(await worker.evaluate(() => globalThis.requests.length), 0);
        await context.route('https://scholar.google.com/**', route => route.fulfill({
          contentType: 'text/html', body: '<html><title>Local profile</title></html>'
        }));
        const [profile] = await Promise.all([context.waitForEvent('page'), upgraded.locator('#verifyLink').click()]);
        await profile.waitForLoadState('load');
        assert.equal(new URL(profile.url()).searchParams.get('user'), 'me');
        await upgraded.locator('#accessNotice').waitFor({ state: 'hidden', timeout: 5000 });
        assert.equal(await worker.evaluate(() => globalThis.requests.length), 2);
        await profile.close();
        console.log('1.7 stored redirect recovered from a normal profile tab without a manual refresh.');
      } else await upgraded.locator('#refreshButton').click();
      await upgraded.locator('#totalValue', { hasText: '59' }).waitFor({ timeout: 5000 });
      const updated = await state();
      assert.equal(updated.ownCitationDelta, 3);
      assert.equal(updated.articleCitationEvents.length, 4);
      assert.equal(updated.articleCitationEvents.filter(item => item.unread).length, previousUnread + 2);
      assert.equal(await upgraded.locator('.profile-card .avatar img').count(), 2);
      assert.equal(updated.articleSnapshots.me.articles.length, 24);
      assert.deepEqual(errors, []);
      console.log('Chrome ' + previousVersion + ' → ' + version + ' passed in-place reload, config, snapshots, history, preferences, new gains and unread migration.');
      return;
    }
    await mockScholar(worker);
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    await page.goto(url);
    const get = selector => page.locator(selector);
    const click = selector => get(selector).click();
    const value = selector => get(selector).textContent();
    const state = () => page.evaluate(() => chrome.runtime.sendMessage({ type: 'getState' }));
    const waitText = (selector, text) => page.waitForFunction(([selector, text]) =>
      document.querySelector(selector)?.textContent.includes(text), [selector, text]);
    const download = async selector => {
      const [file] = await Promise.all([page.waitForEvent('download'), click(selector)]);
      const location = path.join(tmp, file.suggestedFilename());
      await file.saveAs(location);
      return fs.readFileSync(location, 'utf8');
    };
    const checkWidth = async target => {
      const bad = await target.evaluate(() => [...document.querySelectorAll('html,body,main,.dashboard,.view-panel,.overview,.summary-block,.profile-card,.paper-item,.activity-item,.annual-chart,#themePanel,.preference-row,.swatches')].filter(
        node => node.clientWidth && node.scrollWidth > node.clientWidth + 1
      ).map(node => [node.id || node.className || node.tagName, node.scrollWidth, node.clientWidth]));
      assert.deepEqual(bad, []);
    };
    await get('#ownScholarId').waitFor();
    await checkActionPopup(page, '#saveButton');
    // Check appearance independent of the OS, the keyboard path, and every swatch.
    await page.emulateMedia({ colorScheme: 'light' });
    const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const light = await background();
    await page.emulateMedia({ colorScheme: 'dark' });
    const dark = await background();
    assert.notEqual(light, dark);
    await click('#themeButton');
    assert.equal(await get('#appearanceTab').getAttribute('aria-selected'), 'true');
    await page.keyboard.press('End');
    assert.equal(await get('#generalPanel').isVisible(), true);
    assert.equal(await get('#languageButton').inputValue(), 'en');
    assert.equal(await get('#syncInterval').inputValue(), '30');
    for (const minutes of ['60', '180', '360', '0', '30']) {
      await get('#syncInterval').selectOption(minutes);
      await page.waitForFunction(async minutes => {
        const alarm = await chrome.alarms.get('periodicUpdate');
        return minutes === '0' ? !alarm : alarm?.periodInMinutes === Number(minutes);
      }, minutes);
    }
    assert.deepEqual(await worker.evaluate(() => globalThis.requests), []);
    await get('#generalTab').focus();
    await page.keyboard.press('Home');
    await click('[name=density][value=relaxed]');
    await page.waitForFunction(async () => (await chrome.storage.local.get('uiDensity')).uiDensity === 'relaxed');
    await checkActionPopup(page, '#saveButton', 412);
    await click('#showAvatars');
    await click('[name=accent][value=violet]');
    await click('#resetAppearance');
    assert.equal(await get('html').getAttribute('data-theme'), 'blue');
    assert.equal(await get('html').getAttribute('data-avatars'), 'show');
    assert.equal(await get('[name=density]:checked').inputValue(), 'compact');
    await click('[name=appearance][value=light]');
    assert.equal(await background(), light);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.keyboard.press('ArrowRight');
    assert.equal(await background(), dark);
    assert.equal(await get('[name=appearance]:checked').inputValue(), 'dark');
    await click('[name=appearance][value=system]');
    assert.equal(await background(), light);
    for (const mode of ['dark', 'light']) {
      await page.emulateMedia({ colorScheme: mode });
      const colors = new Set();
      for (const theme of ['ocean', 'forest', 'violet', 'rose', 'graphite', 'blue']) {
        await click('[name=accent][value=' + theme + ']');
        assert.equal(await get('html').getAttribute('data-theme'), theme);
        assert.equal(await get('[name=accent]:checked').count(), 1);
        await page.waitForFunction(async () => {
          const selected = document.querySelector('[name=accent]:checked + span');
          const badge = await chrome.action.getBadgeBackgroundColor({});
          return getComputedStyle(selected).backgroundColor === 'rgb(' + badge.slice(0, 3).join(', ') + ')';
        });
        colors.add(await get('.logo').evaluate(logo => getComputedStyle(logo).color));
        assert.equal(await background(), mode === 'dark' ? dark : light);
      }
      assert.equal(colors.size, 6);
    }
    await page.keyboard.press('Escape');
    assert.equal(await get('#themePanel').isVisible(), false);
    assert.equal(await get('#inputPanel').isVisible(), true);
    assert.equal((await state()).ownScholarId, '');
    assert.equal(await page.evaluate(() => chrome.action.getBadgeText({})), '');
    assert.deepEqual(await worker.evaluate(() => globalThis.requests), []);
    assert.equal(await page.evaluate(() => chrome.runtime.getManifest().version), version);
    await get('#ownScholarId').fill('https://example.com/citations?user=wrong');
    await click('#saveButton');
    assert.equal(await get('#ownScholarId').getAttribute('aria-invalid'), 'true');
    await get('#ownScholarId').fill('https://scholar.google.com/citations?hl=en&user=me');
    await get('#scholarIds').fill('peer，peer\nme');
    const [editor] = await Promise.all([context.waitForEvent('page'), click('#workspaceLink')]);
    await editor.waitForFunction(() => document.querySelector('#scholarIds').value === 'peer，peer\nme');
    assert.equal(await editor.locator('#ownScholarId').inputValue(), 'https://scholar.google.com/citations?hl=en&user=me');
    assert.equal(await editor.evaluate(() => new URL(location.href).searchParams.has('resume')), false);
    assert.equal(await editor.evaluate(() => location.href.includes('peer')), false);
    assert.equal(await editor.evaluate(async () => (await chrome.storage.session.get('workspaceTransfer')).workspaceTransfer), undefined);
    assert.equal((await state()).ownScholarId, '');
    await editor.close();
    await click('#saveButton');
    await get('#profiles .profile-card').first().waitFor();
    await waitText('#totalValue', '53');
    assert.equal(await get('.profile-card').count(), 2);
    assert.equal((await state()).articleCitationEvents.length, 0);
    assert.deepEqual(await worker.evaluate(() => globalThis.photoRequests.sort()), [
      ['me', 'omit', 'manual', 'no-referrer'], ['peer', 'omit', 'manual', 'no-referrer']
    ]);
    assert.equal(await get('.profile-card .avatar img').count(), 2);
    assert.equal(await get('.profile-card .avatar img').evaluateAll(async images => {
      await Promise.all(images.map(image => image.decode()));
      return images.every(image => image.naturalWidth === 144 && image.naturalHeight === 144
        && image.src.startsWith('data:image/webp;base64,'));
    }), true);
    const initialPhotos = (await state()).citationProfiles.map(item => item.photo.data);
    await get('.top-paper').first().click();
    assert.equal(await get('#papersTab').getAttribute('aria-selected'), 'true');
    assert.equal(await get('.paper-item:first-child').evaluate(el => el.contains(document.activeElement)), true);
    await click('#profilesTab');
    await click('#manageButton');
    await click('.make-own');
    assert.equal(await get('#ownScholarId').inputValue(), 'peer');
    assert.match(await value('#trackedList'), /Alex/);
    await get('#scholarIds').fill('me,peer');
    assert.equal(await value('#draftCount'), 'Already tracked');
    await get('#scholarIds').fill('me,peer,new-id');
    assert.equal(await value('#draftCount'), '1 new');
    await click('#appearanceTab');
    await click('#showAvatars');
    await click('#generalTab');
    await get('#startView').selectOption('papers');
    await click('#accountsTab');
    const [editing] = await Promise.all([context.waitForEvent('page'), click('#workspaceLink')]);
    await editing.setViewportSize({ width: 1060, height: 740 });
    await editing.locator('#settingsDialog[open] #inputPanel').waitFor();
    assert.equal(await editing.locator('#ownScholarId').inputValue(), 'peer');
    assert.equal(await editing.locator('#scholarIds').inputValue(), 'me,peer,new-id');
    assert.equal(await editing.locator('#ownProfileRow .avatar').isVisible(), false);
    assert.equal(editing.url().includes('new-id'), false);
    await editing.locator('#settingsClose').click();
    await editing.locator('#confirmCancel').click();
    assert.equal(await editing.locator('#settingsDialog').isVisible(), true);
    await editing.setViewportSize({ width: 350, height: 720 });
    await editing.locator('body:not(.wide) #settingsBack').waitFor();
    assert.equal(await editing.locator('#scholarIds').inputValue(), 'me,peer,new-id');
    await editing.close();
    await click('#settingsBack');
    await click('#confirmRemove');
    assert.equal((await state()).ownScholarId, 'me');
    assert.equal(await get('.own-card .avatar').isVisible(), false);
    await page.reload();
    await get('#papersView .paper-item').first().waitFor();
    assert.equal(await get('#papersTab').getAttribute('aria-selected'), 'true');
    await click('#themeButton');
    await click('#showAvatars');
    await click('#generalTab');
    await get('#startView').selectOption('profiles');
    await click('#settingsBack');
    // Changing the opening preference does not interrupt the current reading session.
    assert.equal(await get('#papersTab').getAttribute('aria-selected'), 'true');
    await click('#profilesTab');
    assert.equal(await get('.own-card .avatar').isVisible(), true);
    const checkPhoto = async revision => {
      await worker.evaluate(value => { globalThis.photoRevisions.me = value; }, revision);
      await click('#refreshButton');
      await get('#refreshButton:not(:disabled)').waitFor();
      const next = await state();
      assert.equal(next.lastUpdateError, null);
      assert.equal(next.ownCitationTotal, 53);
      assert.equal(next.articleCitationEvents.length, 0);
      assert.equal(next.citationProfiles[1].photo.data, initialPhotos[1]);
      return next.citationProfiles[0].photo;
    };
    const replacedPhoto = await checkPhoto(6);
    assert.notEqual(replacedPhoto.data, initialPhotos[0]);
    assert.equal(await get('.own-card .avatar img').getAttribute('src'), replacedPhoto.data);
    assert.equal(await worker.evaluate(() => globalThis.photoRequests.length), 3);
    assert.equal(await checkPhoto(null), null);
    assert.equal(await get('.own-card .avatar img').count(), 0);
    assert.equal(await value('.own-card .avatar'), 'AC');
    assert.equal(await worker.evaluate(() => globalThis.photoRequests.length), 3);
    assert.equal(await checkPhoto(7), null);
    assert.equal(await value('.own-card .avatar'), 'AC');
    assert.equal((await checkPhoto(5)).data, initialPhotos[0]);
    assert.equal(await worker.evaluate(() => globalThis.photoRequests.length), 5);
    await get('#profilesTab').focus();
    for (const [key, selectedTab] of [['ArrowLeft', 'activityTab'], ['Home', 'profilesTab'],
      ['ArrowRight', 'insightsTab'], ['End', 'activityTab'], ['Home', 'profilesTab']]) {
      await page.keyboard.press(key);
      assert.equal(await page.evaluate(() => document.activeElement.id), selectedTab);
      assert.equal(await get('#' + selectedTab).getAttribute('aria-selected'), 'true');
      assert.equal(await get('.view-tab[tabindex="0"]').count(), 1);
    }
    await worker.evaluate(() => { globalThis.checkNumber = 1; });
    await click('#refreshButton');
    await waitText('#articleCitationGain', '+5');
    assert.equal(await worker.evaluate(() => globalThis.photoRequests.length), 5);
    assert.equal(await value('#totalDelta'), '+3');
    assert.equal(await value('#deltaMetric'), '+5');
    await waitText('#feedbackMessage', 'Refresh complete');
    assert.equal(await value('#status'), '');
    await checkActionPopup(page, '.profile-card:last-child .profile-top');
    const checks = await worker.evaluate(() => globalThis.requests.length);
    await click('#themeButton');
    await click('#generalTab');
    for (const [mode, text] of [['unread', '2'], ['off', ''], ['total', '56']]) {
      await get('#toolbarBadge').selectOption(mode);
      await page.waitForFunction(async expected => (await chrome.action.getBadgeText({})) === expected, text);
    }
    await click('#settingsBack');
    assert.equal(await worker.evaluate(() => globalThis.requests.length), checks);
    const recentTitle = await get('.recent-event .recent-title').first().textContent();
    await get('.recent-event').first().click();
    assert.equal(await get('#activityRange').inputValue(), 'unread');
    assert.equal(await value('.activity-item[open] .event-title'), recentTitle);
    assert.match(await value('.activity-item[open] .event-name'), /Alex Chen|Rae Patel/);
    assert.equal(await get('.activity-item .event-profile img').count(), 2);
    assert.equal(await get('.activity-item[open] summary').evaluate(el => document.activeElement === el), true);
    await click('.activity-item[open] summary');
    await click('#profilesTab');
    const smallBars = get('#summaryBars > span');
    assert.equal(await smallBars.count(), 12);
    const period = await value('#summaryYears');
    await smallBars.nth(3).hover();
    assert.match(await value('#summaryYears'), / · 7$/);
    await page.mouse.move(1, 1);
    assert.equal(await value('#summaryYears'), period);
    await smallBars.nth(3).click();
    assert.match(await value('.annual-readout'), /7 citations/);
    await click('#profilesTab');
    await get('#summaryChart').focus();
    await page.keyboard.press('Home');
    assert.match(await value('#summaryYears'), / · 4$/);
    await page.keyboard.press('End');
    assert.match(await value('#summaryYears'), /\* · 15$/);
    await page.keyboard.press('Escape');
    assert.equal(await value('#summaryYears'), period);
    await page.keyboard.press('ArrowLeft');
    assert.match(await value('#summaryYears'), / · 14$/);
    await page.keyboard.press('Enter');
    assert.match(await value('.annual-readout'), /14 citations/);
    assert.equal(await get('.annual-card').isVisible(), true);
    assert.equal(await get('.radar-card').isVisible(), false);
    await click('#showRadar');
    assert.equal(await get('.radar-body').isVisible(), true);
    assert.equal(await get('.annual-card').isVisible(), false);
    await get('#insightsProfileFilter').selectOption('peer');
    assert.equal(await get('#showRadar').getAttribute('aria-pressed'), 'true');
    await get('#insightsProfileFilter').selectOption('me');
    await click('#showAnnual');
    assert.equal(await get('#insightsPortrait img').getAttribute('src'), (await state()).citationProfiles[0].photo.data);
    await get('#insightsProfileFilter').selectOption('peer');
    assert.equal(await get('#insightsPortrait img').getAttribute('src'), (await state()).citationProfiles[1].photo.data);
    await get('#insightsProfileFilter').selectOption('me');
    const bars = get('.annual-column');
    assert.equal(await bars.count(), 12);
    await bars.last().focus();
    await page.keyboard.press('ArrowLeft');
    assert.match(await value('.annual-readout'), /14 citations/);
    await click('.year-list summary');
    assert.equal(await get('.year-list p').count(), 15);
    await get('#insightsProfileFilter').selectOption('peer');
    assert.equal(await get('.year-list[open]').count(), 0);
    await get('#insightsProfileFilter').selectOption('me');
    await get('.year-list[open]').waitFor();
    assert.match(await value('.annual-readout'), /14 citations/);
    await click('#profilesTab');
    await click('#changedButton');
    assert.equal(await get('.paper-item').count(), 2);
    await click('#gainedOnly');
    await checkWidth(page);
    assert.equal(await get('.paper-item').count(), 20);
    const csv = await download('#exportPapers');
    assert.ok(csv.startsWith('\ufeff'));
    assert.equal(csv.trim().split('\r\n').length, 26);
    assert.match(csv, /"Citations, ""quoted"" Alex Chen"/);
    assert.ok(csv.includes('"\'=1+1"'));
    await click('#loadMorePapers');
    assert.equal(await get('.paper-item').count(), 25);
    await get('.favorite-button').first().click();
    await waitText('#favoriteCount', '1');
    await click('#favoritesOnly');
    assert.equal(await get('.paper-item').count(), 1);
    const [workspace] = await Promise.all([context.waitForEvent('page'), click('#workspaceLink')]);
    workspace.setDefaultTimeout(6000);
    await workspace.setViewportSize({ width: 1230, height: 840 });
    await workspace.locator('body.wide #papersView .paper-item').first().waitFor();
    await workspace.locator('#favoritesOnly[aria-pressed="true"]').waitFor();
    assert.equal(await workspace.locator('.year-list[open]').count(), 1);
    assert.equal(await workspace.locator('.paper-item').count(), 1);
    await workspace.locator('.favorite-button[aria-pressed="true"]').click();
    await waitText('#favoriteCount', '0');
    await workspace.locator('#undoButton').waitFor();
    await workspace.locator('#paperSearch').focus();
    await workspace.keyboard.type('x');
    assert.equal(await workspace.locator('#paperSearch').inputValue(), 'x');
    await workspace.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
    assert.equal(await workspace.locator('#paperSearch').inputValue(), '');
    assert.equal(await workspace.locator('#favoriteCount').innerText(), '0');
    await workspace.locator('#favoritesOnly').focus();
    await workspace.keyboard.press('Meta+z');
    await waitText('#favoriteCount', '1');
    await workspace.locator('.favorite-button[aria-pressed="true"]').click();
    await waitText('#favoriteCount', '0');
    await get('#papers .empty-button').waitFor();
    await get('#papers .empty-button').click();
    await page.keyboard.press('/');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'paperSearch');
    await get('#paperSearch').fill('Alex Journal 2025 quoted');
    assert.equal(await get('.paper-item').count(), 1);
    await get('#paperSearch').evaluate(field => field.setSelectionRange(5, 12));
    const callsBeforeRetry = await worker.evaluate(() => globalThis.requests.length);
    await page.evaluate(async () => {
      const send = chrome.runtime.sendMessage;
      try {
        chrome.runtime.sendMessage = async () => { throw new Error('Unavailable'); };
        await loadState();
      } finally {
        chrome.runtime.sendMessage = send;
      }
    });
    await get('#retryLoad').waitFor();
    assert.equal(await get('#dashboard').isVisible(), false);
    assert.equal(await get('#refreshButton').isVisible(), false);
    await click('#retryLoad');
    await get('#papersView .paper-item').waitFor();
    assert.equal(await get('#paperSearch').inputValue(), 'Alex Journal 2025 quoted');
    assert.equal(await get('#paperSearch').evaluate(field => field === document.activeElement &&
      field.value.slice(field.selectionStart, field.selectionEnd)), 'Journal');
    assert.equal(await worker.evaluate(() => globalThis.requests.length), callsBeforeRetry);
    assert.equal(await value('.paper-title mark:first-child'), 'quoted');
    assert.equal(await value('.paper-publication mark'), 'Journal');
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(() => document.activeElement.className), 'paper-title');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'paperSearch');
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { writeText: async text => { window.lastCopied = text; } }
    }));
    await click('.copy-reference');
    assert.equal(await page.evaluate(() => window.lastCopied), 'Alex Chen. Citations, "quoted" Alex Chen. Test Journal. 2025.');
    await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('Unavailable'); }; });
    await click('.copy-reference');
    const manual = await get('#referenceText').evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd));
    assert.equal(manual, await page.evaluate(() => window.lastCopied));
    await page.keyboard.press('Escape');
    await click('.paper-history');
    assert.equal(await get('#paperScope').isVisible(), true);
    assert.match(await value('#scopeTitle'), /Alex Chen/);
    assert.equal(await get('#profileFilter').isDisabled(), true);
    assert.equal(await get('.activity-item').count(), 1);
    await click('#backToPapers');
    assert.equal(await get('#paperSearch').inputValue(), 'Alex Journal 2025 quoted');
    assert.equal(await get('.paper-item').count(), 1);
    await get('#paperSearch').fill('no-match-xxx');
    assert.equal(await get('#exportPapers').isDisabled(), true);
    await click('#papers .empty-button');
    await click('#profilesTab');
    await get('.profile-top').last().click();
    await get('.profile-card').last().locator('.profile-tools .text-action').first().click();
    assert.equal(await get('#paperProfileFilter').inputValue(), 'peer');
    assert.equal(await get('#paperPortrait img').getAttribute('src'), (await state()).citationProfiles[1].photo.data);
    assert.equal(await get('.paper-item').count(), 1);
    await click('#profilesTab');
    await click('#gainsButton');
    await get('#activityRange').selectOption('7');
    await click('#byPaper');
    assert.equal(await get('.paper-group').count(), 2);
    const groupedCsv = await download('#exportActivity');
    assert.equal(groupedCsv.trim().split('\r\n').length, 3);
    assert.match(groupedCsv, /,"Updates",/);
    assert.match(groupedCsv, /,1,3,33,/);
    await get('.daily-bar:not(:disabled)').last().click();
    await get('.paper-group summary').first().click();
    await get('.paper-group[open] .group-history').waitFor();
    const [activityTab] = await Promise.all([context.waitForEvent('page'), click('#workspaceLink')]);
    activityTab.setDefaultTimeout(6000);
    await activityTab.setViewportSize({ width: 1230, height: 840 });
    await activityTab.locator('body.wide #byPaper[aria-pressed="true"]').waitFor();
    await activityTab.locator('.paper-group[open] .group-history').waitFor();
    assert.equal(await activityTab.locator('#activityRange').inputValue(), '7');
    assert.equal(await activityTab.locator('.daily-bar[aria-pressed="true"]').count(), 1);
    assert.equal(activityTab.url().includes('resume'), false);
    await activityTab.locator('.paper-group[open] .event-star').click();
    await get('.paper-group[open] .event-star[aria-pressed=true]').waitFor();
    await waitText('#favoriteCount', '1');
    await click('.paper-group[open] .event-star');
    await activityTab.locator('.event-star[aria-pressed=false]').waitFor();
    assert.equal(await get('.paper-group[open]').count(), 1);
    await download('#exportActivity');
    await get('#undoButton').waitFor();
    await click('#undoButton');
    await activityTab.locator('.event-star[aria-pressed=true]').waitFor();
    await activityTab.locator('.event-star').click();
    await waitText('#favoriteCount', '0');
    await activityTab.close();
    await click('#clearActivity');
    assert.equal(await get('#activityRange').inputValue(), 'all');
    assert.equal(await get('#profileFilter').inputValue(), 'all');
    assert.equal(await get('#dailyActivity').isVisible(), false);
    assert.equal(await get('#byPaper').getAttribute('aria-pressed'), 'true');
    await click('#byTime');
    await get('#activityRange').selectOption('7');
    await get('#profileFilter').selectOption('me');
    assert.equal(await get('#activityPortrait img').getAttribute('src'), (await state()).citationProfiles[0].photo.data);
    assert.equal(await get('.event-profile img').count(), 0);
    assert.equal(await get('.activity-item').count(), 1);
    await click('.activity-item summary');
    await page.evaluate(() => { navigator.clipboard.writeText = async text => { window.lastCopied = text; }; window.lastCopied = null; });
    await click('.activity-item[open] .event-copy');
    assert.equal(await page.evaluate(() => window.lastCopied), 'Alex Chen. Citations, "quoted" Alex Chen. Test Journal. 2025.');
    const eventCsv = await download('#exportActivity');
    assert.equal(eventCsv.trim().split('\r\n').length, 2);
    assert.match(eventCsv, /,30,33,3,/);
    assert.equal(await value('#unreadCount'), '2');
    await click('#markRead');
    await waitText('#unreadCount', '1');
    await get('#undoButton').waitFor();
    await page.keyboard.press('Control+z');
    await waitText('#unreadCount', '2');
    await click('#markRead');
    await waitText('#unreadCount', '1');
    await click('#themeButton');
    await click('#generalTab');
    await get('#languageButton').selectOption('zh-CN');
    await page.keyboard.press('Escape');
    await waitText('#activityTotals', '新增被引 3 次');
    assert.equal(await get('.activity-item[open]').count(), 1);
    await click('#themeButton');
    await click('[name=appearance][value=dark]');
    await workspace.locator('html[data-appearance="dark"]').waitFor();
    await click('[name=accent][value=graphite]');
    await page.keyboard.press('Escape');
    await get('#themePanel').waitFor({ state: 'hidden' });
    await workspace.locator('html[data-theme="graphite"][lang="zh-CN"]').waitFor();
    assert.equal(await workspace.locator('.year-list[open]').count(), 1);
    await page.waitForFunction(async () => (await chrome.action.getBadgeBackgroundColor({})).join() === '71,85,105,255');
    assert.equal(await page.evaluate(() => chrome.action.getBadgeText({})), '56');
    assert.match(await page.evaluate(() => chrome.action.getTitle({})), /我的被引次数 56/);
    await workspace.emulateMedia({ colorScheme: 'dark' });
    await checkWidth(workspace);
    await workspace.setViewportSize({ width: 350, height: 720 });
    await workspace.locator('body:not(.wide) #profilesTab').waitFor();
    await checkWidth(workspace);
    await workspace.close();
    await page.addInitScript(() => {
      function captureDisplay() {
        const header = document.querySelector('.app-header');
        if (!header || getComputedStyle(header).visibility === 'hidden') return requestAnimationFrame(captureDisplay);
        const root = document.documentElement;
        window.firstVisibleDisplay = [root.dataset.theme, root.dataset.appearance, root.lang];
      }
      requestAnimationFrame(captureDisplay);
    });
    await page.reload();
    await get('.profile-card').first().waitFor();
    await page.waitForFunction(() => window.firstVisibleDisplay);
    assert.deepEqual(await page.evaluate(() => window.firstVisibleDisplay), ['graphite', 'dark', 'zh-CN']);
    assert.equal(await get('html').getAttribute('lang'), 'zh-CN');
    assert.equal(await get('[name=accent]:checked').inputValue(), 'graphite');
    assert.equal(await get('[name=appearance]:checked').inputValue(), 'dark');
    await click('#manageButton');
    await get('#scholarIds').fill('unfinished');
    await page.keyboard.press('Escape');
    await get('#confirmDialog').waitFor();
    await click('#confirmCancel');
    assert.equal(await get('#scholarIds').inputValue(), 'unfinished');
    await click('#appearanceTab');
    await click('#accountsTab');
    assert.equal(await get('#scholarIds').inputValue(), 'unfinished');
    await click('#cancelInputButton');
    await click('#confirmRemove');
    await click('#manageButton');
    assert.equal(await get('#scholarIds').inputValue(), '');
    assert.equal(await get('#trackedList .editor-profile').count(), 1);
    const crossedOut = () => get('#trackedList .editor-identity').evaluate(el => getComputedStyle(el).textDecorationLine);
    assert.equal(await crossedOut(), 'none');
    await click('.remove-button');
    assert.equal(await crossedOut(), 'line-through');
    assert.equal(await get('.pending-removal').count(), 1);
    assert.equal((await state()).scholarIds.length, 2);
    await click('.remove-button');
    assert.equal(await get('.pending-removal').count(), 0);
    assert.equal(await crossedOut(), 'none');
    await click('.remove-button');
    await click('#saveButton');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'confirmCancel');
    await page.keyboard.press('Escape');
    await get('#confirmDialog').waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => document.activeElement.id), 'saveButton');
    assert.equal(await get('.profile-card').count(), 2);
    const successfulAt = (await state()).lastUpdated;
    await worker.evaluate(() => { globalThis.checkNumber = -1; });
    await click('#saveButton');
    await click('#confirmRemove');
    await waitText('#status', '刷新失败');
    const offline = await state();
    assert.deepEqual(offline.scholarIds, ['me']);
    assert.equal(offline.ownCitationTotal, 56);
    assert.equal(offline.lastUpdated, successfulAt);
    assert.equal(offline.citationProfiles[0].lastSyncedAt, successfulAt);
    assert.match(await value('#totalLabel'), /上次同步/);
    assert.equal(await value('#changedArticles'), '—');
    assert.equal(offline.articleSnapshots.me.articles.length, 24);
    assert.equal(offline.articleCitationEvents.length, 1);
    assert.equal(offline.citationProfiles.length, 1);
    assert.equal(offline.citationProfiles[0].photo.data, await get('.own-card .avatar img').getAttribute('src'));
    assert.match(await page.evaluate(() => chrome.action.getTitle({})), /上次同步.*56\n刷新失败/);
    await checkWidth(page);
    await seedLibrary(worker);
    await page.goto(url + '?workspace');
    await waitText('#totalValue', '12,345,678');
    assert.equal(await value('#unreadCount'), '99+');
    assert.equal(await get('.event-details').count(), 0);
    assert.equal(await get('.activity-item').count(), 200);
    assert.equal(await get('.paper-item').count(), 20);
    assert.equal(await value('#favoriteCount'), '750');
    for (const width of [320, 440, 850, 1366]) {
      await page.setViewportSize({ width, height: 700 });
      await get(width < 850 ? 'body:not(.wide)' : 'body.wide').waitFor();
      if (width === 440 || width === 1366) {
        await click('#themeButton');
        await click('#generalTab');
        await get('#languageButton').selectOption(width === 440 ? 'en' : 'zh-CN');
        await click('#appearanceTab');
        await click('[name=accent][value=' + (width === 440 ? 'forest' : 'graphite') + ']');
        await page.keyboard.press('Escape');
      }
      for (const view of ['profiles', 'insights', 'papers', 'activity']) {
        if (view === 'profiles' && width >= 850) {
          assert.equal(await get('#profilesView').isVisible(), true);
          continue;
        }
        await click('#' + view + 'Tab');
        if (view === 'activity' && width === 320) {
          await get('.activity-item summary').first().click();
          await get('.event-details').waitFor();
        }
        await checkWidth(page);
      }
    }
    assert.equal(await get('.event-details').count(), 1);
    await get('#activityRange').selectOption('unread');
    assert.equal(await get('.activity-item').count(), 110);
    await click('#activityFavorites');
    assert.equal(await get('.activity-item').count(), 56);
    const starredActivity = await download('#exportActivity');
    assert.equal(starredActivity.trim().split('\r\n').length, 57);
    await click('.activity-item[open] .event-star');
    await waitText('#favoriteCount', '749');
    assert.equal(await get('.activity-item').count(), 55);
    await click('#undoButton');
    await waitText('#favoriteCount', '750');
    await get('.activity-item[open] .event-star[aria-pressed=true]').waitFor();
    assert.equal(await get('.activity-item').count(), 56);
    await click('.event-read');
    await get('.activity-item').nth(55).waitFor({ state: 'detached' });
    assert.equal(await get('.activity-item').count(), 55);
    await click('#markRead');
    await waitText('#unreadCount', '54');
    assert.equal(await get('.activity-item').count(), 0);
    await click('#activity .empty-button');
    assert.equal(await get('.activity-item').count(), 54);
    await click('#papersTab');
    const fullCsv = await download('#exportPapers');
    assert.equal(fullCsv.trim().split('\r\n').length, 1501);
    const firstRow = await get('.paper-item').first().elementHandle();
    await get('#loadMorePapers').focus();
    await page.keyboard.press('Enter');
    assert.equal(await get('.paper-item').count(), 40);
    assert.equal(await firstRow.evaluate(row => row.isConnected), true);
    assert.equal(await page.evaluate(() => document.activeElement === document.querySelectorAll('.favorite-button')[20]), true);
    assert.equal(await page.evaluate(() => {
      const input = document.querySelector('#paperSearch');
      const rect = input.getBoundingClientRect();
      return document.elementFromPoint(rect.left + 40, rect.top + 12) === input;
    }), true, 'Search remains reachable below the tabs');
    await click('#favoritesOnly');
    await get('#paperSearch').fill('ＩＮＤＥＸ1-498 2025 verylong');
    assert.equal(await get('.paper-item').count(), 1);
    assert.match(await value('.paper-title'), /index1-498/);
    assert.match(await value('.paper-title mark'), /index1-498/);
    await click('#clearPapers');
    assert.equal(await get('#paperSearch').inputValue(), '');
    assert.equal(await get('#favoritesOnly').getAttribute('aria-pressed'), 'false');
    await page.keyboard.press('ArrowDown');
    for (let i = 1; i <= 20; ++i) await page.keyboard.press('ArrowDown');
    assert.equal(await get('.paper-item').count(), 40);
    assert.equal(await page.evaluate(() => document.activeElement.closest('.paper-item') === document.querySelectorAll('.paper-item')[20]), true);
    await get('#jumpTop').waitFor();
    const beforeSwitch = await get('#papersView').evaluate(view => view.scrollTop);
    await click('#themeButton');
    await get('#settingsDialog[open] #themePanel').waitFor();
    await click('#generalTab');
    await page.keyboard.press('Escape');
    await get('#settingsDialog').waitFor({ state: 'hidden' });
    assert.equal(await get('#papersView').evaluate(view => view.scrollTop), beforeSwitch);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'themeButton');
    assert.ok(beforeSwitch > 200);
    await click('#insightsTab');
    await click('#papersTab');
    assert.equal(await get('#papersView').evaluate(view => view.scrollTop), beforeSwitch);
    await click('#jumpTop');
    assert.equal(await get('#papersView').evaluate(view => view.scrollTop), 0);
    assert.equal(await get('#jumpTop').isVisible(), false);
    await page.setViewportSize({ width: 320, height: 680 });
    await get('body:not(.wide)').waitFor();
    await get('.paper-item').nth(14).locator('.favorite-button').focus();
    await get('#jumpTop').waitFor();
    await checkWidth(page);
    const smallScroll = await get('main').evaluate(view => view.scrollTop);
    await click('#themeButton');
    await click('#settingsBack');
    assert.equal(await get('main').evaluate(view => view.scrollTop), smallScroll);
    // Hit the visible sticky tabs without Playwright scrolling them to the center first.
    for (const selector of ['#activityTab', '#papersTab']) {
      const { x, y, width, height } = await get(selector).boundingBox();
      await page.mouse.click(x + width / 2, y + height / 2);
      assert.equal(await get(selector).getAttribute('aria-selected'), 'true');
    }
    assert.equal(await get('main').evaluate(view => view.scrollTop), smallScroll);
    await page.evaluate(() => {
      const extras = Array.from({ length: 16 }, (_, n) => ({ id: 'extra-' + n, name: 'Researcher Long name ' + n }));
      renderState({ ...currentState, trackedScholarIds: extras.map(item => item.id),
        citationProfiles: [orderedProfiles[0], ...extras] });
    });
    await click('#profilesTab');
    await click('#manageButton');
    await get('#profileQuery').fill('Ｅｘｔｒａ-13');
    assert.equal(await get('#trackedList .editor-profile').count(), 1);
    await click('#trackedList .remove-button');
    await get('#profileQuery').fill('Long name 6');
    assert.match(await value('#trackedList'), /extra-6/);
    await get('#profileQuery').fill('no such profile');
    assert.equal(await get('#noTrackedMatch').isVisible(), true);
    await get('#profileQuery').fill('');
    assert.equal(await get('.pending-removal').count(), 1);
    assert.match(await value('.pending-removal'), /extra-13/);
    await checkWidth(page);
    await click('#saveButton');
    const confirmation = await value('#confirmDescription');
    assert.match(confirmation, /Researcher Long name 13/);
    assert.doesNotMatch(confirmation, /Researcher Long name 6/);
    await click('#confirmCancel');
    await page.close();
    await checkPortraits(context, worker, url);
    await checkAutoResume(context, worker, url);
    assert.deepEqual(errors, []);
    console.log('Chrome extension ' + version + ' passed onboarding, refresh, trends, comparison, filters, downloads, cross-tab favorites, preferences, offline removal and 1,500 papers / 200 events at 320–1366px.');
  } finally {
    await context.close();
  }
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'citation-tracker-test-'));
  try {
    const packaged = upgrade || process.argv.includes('--packaged');
    let initial = upgrade ? path.join(root, 'website/downloads/citation-tracker-' + previousVersion + '.zip') : archive;
    if (oldSources[previousVersion]) {
      initial = path.join(tmp, 'previous.zip');
      execFileSync('git', ['archive', '--format=zip', '--output', initial, oldSources[previousVersion] + ':chrome'], { cwd: root });
    }
    const extensionPath = packaged ? path.join(tmp, 'extension') : path.join(root, 'chrome');
    if (packaged) execFileSync('python3', ['-m', 'zipfile', '-e', initial, extensionPath]);
    await run(extensionPath, tmp);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
