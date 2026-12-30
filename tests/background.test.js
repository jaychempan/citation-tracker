const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const backgroundSource = fs.readFileSync(
  path.join(__dirname, '..', 'chrome', 'background.js'),
  'utf8'
);

function articleRow({
  id,
  title,
  authors = 'A. Researcher, B. Scientist',
  publication = 'Journal of Useful Results 12, 34-56, 2024',
  year = '2024',
  citations = 0
}) {
  const citedBy = citations > 0
    ? `<a class="gsc_a_ac gs_ibl" href="/scholar?oi=bibs&amp;hl=en&amp;cites=${id}">${citations}</a>`
    : '<a class="gsc_a_ac gs_ibl"></a>';

  return `
    <tr class="gsc_a_tr">
      <td class="gsc_a_t">
        <a class="gsc_a_at" href="javascript:void(0)" data-href="/citations?view_op=view_citation&amp;hl=en&amp;user=profile1&amp;citation_for_view=profile1:${id}">${title}</a>
        <div class="gs_gray">${authors}</div>
        <div class="gs_gray">${publication}</div>
      </td>
      <td class="gsc_a_c">${citedBy}</td>
      <td class="gsc_a_y"><span class="gsc_a_h gsc_a_hc gs_ibl">${year}</span></td>
    </tr>
  `;
}

function profileHtml({ total = 7, hIndex = 2, i10Index = 1, rows = [], hasMore = false, history = [] } = {}) {
  return `
    <div id="gsc_prf_in">Dr. Mei &amp; Lin</div>
    <table>
      <tr><td class="gsc_rsb_sc1"><a>Citations</a></td><td class="gsc_rsb_std">${total}</td><td class="gsc_rsb_std">5</td></tr>
      <tr><td class="gsc_rsb_sc1"><a>h-index</a></td><td class="gsc_rsb_std">${hIndex}</td><td class="gsc_rsb_std">1</td></tr>
      <tr><td class="gsc_rsb_sc1"><a>i10-index</a></td><td class="gsc_rsb_std">${i10Index}</td><td class="gsc_rsb_std">0</td></tr>
      <tbody>${rows.join('')}</tbody>
    </table>
    <div id="gsc_g">${history.map(item => `<span class="gsc_g_t">${item.year}</span><a class="gsc_g_a"><span class="gsc_g_al">${item.citations}</span></a>`).join('')}</div>
    <button id="gsc_bpf_more" ${hasMore ? '' : 'disabled'}>Show more</button>
  `;
}

test('parses annual citation history from the Scholar graph', () => {
  const { context } = loadBackground();
  const html = profileHtml({ history: [
    { year: 2022, citations: 4 },
    { year: 2023, citations: 18 },
    { year: 2024, citations: 203 }
  ] });

  assert.deepEqual(Array.from(context.parseCitationHistory(html), item => ({ ...item })), [
    { year: 2022, citations: 4 },
    { year: 2023, citations: 18 },
    { year: 2024, citations: 203 }
  ]);
});

test('matches only the profile photo for this Scholar ID, discarding unrelated URL parameters', () => {
  const { context } = loadBackground();
  const tag = src => '<img width="128" src="' + src + '" id=\'gsc_prf_pup-img\'>';
  const photo = '/citations?view_op=view_photo&amp;user=me&amp;citpid=8';
  const canonical = 'https://scholar.google.com/citations?view_op=view_photo&user=me&citpid=8';
  assert.equal(context.parseProfilePhoto(tag(photo + '&amp;hl=en&amp;x=ignored'), 'me'), canonical);
  assert.equal(context.parseProfilePhoto(tag(canonical), 'me'), canonical);
  assert.equal(context.parseProfilePhoto('<img id=gsc_prf_pup-img src="' + photo + '">', 'me'), canonical);
  assert.equal(context.parseProfilePhoto(tag('&#99999999;'), 'me'), null);
  assert.equal(context.parseProfilePhoto('<img src="' + photo + '">', 'me'), undefined);
  for (const url of [
    'https://unrelated.test' + photo, 'http://scholar.google.com' + photo, '//example.org' + photo,
    'https://user@scholar.google.com' + photo, '/citations/images/avatar_scholar_128.png',
    photo + '&amp;user=peer', photo.replace('user=me', 'user=other'), photo.replace('view_photo', 'other'),
    'data:image/png;base64,abcd', 'javascript:void(0)', 'https://['
  ]) assert.equal(context.parseProfilePhoto(tag(url), 'me'), null, url);
});

test('photo refresh respects revisions and missing or invalid images cannot block a profile sync', async () => {
  const requests = [];
  const photoTag = n => '<img id="gsc_prf_pup-img" src="/citations?view_op=view_photo&amp;user=me&amp;citpid=' + n + '">';
  const { context } = loadBackground({}, async (url, options) => {
    if (!url.includes('view_photo')) return { ok: true, text: async () => profileHtml({ total: 0 }) + photoTag(2) };
    requests.push([url, options]);
    return new Response('not an image', { headers: { 'content-type': 'text/html' } });
  });
  const cached = { data: 'data:image/webp;base64,dGVzdA==', updatedAt: Date.now(),
    source: 'https://scholar.google.com/citations?view_op=view_photo&user=me&citpid=1' };
  assert.equal(await context.syncProfilePhoto(photoTag(1), 'me', cached), cached);
  assert.equal(await context.syncProfilePhoto('<div></div>', 'me', cached), cached);
  assert.equal(await context.syncProfilePhoto('<img id="gsc_prf_pup-img" src="/citations/images/avatar_scholar_128.png">', 'me', cached), null);
  assert.equal(requests.length, 0);
  const profile = await context.fetchScholarProfile('me', cached);
  assert.equal(profile.photo, cached, 'a failed photo change keeps the last valid thumbnail');
  assert.equal(profile.fetchSucceeded, true);
  assert.equal(profile.citationsNumber, 0);
  assert.equal(requests[0][0].endsWith('citpid=2'), true);
  assert.equal(requests[0][1].credentials, 'omit');
  assert.equal(requests[0][1].redirect, 'manual');
  const yesterday = { ...cached, updatedAt: Date.now() - 86400001 };
  context.fetch = async () => { throw new Error('Offline'); };
  assert.equal(await context.syncProfilePhoto(photoTag(1), 'me', yesterday), yesterday);
});

