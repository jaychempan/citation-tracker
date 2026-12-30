const previewNow = '2026-07-25T10:42:00.000Z';
const previewState = {
  ownScholarId: 'DhtAFkwAAAAJ',
  trackedScholarIds: ['abc123AAAAAJ'],
  scholarIds: ['DhtAFkwAAAAJ', 'abc123AAAAAJ'],
  ownCitations: '820,884',
  citations: '822,517',
  ownCitationDelta: 4,
  citationDelta: 7,
  lastUpdated: previewNow,
  lastUpdateError: null,
  articleMonitorSummary: {
    trackedArticles: 86,
    changedArticles: 3,
    citationGain: 7,
    baselineReady: true,
    historyEvents: 4,
    partialProfiles: 0,
    lastChangeAt: previewNow
  },
  citationProfiles: [
    {
      id: 'DhtAFkwAAAAJ',
      name: 'Kaiming He',
      url: '#',
      citations: '820,884',
      citationsNumber: 820884,
      hIndex: '77',
      i10Index: '89',
      citationHistoryUpdatedAt: previewNow,
      citationHistory: [
        { year: 2016, citations: 5586 }, { year: 2017, citations: 13909 },
        { year: 2018, citations: 30268 }, { year: 2019, citations: 52611 },
        { year: 2020, citations: 71864 }, { year: 2021, citations: 97402 },
        { year: 2022, citations: 114267 }, { year: 2023, citations: 124763 },
        { year: 2024, citations: 130311 }, { year: 2025, citations: 131936 },
        { year: 2026, citations: 80322 }
      ],
      trackedArticles: 42,
      changedArticles: 2,
      articleCitationGain: 5,
      articlesComplete: true
    },
    {
      id: 'abc123AAAAAJ',
      name: 'Mei Lin',
      url: '#',
      citations: '1,633',
      citationsNumber: 1633,
      hIndex: '21',
      i10Index: '39',
      citationHistoryUpdatedAt: previewNow,
      citationHistory: [
        { year: 2022, citations: 48 }, { year: 2023, citations: 112 },
        { year: 2024, citations: 284 }, { year: 2025, citations: 506 },
        { year: 2026, citations: 391 }
      ],
      trackedArticles: 44,
      changedArticles: 1,
      articleCitationGain: 2,
      articlesComplete: true
    }
  ],
  latestArticleChanges: [],
  articleCitationEvents: []
};

const previewEvents = [
  {
    articleId: 'paper-a',
    title: 'Deep residual learning for image recognition',
    profileId: 'DhtAFkwAAAAJ',
    profileName: 'Kaiming He',
    isOwn: true,
    authors: 'K. He, X. Zhang, S. Ren, J. Sun',
    publication: 'Proceedings of CVPR, 2016',
    year: '2016',
    previousCitations: 255120,
    currentCitations: 255124,
    delta: 4
  },
  {
    articleId: 'paper-b',
    title: 'Reliable adaptation under long-tailed distribution shifts',
    profileId: 'abc123AAAAAJ',
    profileName: 'Mei Lin',
    isOwn: false,
    authors: 'M. Lin, A. Rao, S. Chen',
    publication: 'IEEE Transactions on Pattern Analysis and Machine Intelligence, 2024',
    year: '2024',
    previousCitations: 18,
    currentCitations: 20,
    delta: 2
  },
  {
    articleId: 'paper-c',
    title: 'Delving deep into rectifiers',
    profileId: 'DhtAFkwAAAAJ',
    profileName: 'Kaiming He',
    isOwn: true,
    authors: 'K. He, X. Zhang, S. Ren, J. Sun',
    publication: 'Proceedings of ICCV, 2015',
    year: '2015',
    previousCitations: 74462,
    currentCitations: 74463,
    delta: 1
  },
  {
    articleId: 'paper-d',
    title: 'A benchmark for reproducible citation graph analysis',
    profileId: 'abc123AAAAAJ',
    profileName: 'Mei Lin',
    isOwn: false,
    authors: 'M. Lin, T. Okafor',
    publication: 'Scientometrics 129, 881-904, 2024',
    year: '2024',
    previousCitations: 7,
    currentCitations: 8,
    delta: 1,
    detectedAt: '2026-07-22T08:15:00.000Z'
  }
].map((event, index) => ({
  ...event,
  id: `${event.detectedAt || previewNow}|${event.profileId}|${event.articleId}`,
  detectedAt: event.detectedAt || previewNow,
  articleUrl: '#article',
  citationsUrl: '#citations',
  previewOrder: index
}));

