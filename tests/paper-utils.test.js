const assert = require('node:assert/strict');
const test = require('node:test');

const {
  buildPaperRows,
  filterAndSortPapers,
  getScholarSearchUrl
} = require('../chrome/paper-utils.js');

const state = {
  ownScholarId: 'profile-a',
  lastUpdated: '2026-07-26T08:00:00.000Z',
  citationProfiles: [
    { id: 'profile-a', name: 'Mei Lin' },
    { id: 'profile-b', name: 'Ravi Kumar' }
  ],
  latestArticleChanges: [
    {
      profileId: 'profile-a',
      articleId: 'paper-2',
      delta: 3,
      detectedAt: '2026-07-26T08:00:00.000Z'
    }
  ],
  articleSnapshots: {
    'profile-a': {
      profileId: 'profile-a',
      profileName: 'Mei Lin',
      capturedAt: '2026-07-26T08:00:00.000Z',
      articles: [
        {
          id: 'paper-1',
          title: 'Robust Vision Models',
          authors: 'Mei Lin, Ana Silva',
          publication: 'CVPR',
          year: '2024',
          citations: 42
        },
        {
          id: 'paper-2',
          title: 'Adaptive Prompt Learning',
          authors: 'Mei Lin',
          publication: 'TMLR',
          year: '2026',
          citations: 18
        }
      ]
    },
    'profile-b': {
      profileName: 'Ravi Kumar',
      capturedAt: '2026-07-25T08:00:00.000Z',
      articles: [
        {
          id: 'paper-3',
          title: 'Citation Graph Analysis',
          authors: 'Ravi Kumar',
          publication: 'Scientometrics',
          year: '2025',
          citations: 27
        }
      ]
    }
  }
};

test('builds display rows from stored paper snapshots and latest citation gains', () => {
  const rows = buildPaperRows(state);
  const changedPaper = rows.find(paper => paper.id === 'paper-2');
  const fallbackProfileIdPaper = rows.find(paper => paper.id === 'paper-3');

  assert.equal(rows.length, 3);
  assert.equal(changedPaper.profileName, 'Mei Lin');
  assert.equal(changedPaper.isOwn, true);
  assert.equal(changedPaper.latestDelta, 3);
  assert.equal(changedPaper.latestChangeAt, '2026-07-26T08:00:00.000Z');
  assert.equal(fallbackProfileIdPaper.profileId, 'profile-b');
  assert.equal(fallbackProfileIdPaper.isOwn, false);
});

test('filters papers by profile and metadata search', () => {
  const rows = buildPaperRows(state);
  const byProfile = filterAndSortPapers(rows, { profileId: 'profile-b' });
  const byAuthor = filterAndSortPapers(rows, { query: 'ana silva' });
  const byVenue = filterAndSortPapers(rows, { query: 'tmlr' });

  assert.deepEqual(byProfile.map(paper => paper.id), ['paper-3']);
  assert.deepEqual(byAuthor.map(paper => paper.id), ['paper-1']);
  assert.deepEqual(byVenue.map(paper => paper.id), ['paper-2']);
});

test('sorts papers by citations, year, title, or latest gain', () => {
  const rows = buildPaperRows(state);

  assert.deepEqual(
    filterAndSortPapers([...rows], { sort: 'citations' }).map(paper => paper.id),
    ['paper-1', 'paper-3', 'paper-2']
  );
  assert.deepEqual(
    filterAndSortPapers([...rows], { sort: 'year' }).map(paper => paper.id),
    ['paper-2', 'paper-3', 'paper-1']
  );
  assert.deepEqual(
    filterAndSortPapers([...rows], { sort: 'title' }).map(paper => paper.id),
    ['paper-2', 'paper-3', 'paper-1']
  );
  assert.deepEqual(
    filterAndSortPapers([...rows], { sort: 'change' }).map(paper => paper.id),
    ['paper-2', 'paper-1', 'paper-3']
  );
});

test('builds an encoded Google Scholar search URL for online results', () => {
  assert.equal(
    getScholarSearchUrl('multimodal reasoning & vision'),
    'https://scholar.google.com/scholar?hl=en&q=multimodal%20reasoning%20%26%20vision'
  );
  assert.equal(getScholarSearchUrl('  '), 'https://scholar.google.com/');
});

test('combines normalized multi-term search across fields with stars and citation gains', () => {
  const rows = buildPaperRows({ ...state, favoritePaperKeys: ['profile-a|paper-2', 'profile-b|paper-3'] });
  const filter = options => filterAndSortPapers(rows, options).map(row => row.id);
  assert.deepEqual(filter({ favoritesOnly: true }), ['paper-3', 'paper-2']);
  assert.deepEqual(filter({ query: ' ＴＭＬＲ   mei 2026 prompt ', favoritesOnly: true, gainedOnly: true }), ['paper-2']);
  assert.deepEqual(filter({ favoritesOnly: true, profileId: 'profile-b', gainedOnly: true }), []);
  assert.deepEqual(filter({ query: 'Ana 2024 cvpr', favoritesOnly: false }), ['paper-1']);
});

