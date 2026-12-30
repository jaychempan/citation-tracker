const assert = require('node:assert/strict');
const test = require('node:test');
const { loadPopup } = require('./helpers/popup-harness');

async function switchLanguage(document) {
  const select = document.getElementById('languageButton');
  select.value = select.value === 'en' ? 'zh-CN' : 'en';
  await select.dispatch('change');
}

test('opens in Chinese for a Chinese browser, including charts, dates and accessible labels', async () => {
  const { document } = await loadPopup({ browserLanguage: 'zh-CN' });
  assert.equal(document.documentElement.lang, 'zh-CN');
  assert.match(document.body.textContent, /Citation Tracker/);
  assert.match(document.getElementById('profiles').textContent, /h-index.*i10-index/);
  assert.match(document.getElementById('profiles').textContent, /我的主页/);
  const totalChangeLabel = document.querySelectorAll('[data-i18n-title]')
    .find(element => element.getAttribute('data-i18n-title') === 'allProfilesDeltaHint');
  assert.equal(totalChangeLabel.textContent, '全部学者净变化');
  assert.equal(document.getElementById('netChange').hidden, false);
  assert.match(totalChangeLabel.getAttribute('title'), /所有已添加学者.*上次成功刷新/);
  assert.equal(document.getElementById('languageButton').value, 'zh-CN');
  assert.equal(document.getElementById('refreshButton').getAttribute('aria-label'), '刷新被引数据');
  assert.match(document.getElementById('summary').textContent, /更新于.*月.*日/);
  assert.match(document.getElementById('insights').textContent, /年度被引次数.*影响力雷达图/);
  assert.match(document.getElementById('activityCaption').textContent, /3 篇论文的被引次数增加，合计新增 7 次/);
  assert.match(document.getElementById('papers').textContent, /Deep residual learning for image recognition/);
});

test('header icons open the project site and repository with localized accessible names', async () => {
  const { document } = await loadPopup();
  const header = document.querySelectorAll('[class]').find(el => el.className === 'header-actions');
  const links = header.children.filter(el => el.tagName === 'a' && el.getAttribute('href').startsWith('https://'));
  assert.deepEqual(links.map(el => el.getAttribute('href')), [
    'https://jianchengpan.space/citation-tracker/', 'https://github.com/jaychempan/citation-tracker'
  ]);
  for (const link of links) {
    assert.equal(link.textContent.trim(), '');
    assert.equal(link.getAttribute('target'), '_blank');
    assert.equal(link.getAttribute('rel'), 'noopener');
  }
  for (const attribute of ['title', 'aria-label']) {
    assert.deepEqual(links.map(el => el.getAttribute(attribute)), ['Project homepage', 'GitHub repository']);
  }
  await switchLanguage(document);
  for (const attribute of ['title', 'aria-label']) {
    assert.deepEqual(links.map(el => el.getAttribute(attribute)), ['项目首页', 'GitHub']);
  }
});

test('a single profile shows its own change without repeating the same net change', async () => {
  const { document } = await loadPopup({ mode: 'one' });
  assert.equal(document.getElementById('netChange').hidden, true);
  assert.equal(document.getElementById('totalDelta').textContent, '+5');
});

test('switches all popup views and preserves draft IDs, filters, sorting, pagination and active view', async () => {
  const { document, storage, messages } = await loadPopup({ mode: 'many' });
  const get = id => document.getElementById(id);
  get('ownScholarId').value = 'unsaved-own';
  get('scholarIds').value = 'unsaved-other';
  await get('papersTab').dispatch('click');
  await get('loadMorePapers').dispatch('click');
  assert.match(get('papersCaption').textContent, /Showing 25 of 25/);
  get('profileFilter').value = 'abc123AAAAAJ';
  get('paperProfileFilter').value = 'DhtAFkwAAAAJ';
  get('insightsProfileFilter').value = 'abc123AAAAAJ';
  get('paperSearch').value = 'study';
  get('paperSort').value = 'year';
  await switchLanguage(document);
  assert.equal(document.documentElement.lang, 'zh-CN');
  assert.equal(storage.uiLanguage, 'zh-CN');
  assert.equal(get('ownScholarId').value, 'unsaved-own');
  assert.equal(get('scholarIds').value, 'unsaved-other');
  assert.equal(get('profileFilter').value, 'abc123AAAAAJ');
  assert.equal(get('paperProfileFilter').value, 'DhtAFkwAAAAJ');
  assert.equal(get('insightsProfileFilter').value, 'abc123AAAAAJ');
  assert.equal(get('paperSearch').value, 'study');
  assert.equal(get('paperSort').value, 'year');
  assert.equal(get('papersView').hidden, false);
  assert.equal(get('papersTab').getAttribute('aria-selected'), 'true');
  assert.match(get('papersCaption').textContent, /已显示 18 \/ 18 篇论文/);
  assert.match(get('activityCaption').textContent, /1 篇论文的被引次数增加，合计新增 2 次/);
  assert.match(get('insights').textContent, /同比/);
  assert.equal(messages.length, 1, 'A language switch must not refresh or save Scholar configuration');
  await switchLanguage(document);
  assert.equal(storage.uiLanguage, 'en');
  assert.match(get('papersCaption').textContent, /Showing 18 of 18/);
});