previewState.articleCitationEvents = previewEvents;
previewState.latestArticleChanges = previewEvents.slice(0, 3);
previewState.articleSnapshots = {
  DhtAFkwAAAAJ: {
    profileId: 'DhtAFkwAAAAJ',
    profileName: 'Kaiming He',
    capturedAt: previewNow,
    articles: [
      {
        id: 'paper-a',
        title: 'Deep residual learning for image recognition',
        authors: 'K. He, X. Zhang, S. Ren, J. Sun',
        publication: 'Proceedings of CVPR, 2016',
        year: '2016',
        citations: 255124,
        articleUrl: '#article-a',
        citationsUrl: '#citations-a'
      },
      {
        id: 'paper-c',
        title: 'Delving deep into rectifiers',
        authors: 'K. He, X. Zhang, S. Ren, J. Sun',
        publication: 'Proceedings of ICCV, 2015',
        year: '2015',
        citations: 74463,
        articleUrl: '#article-c',
        citationsUrl: '#citations-c'
      },
      {
        id: 'paper-e',
        title: 'Mask R-CNN',
        authors: 'K. He, G. Gkioxari, P. Dollar, R. Girshick',
        publication: 'Proceedings of ICCV, 2017',
        year: '2017',
        citations: 68842,
        articleUrl: '#article-e',
        citationsUrl: '#citations-e'
      },
      {
        id: 'paper-f',
        title: 'Spatial pyramid pooling in deep convolutional networks',
        authors: 'K. He, X. Zhang, S. Ren, J. Sun',
        publication: 'IEEE Transactions on Pattern Analysis and Machine Intelligence, 2015',
        year: '2015',
        citations: 54871,
        articleUrl: '#article-f',
        citationsUrl: '#citations-f'
      }
    ]
  },
  abc123AAAAAJ: {
    profileId: 'abc123AAAAAJ',
    profileName: 'Mei Lin',
    capturedAt: previewNow,
    articles: [
      {
        id: 'paper-b',
        title: 'Reliable adaptation under long-tailed distribution shifts',
        authors: 'M. Lin, A. Rao, S. Chen',
        publication: 'IEEE Transactions on Pattern Analysis and Machine Intelligence, 2024',
        year: '2024',
        citations: 20,
        articleUrl: '#article-b',
        citationsUrl: '#citations-b'
      },
      {
        id: 'paper-d',
        title: 'A benchmark for reproducible citation graph analysis',
        authors: 'M. Lin, T. Okafor',
        publication: 'Scientometrics 129, 881-904, 2024',
        year: '2024',
        citations: 8,
        articleUrl: '#article-d',
        citationsUrl: '#citations-d'
      },
      {
        id: 'paper-g',
        title: 'Calibration for robust medical image classifiers',
        authors: 'M. Lin, A. Malik, P. Huang',
        publication: 'Medical Image Analysis, 2025',
        year: '2025',
        citations: 16,
        articleUrl: '#article-g',
        citationsUrl: '#citations-g'
      }
    ]
  }
};

const previewParams = new URLSearchParams(window.location.search);
const previewMode = previewParams.get('mode');

if (previewMode === 'many') {
  const venues = [
    'Computer Vision and Image Understanding',
    'Pattern Recognition',
    'Neural Information Processing Systems',
    'International Conference on Learning Representations'
  ];

  Array.from({ length: 18 }, (_value, index) => {
    const paperNumber = index + 1;
    previewState.articleSnapshots.DhtAFkwAAAAJ.articles.push({
      id: `paper-extra-${paperNumber}`,
      title: `Additional study of robust visual representations ${paperNumber}`,
      authors: 'K. He, X. Zhang, S. Ren, J. Sun',
      publication: `${venues[index % venues.length]}, ${2021 + (index % 5)}`,
      year: String(2021 + (index % 5)),
      citations: 7 + index,
      articleUrl: `#article-extra-${paperNumber}`,
      citationsUrl: `#citations-extra-${paperNumber}`
    });
  });
}