function loadBackground(initialStorage = {}, fetchImpl = async () => {
  throw new Error('Unexpected fetch');
}) {
  const storage = { ...initialStorage };
  const action = {
    badgeText: null,
    badgeColor: null,
    title: null
  };
  const eventTarget = () => ({ addListener(listener) { this.fire = listener; } });
  const session = {};
  const chrome = {
    tabs: { onUpdated: eventTarget() },
    storage: {
      session: {
        async get() { return { ...session }; },
        async set(data) { Object.assign(session, data); },
        async remove(key) { delete session[key]; }
      },
      onChanged: eventTarget(),
      local: {
        async get(keys) {
          if (!keys) {
            return { ...storage };
          }

          return keys.reduce((result, key) => {
            if (Object.hasOwn(storage, key)) {
              result[key] = storage[key];
            }
            return result;
          }, {});
        },
        async set(values) {
          Object.assign(storage, values);
        }
      }
    },
    action: {
      setBadgeBackgroundColor({ color }) {
        action.badgeColor = color;
      },
      setBadgeTextColor() {},
      setBadgeText({ text }) {
        action.badgeText = text;
      },
      setTitle({ title }) {
        action.title = title;
      }
    },
    runtime: {
      onInstalled: eventTarget(),
      onStartup: eventTarget(),
      onMessage: eventTarget()
    },
    alarms: {
      create() {}, clear() {}, get() {},
      onAlarm: eventTarget()
    }
  };
  const context = vm.createContext({
    chrome,
    fetch: fetchImpl,
    console: {
      log() {},
      warn() {},
      error() {}
    },
    URL,
    Intl,
    Map,
    Set,
    Date,
    Promise,
    Number,
    String,
    RegExp,
    Array,
    Object,
    Math,
    AbortController,
    DOMException,
    setTimeout,
    clearTimeout
  });

  context.importScripts = filename => vm.runInContext(
    fs.readFileSync(path.join(__dirname, '..', 'chrome', filename), 'utf8'), context, { filename }
  );
  vm.runInContext(backgroundSource, context, { filename: 'background.js' });
  return { context, storage, action };
}

test('a local storage quota fallback omits only cached photos and does not mask other failures', async () => {
  const { context } = loadBackground();
  const attempts = [];
  context.chrome.storage.local.set = async data => {
    attempts.push(data);
    if (data.citationProfiles[0].photo) throw new Error('QUOTA_BYTES quota exceeded');
  };
  const data = {
    citationProfiles: [{ id: 'me', photo: { data: 'thumbnail' } }],
    articleCitationEvents: [{ id: 'change', unread: true }], articleSnapshots: { me: { articles: [] } }
  };
  await context.saveCitationState(data);
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0].citationProfiles[0].photo.data, 'thumbnail');
  assert.equal(attempts[1].citationProfiles[0].photo, undefined);
  assert.equal(attempts[1].articleCitationEvents, data.articleCitationEvents);
  assert.equal(attempts[1].articleSnapshots, data.articleSnapshots);
  context.chrome.storage.local.set = async () => { throw new Error('Storage unavailable'); };
  await assert.rejects(context.saveCitationState(data), /Storage unavailable/);
});

test('read and undo only touch existing matching IDs that actually changed across windows', async () => {
  const { context, storage } = loadBackground({ articleCitationEvents: [
    { id: 'a', unread: true }, { id: 'b', unread: false }, { id: 'c', unread: true }
  ] });
  const read = await context.handleMessage({ type: 'markActivityRead', ids: ['a', 'b', 'c'] });
  assert.deepEqual([...read.changedIds], ['a', 'c']);
  const other = await context.handleMessage({ type: 'markActivityRead', ids: ['a'] });
  assert.deepEqual([...other.changedIds], []);
  storage.articleCitationEvents = [{ id: 'new', unread: true }, ...storage.articleCitationEvents.slice(1)];
  const restored = await context.handleMessage({ type: 'restoreActivityUnread', ids: read.changedIds });
  assert.deepEqual([...restored.changedIds], ['c']);
  assert.deepEqual(Array.from(storage.articleCitationEvents, event => [event.id, event.unread]),
    [['new', true], ['b', false], ['c', true]]);
});

test('localizes the toolbar title using the stored language preference', async () => {
  const { context, action, storage } = loadBackground({
    uiLanguage: 'zh-CN', ownCitationTotal: 1200, ownCitationDelta: 2,
    articleMonitorSummary: { changedArticles: 1, citationGain: 2 }
  });
  await context.updateToolbar();
  assert.equal(action.title, 'Citation Tracker：我的被引次数 1,200（被引变化：+2，1 篇论文被引增加，合计 +2 次）');
  storage.uiLanguage = 'en';
  storage.ownCitationDelta = null;
  await context.updateToolbar();
  assert.match(action.title, /no previous update/);
  storage.lastUpdateError = 'Offline';
  await context.updateToolbar();
  assert.match(action.title, /saved 1,200\nRefresh failed/);
  assert.doesNotMatch(action.title, /gained/);
});

test('the badge matches the six swatches and keeps the exact count in the tooltip', async () => {
  const { context, action, storage } = loadBackground();
  await context.updateToolbar();
  assert.equal(action.badgeText, '');
  const popup = fs.readFileSync(path.join(__dirname, '..', 'chrome/popup.css'), 'utf8');
  const site = fs.readFileSync(path.join(__dirname, '..', 'website/style.css'), 'utf8');
  storage.ownCitationTotal = 12486;
  for (const theme of ['blue', 'ocean', 'forest', 'violet', 'rose', 'graphite', 'unknown', 'constructor']) {
    storage.uiTheme = theme;
    await context.updateToolbar();
    const key = ['unknown', 'constructor'].includes(theme) ? 'blue' : theme;
    for (const css of [popup, site]) assert.ok(css.includes('--' + key + ': ' + action.badgeColor + ';'));
    assert.equal(action.badgeText, '12K');
    assert.match(action.title, /12,486/);
  }
  storage.uiLanguage = 'zh-CN';
  await context.updateToolbar();
  assert.equal(action.badgeText, '1.2万');
  assert.match(action.title, /12,486/);
  for (const [total, en, zh] of [[0, '0', '0'], [9999, '9999', '9999'], [10000, '10K', '1万'],
    [999999, '999K', '99万'], [1234567, '1.2M', '123万'], [123456789, '123M', '1.2亿']]) {
    assert.equal(context.formatBadgeCount(total, 'en'), en);
    assert.equal(context.formatBadgeCount(total, 'zh-CN'), zh);
  }
});

test('parses article metadata, stable IDs, citation links, and encoded text', () => {
  const { context } = loadBackground();
  const html = profileHtml({
    rows: [
      articleRow({
        id: 'abc123',
        title: 'Language &amp; Vision: &#x27;Grounded&#x27; Models',
        authors: 'M. Lin &amp; K. Rao',
        publication: 'Proceedings of TestConf, 2024',
        citations: 12
      }),
      articleRow({
        id: 'zero456',
        title: 'A Paper Without Citations',
        year: '2023',
        citations: 0
      })
    ]
  });

  const articles = context.parseScholarArticles(html, 'profile1');

  assert.equal(articles.length, 2);
  assert.equal(articles[0].id, 'profile1:abc123');
  assert.equal(articles[0].title, "Language & Vision: 'Grounded' Models");
  assert.equal(articles[0].authors, 'M. Lin & K. Rao');
  assert.equal(articles[0].citations, 12);
  assert.match(articles[0].articleUrl, /citation_for_view=profile1:abc123/);
  assert.match(articles[0].citationsUrl, /cites=abc123/);
  assert.equal(articles[1].citations, 0);
  assert.equal(articles[1].citationsUrl, null);
  assert.equal(context.parseCitationCount(html), '7');
  assert.equal(context.parseScholarMetric(html, 'h-index'), '2');
});