test('restores the selected language when the popup is reopened', async () => {
  const storage = {};
  const first = await loadPopup({ storage });
  await switchLanguage(first.document);
  const second = await loadPopup({ storage, browserLanguage: 'en-US' });
  assert.equal(second.document.documentElement.lang, 'zh-CN');
  storage.uiLanguage = 'en';
  const third = await loadPopup({ storage, browserLanguage: 'zh-CN' });
  assert.equal(third.document.documentElement.lang, 'en');
});

test('localizes baseline, empty, error, and status messages when switching languages', async () => {
  for (const [mode, expected] of [['baseline', '首次同步完成'], ['empty', '暂无被引增长记录'], ['error', '等待同步']]) {
    const { document } = await loadPopup({ mode });
    await switchLanguage(document);
    assert.match(document.getElementById('activity').textContent, new RegExp(expected));
    if (mode === 'error') {
      assert.equal(document.getElementById('status').textContent, '');
      assert.equal(document.getElementById('syncIssue').hidden, true);
      assert.match(document.getElementById('accessDetail').textContent, /自动同步/);
      assert.equal(document.getElementById('accessNotice').hidden, false);
      assert.equal(new URL(document.getElementById('verifyLink').href).hostname, 'scholar.google.com');
      assert.equal(document.getElementById('totalValue').textContent, '820,884');
      assert.equal(document.getElementById('totalDelta').textContent, '');
      for (const id of ['deltaMetric', 'changedArticles', 'articleCitationGain']) {
        assert.equal(document.getElementById(id).textContent, '—');
      }
      for (const id of ['changedButton', 'gainsButton']) {
        assert.equal(document.getElementById(id).disabled, true);
      }
    }
  }
});

test('reports a failed preference save and leaves the active language unchanged', async () => {
  const { document, storage } = await loadPopup({ storageWriteFails: true });
  await switchLanguage(document);
  assert.equal(document.documentElement.lang, 'en');
  assert.equal(storage.uiLanguage, undefined);
  assert.equal(document.getElementById('languageButton').disabled, false);
  assert.match(document.getElementById('status').textContent, /Could not save language preference/);
});

test('a storage failure offers a localized retry without accepting edits or refreshing Scholar', async () => {
  const { document, context, state, messages } = await loadPopup({ stateReadFails: true });
  const get = id => document.getElementById(id);
  assert.match(get('loadIssue').textContent, /Unable to load saved data/);
  assert.equal(get('loadIssue').hidden, false);
  assert.equal(get('dashboard').inert, true);
  await switchLanguage(document);
  assert.match(get('loadIssue').textContent, /无法加载已保存的数据/);
  assert.equal(get('retryLoad').textContent, '重试');
  await get('retryLoad').dispatch('click');
  assert.equal(get('loadIssue').hidden, false);
  assert.equal(get('retryLoad').disabled, false);
  context.chrome.runtime.sendMessage = async message => { messages.push(message); return state; };
  await get('retryLoad').dispatch('click');
  assert.equal(get('loadIssue').hidden, true);
  assert.equal(get('dashboard').inert, false);
  assert.equal(get('totalValue').textContent, '820,884');
  assert.deepEqual(messages.map(message => message.type), ['getState', 'getState', 'getState']);
});