if (previewMode === 'empty') {
  previewState.articleSnapshots = {};
  previewState.articleCitationEvents = [];
  previewState.latestArticleChanges = [];
  previewState.articleMonitorSummary = {
    ...previewState.articleMonitorSummary,
    trackedArticles: 0,
    changedArticles: 0,
    citationGain: 0,
    baselineReady: false,
    historyEvents: 0,
    lastChangeAt: null
  };
}

if (previewMode === 'baseline') {
  previewState.articleCitationEvents = [];
  previewState.latestArticleChanges = [];
  previewState.articleMonitorSummary = {
    ...previewState.articleMonitorSummary,
    changedArticles: 0,
    citationGain: 0,
    baselineReady: false,
    historyEvents: 0,
    lastChangeAt: null
  };
}

if (previewMode === 'baseline' || previewMode === 'empty') {
  previewState.ownCitationDelta = null;
  previewState.citationDelta = null;
  previewState.citationProfiles.forEach(profile => { profile.changedArticles = profile.articleCitationGain = 0; });
}

if (previewMode === 'error') {
  previewState.lastUpdateError = 'Google Scholar redirected this request to Google verification. Open the Scholar profile in a normal tab, complete the check, then refresh again.';
  previewState.latestArticleChanges = [];
  previewState.articleCitationEvents = [];
}

if (previewMode === 'verification' || previewMode === 'limited' || previewMode === 'partial') {
  const limited = previewMode === 'limited';
  const partial = previewMode === 'partial';
  const issue = limited ? 'Google Scholar rate-limited the request (HTTP 429).' :
    'Google Scholar requested browser verification. Open the profile to complete the check.';
  previewState.lastAttemptedAt = new Date().toISOString();
  previewState.articleMonitorSummary.partialProfiles = partial ? 1 : 2;
  if (limited) previewState.syncNotBefore = Date.now() + 3600000;
  if (!partial) previewState.lastUpdateError = issue;
  for (const profile of previewState.citationProfiles) {
    if (!partial || profile.id !== previewState.ownScholarId) {
      profile.error = issue;
      profile.articlesComplete = false;
    }
  }
}

// The public demo uses a small fictional library. It never calls extension APIs
// or fetches a Scholar page. Sample edits are in memory and can follow a full-tab handoff.
const demoMode = previewParams.has('demo') || document.documentElement.getAttribute('data-sample') === 'true';
// Two illustrated stand-ins for the public sample. No Scholar images or URLs.
function samplePortrait(index) {
  const canvas = document.createElement('canvas');
  if (!canvas.getContext) return null;
  canvas.width = canvas.height = 160;
  const pen = canvas.getContext('2d');
  pen.scale(2, 2);
  const ink = index ? '#372938' : '#20243b';
  const skin = index ? '#e8ad87' : '#f7c6a2';
  const fill = (color, path) => {
    pen.fillStyle = color;
    pen.fill(new Path2D(path));
  };
  const stroke = (color, path, width) => {
    pen.strokeStyle = color;
    pen.lineWidth = width;
    pen.lineCap = 'round';
    pen.stroke(new Path2D(path));
  };
  fill(index ? '#f7d6ae' : '#b5d6f7', 'M0 0H80V80H0Z');
  fill(ink, index
    ? 'M21 39Q5 13 29 9Q38 3 47 9Q67 9 60 39L52 46H28Z'
    : 'M16 55C20 44 9 12 32 9C51 2 64 19 61 39L65 66H14Z');
  fill(index ? '#864039' : '#324c94', 'M8 80Q9 64 32 59H48Q71 64 72 80Z');
  fill('#fffaf5', 'M28 60L40 76L52 60L46 58H34Z');
  fill(skin, 'M33 42H47V60L40 67L33 60ZM23 35C15 29 16 44 25 44H55C64 44 65 29 57 35Z');
  fill('#c97f68', 'M33 47H47V54Q42 60 33 57Z');
  fill(skin, index
    ? 'M23 29Q28 27 30 21Q44 27 54 24L57 32V39C55 61 25 61 23 39Z'
    : 'M23 31Q36 29 43 17Q50 27 57 29L56 39C54 60 26 60 24 39Z');
  if (index) stroke(ink, 'M24 33H37V37Q37 42 31 42Q24 42 24 36ZM43 33H56V36Q56 42 49 42Q43 42 43 37ZM37 35H43', 1.9);
  stroke(ink, 'M31 36V37M49 36V37', 3);
  stroke('#973d43', 'M36 46Q40 50 44 46', 2);
  return { data: canvas.toDataURL('image/webp', 0.93) };
}