test('creates citation events only for known papers whose count increased', () => {
  const { context } = loadBackground();
  const detectedAt = '2026-07-25T08:00:00.000Z';
  const previousSnapshots = {
    profile1: {
      capturedAt: '2026-07-25T07:30:00.000Z',
      articles: [
        { id: 'profile1:a', title: 'Paper A', citations: 3 },
        { id: 'profile1:b', title: 'Paper B', citations: 4 }
      ]
    }
  };
  const profiles = [{
    id: 'profile1',
    name: 'Dr. Mei Lin',
    isOwn: true,
    fetchSucceeded: true,
    articlesComplete: true,
    articles: [
      { id: 'profile1:a', title: 'Paper A', citations: 5, authors: 'A', publication: 'J', year: '2024' },
      { id: 'profile1:b', title: 'Paper B', citations: 4, authors: 'B', publication: 'J', year: '2023' },
      { id: 'profile1:c', title: 'Newly listed paper', citations: 9, authors: 'C', publication: 'J', year: '2025' }
    ]
  }];

  const diff = context.createArticleSnapshotDiff(previousSnapshots, profiles, detectedAt);

  assert.equal(diff.changes.length, 1);
  assert.equal(diff.changes[0].articleId, 'profile1:a');
  assert.equal(diff.changes[0].previousCitations, 3);
  assert.equal(diff.changes[0].currentCitations, 5);
  assert.equal(diff.changes[0].delta, 2);
  assert.equal(diff.statsByProfile.profile1.trackedArticles, 3);
  assert.equal(diff.statsByProfile.profile1.changedArticles, 1);
  assert.equal(diff.statsByProfile.profile1.citationGain, 2);
});

test('keeps unseen previous papers when a paginated profile fetch is partial', () => {
  const { context } = loadBackground();
  const previousSnapshots = {
    profile1: {
      articles: [
        { id: 'profile1:a', title: 'Paper A', citations: 3 },
        { id: 'profile1:b', title: 'Paper B', citations: 4 }
      ]
    }
  };
  const profiles = [{
    id: 'profile1',
    name: 'Dr. Mei Lin',
    fetchSucceeded: true,
    articlesComplete: false,
    articles: [
      { id: 'profile1:a', title: 'Paper A', citations: 4 }
    ]
  }];

  const diff = context.createArticleSnapshotDiff(
    previousSnapshots,
    profiles,
    '2026-07-25T08:00:00.000Z'
  );

  assert.equal(diff.nextSnapshots.profile1.articles.length, 2);
  assert.equal(diff.changes.length, 1);
  assert.equal(diff.changes[0].articleId, 'profile1:a');
});

test('fetches subsequent Scholar pages until the article list is complete', async () => {
  const firstPageRows = Array.from({ length: 100 }, (_value, index) => articleRow({
    id: `page-one-${index}`,
    title: `Page one paper ${index}`,
    citations: index
  }));
  const summaryRows = firstPageRows.slice(0, 20);
  const secondPageRows = [
    articleRow({ id: 'page-two-0', title: 'Final paper', citations: 5 })
  ];
  const requestedUrls = [];
  const fetchImpl = async url => {
    requestedUrls.push(url);
    const parsedUrl = new URL(url);
    const isSummary = !parsedUrl.searchParams.has('pagesize');
    const isSecondPage = parsedUrl.searchParams.get('cstart') === '100';
    return {
      ok: true,
      status: 200,
      async text() {
        return profileHtml({
          total: 500,
          rows: isSummary ? summaryRows : isSecondPage ? secondPageRows : firstPageRows,
          hasMore: !isSecondPage
        });
      }
    };
  };
  const { context } = loadBackground({}, fetchImpl);

  const profile = await context.fetchScholarProfile('profile1');

  assert.equal(requestedUrls.length, 3);
  assert.equal(new URL(requestedUrls[0]).searchParams.has('pagesize'), false);
  assert.equal(new URL(requestedUrls[1]).searchParams.get('pagesize'), '100');
  assert.equal(new URL(requestedUrls[2]).searchParams.get('cstart'), '100');
  assert.equal(profile.articles.length, 101);
  assert.equal(profile.articlePagesFetched, 2);
  assert.equal(profile.articlesComplete, true);
  assert.equal(profile.articleFetchError, null);
});

test('preserves citation totals and a partial baseline when expanded article loading is rate-limited', async () => {
  const summaryRows = Array.from({ length: 20 }, (_value, index) => articleRow({
    id: `summary-${index}`,
    title: `Summary paper ${index}`,
    citations: index
  }));
  const fetchImpl = async url => {
    const isExpandedRequest = new URL(url).searchParams.has('pagesize');

    if (isExpandedRequest) {
      return {
        ok: false,
        status: 429,
        async text() {
          return '';
        }
      };
    }

    return {
      ok: true,
      status: 200,
      async text() {
        return profileHtml({ total: 190, rows: summaryRows, hasMore: true, history: [
          { year: 2025, citations: 80 }, { year: 2026, citations: 110 }
        ] });
      }
    };
  };
  const { context } = loadBackground({}, fetchImpl);

  const profile = await context.fetchScholarProfile('profile1');

  assert.equal(profile.citationsNumber, 190);
  assert.deepEqual(Array.from(profile.citationHistory, item => ({ ...item })), [
    { year: 2025, citations: 80 }, { year: 2026, citations: 110 }
  ]);
  assert.equal(profile.articles.length, 20);
  assert.equal(profile.articlesComplete, false);
  assert.match(profile.articleFetchError, /Citation totals were updated/);
  assert.match(profile.articleFetchError, /HTTP 429/);
});

test('reports Scholar verification pages and returns the stored failure reason to the popup', async () => {
  const verificationFetch = async () => ({
    ok: true,
    status: 200,
    async text() {
      return '<html><body>Our systems have detected unusual traffic. Please confirm you are not a robot.</body></html>';
    }
  });
  const { context, storage } = loadBackground({ ownScholarId: 'profile1' }, verificationFetch);

  await assert.rejects(
    context.fetchScholarPage('https://scholar.google.com/citations?user=profile1', 'profile1'),
    /requested browser verification/
  );

  const updateResult = await context.performCitationUpdate();
  assert.equal(updateResult, false);
  assert.match(storage.lastUpdateError, /requested browser verification/);

  const response = await context.getUpdateResponse(false);
  assert.equal(response.ok, false);
  assert.match(response.error, /requested browser verification/);
});