const themeChoice = (document, value) => document.querySelectorAll('[data-theme-option]').find(input => input.value === value);
const appearanceChoice = (document, value) => document.querySelectorAll('[data-appearance-option]').find(input => input.value === value);

test('starts in system blue and retains existing palette choices independently of language', async () => {
  const colors = ['blue', 'ocean', 'forest', 'violet', 'rose', 'graphite'];
  for (const uiTheme of [undefined, 'unknown', ...colors]) {
    const expected = colors.includes(uiTheme) ? uiTheme : 'blue';
    const { document } = await loadPopup({ storage: { uiTheme, uiLanguage: 'zh-CN' } });
    assert.equal(document.documentElement.getAttribute('data-theme'), expected);
    assert.equal(themeChoice(document, expected).checked, true);
    assert.equal(document.querySelectorAll('[data-theme-option]').filter(input => input.checked).length, 1);
    assert.equal(document.documentElement.getAttribute('data-appearance'), 'system');
    assert.equal(appearanceChoice(document, 'system').checked, true);
    assert.equal(document.documentElement.lang, 'zh-CN');
    assert.equal(themeChoice(document, 'forest').getAttribute('aria-label'), '松绿');
    assert.equal(themeChoice(document, 'graphite').getAttribute('aria-label'), '石墨');
  }
});

test('switches and saves a theme without losing drafts, filters, pagination or the active view', async () => {
  const { document, storage, messages } = await loadPopup({ mode: 'many', storage: { uiLanguage: 'zh-CN' } });
  const get = id => document.getElementById(id);
  get('ownScholarId').value = 'unsaved-own';
  get('scholarIds').value = 'unsaved-other';
  await get('papersTab').dispatch('click');
  await get('loadMorePapers').dispatch('click');
  get('paperSearch').value = 'study';
  get('paperSort').value = 'year';
  get('paperProfileFilter').value = 'DhtAFkwAAAAJ';
  const caption = get('papersCaption').textContent;
  await themeChoice(document, 'graphite').dispatch('change');
  await appearanceChoice(document, 'dark').dispatch('change');
  assert.equal(storage.uiTheme, 'graphite');
  assert.equal(storage.uiAppearance, 'dark');
  assert.equal(document.documentElement.getAttribute('data-theme'), 'graphite');
  assert.equal(document.documentElement.lang, 'zh-CN');
  assert.equal(get('ownScholarId').value, 'unsaved-own');
  assert.equal(get('scholarIds').value, 'unsaved-other');
  assert.equal(get('paperSearch').value, 'study');
  assert.equal(get('paperSort').value, 'year');
  assert.equal(get('paperProfileFilter').value, 'DhtAFkwAAAAJ');
  assert.equal(get('papersView').hidden, false);
  assert.equal(get('papersCaption').textContent, caption);
  assert.equal(appearanceChoice(document, 'dark').checked, true);
  assert.equal(messages.length, 1);
  const reopened = await loadPopup({ storage });
  assert.equal(reopened.document.documentElement.getAttribute('data-theme'), 'graphite');
  assert.equal(reopened.document.documentElement.getAttribute('data-appearance'), 'dark');
});

test('rolls back a failed theme save and reports the failure in the current language', async () => {
  const { document, storage } = await loadPopup({ storageWriteFails: true, storage: { uiLanguage: 'zh-CN' } });
  await themeChoice(document, 'graphite').dispatch('change');
  await appearanceChoice(document, 'light').dispatch('change');
  assert.equal(document.documentElement.getAttribute('data-theme'), 'blue');
  assert.equal(document.documentElement.getAttribute('data-appearance'), 'system');
  assert.equal(themeChoice(document, 'blue').checked, true);
  assert.equal(appearanceChoice(document, 'system').checked, true);
  assert.equal(storage.uiTheme, undefined);
  assert.equal(document.getElementById('status').textContent, '无法保存外观主题，请重试。');
});

test('follows external theme preference changes even if scholar data fails to load', async () => {
  const { document, context, messages } = await loadPopup({ stateReadFails: true });
  await context.chrome.storage.local.set({ uiTheme: 'graphite', uiAppearance: 'light' });
  assert.equal(document.documentElement.getAttribute('data-theme'), 'graphite');
  assert.equal(themeChoice(document, 'graphite').checked, true);
  assert.equal(appearanceChoice(document, 'light').checked, true);
  assert.match(document.getElementById('loadIssue').textContent, /Unable to load saved data/);
  assert.equal(messages.length, 1);
});