function populateSample() {
  const updatedAt = new Date().toISOString();
  const year = new Date(updatedAt).getFullYear();
  const examples = [[
    ['Learning visual features from sparse labels', 4850, 'CVPR', 9],
    ['A practical guide to long-tailed recognition', 2763, 'ICCV', 7],
    ['Uncertainty in image retrieval', 1632, 'NeurIPS', 6],
    ['When does self-training improve transfer?', 1143, 'ICML', 4],
    ['Open-set recognition with local prototypes', 1014, 'ICLR', 4],
    ['A small benchmark for large vision models', 826, 'ECCV', 3],
    ['Mapping the limits of data augmentation', 245, 'CVPR', 2],
    ['Evaluating visual reasoning across languages', 13, 'ACL', 1]
  ], [
    ['Robust adaptation under distribution shift', 648, 'ICLR', 5],
    ['Measuring uncertainty in graphs', 506, 'KDD', 4],
    ['What makes a citation network stable?', 261, 'WWW', 3],
    ['Calibration for medical image classifiers', 134, 'MICCAI', 2],
    ['Tracking the spread of research ideas', 84, 'Scientometrics', 1],
    ['Efficient graph alignment at scale', 0, 'NeurIPS', 0]
  ]];
  const history = [[45, 169, 368, 682, 981, 1410, 1734, 2108, 2653, 2336], [21, 91, 234, 411, 502, 374]];
  const samples = previewState.citationProfiles.map((profile, i) => {
    const id = i === 0 ? 'sample-chen' : 'sample-lin';
    const name = i === 0 ? 'Lina Chen' : 'Mei Lin';
    const articles = examples[i].map(([title, citations, venue, age], n) => ({
      id: id + ':paper-' + n, title, citations, year: String(year - age),
      publication: venue + ', ' + (year - age),
      authors: i === 0 ? 'L. Chen, A. Rao, J. Park' : 'M. Lin, D. Walker, T. Okafor'
    }));
    const citationsNumber = articles.reduce((total, article) => total + article.citations, 0);
    const citationHistory = history[i].map((citations, index) => ({
      citations, year: year - history[i].length + 1 + index
    }));
    const data = { ...profile, id, name, photo: samplePortrait(i), citations: citationsNumber.toLocaleString('en-US'), citationsNumber,
      hIndex: i === 0 ? '8' : '5', i10Index: i === 0 ? '8' : '5', citationHistory, citationHistoryUpdatedAt: updatedAt,
      trackedArticles: articles.length };
    return { data, snapshot: { profileId: id, profileName: name, capturedAt: updatedAt, articles } };
  });
  const events = [[0, 0, 4, 0], [1, 0, 2, 0], [0, 1, 1, 0], [1, 2, 3, 2], [0, 4, 2, 4],
    [0, 0, 7, 12], [1, 1, 5, 19], [0, 2, 4, 26], [1, 4, 1, 40]]
    .map(([i, n, delta, days], index) => {
      const { data, snapshot } = samples[i];
      const article = snapshot.articles[n];
      const currentCitations = article.citations - (days && !i && !n ? 4 : 0);
      return {
        ...article, id: 'sample-event-' + index, articleId: article.id, profileId: data.id,
        profileName: data.name, isOwn: i === 0, previousCitations: currentCitations - delta,
        currentCitations, delta, unread: index < 3,
        detectedAt: new Date(Date.parse(updatedAt) - days * 86400000).toISOString()
      };
    });
  const ids = samples.map(sample => sample.data.id);
  Object.assign(previewState, {
    ownScholarId: ids[0], scholarIds: ids, trackedScholarIds: ids.slice(1),
    citationProfiles: samples.map(sample => sample.data),
    articleSnapshots: Object.fromEntries(samples.map(sample => [sample.data.id, sample.snapshot])),
    ownCitations: samples[0].data.citations, lastUpdated: updatedAt, citations: '14,119',
    ownCitationDelta: 5, articleCitationEvents: events, latestArticleChanges: events.slice(0, 3),
    articleMonitorSummary: { ...previewState.articleMonitorSummary, trackedArticles: 14, historyEvents: events.length, lastChangeAt: updatedAt },
    favoritePaperKeys: [ids[0] + '|' + ids[0] + ':paper-1']
  });
}