test('redirects require an access check but do not by themselves prove a CAPTCHA', async () => {
  let requestOptions;
  const redirectFetch = async (_url, options) => {
    requestOptions = options;
    return {
      ok: false,
      status: 0,
      type: 'opaqueredirect',
      async text() {
        throw new Error('Opaque redirects cannot be read');
      }
    };
  };
  const { context } = loadBackground({}, redirectFetch);

  await assert.rejects(
    context.fetchScholarPage('https://scholar.google.com/citations?user=profile1', 'profile1'),
    /redirected the profile request/
  );

  assert.equal(requestOptions.redirect, 'manual');
  assert.equal(requestOptions.credentials, 'include');
});

test('a first refresh stores a baseline and the next refresh records detailed activity', async () => {
  let currentHtml = profileHtml({
    total: 7,
    rows: [
      articleRow({ id: 'a', title: 'Paper A', citations: 3 }),
      articleRow({ id: 'b', title: 'Paper B', citations: 4 })
    ]
  });
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    async text() {
      return currentHtml;
    }
  });
  const { context, storage, action } = loadBackground({
    ownScholarId: 'profile1',
    trackedScholarIds: [],
    scholarIds: ['profile1']
  }, fetchImpl);

  const firstResult = await context.performCitationUpdate();

  assert.equal(firstResult, true);
  assert.equal(storage.articleMonitorSummary.trackedArticles, 2);
  assert.equal(storage.articleMonitorSummary.baselineReady, false);
  assert.equal(storage.articleCitationEvents.length, 0);
  assert.equal(storage.citationProfiles[0].citationHistoryUpdatedAt, storage.lastUpdated);

  currentHtml = profileHtml({
    total: 9,
    rows: [
      articleRow({ id: 'a', title: 'Paper A', citations: 5 }),
      articleRow({ id: 'b', title: 'Paper B', citations: 4 })
    ]
  });

  const secondResult = await context.performCitationUpdate();

  assert.equal(secondResult, true);
  assert.equal(storage.articleMonitorSummary.baselineReady, true);
  assert.equal(storage.articleMonitorSummary.changedArticles, 1);
  assert.equal(storage.articleMonitorSummary.citationGain, 2);
  assert.equal(storage.articleCitationEvents.length, 1);
  assert.equal(storage.articleCitationEvents[0].title, 'Paper A');
  assert.equal(storage.articleCitationEvents[0].previousCitations, 3);
  assert.equal(storage.articleCitationEvents[0].currentCitations, 5);
  assert.equal(storage.citationProfiles[0].trackedArticles, 2);
  assert.match(action.title, /1 article gained \+2/);
});

test('preserves the profile annual-data timestamp on failure, including legacy caches', async () => {
  const cachedAt = '2025-07-25T08:00:00.000Z';
  for (const timestamp of [cachedAt, undefined]) {
    const { context, storage } = loadBackground({
      ownScholarId: 'profile1',
      scholarIds: ['profile1'],
      lastUpdated: cachedAt,
      citationTotal: 7,
      ownCitationTotal: 7,
      citationProfiles: [{
        id: 'profile1', citations: '7', citationsNumber: 7,
        citationHistoryUpdatedAt: timestamp,
        citationHistory: [{ year: 2024, citations: 5 }, { year: 2025, citations: 2 }]
      }]
    }, async () => { throw new Error('Network offline'); });
    await context.performCitationUpdate();
    assert.equal(storage.citationProfiles[0].citationHistoryUpdatedAt, cachedAt);
    assert.equal(storage.lastUpdated, cachedAt);
    assert.notEqual(storage.lastAttemptedAt, cachedAt);
    assert.match(storage.lastUpdateError, /Network offline/);
    assert.match(storage.citationProfiles[0].error, /Network offline/);
  }
});

test('prunes expired, duplicate, and removed-profile events', () => {
  const { context } = loadBackground();
  const now = new Date('2026-07-25T08:00:00.000Z').getTime();
  const recent = {
    id: 'recent',
    profileId: 'profile1',
    detectedAt: '2026-07-24T08:00:00.000Z',
    delta: 1
  };
  const result = context.pruneArticleEvents([
    recent,
    { ...recent },
    {
      id: 'expired',
      profileId: 'profile1',
      detectedAt: '2025-01-01T08:00:00.000Z',
      delta: 1
    },
    {
      id: 'removed',
      profileId: 'profile2',
      detectedAt: '2026-07-24T08:00:00.000Z',
      delta: 1
    }
  ], new Set(['profile1']), now);

  assert.equal(result.length, 1);
  assert.equal(result[0].id, 'recent');
});

test('a new install makes no requests and never assigns an example profile', async () => {
  let requests = 0;
  const { context, storage } = loadBackground({}, async () => { requests++; });
  const initial = await context.handleMessage({ type: 'getState' });
  assert.equal(initial.ownScholarId, '');
  assert.equal(initial.scholarIds.length, 0);
  assert.equal(await context.updateCitations(), true);
  assert.equal(requests, 0);
  assert.deepEqual(storage, {});
});

test('saves pasted URLs, deduplicates, and rejects invalid edits without dropping other profiles', async () => {
  const requested = [];
  const { context, storage } = loadBackground({}, async url => {
    requested.push(url);
    return { ok: true, text: async () => profileHtml({ total: 12 }) };
  });
  const response = await context.handleMessage({
    type: 'saveScholarConfig',
    ownScholarId: 'https://scholar.google.com/citations?hl=zh-CN&user=A_B-123&sortby=pubdate',
    trackedScholarIds: 'scholar.google.com.hk/citations?user=other，other；A_B-123\nthird'
  });
  assert.equal(response.ok, true);
  assert.equal(storage.ownScholarId, 'A_B-123');
  assert.deepEqual([...storage.trackedScholarIds], ['other', 'third']);
  assert.equal(requested.length, 3);
  assert.ok(requested.every(url => new URL(url).origin === 'https://scholar.google.com'));
  for (const invalid of ['__proto__', 'constructor', 'wrong.id', 'https://example.com/citations?user=foo',
    'https://scholar.google.com/citations?user=a&user=b', 'https://scholar.google.com/scholar?q=x']) {
    const result = await context.handleMessage({
      type: 'saveScholarConfig', ownScholarId: 'A_B-123', trackedScholarIds: ['third', invalid]
    });
    assert.equal(result.ok, false, invalid);
    assert.deepEqual([...storage.trackedScholarIds], ['other', 'third']);
  }
  assert.equal(requested.length, 3);
});