test('shows scoped counts and preserves a starred activity filter through language changes', async () => {
  const { document, messages, context } = await loadPopup({ mode: 'showcase' });
  const get = id => document.getElementById(id);
  await get('activityTab').dispatch('click');
  assert.equal(get('unreadCount').textContent, '3');
  await get('activityFavorites').dispatch('click');
  assert.equal(get('activity').childElementCount, 1);
  assert.match(get('activityTotals').textContent, /1 citation gained1 update across 1 paper$/);
  assert.equal(get('markRead').textContent, 'Mark 1 read');
  await switchLanguage(document);
  assert.equal(get('activityFavorites').getAttribute('aria-pressed'), 'true');
  assert.equal(get('markRead').textContent, '标记 1 条已读');
  await get('markRead').dispatch('click');
  assert.equal(get('unreadCount').textContent, '2');
  assert.deepEqual([...messages.at(-1).ids], ['sample-event-2']);
  get('activityRange').value = 'unread';
  await get('activityRange').dispatch('change');
  assert.match(get('activity').textContent, /收藏论文暂无/);
  assert.equal(get('exportActivity').disabled, true);
  await get('activityFavorites').dispatch('click');
  assert.equal(get('activity').childElementCount, 2);
  assert.ok(!/\{\w+\}/.test(document.body.textContent));
  assert.equal(context.getExportData('activity').trim().split('\r\n').length, 3);
});

test('groups, exports, reads and undoes the current paper selection without changing the filter', async () => {
  const { document, context, messages } = await loadPopup({ mode: 'showcase' });
  const get = id => document.getElementById(id);
  await get('activityTab').dispatch('click');
  await get('byPaper').dispatch('click');
  assert.equal(get('activity').childElementCount, 8);
  assert.match(get('activity').children[0].textContent, /\+11Learning visual features.*2 updates · 1 unread/);
  assert.equal(get('activityTotals').textContent, '29 citations gained9 updates across 8 papers');
  const lines = context.getExportData('activity').trim().split('\r\n');
  assert.equal(lines.length, 9);
  assert.match(lines[1], /,2,11,4850,/);
  get('activityRange').value = '7';
  await get('activityRange').dispatch('change');
  assert.equal(get('activity').childElementCount, 5);
  assert.match(get('activity').children[0].textContent, /\+4Learning visual features/);
  await get('markRead').dispatch('click');
  assert.equal(get('unreadCount').hidden, true);
  await switchLanguage(document);
  assert.equal(get('feedbackMessage').textContent, '已读 3 条动态');
  await get('undoButton').dispatch('click');
  assert.equal(messages.at(-1).type, 'restoreActivityUnread');
  assert.equal(get('unreadCount').textContent, '3');
  assert.equal(get('byPaper').getAttribute('aria-pressed'), 'true');
  assert.equal(get('activityRange').value, '7');
  await get('byTime').dispatch('click');
  assert.equal(context.getExportData('activity').trim().split('\r\n').length, 6);
});

test('one profile has only its own baseline and partial-coverage messages', async () => {
  const { context, document, state } = await loadPopup({ mode: 'baseline' });
  const get = id => document.getElementById(id);
  state.articleMonitorSummary.partialProfiles = 1;
  state.citationProfiles[0].articlesComplete = false;
  state.citationProfiles[1].trackedArticles = 1;
  context.renderState(state);
  get('profileFilter').value = state.citationProfiles[1].id;
  await get('profileFilter').dispatch('change');
  assert.match(get('activityCaption').textContent, /Baseline created for 1 paper\./);
  assert.doesNotMatch(get('activityCaption').textContent, /partial/);
  get('profileFilter').value = state.citationProfiles[0].id;
  await get('profileFilter').dispatch('change');
  assert.match(get('activityCaption').textContent, /42 papers.*partial for 1 profile\./);
});