if (demoMode || previewMode === 'showcase') populateSample();

if (previewMode === 'one') {
  previewState.citationProfiles.length = 1;
  previewState.scholarIds.length = 1;
  previewState.trackedScholarIds = [];
  delete previewState.articleSnapshots.abc123AAAAAJ;
  previewState.articleCitationEvents = previewEvents.filter(event => event.isOwn);
  previewState.latestArticleChanges = previewState.articleCitationEvents;
  previewState.articleMonitorSummary = { ...previewState.articleMonitorSummary, trackedArticles: 4, changedArticles: 2, citationGain: 5 };
  previewState.citationProfiles[0].trackedArticles = 4;
  previewState.ownCitationDelta = previewState.citationDelta = 5;
}

if (previewMode === 'fresh') {
  Object.keys(previewState).forEach(key => delete previewState[key]);
  Object.assign(previewState, { ownScholarId: '', scholarIds: [], trackedScholarIds: [] });
}

if (demoMode) {
  document.documentElement.setAttribute('data-sample', 'true');
  const style = document.createElement('style');
  style.textContent = `
    #manageButton, #refreshButton, .remove-button, #inputPanel :is(.actions, .privacy-hint, textarea),
    .preference-row:has(#toolbarBadge, #syncInterval), #nextSync,
    .profile-name svg, #scholarSearchLink { display: none !important; }
    .profile-name { display: none; }
    html:not([data-layout="popup"]) body:not(.workspace) { width: 100%; height: 100dvh; }
    html[data-layout="popup"]:has(body:not(.workspace)) {
      height: 100dvh;
      background: var(--bg);
      display: grid;
      place-items: center;
      grid-template-columns: minmax(0, 1fr);
    }
    @media (min-width: 450px) and (min-height: 580px) {
      html[data-layout="popup"] body:not(.workspace) {
        border-radius: 14px;
        box-shadow: 0 0 0 1px var(--line), 0 14px 42px -10px rgb(16 24 53 / 17%);
      }
    }
    @container header (max-width: 450px) {
      .app-bar .own-badge { font-size: 10px; padding: 1px 3px; }
      .app-bar:has(.own-badge):has(#jumpTop:not([hidden])) .logo { display: none; }
    }
    @container header (max-width: 340px) {
      .app-bar:has(.own-badge) .logo { display: none; }
    }
    main, .wide .overview, .wide .dashboard > .view-panel { overscroll-behavior: auto; }
  `;
  document.head.append(style);
  if (window.parent === window) {
    const badge = document.createElement('span');
    badge.className = 'own-badge';
    badge.setAttribute('data-i18n', 'demoData');
    document.querySelector('.app-bar h1').after(badge);
  }
  document.addEventListener('DOMContentLoaded', () => {
    CitationI18n.messages.demoData = ['Sample data', '示例数据'];
  });
  document.getElementById('workspaceLink').addEventListener('click', event => {
    const target = new URL(event.currentTarget.href);
    target.searchParams.set('lang', CitationI18n.getLanguage());
    target.searchParams.set('theme', document.documentElement.getAttribute('data-theme'));
    target.searchParams.set('appearance', document.documentElement.getAttribute('data-appearance'));
    event.currentTarget.href = target;
  });
}