test('an unavailable own profile never borrows a colleague’s total or toolbar badge', async () => {
  const { context, storage, action } = loadBackground({ scholarIds: ['self-id', 'other-id'] }, async url => {
    if (url.includes('self-id')) throw new Error('Network offline');
    return { ok: true, text: async () => profileHtml({ total: 80 }) };
  });
  assert.equal(await context.updateCitations(), true);
  assert.equal(storage.ownCitationTotal, null);
  assert.equal(storage.ownCitations, null);
  assert.equal(storage.citationDelta, null);
  assert.equal(storage.articleSnapshots['self-id'].capturedAt, null);
  assert.equal(action.badgeText, 'N/A');
  assert.equal(storage.citationProfiles[1].citationsNumber, 80);
});

test('removing a profile while offline prunes its snapshots, favorites and history only', async () => {
  const stamp = new Date().toISOString();
  const profile = id => ({ id, citations: '12', citationsNumber: 12, name: id });
  const snapshot = id => ({ capturedAt: stamp, profileId: id, articles: [{ id: 'paper', citations: 12 }] });
  const { context, storage } = loadBackground({
    scholarIds: ['me', 'other'], citationProfiles: [profile('me'), profile('other')],
    articleSnapshots: { me: snapshot('me'), other: snapshot('other') }, lastUpdated: stamp,
    articleCitationEvents: ['me', 'other'].map(id => ({ profileId: id, id, detectedAt: stamp, delta: 1 })),
    favoritePaperKeys: ['me|paper', 'other|paper']
  }, async () => { throw new Error('offline'); });
  const response = await context.handleMessage({ type: 'removeTrackedScholarId', id: 'other' });
  assert.equal(response.saved, true);
  assert.equal(response.ok, false);
  assert.deepEqual(Object.keys(storage.articleSnapshots), ['me']);
  assert.equal(storage.articleSnapshots.me.capturedAt, stamp);
  assert.equal(storage.articleSnapshots.me.articles[0].citations, 12);
  assert.equal(storage.articleCitationEvents.length, 1);
  assert.equal(storage.articleCitationEvents[0].profileId, 'me');
  assert.deepEqual([...storage.favoritePaperKeys], ['me|paper']);
  assert.equal(storage.ownCitationTotal, 12);
  assert.equal(storage.lastUpdated, stamp);
  assert.equal(storage.latestArticleChanges.length, 0);
});

test('in-flight refresh cannot restore the previous profile after a settings change', async () => {
  let release, started;
  const oldFetch = new Promise(resolve => { release = resolve; });
  const pending = new Promise(resolve => { started = resolve; });
  const { context, storage } = loadBackground({ scholarIds: ['old'] }, async url => {
    if (url.includes('user=old')) {
      started();
      await oldFetch;
    }
    return { ok: true, text: async () => profileHtml({ total: url.includes('user=old') ? 9 : 13 }) };
  });
  const before = context.updateCitations();
  await pending;
  assert.equal(before, context.updateCitations(), 'concurrent refreshes share a request');
  const after = await context.handleMessage({ type: 'saveScholarConfig', ownScholarId: 'new' });
  assert.equal(after.ok, true);
  release();
  await before;
  assert.equal(storage.ownScholarId, 'new');
  assert.equal(storage.ownCitationTotal, 13);
  assert.equal(storage.ownCitationDelta, null);
  assert.deepEqual(Object.keys(storage.articleSnapshots), ['new']);
  const stale = await context.handleMessage({ type: 'saveScholarConfig', ownScholarId: 'old', previousIds: ['old'] });
  assert.equal(stale.error, 'profileChanged');
  assert.equal(storage.ownScholarId, 'new');
});

test('concurrent favorite changes merge by profile and paper, stale additions fail', async () => {
  const { context, storage } = loadBackground({
    articleSnapshots: { me: { articles: [{ id: 'paper' }, { id: 'other' }] }, peer: { articles: [{ id: 'paper' }] } }
  });
  const save = (profileId, articleId, favorite = true) =>
    context.handleMessage({ type: 'setPaperFavorite', profileId, articleId, favorite });
  await Promise.all([save('me', 'paper'), save('peer', 'paper'), save('me', 'other')]);
  assert.deepEqual([...storage.favoritePaperKeys], ['me|paper', 'peer|paper', 'me|other']);
  await save('me', 'paper', false);
  assert.equal((await save('me', 'missing')).ok, false);
  assert.deepEqual([...storage.favoritePaperKeys], ['peer|paper', 'me|other']);
});

test('unread increases survive quiet checks and reading during a refresh only affects the selected records', async () => {
  let count = 1;
  let hold, resume, awaiting;
  const { context, storage } = loadBackground({ scholarIds: ['me'] }, async () => {
    if (hold) {
      awaiting();
      await hold;
    }
    return { ok: true, text: async () => profileHtml({
      total: count * 2,
      rows: ['first', 'second'].map(id => articleRow({ id, title: id, citations: count }))
    }) };
  });
  await context.updateCitations();
  count++;
  await context.updateCitations();
  assert.equal(storage.articleCitationEvents.filter(item => item.unread).length, 2);
  await context.updateCitations();
  assert.equal(storage.latestArticleChanges.length, 0);
  assert.equal(storage.articleCitationEvents.filter(item => item.unread).length, 2);
  hold = new Promise(resolve => { resume = resolve; });
  const waiting = new Promise(resolve => { awaiting = resolve; });
  const sync = context.updateCitations();
  await waiting;
  await context.handleMessage({ type: 'markActivityRead', ids: [storage.articleCitationEvents[0].id] });
  resume();
  await sync;
  assert.equal(storage.articleCitationEvents[0].unread, false);
  assert.equal(storage.articleCitationEvents[1].unread, true);
});

test('keeps the previous capture date on unrefreshed papers in a partial sync', () => {
  const { context } = loadBackground();
  const previous = { me: { capturedAt: '2026-11-12T00:00:00.000Z', articles: [
    { id: 'a', citations: 1 }, { id: 'b', citations: 2 }
  ] } };
  const profiles = [{ id: 'me', articlesComplete: false, articles: [{ id: 'a', citations: 2 }] }];
  const { nextSnapshots } = context.createArticleSnapshotDiff(previous, profiles, '2026-12-12T00:00:00.000Z');
  const cached = nextSnapshots.me.articles.find(article => article.id === 'b');
  assert.equal(cached.lastSeenAt, previous.me.capturedAt);
  const second = context.createArticleSnapshotDiff(nextSnapshots, profiles, '2026-12-13T00:00:00.000Z');
  assert.equal(second.nextSnapshots.me.articles.find(article => article.id === 'b').lastSeenAt, previous.me.capturedAt);
});