test('fresh setup accepts links, flags invalid fields, and sends only normalized profile IDs', async () => {
  const { document, messages } = await loadPopup({ mode: 'fresh', browserLanguage: 'zh-CN' });
  const get = id => document.getElementById(id);
  assert.equal(get('inputPanel').hidden, false);
  assert.equal(get('dashboard').hidden, true);
  assert.equal(get('ownScholarId').value, '');
  get('ownScholarId').value = 'https://scholar.google.com/citations?user=my-id&hl=en';
  get('scholarIds').value = 'https://example.org/user/other';
  await get('saveButton').dispatch('click');
  assert.equal(get('scholarIds').getAttribute('aria-invalid'), 'true');
  assert.equal(messages.length, 1);
  get('scholarIds').value = 'friend、my-id；friend, another';
  await get('saveButton').dispatch('click');
  assert.equal(messages[1].type, 'saveScholarConfig');
  assert.equal(messages[1].ownScholarId, 'my-id');
  assert.deepEqual([...messages[1].trackedScholarIds], ['friend', 'another']);
});

test('appearance reset is scoped to layout and color, with the general preferences and drafts kept intact', async () => {
  const storage = { uiDensity: 'relaxed', uiTheme: 'rose', uiAppearance: 'dark', showAvatars: false,
    startView: 'papers', syncInterval: 180, toolbarBadge: 'unread', uiLanguage: 'zh-CN' };
  const { document, messages } = await loadPopup({ storage });
  const get = id => document.getElementById(id);
  assert.equal(get('dashboard').getAttribute('data-view'), 'papers');
  assert.equal(document.documentElement.getAttribute('data-density'), 'relaxed');
  assert.equal(document.documentElement.getAttribute('data-avatars'), 'hide');
  assert.equal(get('syncInterval').value, '180');
  get('paperSearch').value = 'draft query';
  await get('themeButton').dispatch('click');
  assert.equal(get('settings').hidden, false);
  assert.equal(get('themePanel').hidden, false);
  await get('accountsTab').dispatch('click');
  get('scholarIds').value = 'draftPeer';
  await get('appearanceTab').dispatch('click');
  await get('resetAppearance').dispatch('click');
  assert.deepEqual(storage, { uiDensity: 'compact', uiTheme: 'blue', uiAppearance: 'system', showAvatars: true,
    startView: 'papers', syncInterval: 180, toolbarBadge: 'unread', uiLanguage: 'zh-CN' });
  assert.equal(get('showAvatars').checked, true);
  await get('accountsTab').dispatch('click');
  assert.equal(get('scholarIds').value, 'draftPeer');
  assert.equal(get('paperSearch').value, 'draft query');
  assert.equal(messages.length, 1);
});

test('general preferences sync across views, take effect on next open, and never launch a refresh', async () => {
  const storage = { startView: 'unrecognized', syncInterval: -10, toolbarBadge: 'invalid', uiDensity: 'oversized' };
  const { document, messages, context } = await loadPopup({ storage });
  const get = id => document.getElementById(id);
  assert.equal(get('startView').value, 'profiles');
  assert.equal(get('toolbarBadge').value, 'total');
  assert.equal(get('syncInterval').value, '30');
  assert.equal(document.documentElement.getAttribute('data-density'), 'compact');
  await get('themeButton').dispatch('click');
  await get('generalTab').dispatch('click');
  for (const [key, value] of [['startView', 'activity'], ['syncInterval', 0], ['toolbarBadge', 'off']]) {
    get(key).value = value;
    await get(key).dispatch('change');
    assert.equal(storage[key], value);
  }
  await get('settingsBack').dispatch('click');
  assert.equal(get('dashboard').getAttribute('data-view'), 'profiles');
  await context.chrome.storage.local.set({ uiDensity: 'relaxed', showAvatars: false, toolbarBadge: 'unread' });
  assert.equal(get('showAvatars').checked, false);
  assert.equal(get('toolbarBadge').value, 'unread');
  assert.equal(document.documentElement.getAttribute('data-density'), 'relaxed');
  const reopened = await loadPopup({ storage });
  assert.equal(reopened.document.getElementById('dashboard').getAttribute('data-view'), 'activity');
  assert.equal(reopened.document.getElementById('syncInterval').value, '0');
  assert.equal(messages.length, 1);
});