test('counts distinct profile-paper pairs and calendar days for the filtered feed', () => {
  const { getActivity } = require('../chrome/paper-utils.js');
  const now = new Date(2026, 6, 10, 9, 30).getTime();
  const event = (day, delta, profile = 'a', unread = true) => ({
    profileId: profile, articleId: 'same-id', delta, detectedAt: new Date(2026, 6, day).toISOString(), unread
  });
  const events = [event(10, 4), event(10, 2, 'b'), event(4, 1, 'a', false), event(3, 6), event(-26, 10)];
  const data = { articleCitationEvents: events, latestArticleChanges: events.slice(0, 2) };
  const week = getActivity(data, { range: '7', now });
  assert.equal(week.gain, 7);
  assert.equal(week.papers, 2);
  assert.equal(week.events.length, 3);
  assert.equal(getActivity(data, { range: '30', now }).gain, 13);
  assert.equal(getActivity(data, { range: 'unread', profileId: 'a' }).gain, 20);
  assert.equal(getActivity(data, { range: 'latest', profileId: 'b' }).gain, 2);
  assert.equal(getActivity(data).papers, 2);
  data.favoritePaperKeys = ['a|same-id'];
  assert.equal(getActivity(data, { range: '7', now, favoritesOnly: true }).gain, 5);
  assert.equal(getActivity(data, { range: 'unread', favoritesOnly: true }).gain, 20);
  assert.equal(getActivity(data, { range: 'latest', profileId: 'b', favoritesOnly: true }).gain, 0);
});

test('CSV preserves multilingual text and CRLF rows and quotes spreadsheet formula prefixes', () => {
  const { toCsv } = require('../chrome/paper-utils.js');
  const csv = toCsv([{ title: '引用, "A"\nB', delta: 3 }, { title: ' =SUM(1,2)', delta: 0 }],
    [['论文标题', 'title'], ['Gain', 'delta']]);
  assert.equal(csv, '\ufeff"论文标题","Gain"\r\n"引用, ""A""\nB",3\r\n"\' =SUM(1,2)",0\r\n');
  for (const title of ['@test', '\tanything', '-test', '＋1', '+2', '=1+1']) {
    assert.ok(toCsv([{ title }], [['Title', 'title']]).includes('"\'' + title + '"'));
  }
});

test('highlights normalized terms using the original graphemes and literal punctuation', () => {
  const { matchRanges, searchTerms } = require('../chrome/paper-utils.js');
  const highlights = (text, query) => matchRanges(text, searchTerms(query)).map(([a, b]) => text.slice(a, b));
  assert.deepEqual(highlights('Ｏﬃce and cafe\u0301 results', 'off café'), ['Ｏﬃ', 'cafe\u0301']);
  assert.deepEqual(highlights('Learning (<data>) and LEARN', 'learn learning Learn (<data>)'), ['Learning', '(<data>)', 'LEARN']);
  assert.deepEqual(highlights('引用 ２０２６', '2026 引用'), ['引用', '２０２６']);
  assert.deepEqual(highlights('Untitled', ' '), []);
  assert.deepEqual(highlights('Title', 'Ti.*'), []);
});

test('daily bars use local detection dates and keep empty days, year boundaries and future timestamps straight', () => {
  const { dailyActivity, summarizeActivity } = require('../chrome/paper-utils.js');
  const now = new Date(2026, 0, 3, 12, 0).getTime();
  const events = [[-4, 12, 7], [-3, 0, 4], [2, 23, 1], [3, 0, 2], [3, 1, 3], [3, 13, 9]].map(([day, hour, delta]) =>
    ({ articleId: 'abc', profileId: 'me', detectedAt: new Date(2026, 0, day, hour).toISOString(), delta }));
  const days = dailyActivity(events, '7', now);
  assert.deepEqual(days.map(day => day.gain), [4, 0, 0, 0, 0, 1, 5]);
  assert.equal(new Date(days[0].at).getDate(), 28);
  assert.equal(summarizeActivity(days.at(-1).events).papers, 1);
  assert.equal(dailyActivity(events, '30', now).length, 30);
  assert.deepEqual(dailyActivity(events, 'all', now), []);
});

test('plain text references keep supplied metadata without inventing fields or repeating years', () => {
  const { formatReference } = require('../chrome/paper-utils.js');
  assert.equal(formatReference({ authors: 'A. Li', title: 'Results?', publication: 'ABC, 2020', year: '2020' }),
    'A. Li. Results? ABC, 2020.');
  assert.equal(formatReference({ title: '合作论文。', year: 2024 }), '合作论文。 2024.');
  assert.equal(formatReference({ title: 'A single field' }), 'A single field.');
});

test('paper view totals positive gains across checks, preserves coauthor boundaries and source order', () => {
  const { groupActivityByPaper } = require('../chrome/paper-utils.js');
  const events = [
    { profileId: 'x', articleId: 'a', detectedAt: '2026-01-03', delta: 5, currentCitations: 32 },
    { profileId: 'y', articleId: 'a', detectedAt: '2026-01-09', delta: 5, currentCitations: 67 },
    { profileId: 'x', articleId: 'b', detectedAt: '2026-01-31', delta: 5, currentCitations: 23 },
    { profileId: 'x', articleId: 'a', detectedAt: '2026-01-13', delta: 3, currentCitations: 31 }
  ];
  const groups = groupActivityByPaper(events);
  assert.deepEqual(groups.map(group => [group.key, group.gain]), [['x|a', 8], ['x|b', 5], ['y|a', 5]]);
  assert.equal(groups[0].latest.currentCitations, 31);
  assert.deepEqual(groups[0].events, [events[3], events[0]]);
  assert.equal(events[0].detectedAt, '2026-01-03');
  assert.deepEqual(groupActivityByPaper([]), []);
});