test('a malformed count or a missing paper list never resets a baseline or manufactures a gain', async () => {
  const valid = articleRow({ id: 'important', title: 'A long-running study', citations: 42 });
  let html = profileHtml({ total: 42, rows: [valid] });
  const { context, storage } = loadBackground({ scholarIds: ['me'] }, async () => ({ ok: true, text: async () => html }));
  await context.updateCitations();
  const stamp = storage.articleSnapshots.me.capturedAt;
  for (const rows of [[], [valid.replace('>42</a>', '>Unavailable</a>')], [valid.replace('gsc_a_at', 'other')]]) {
    html = profileHtml({ total: 42, rows });
    await context.updateCitations();
    assert.equal(storage.articleMonitorSummary.partialProfiles, 1);
    assert.equal(storage.articleSnapshots.me.articles[0].citations, 42);
    assert.equal(storage.articleSnapshots.me.capturedAt, stamp);
    assert.equal(storage.latestArticleChanges.length, 0);
  }
  html = profileHtml({ total: 43, rows: [valid.replace('>42</a>', '>43</a>')] });
  await context.updateCitations();
  assert.equal(storage.latestArticleChanges[0].delta, 1);
  assert.equal(storage.articleMonitorSummary.partialProfiles, 0);
});

test('unreadable expanded responses keep previous papers outside the summary page', async () => {
  const first = articleRow({ id: 'a', title: 'First', citations: 9 });
  const last = articleRow({ id: 'b', title: 'Last', citations: 3 });
  let expanded = false;
  const { context, storage } = loadBackground({ scholarIds: ['me'] }, async url => ({
    ok: true, text: async () => url.includes('pagesize') ? '<html>unavailable</html>' :
      profileHtml({ total: 12, rows: expanded ? [first] : [first, last], hasMore: expanded })
  }));
  await context.updateCitations();
  expanded = true;
  await context.updateCitations();
  assert.equal(storage.articleSnapshots.me.articles.length, 2);
  assert.equal(storage.citationProfiles[0].articlesComplete, false);
  assert.match(storage.citationProfiles[0].articleFetchError, /incomplete paper list/);
});

test('avoids shifting annual values when the chart is incomplete', async () => {
  const prior = [{ year: 2023, citations: 12 }, { year: 2024, citations: 28 }];
  const cachedAt = '2025-06-10T00:00:00.000Z';
  const html = profileHtml({ total: 123, history: [...prior, { year: 2025, citations: 1 }] })
    .replace('<span class="gsc_g_al">28</span>', '');
  const { context, storage } = loadBackground({
    ownScholarId: 'me', lastUpdated: cachedAt,
    citationProfiles: [{ id: 'me', citationHistory: prior, citationHistoryUpdatedAt: cachedAt }]
  }, async () => ({ ok: true, text: async () => html }));
  await context.updateCitations();
  assert.equal(storage.ownCitationTotal, 123);
  assert.deepEqual(storage.citationProfiles[0].citationHistory, prior);
  assert.equal(storage.citationProfiles[0].citationHistoryUpdatedAt, cachedAt);
});

test('rejects broken grouping and unknown citation markup, keeping known zeroes', () => {
  const { context } = loadBackground();
  for (const input of ['3,,4', '2,1', 'not listed', '12,34,56', '5 5', '']) {
    assert.equal(context.parseCountNumber(input), null, input);
  }
  assert.equal(context.parseCountNumber('1,234,567'), 1234567);
  assert.equal(context.parseCountNumber('1\u202f234'), 1234);
  const row = articleRow({ id: 'foo', title: 'A study', citations: 42 });
  assert.equal(context.parseScholarArticles(row.replace('gsc_a_ac', 'unrecognized'), 'me').length, 0);
  assert.equal(context.parseScholarArticles(row.replace('>42</a>', '></a>42'), 'me').length, 0);
  assert.equal(context.parseScholarArticles(row.replace('>42</a>', '>42*</a>'), 'me')[0].citations, 42);
  assert.equal(context.parseScholarArticles(row.replace('>42</a>', '></a>'), 'me')[0].citations, 0);
});

test('an unexpectedly short later page with more results keeps unseen cached papers', async () => {
  const rows = Array.from({ length: 101 }, (_, i) => articleRow({ id: String(i), title: 'Title ' + i, citations: 5 }));
  const { context, storage } = loadBackground({
    scholarIds: ['me'], articleSnapshots: { me: { articles: [{ id: 'unseen', title: 'Earlier paper', citations: 22 }] } }
  }, async url => ({
    ok: true,
    text: async () => profileHtml({
      total: 850, hasMore: true, rows: url.includes('cstart') ? rows.slice(100)
        : url.includes('pagesize') ? rows.slice(0, 100) : rows.slice(0, 20)
    })
  }));
  await context.updateCitations();
  assert.equal(storage.citationProfiles[0].articlesComplete, false);
  assert.equal(storage.articleSnapshots.me.articles.length, 102);
  assert.equal(storage.articleSnapshots.me.articles.find(paper => paper.id === 'unseen').citations, 22);
});

test('sync schedule accepts the four preset intervals, clears manual mode and rejects malformed settings', async () => {
  const { context, storage } = loadBackground();
  const calls = [];
  context.chrome.alarms.create = (name, info) => calls.push([name, info.periodInMinutes]);
  context.chrome.alarms.clear = name => calls.push([name, 'clear']);
  for (const [value, expected] of [[undefined, 30], [30, 30], [60, 60], [180, 180], [360, 360],
    [0, 'clear'], [1, 30], ['0', 30], [null, 30], [-30, 30]]) {
    storage.syncInterval = value;
    await context.configureSchedule();
    assert.deepEqual(calls.pop(), ['periodicUpdate', expected]);
  }
});

test('manual mode and fresh data skip queued alarms, missed checks coalesce into one automatic sync', async () => {
  const { context, storage } = loadBackground({ ownScholarId: 'me', syncInterval: 0 });
  let attempts = 0;
  let next;
  context.chrome.alarms.create = (_, info) => { next = info; };
  context.updateCitations = async () => { attempts++; return true; };
  const alarm = () => context.chrome.alarms.onAlarm.fire({ name: 'periodicUpdate' });
  await alarm();
  assert.equal(attempts, 0);
  storage.syncInterval = 60;
  storage.lastAttemptedAt = new Date().toISOString();
  await context.configureSchedule();
  assert.equal(next.when, Date.parse(storage.lastAttemptedAt) + 3600000);
  await alarm();
  assert.equal(attempts, 0);
  storage.lastAttemptedAt = new Date(Date.now() - 7200000).toISOString();
  const before = Date.now();
  await context.configureSchedule();
  assert.ok(next.when >= before + 5000 && next.when <= Date.now() + 5000);
  await alarm();
  assert.equal(attempts, 1);
  storage.syncNotBefore = Date.now() + 7200000;
  await context.configureSchedule();
  assert.equal(next.when, storage.syncNotBefore);
  await alarm();
  assert.equal(attempts, 1);
});