test('failed writes roll back the interval, photo switch and density together with their controls', async () => {
  const { document, messages } = await loadPopup({ storageWriteFails: true, storage: { syncInterval: 60 } });
  const get = id => document.getElementById(id);
  get('syncInterval').value = '0';
  await get('syncInterval').dispatch('change');
  assert.equal(get('syncInterval').value, '60');
  get('showAvatars').checked = false;
  await get('showAvatars').dispatch('change');
  assert.equal(get('showAvatars').checked, true);
  const density = document.querySelectorAll('[data-density-option]');
  await density[1].dispatch('change');
  assert.equal(density[0].checked, true);
  assert.equal(density[1].checked, false);
  assert.equal(document.documentElement.getAttribute('data-density'), 'compact');
  assert.equal(messages.length, 1);
});

test('onboarding survives a trip through settings and never stores the typed Scholar URL in preferences', async () => {
  const { document, storage, messages } = await loadPopup({ mode: 'fresh' });
  const get = id => document.getElementById(id);
  const draft = 'https://scholar.google.com/citations?user=NewUser';
  get('ownScholarId').value = draft;
  get('scholarIds').value = 'peer1,peer2';
  await get('themeButton').dispatch('click');
  await themeChoice(document, 'violet').dispatch('change');
  await get('settingsBack').dispatch('click');
  assert.equal(get('inputPanel').hidden, false);
  assert.equal(get('ownScholarId').value, draft);
  assert.equal(get('scholarIds').value, 'peer1,peer2');
  assert.deepEqual(storage, { uiTheme: 'violet' });
  assert.equal(messages.length, 1);
});

test('first sync gives a direct path to the most cited saved papers without inventing gains', async () => {
  const { document } = await loadPopup({ mode: 'baseline' });
  const get = id => document.getElementById(id);
  const list = get('recentActivity');
  assert.match(list.textContent, /Most cited papers/);
  assert.equal(list.childElementCount, 4);
  assert.equal(get('unreadCount').hidden, true);
  assert.equal(get('changedArticles').textContent, '0');
  assert.doesNotMatch(get('profiles').textContent, /\+\d/);
  await list.children[0].children[1].dispatch('click');
  assert.equal(get('dashboard').getAttribute('data-view'), 'papers');
  assert.equal(get('paperSort').value, 'citations');
});

test('a single blocked profile has the right link, with automatic and manual instructions kept in sync', async () => {
  const { document, context, state, messages } = await loadPopup({ mode: 'partial', browserLanguage: 'zh-CN' });
  const get = id => document.getElementById(id);
  assert.equal(get('accessNotice').hidden, false);
  assert.equal(new URL(get('verifyLink').href).searchParams.get('user'), state.trackedScholarIds[0]);
  assert.equal(get('verifyAction').textContent, '去验证');
  assert.match(get('accessDetail').textContent, /自动同步/);
  assert.equal(get('nextSync').hidden, false);
  await context.chrome.storage.local.set({ syncInterval: 0 });
  assert.equal(get('nextSync').hidden, true);
  assert.match(get('accessDetail').textContent, /手动模式/);
  await switchLanguage(document);
  assert.match(get('accessDetail').textContent, /manually/);
  await context.chrome.storage.local.set({ syncInterval: 180 });
  assert.match(get('accessDetail').textContent, /resumes/);
  assert.equal(get('nextSync').hidden, false);
  state.citationProfiles[1].error = null;
  context.renderState(state);
  assert.equal(get('accessNotice').hidden, true);
  assert.equal(messages.length, 1);
});

test('a rate limit shows one local deadline, disables refresh and offers no verification link', async () => {
  const { document, context, state } = await loadPopup({ mode: 'limited', browserLanguage: 'zh-CN' });
  const get = id => document.getElementById(id);
  assert.equal(get('accessNotice').hidden, false);
  assert.equal(get('verifyLink').hidden, true);
  assert.equal(get('refreshButton').disabled, true);
  assert.equal(get('accessDetail').textContent, get('nextSync').textContent);
  assert.match(get('accessDetail').textContent, /预计下次同步.*\d\d:\d\d/);
  await context.chrome.storage.local.set({ syncInterval: 0 });
  assert.match(get('accessDetail').textContent, /后可手动刷新/);
  state.syncNotBefore = 0;
  context.renderState(state);
  assert.equal(get('refreshButton').disabled, false);
  assert.equal(get('accessNotice').hidden, true);
});