function readPreference(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

// A one-use, same-origin channel gives the website sample the extension's
// handoff behavior without putting a visitor's search in the URL or on disk.
const demoSession = demoMode && location.protocol !== 'file:' && typeof BroadcastChannel !== 'undefined' ? {
  async set({ workspaceTransfer }) {
    const channel = new BroadcastChannel('citation-demo-' + workspaceTransfer.token);
    const timeout = setTimeout(() => channel.close(), 15000);
    const favorites = [...previewState.favoritePaperKeys];
    const unread = previewState.articleCitationEvents.filter(event => event.unread).map(event => event.id);
    channel.onmessage = event => {
      if (event.data !== 'read') return;
      channel.postMessage({ workspaceTransfer, favorites, unread });
      channel.close();
      clearTimeout(timeout);
    };
  },
  async get() { return incomingSample; },
  async remove() { /* Both ends close after the first message. */ }
} : undefined;
const incomingSample = demoSession && previewParams.has('resume') ? new Promise(resolve => {
  const token = previewParams.get('resume');
  const channel = new BroadcastChannel('citation-demo-' + token);
  const timeout = setTimeout(() => { channel.close(); resolve({}); }, 1200);
  channel.onmessage = ({ data }) => {
    if (data?.workspaceTransfer?.token !== token) return;
    previewState.favoritePaperKeys = data.favorites;
    previewState.articleCitationEvents.forEach(event => { event.unread = data.unread.includes(event.id); });
    channel.close();
    clearTimeout(timeout);
    resolve({ workspaceTransfer: data.workspaceTransfer });
  };
  channel.postMessage('read');
}) : null;

window.chrome = {
  i18n: {
    getUILanguage: () => previewParams.get('lang') || navigator.language
  },
  storage: {
    session: demoSession,
    local: {
      async get() {
        return {
          uiLanguage: previewParams.get('lang') || readPreference('previewLanguage'),
          uiTheme: previewParams.get('theme') || readPreference('previewTheme'),
          uiAppearance: previewParams.get('appearance') || readPreference('previewAppearance'),
          uiDensity: previewParams.get('density') || readPreference('previewDensity'),
          showAvatars: readPreference('previewAvatars') !== 'false',
          startView: readPreference('previewStart')
        };
      },
      async set(values) {
        try {
          if (values.uiLanguage) localStorage.setItem('previewLanguage', values.uiLanguage);
          if (values.uiTheme) localStorage.setItem('previewTheme', values.uiTheme);
          if (values.uiAppearance) localStorage.setItem('previewAppearance', values.uiAppearance);
          if (values.uiDensity) localStorage.setItem('previewDensity', values.uiDensity);
          if ('showAvatars' in values) localStorage.setItem('previewAvatars', values.showAvatars);
          if (values.startView) localStorage.setItem('previewStart', values.startView);
        } catch { /* The live demo also works without persistent preferences. */ }
        if (demoMode && window.parent !== window) {
          window.parent.postMessage({ type: 'sample-preferences', ...values }, location.origin);
        }
      }
    }
  },
  runtime: {
    getManifest() { return { version: document.documentElement.getAttribute('data-version') }; },
    async sendMessage(message) {
      if (message.type === 'getState') {
        if (incomingSample) await incomingSample;
        return previewState;
      }
      if (message.type === 'setAvatarOverride') {
        const choices = { ...previewState.avatarOverrides };
        if (message.value === null) delete choices[message.profileId];
        else choices[message.profileId] = message.value;
        previewState.avatarOverrides = choices;
        return { ok: true };
      }
      if (message.type === 'setPaperFavorite') {
        const keys = new Set(previewState.favoritePaperKeys);
        const key = message.profileId + '|' + message.articleId;
        if (message.favorite) keys.add(key);
        else keys.delete(key);
        previewState.favoritePaperKeys = [...keys];
        return { ok: true, favoritePaperKeys: [...keys] };
      }
      if (message.type === 'markActivityRead' || message.type === 'restoreActivityUnread') {
        const unread = message.type === 'restoreActivityUnread';
        const changedIds = [];
        previewState.articleCitationEvents.forEach(event => {
          if (message.ids.includes(event.id) && Boolean(event.unread) !== unread) {
            event.unread = unread;
            changedIds.push(event.id);
          }
        });
        return { ok: true, changedIds };
      }
      return { ok: true };
    }
  }
};

if (demoMode) window.addEventListener('message', event => {
  if (event.source !== window.parent || event.origin !== location.origin || event.data?.type !== 'sample-view') return;
  if (event.data.lang && CitationI18n.normalizeLanguage(event.data.lang) !== CitationI18n.getLanguage()) {
    applyLanguage(event.data.lang);
  }
  if (event.data.theme) applyTheme(event.data.theme);
  if (event.data.appearance) applyAppearance(event.data.appearance);
  if (event.data.view) setActiveView(event.data.view);
});