test('toolbar can count unread gains, updates after read and undo, and can be hidden without losing the total', async () => {
  const { context, storage, action } = loadBackground({
    ownScholarId: 'me', ownCitationTotal: 89, uiLanguage: 'zh-CN', toolbarBadge: 'unread',
    articleCitationEvents: [{ id: 'a', unread: true }, { id: 'b', unread: true }, { id: 'c', unread: false }]
  });
  await context.updateToolbar();
  assert.equal(action.badgeText, '2');
  assert.match(action.title, /我的被引次数 89.*\n2 条未读/s);
  await context.handleMessage({ type: 'markActivityRead', ids: ['a', 'b'] });
  assert.equal(action.badgeText, '');
  await context.handleMessage({ type: 'restoreActivityUnread', ids: ['b'] });
  assert.equal(action.badgeText, '1');
  storage.toolbarBadge = 'off';
  await context.updateToolbar();
  assert.equal(action.badgeText, '');
  assert.match(action.title, /我的被引次数 89/);
  storage.toolbarBadge = 'invalid';
  await context.updateToolbar();
  assert.equal(action.badgeText, '89');
});

test('promoting a tracked profile does not discard the previous owner’s timeline, papers or stars', async () => {
  const { context, storage, action } = loadBackground({
    ownScholarId: 'me', trackedScholarIds: ['peer'], scholarIds: ['me', 'peer'],
    citationProfiles: [{ id: 'me', citationsNumber: 52 }, { id: 'peer', citationsNumber: 98 }],
    articleSnapshots: { me: { articles: [{ id: 'a' }] }, peer: { articles: [{ id: 'b' }] } },
    favoritePaperKeys: ['me|a', 'peer|b'],
    articleCitationEvents: [{ id: 'old', profileId: 'me', isOwn: true, unread: true, detectedAt: new Date().toISOString() }]
  });
  const result = await context.changeProfiles({ type: 'saveScholarConfig', ownScholarId: 'peer',
    trackedScholarIds: ['me'], previousIds: ['me', 'peer'] });
  assert.equal(result.ok, true);
  assert.equal(storage.ownCitationTotal, 98);
  assert.equal(action.badgeText, '98');
  assert.deepEqual([...storage.scholarIds], ['peer', 'me']);
  assert.deepEqual([...storage.favoritePaperKeys], ['me|a', 'peer|b']);
  assert.equal(storage.articleCitationEvents[0].isOwn, false);
  assert.equal(storage.articleCitationEvents[0].unread, true);
  assert.equal(storage.articleSnapshots.me.articles[0].id, 'a');
});

test('only a completed public page for a currently blocked profile resumes, respecting manual mode and cooldown', async () => {
  const { context, storage } = loadBackground({
    ownScholarId: 'me', trackedScholarIds: ['peer'], syncInterval: 30,
    citationProfiles: [{ id: 'me' }, { id: 'peer', articleFetchError:
      'Citation totals were updated, but the full article list could not be loaded. Google Scholar requested browser verification.' }]
  });
  const origin = 'https://scholar.google.com/citations';
  const fire = (url, status = 'complete', incognito = false) =>
    context.chrome.tabs.onUpdated.fire(1, { status }, { url, incognito });
  const peer = origin + '?user=peer';
  const calls = [];
  context.updateCitations = async id => { calls.push(id); return false; };
  for (const target of [undefined, 'https://example.org/citations?user=peer', 'http://scholar.google.com/citations?user=peer',
    'https://scholar.google.com/sorry/index?user=peer', origin + '/extra?user=peer', origin + '?user=me',
    origin + '?user=untracked', peer + '&user=other', peer + '&view_op=view_photo', peer + '&citation_for_view=peer:p1']) {
    await fire(target);
  }
  await fire(peer, 'loading');
  await fire(peer, 'complete', true);
  storage.syncInterval = 0;
  await fire(peer);
  storage.syncInterval = 30;
  storage.syncNotBefore = Date.now() + 10000;
  await fire(peer);
  delete storage.syncNotBefore;
  assert.deepEqual(calls, []);
  await Promise.all([fire(peer + '&view_op=list_works'), fire(peer)]);
  await fire(peer);
  assert.deepEqual(calls, ['peer']);
  const session = await context.chrome.storage.session.get();
  assert.deepEqual(Object.keys(session), ['lastResumeAt']);
  await context.chrome.storage.session.set({ lastResumeAt: Date.now() - 60001 });
  storage.trackedScholarIds = [];
  await fire(peer);
  assert.deepEqual(calls, ['peer']);
  storage.lastUpdateError = 'Google Scholar redirected this request to Google verification.';
  await fire(origin + '?user=me');
  assert.deepEqual(calls, ['peer', 'me']);
});

test('persisted Retry-After gates queued profiles, alarm and manual requests across a worker restart', async () => {
  const before = Date.now();
  const requests = [];
  const { context, storage } = loadBackground({
    ownScholarId: 'me', trackedScholarIds: ['a', 'b', 'c'], lastUpdated: '2026-04-01T12:00:00Z',
    citationProfiles: [{ id: 'me', citations: '97', citationsNumber: 97 }],
    articleSnapshots: { me: { capturedAt: '2026-04-01T12:00:00Z', articles: [{ id: 'me:1', citations: 17 }] } }
  }, async url => {
    requests.push(url);
    return { ok: false, status: 429, headers: { get: name => name === 'Retry-After' ? '7200' : null } };
  });
  assert.equal(await context.updateCitations(), false);
  assert.equal(requests.length, 2);
  assert.ok(storage.syncNotBefore >= before + 7200000 && storage.syncNotBefore <= Date.now() + 7200000);
  assert.equal(storage.ownCitationTotal, 97);
  assert.equal(storage.articleSnapshots.me.articles[0].citations, 17);
  assert.equal(storage.lastUpdated, '2026-04-01T12:00:00Z');
  const reboot = loadBackground(storage, async url => { requests.push(url); });
  assert.equal((await reboot.context.handleMessage({ type: 'refreshCitations' })).ok, false);
  await reboot.context.scheduledUpdate();
  await reboot.context.resumeOnProfile('me');
  assert.equal(requests.length, 2);
  const now = Date.parse('2026-02-12T09:00:00Z');
  for (const value of [null, 'bad', '-50', '0', '1', '100']) {
    assert.equal(context.rateLimitDeadline(value, now), now + 30 * 60000);
  }
  assert.equal(context.rateLimitDeadline('Thu, 12 Feb 2026 11:00:00 GMT', now), now + 7200000);
});

test('a challenge stops later batches and the correct profile return completes pending work without rechecking successes', async () => {
  let blocked = true;
  const calls = [];
  const { context, storage } = loadBackground({ ownScholarId: 'me', trackedScholarIds: ['a', 'b', 'c', 'd'] }, async url => {
    const id = new URL(url).searchParams.get('user');
    calls.push(id);
    return { ok: true, text: async () => blocked && id === 'a' ? '<html>unusual traffic</html>' : profileHtml({ total: 0 }) };
  });
  assert.equal(await context.updateCitations(), true);
  assert.deepEqual(calls, ['me', 'a']);
  const first = storage.citationProfiles[0].lastSyncedAt;
  assert.equal(storage.citationProfiles[2].deferred, true);
  assert.equal(await context.resumeOnProfile('b'), false);
  blocked = false;
  assert.equal(await context.resumeOnProfile('a'), true);
  assert.deepEqual(calls, ['me', 'a', 'a', 'b', 'c', 'd']);
  assert.equal(storage.citationProfiles[0].lastSyncedAt, first);
  assert.equal(storage.articleSnapshots.me.capturedAt, first);
  assert.ok(storage.citationProfiles.every(profile => !profile.error && !profile.deferred));
  assert.equal(storage.articleMonitorSummary.partialProfiles, 0);
  assert.equal(await context.resumeOnProfile('a'), false);
  assert.deepEqual(await context.chrome.storage.session.get(), {});
});

test('a quick second profile load is coalesced into a single delayed retry, never a polling loop', async () => {
  let requests = 0;
  const { context, storage } = loadBackground({ ownScholarId: 'me', lastUpdateError: 'Google Scholar requested browser verification.' },
    async () => {
      requests++;
      return { ok: true, text: async () => requests === 1 ? 'not a robot' : profileHtml({ total: 21 }) };
    });
  const alarms = new Map();
  context.chrome.alarms.get = name => alarms.get(name);
  context.chrome.alarms.clear = name => alarms.delete(name);
  context.chrome.alarms.create = (name, options) => alarms.set(name, options);
  const trigger = () => context.chrome.alarms.onAlarm.fire({ name: 'retryPendingAccess' });
  const profile = () => context.chrome.tabs.onUpdated.fire(1, { status: 'complete' },
    { url: 'https://scholar.google.com/citations?user=me' });
  await profile();
  assert.equal(requests, 1);
  assert.equal(alarms.size, 0, 'no extra attempt without a new navigation');
  await profile();
  await profile();
  assert.equal(requests, 1);
  assert.equal(alarms.size, 1);
  const alarm = alarms.get('retryPendingAccess');
  const { lastResumeAt } = await context.chrome.storage.session.get();
  assert.equal(alarm.when, lastResumeAt + 60000);
  assert.equal(alarm.periodInMinutes, undefined);
  await context.chrome.storage.session.set({ lastResumeAt: Date.now() - 61000 });
  await trigger();
  assert.equal(requests, 2);
  assert.equal(storage.ownCitationTotal, 21);
  assert.equal(alarms.size, 0);
  await trigger();
  await profile();
  assert.equal(requests, 2);

  storage.lastUpdateError = 'Google Scholar requested browser verification.';
  await context.chrome.storage.session.set({ lastResumeAt: Date.now() });
  await profile();
  assert.equal(alarms.size, 1);
  storage.syncInterval = 0;
  context.chrome.storage.onChanged.fire({ syncInterval: { newValue: 0 } }, 'local');
  assert.equal(alarms.has('retryPendingAccess'), false);
  await trigger();
  assert.equal(requests, 2);
});

test('a matching tab that finishes during a failed resume is remembered until the cooldown ends', async () => {
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  let started;
  const requestStarted = new Promise(resolve => { started = resolve; });
  let requests = 0;
  const { context } = loadBackground({ ownScholarId: 'me', lastUpdateError: 'Google Scholar requested browser verification.' },
    async () => {
      requests++;
      started();
      await waiting;
      return { ok: true, text: async () => 'unusual traffic' };
    });
  const scheduled = [];
  context.chrome.alarms.create = name => scheduled.push(name);
  const first = context.resumeOnProfile('me');
  await requestStarted;
  const second = context.resumeOnProfile('me');
  release();
  await Promise.all([first, second]);
  assert.equal(requests, 1);
  assert.deepEqual(scheduled, ['retryPendingAccess']);
});

test('local portraits merge by profile, guard stale edits, and never pass through the Scholar fetch path', async () => {
  let requests = 0;
  const { context, storage } = loadBackground({ ownScholarId: 'me', trackedScholarIds: ['peer'] }, async () => {
    requests++;
    return { ok: true, text: async () => profileHtml({ total: 10 }) };
  });
  const photo = 'data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA';
  const set = (profileId, value, expected = null) => context.handleMessage({ type: 'setAvatarOverride', profileId, value, expected });
  assert.equal((await set('unknown', 'initials')).error, 'profileChanged');
  assert.equal((await set('me', 'https://example.test/photo.jpg')).error, 'avatarInvalid');
  assert.equal((await set('me', 'data:image/webp;base64,bad')).error, 'avatarInvalid');
  assert.equal((await set('__proto__', 'initials')).ok, false);
  const changes = await Promise.all([set('me', photo), set('peer', 'initials')]);
  assert.ok(changes.every(result => result.ok));
  assert.equal((await set('me', 'initials')).error, 'avatarConflict');
  assert.deepEqual({ ...storage.avatarOverrides }, { me: photo, peer: 'initials' });
  assert.equal(requests, 0);
  assert.equal(await context.updateCitations(), true);
  assert.equal(requests, 2);
  assert.equal((await context.handleMessage({ type: 'getState' })).avatarOverrides.me, photo);
  assert.ok(!JSON.stringify(storage.citationProfiles).includes(photo));
  assert.ok(!JSON.stringify(storage.articleSnapshots).includes(photo));
  await context.changeProfiles({ type: 'saveScholarConfig', ownScholarId: 'peer', trackedScholarIds: ['me'] });
  assert.deepEqual({ ...storage.avatarOverrides }, { me: photo, peer: 'initials' });
  await context.changeProfiles({ type: 'removeTrackedScholarId', id: 'me' });
  assert.deepEqual({ ...storage.avatarOverrides }, { peer: 'initials' });
  assert.equal((await set('me', 'initials', photo)).error, 'profileChanged');
  assert.equal((await set('peer', null, 'initials')).ok, true);
  assert.deepEqual({ ...storage.avatarOverrides }, {});
});

test('lazy Scholar photos are recognized, failed replacements cannot borrow another person’s image', async () => {
  const { context } = loadBackground({}, async () => { throw new Error('Offline'); });
  const img = '<img id="gsc_prf_pup-img" src="placeholder" data-src="/citations?view_op=view_photo&amp;user=me&amp;citpid=9">';
  const url = 'https://scholar.google.com/citations?view_op=view_photo&user=me&citpid=9';
  assert.equal(context.parseProfilePhoto(img, 'me'), url);
  const cached = { data: 'old', source: url.replace('pid=9', 'pid=1'), updatedAt: Date.now() };
  assert.equal(await context.syncProfilePhoto(img, 'me', cached), cached);
  assert.equal(await context.syncProfilePhoto(img, 'me', { ...cached, source: cached.source.replace('user=me', 'user=me2') }), null);
  assert.equal(await context.syncProfilePhoto('<img id="gsc_prf_pup-img" src="/citations/images/avatar_scholar_128.png">', 'me', cached), null);
});
