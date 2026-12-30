importScripts('i18n.js');
importScripts('scholar-config.js');

const UPDATE_ALARM = 'periodicUpdate';
const RESUME_ALARM = 'retryPendingAccess';
const RESUME_COOLDOWN_MS = 60000;
const SCHOLAR_PAGE_SIZE = 100;
const MAX_ARTICLE_PAGES = 5;
const MAX_ARTICLE_EVENTS = 200;
const ARTICLE_EVENT_RETENTION_MS = 180 * 24 * 60 * 60 * 1000;
const SCHOLAR_REQUEST_TIMEOUT_MS = 15000;
const PHOTO_CACHE_MS = 24 * 60 * 60 * 1000;
const MAX_PHOTO_BYTES = 512 * 1024;
// Toolbar badges use white text in either appearance, matching the solid swatches.
const BADGE_COLORS = {
  blue: '#3955d1', ocean: '#076d9f', forest: '#087568',
  violet: '#7041b9', rose: '#a92e70', graphite: '#475569'
};

let updateInFlight = null;
let configRevision = 0;
let pendingWrite = Promise.resolve();
let pausedUntil = 0;
let pendingReturn = Promise.resolve();
const STATE_KEYS = [
  'scholarIds', 'ownScholarId', 'trackedScholarIds', 'citations', 'citationTotal',
  'ownCitations', 'ownCitationTotal', 'ownCitationDelta', 'citationDelta',
  'previousCitationTotal', 'citationProfiles', 'articleSnapshots', 'articleCitationEvents',
  'latestArticleChanges', 'articleMonitorSummary', 'lastUpdated', 'lastAttemptedAt',
  'lastUpdateError', 'favoritePaperKeys', 'syncNotBefore', 'syncInterval', 'avatarOverrides'
];

// Keep writes in order without making a profile edit wait for a network request.
function serializeWrite(operation) {
  const result = pendingWrite.then(operation);
  pendingWrite = result.catch(() => {});
  return result;
}

function getScholarUrl(id) {
  return `https://scholar.google.com/citations?user=${encodeURIComponent(id)}&hl=en`;
}

function getScholarPageUrl(id, start = 0) {
  const url = new URL(getScholarUrl(id));
  url.searchParams.set('pagesize', String(SCHOLAR_PAGE_SIZE));

  if (start > 0) {
    url.searchParams.set('cstart', String(start));
  }

  return url.toString();
}

function getFromStorage(keys) {
  return chrome.storage.local.get(keys);
}

function setStorage(values) {
  return chrome.storage.local.set(values);
}

async function saveCitationState(values) {
  try {
    await setStorage(values);
  } catch (error) {
    // Cached photos are optional. A full local store should not cost an update
    // that still fits without the thumbnails. Never discard the paper history.
    if (!/quota/i.test(error.message) || !values.citationProfiles.some(profile => profile.photo)) throw error;
    await setStorage({ ...values, citationProfiles: values.citationProfiles.map(({ photo, ...profile }) => profile) });
  }
}

function decodeHtmlEntities(value) {
  return String(value || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;|&#x27;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_match, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_match, code) => String.fromCodePoint(Number.parseInt(code, 10)));
}

function decodeHtml(value) {
  return decodeHtmlEntities(String(value || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function getHtmlAttribute(tag, name) {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = String(tag || '').match(new RegExp(
    `\\b${escapedName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    'i'
  ));
  return match ? decodeHtmlEntities(match[1] ?? match[2] ?? match[3] ?? '') : null;
}

function toScholarUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(value, 'https://scholar.google.com');
    return url.origin === 'https://scholar.google.com' && !url.username && !url.password
      ? url.toString() : null;
  } catch (_error) {
    return null;
  }
}

function getLinkUrl(tag) {
  return toScholarUrl(getHtmlAttribute(tag, 'data-href') || getHtmlAttribute(tag, 'href'));
}

function parseCitationCount(html) {
  return parseScholarMetric(html, 'Citations') || parseFirstScholarMetric(html);
}

function parseCountNumber(count) {
  const text = String(count ?? '').trim();
  if (!/^(?:\d+|\d{1,3}(?:[,\s]\d{3})+)$/u.test(text)) return null;
  const parsed = Number(text.replace(/[,\s]/gu, ''));
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function parseScholarName(html) {
  const match = html.match(/<div[^>]*id="gsc_prf_in"[^>]*>([\s\S]*?)<\/div>/i);
  return match ? decodeHtml(match[1]) : null;
}

// Rebuild the one allowed photo request instead of following a URL from the page.
function parseProfilePhoto(html, profileId) {
  const tag = html.match(/<img\b[^>]*\sid\s*=\s*(["']?)gsc_prf_pup-img\1(?=[\s/>])[^>]*>/i)?.[0];
  if (!tag) return undefined;
  try {
    const src = getHtmlAttribute(tag, 'data-src') || getHtmlAttribute(tag, 'src');
    if (!src) return null;
    const photo = new URL(src, 'https://scholar.google.com');
    const query = photo.searchParams;
    if (photo.origin !== 'https://scholar.google.com' || photo.username || photo.password
        || photo.pathname !== '/citations' || query.get('view_op') !== 'view_photo'
        || query.getAll('user').length !== 1 || query.get('user') !== profileId) return null;
    const version = query.get('citpid');
    const url = new URL('https://scholar.google.com/citations?view_op=view_photo');
    url.searchParams.set('user', profileId);
    if (version && /^\d{1,16}$/.test(version)) url.searchParams.set('citpid', version);
    return url.href;
  } catch {
    return null;
  }
}

function getScholarPhotoPrefix(id) {
  return 'https://scholar.google.com/citations?view_op=view_photo&user=' + encodeURIComponent(id);
}

async function syncProfilePhoto(html, id, previous) {
  const source = parseProfilePhoto(html, id);
  // A new citpid can appear before its photo is available. Keep the last
  // same-person thumbnail until the replacement has decoded successfully.
  const prefix = getScholarPhotoPrefix(id);
  const cached = previous?.source === prefix ||
    (typeof previous?.source === 'string' && previous.source.startsWith(prefix + '&citpid=')) ? previous : null;
  // A missing photo element can be a partial page. An explicit placeholder clears it.
  if (source === undefined) return cached;
  if (!source) return null;
  const age = Date.now() - cached?.updatedAt;
  if (Date.now() < pausedUntil || (cached?.source === source && age >= 0 && age < PHOTO_CACHE_MS)) return cached;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const response = await fetch(source, {
      credentials: 'omit', redirect: 'manual', referrerPolicy: 'no-referrer',
      signal: controller.signal, cache: 'no-store'
    });
    if (!response.ok || !/^image\/(?:jpeg|png|webp)(?:;|$)/i.test(response.headers.get('content-type'))
      || Number(response.headers.get('content-length')) > MAX_PHOTO_BYTES) return cached;
    const blob = await response.blob();
    if (!blob.size || blob.size > MAX_PHOTO_BYTES) return cached;
    const image = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(144, 144);
    try {
      const side = Math.min(image.width, image.height);
      canvas.getContext('2d').drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
    } finally {
      image.close();
    }
    const thumbnail = await canvas.convertToBlob({ type: 'image/webp', quality: 0.84 });
    if (thumbnail.type !== 'image/webp' || thumbnail.size > 16 * 1024) return cached;
    const bytes = new Uint8Array(await thumbnail.arrayBuffer());
    const data = 'data:image/webp;base64,' + btoa(String.fromCharCode(...bytes));
    return { source, updatedAt: Date.now(), data };
  } catch {
    // Optional images must never turn a valid citation sync into an error.
    return cached;
  } finally {
    clearTimeout(timer);
  }
}

function parseScholarMetric(html, label) {
  const rows = html.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];

  for (const row of rows) {
    const cells = row.match(/<td[^>]*>[\s\S]*?<\/td>/gi) || [];
    if (cells.length < 2 || decodeHtml(cells[0]).toLowerCase() !== label.toLowerCase()) {
      continue;
    }

    const value = decodeHtml(cells[1]);
    return value || null;
  }

  return null;
}

function parseFirstScholarMetric(html) {
  const match = html.match(/<td[^>]*class="[^"]*\bgsc_rsb_std\b[^"]*"[^>]*>([\d,]+)<\/td>/i);
  return match && match[1] ? match[1].trim() : null;
}

function parseCitationHistory(html) {
  const years = [...String(html || '').matchAll(/<span[^>]*class="[^"]*\bgsc_g_t\b[^"]*"[^>]*>([\s\S]*?)<\/span>/gi)]
    .map(match => Number.parseInt(decodeHtml(match[1]), 10));
  const counts = [...String(html || '').matchAll(/<span[^>]*class="[^"]*\bgsc_g_al\b[^"]*"[^>]*>([\s\S]*?)<\/span>/gi)]
    .map(match => parseCountNumber(decodeHtml(match[1])));

  // Labels and values are separate lists. Never shift a count to another
  // year when an element is missing. A previous intact chart can be reused.
  if (years.length !== counts.length || years.some(year => !Number.isInteger(year))
    || counts.some(count => !Number.isFinite(count))) return [];
  return years.map((year, index) => ({ year, citations: counts[index] }));
}

function getArticleId(profileId, articleUrl, title, year) {
  if (articleUrl) {
    try {
      const citationId = new URL(articleUrl).searchParams.get('citation_for_view');
      if (citationId) {
        return citationId;
      }
    } catch (_error) {
      // A deterministic metadata fallback is used below.
    }
  }

  return `${profileId}:${String(title || '').toLowerCase()}|${year || ''}`;
}

function parseScholarArticles(html, profileId) {
  const rows = String(html || '').match(/<tr[^>]*class="[^"]*\bgsc_a_tr\b[^"]*"[^>]*>[\s\S]*?<\/tr>/gi) || [];

  return rows.map(row => {
    const titleMatch = row.match(/(<a[^>]*class="[^"]*\bgsc_a_at\b[^"]*"[^>]*>)([\s\S]*?)<\/a>/i);
    if (!titleMatch) {
      return null;
    }

    const grayMatches = [...row.matchAll(/<div[^>]*class="[^"]*\bgs_gray\b[^"]*"[^>]*>([\s\S]*?)<\/div>/gi)];
    const citationMatch = row.match(/(<a[^>]*class="[^"]*\bgsc_a_ac\b[^"]*"[^>]*>)([\s\S]*?)<\/a>/i);
    const yearMatch = row.match(/<td[^>]*class="[^"]*\bgsc_a_y\b[^"]*"[^>]*>([\s\S]*?)<\/td>/i);
    const title = decodeHtml(titleMatch[2]);
    const articleUrl = getLinkUrl(titleMatch[1]);
    const citationCell = row.match(/<td[^>]*class="[^"]*\bgsc_a_c\b[^"]*"[^>]*>([\s\S]*?)<\/td>/i);
    const countText = citationMatch ? decodeHtml(citationMatch[2]) : '';
    const citations = countText ? parseCountNumber(countText.replace(/\*$/, '')) : 0;
    // A missing or unrecognizable cell is different from a known empty count.
    if (citations === null || (!citationMatch && !citationCell)
      || (!countText && citationCell && decodeHtml(citationCell[1]))) return null;
    const year = yearMatch ? decodeHtml(yearMatch[1]) : '';

    return {
      id: getArticleId(profileId, articleUrl, title, year),
      title,
      authors: grayMatches[0] ? decodeHtml(grayMatches[0][1]) : '',
      publication: grayMatches[1] ? decodeHtml(grayMatches[1][1]) : '',
      year,
      citations,
      articleUrl,
      citationsUrl: citationMatch ? getLinkUrl(citationMatch[1]) : null
    };
  }).filter(article => article && article.title);
}

function hasMoreScholarArticles(html, articleCount) {
  const button = String(html || '').match(/<button[^>]*id="gsc_bpf_more"[^>]*>/i);

  if (button) {
    return !/\bdisabled(?:\s|=|>)/i.test(button[0]);
  }

  return articleCount >= 20;
}

function incompleteArticlePage(html, articles, expanded = false) {
  const rows = html.match(/<tr[^>]*class="[^"]*\bgsc_a_tr\b[^"]*"[^>]*>/gi) || [];
  if (rows.length > articles.length || new Set(articles.map(item => item.id)).size < articles.length) return true;
  return expanded && (!articles.length || (articles.length < SCHOLAR_PAGE_SIZE
    && /id="gsc_bpf_more"/i.test(html) && hasMoreScholarArticles(html, articles.length)));
}

function mergeArticles(primary, fallback = []) {
  const articles = new Map();

  fallback.forEach(article => articles.set(article.id, article));
  primary.forEach(article => articles.set(article.id, article));

  return [...articles.values()];
}

function formatNumber(value) {
  return new Intl.NumberFormat('en-US').format(value);
}

function formatBadgeCount(value, language) {
  if (!Number.isFinite(value)) return 'N/A';
  if (value < 10000) return String(value);
  // Leave room for the unit. The tooltip always shows the exact count.
  const compact = (scale, unit) => {
    const tenths = Math.floor(value / (scale / 10));
    return (tenths < 100 ? tenths / 10 : Math.floor(tenths / 10)) + unit;
  };
  if (language === 'zh-CN') return value < 1e7 ? compact(1e4, '万') : compact(1e8, '亿');
  if (value < 1e6) return compact(1e3, 'K');
  return value < 1e9 ? compact(1e6, 'M') : compact(1e9, 'B');
}

function formatDelta(delta) {
  if (delta === null || delta === undefined) {
    return 'no previous update';
  }

  return delta > 0 ? `+${formatNumber(delta)}` : formatNumber(delta);
}

function rateLimitDeadline(retryAfter, now = Date.now()) {
  const delay = String(retryAfter || '').trim();
  const requested = /^\d+$/.test(delay) ? now + Number(delay) * 1000 : Date.parse(delay);
  return Math.max(now + 30 * 60000, Number.isFinite(requested) ? requested : 0);
}

async function fetchScholarPage(url, profileId) {
  if (Date.now() < pausedUntil) throw new Error(CitationI18n.messages.rateLimited[0]);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SCHOLAR_REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      cache: 'no-store',
      credentials: 'include',
      redirect: 'manual',
      signal: controller.signal
    });

    if (response.type === 'opaqueredirect') {
      throw new Error('Google Scholar redirected the profile request. Open the Scholar profile to check access.');
    }

    if (!response.ok) {
      if (response.status === 429) {
        pausedUntil = Math.max(pausedUntil, rateLimitDeadline(response.headers?.get?.('Retry-After')));
        await setStorage({ syncNotBefore: pausedUntil });
        throw new Error(CitationI18n.messages.rateLimited[0]);
      }

      if (response.status === 403) {
        throw new Error(CitationI18n.messages.blocked[0]);
      }

      throw new Error(`Google Scholar returned HTTP ${response.status} for ${profileId}.`);
    }

    const html = await response.text();
    if (/unusual traffic|not a robot|g-recaptcha|\/sorry\/index/i.test(html)) {
      throw new Error(CitationI18n.messages.browserVerification[0]);
    }

    return html;
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error('Google Scholar did not respond within 15 seconds. Check that scholar.google.com opens in Chrome, then try again.');
    }

    if (/Google Scholar/.test(error.message)) {
      throw error;
    }

    throw new Error(`Could not reach Google Scholar for ${profileId}: ${error.message || 'network request failed'}.`);
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchScholarProfile(id, previousPhoto) {
  const url = getScholarUrl(id);
  const summaryHtml = await fetchScholarPage(url, id);
  const count = parseCitationCount(summaryHtml);

  if (parseCountNumber(count) === null) {
    throw new Error(`Google Scholar loaded, but no citation count was found for ${id}. Confirm that the profile is public and the user ID is correct.`);
  }

  const photo = syncProfilePhoto(summaryHtml, id, previousPhoto);
  let pageArticles = parseScholarArticles(summaryHtml, id);
  let articles = mergeArticles(pageArticles);
  let pagesFetched = 1;
  let articlesComplete = !hasMoreScholarArticles(summaryHtml, pageArticles.length);
  let articleFetchError = null;
  const listError = 'Google Scholar returned an incomplete paper list. Previously saved papers were kept.';
  if (articlesComplete && (incompleteArticlePage(summaryHtml, pageArticles)
    || (!pageArticles.length && parseCountNumber(count) > 0))) {
    articlesComplete = false;
    articleFetchError = listError;
  }

  if (!articlesComplete && !articleFetchError) {
    try {
      const expandedHtml = await fetchScholarPage(getScholarPageUrl(id), id);
      pageArticles = parseScholarArticles(expandedHtml, id);
      articles = mergeArticles(pageArticles, articles);
      const more = hasMoreScholarArticles(expandedHtml, pageArticles.length);
      if (incompleteArticlePage(expandedHtml, pageArticles, true)) {
        articleFetchError = listError;
      } else {
        articlesComplete = pageArticles.length < SCHOLAR_PAGE_SIZE || !more;
      }
    } catch (error) {
      articleFetchError = `Citation totals were updated, but the full article list could not be loaded. ${error.message}`;
    }
  }

  while (!articlesComplete && !articleFetchError && pagesFetched < MAX_ARTICLE_PAGES) {
    const start = pagesFetched * SCHOLAR_PAGE_SIZE;

    try {
      const html = await fetchScholarPage(getScholarPageUrl(id, start), id);
      pageArticles = parseScholarArticles(html, id);
      const previousLength = articles.length;
      articles = mergeArticles(pageArticles, articles);
      pagesFetched += 1;
      if (articles.length === previousLength || incompleteArticlePage(html, pageArticles, true)) {
        articleFetchError = listError;
      } else {
        articlesComplete = pageArticles.length < SCHOLAR_PAGE_SIZE
          || !hasMoreScholarArticles(html, pageArticles.length);
      }
    } catch (error) {
      articleFetchError = error.message;
      break;
    }
  }

  if (!articlesComplete && !articleFetchError && pagesFetched === MAX_ARTICLE_PAGES) {
    articleFetchError = `Monitoring is limited to the first ${MAX_ARTICLE_PAGES * SCHOLAR_PAGE_SIZE} articles on this profile.`;
  }

  return {
    id,
    name: parseScholarName(summaryHtml) || id,
    photo: await photo,
    url,
    citations: count,
    citationsNumber: parseCountNumber(count),
    hIndex: parseScholarMetric(summaryHtml, 'h-index') || 'N/A',
    i10Index: parseScholarMetric(summaryHtml, 'i10-index') || 'N/A',
    citationHistory: parseCitationHistory(summaryHtml),
    articles,
    articleCount: articles.length,
    articlePagesFetched: pagesFetched,
    articlesComplete,
    articleFetchError,
    fetchSucceeded: true
  };
}

function createArticleSnapshotDiff(previousSnapshots = {}, profiles, detectedAt) {
  const nextSnapshots = {};
  const changes = [];
  const statsByProfile = {};
  let baselineProfileCount = 0;

  profiles.forEach(profile => {
    const previousSnapshot = previousSnapshots[profile.id];
    const previousArticles = previousSnapshot && Array.isArray(previousSnapshot.articles)
      ? previousSnapshot.articles
      : [];
    const fetchedArticles = profile.fetchSucceeded !== false && Array.isArray(profile.articles)
      ? profile.articles : [];
    const snapshotArticles = profile.fetchSucceeded === false
      ? previousArticles
      : profile.articlesComplete
        ? fetchedArticles
        : mergeArticles(fetchedArticles, previousArticles.map(article => ({
          ...article, lastSeenAt: article.lastSeenAt || previousSnapshot.capturedAt
        })));
    const previousById = new Map(previousArticles.map(article => [article.id, article]));
    let changedArticles = 0;
    let citationGain = 0;

    if (previousSnapshot?.capturedAt || previousArticles.length) {
      baselineProfileCount += 1;

      fetchedArticles.forEach(article => {
        const previous = previousById.get(article.id);
        if (!previous || !Number.isFinite(previous.citations) || article.citations <= previous.citations) {
          return;
        }

        const delta = article.citations - previous.citations;
        changedArticles += 1;
        citationGain += delta;
        changes.push({
          id: `${detectedAt}|${profile.id}|${article.id}`,
          detectedAt,
          profileId: profile.id,
          profileName: profile.name || profile.id,
          isOwn: Boolean(profile.isOwn),
          articleId: article.id,
          title: article.title,
          authors: article.authors,
          publication: article.publication,
          year: article.year,
          articleUrl: article.articleUrl,
          citationsUrl: article.citationsUrl,
          previousCitations: previous.citations,
          currentCitations: article.citations,
          delta
        });
      });
    }

    nextSnapshots[profile.id] = {
      profileId: profile.id,
      profileName: profile.name || profile.id,
      capturedAt: profile.fetchSucceeded === false || (!fetchedArticles.length && !profile.articlesComplete)
        ? previousSnapshot?.capturedAt || null : detectedAt,
      articles: snapshotArticles
    };
    statsByProfile[profile.id] = {
      trackedArticles: snapshotArticles.length,
      changedArticles,
      citationGain
    };
  });

  changes.sort((a, b) => b.delta - a.delta || a.title.localeCompare(b.title));

  return {
    nextSnapshots,
    changes,
    statsByProfile,
    baselineProfileCount
  };
}

function pruneArticleEvents(events, activeProfileIds, now = Date.now()) {
  const oldestAllowed = now - ARTICLE_EVENT_RETENTION_MS;
  const seen = new Set();

  return events
    .filter(event => activeProfileIds.has(event.profileId))
    .filter(event => {
      const timestamp = new Date(event.detectedAt).getTime();
      return Number.isFinite(timestamp) && timestamp >= oldestAllowed;
    })
    .filter(event => {
      if (!event.id || seen.has(event.id)) {
        return false;
      }
      seen.add(event.id);
      return true;
    })
    .sort((a, b) => new Date(b.detectedAt) - new Date(a.detectedAt) || b.delta - a.delta)
    .slice(0, MAX_ARTICLE_EVENTS);
}

function actionTitle(total, delta, monitorSummary = {}, failed = false) {
  const { t } = CitationI18n;
  if (!Number.isFinite(total)) return failed ? t('appName') + ' · ' + t('refreshFailed') : t('appName');
  if (failed) return [t('appName'), t('myCachedCitations') + ' ' + formatNumber(total), t('refreshFailed')].join('\n');
  const change = delta === null || delta === undefined ? t('noPreviousUpdate') : formatDelta(delta);
  const articleSummary = monitorSummary.changedArticles > 0
    ? t('actionGains', {
      count: monitorSummary.changedArticles, suffix: monitorSummary.changedArticles === 1 ? '' : 's',
      delta: formatDelta(monitorSummary.citationGain)
    })
    : '';

  return t('actionTitle', { total: formatNumber(total), delta: change, articles: articleSummary });
}

function summarizeArticles(profiles, snapshots, changes, events, baselineReady) {
  return {
    trackedArticles: Object.values(snapshots).reduce((sum, snapshot) => sum + snapshot.articles.length, 0),
    changedArticles: changes.length,
    citationGain: changes.reduce((sum, event) => sum + event.delta, 0),
    baselineReady,
    historyEvents: events.length,
    partialProfiles: profiles.filter(profile => !profile.articlesComplete).length,
    lastChangeAt: events[0]?.detectedAt || null
  };
}

function profilePlaceholder(id) {
  return {
    id, name: id, url: getScholarUrl(id), citations: 'N/A', citationsNumber: null,
    hIndex: 'N/A', i10Index: 'N/A'
  };
}

async function updateToolbar() {
  const {
    uiTheme, uiLanguage, toolbarBadge, ownScholarId, ownCitationTotal: total, ownCitationDelta: delta,
    articleMonitorSummary, citationProfiles = [], articleCitationEvents = [], lastUpdateError
  } = await getFromStorage([
    'uiTheme', 'uiLanguage', 'toolbarBadge', 'articleCitationEvents', 'ownScholarId', 'ownCitationTotal', 'ownCitationDelta',
    'articleMonitorSummary', 'citationProfiles', 'lastUpdateError'
  ]);
  const language = CitationI18n.setLanguage(uiLanguage || CitationI18n.getBrowserLanguage());
  const color = Object.hasOwn(BADGE_COLORS, uiTheme) ? BADGE_COLORS[uiTheme] : BADGE_COLORS.blue;
  const failed = lastUpdateError || citationProfiles.find(item => item.id === ownScholarId)?.error;
  let text = ownScholarId || Number.isFinite(total) ? formatBadgeCount(total, language) : '';
  let title = actionTitle(total, delta, articleMonitorSummary, failed);
  if (toolbarBadge === 'off') text = '';
  if (toolbarBadge === 'unread') {
    const count = articleCitationEvents.filter(event => event.unread).length;
    text = count ? String(count) : '';
    title += '\n' + CitationI18n.t('unreadCount', { count });
  }
  // A browser-side badge error does not invalidate a completed Scholar sync.
  await Promise.allSettled([
    chrome.action.setBadgeBackgroundColor({ color }),
    chrome.action.setBadgeTextColor({ color: '#ffffff' }),
    chrome.action.setBadgeText({ text }),
    chrome.action.setTitle({ title })
  ]);
}

async function performCitationUpdate(resumeId) {
  const attemptedAt = new Date().toISOString();
  const revision = configRevision;

  try {
    const previousState = await getFromStorage([
      'ownScholarId', 'trackedScholarIds', 'scholarIds', 'citationProfiles', 'articleSnapshots',
      'citationTotal', 'ownCitationTotal', 'lastUpdated', 'lastAttemptedAt', 'lastUpdateError', 'syncNotBefore',
      ...(resumeId ? ['syncInterval', 'ownCitationDelta', 'previousCitationTotal', 'latestArticleChanges'] : [])
    ]);
    pausedUntil = Math.max(pausedUntil, Number(previousState.syncNotBefore) || 0);
    if (Date.now() < pausedUntil) return false;
    const config = ScholarConfig.fromStorage(previousState);
    const ids = config.scholarIds;
    if (!ids.length || revision !== configRevision) return true;
    const previousSnapshots = previousState.articleSnapshots || {};
    const previousProfiles = new Map((previousState.citationProfiles || []).map(profile => [profile.id, profile]));
    // A verification return continues the interrupted check. Keep recent,
    // complete results (including their gains) rather than fetching them twice.
    const reused = new Set();
    if (resumeId) {
      const minutes = ScholarConfig.syncMinutes(previousState.syncInterval);
      const issue = ScholarConfig.accessIssue(previousState, resumeId);
      if (!minutes || issue?.id !== resumeId || issue.kind === 'limited') return false;
      for (const [id, profile] of previousProfiles) {
        const age = Date.now() - Date.parse(profile.lastSyncedAt);
        if (id !== resumeId && ids.includes(id) && age >= 0 && age < minutes * 60000
          && !profile.error && profile.articlesComplete && previousSnapshots[id]) reused.add(id);
      }
    }
    // Limit parallel profile checks and stop queued requests on an explicit
    // challenge or a site-wide rate limit. Existing snapshots are retained.
    const pending = ids.filter(id => !reused.has(id));
    const results = new Map();
    let pausedReason;
    for (let start = 0; start < pending.length; start += 2) {
      if (revision !== configRevision) return false;
      const batch = pending.slice(start, start + 2);
      const fetched = await Promise.allSettled(batch.map(id => fetchScholarProfile(id, previousProfiles.get(id)?.photo)));
      fetched.forEach((result, index) => {
        results.set(batch[index], result);
        const error = result.reason?.message || result.value?.articleFetchError;
        if (['verification', 'access', 'limited'].includes(ScholarConfig.accessKind(error))) pausedReason = new Error(error);
      });
      if (pausedReason) break;
    }
    const profiles = ids.map(id => {
      if (reused.has(id)) return previousProfiles.get(id);
      const result = results.get(id) || { status: 'rejected', reason: pausedReason };
      const isOwn = id === config.ownScholarId;
      const previous = previousProfiles.get(id);
      const cachedAt = previous?.citationHistoryUpdatedAt || previousState.lastUpdated || null;
      if (result.status === 'fulfilled') {
        const profile = { ...result.value, lastSyncedAt: attemptedAt, citationHistoryUpdatedAt: attemptedAt, isOwn };
        if (!profile.citationHistory.length && previous?.citationHistory?.length) {
          profile.citationHistory = previous.citationHistory;
          profile.citationHistoryUpdatedAt = cachedAt;
        }
        return profile;
      }
      return {
        ...(previous || profilePlaceholder(id)), isOwn, deferred: !results.has(id),
        lastSyncedAt: previous?.lastSyncedAt || (Number.isFinite(previous?.citationsNumber) ? previousState.lastUpdated : null),
        citationHistoryUpdatedAt: cachedAt,
        articleCount: previousSnapshots[id]?.articles?.length || 0,
        articlesComplete: false,
        articleFetchError: result.reason.message,
        fetchSucceeded: false,
        error: result.reason.message
      };
    });

    const anySuccess = profiles.some(profile => profile.fetchSucceeded);
    const allSucceeded = profiles.every(profile => reused.has(profile.id) || profile.fetchSucceeded);
    const total = profiles.every(profile => Number.isFinite(profile.citationsNumber))
      ? profiles.reduce((sum, profile) => sum + profile.citationsNumber, 0) : null;
    const ownProfile = profiles.find(profile => profile.isOwn);
    const ownTotal = ownProfile.citationsNumber;
    const previousTotal = (reused.size ? previousState.previousCitationTotal : previousState.citationTotal) ?? null;
    const delta = allSucceeded && Number.isFinite(previousTotal) ? total - previousTotal : null;
    const ownDelta = reused.has(ownProfile.id) ? previousState.ownCitationDelta ?? null
      : ownProfile.fetchSucceeded && Number.isFinite(previousState.ownCitationTotal)
        ? ownTotal - previousState.ownCitationTotal : null;
    const diff = createArticleSnapshotDiff(previousSnapshots, profiles.filter(profile => !reused.has(profile.id)), attemptedAt);
    for (const id of reused) diff.nextSnapshots[id] = previousSnapshots[id];
    const latest = reused.size
      ? [...diff.changes, ...(previousState.latestArticleChanges || []).filter(event => reused.has(event.profileId))]
        .sort((a, b) => b.delta - a.delta || a.title.localeCompare(b.title))
      : diff.changes;
    const storedProfiles = profiles.map(({ articles, fetchSucceeded, ...profile }) => {
      if (reused.has(profile.id)) return profile;
      const stats = diff.statsByProfile[profile.id];
      return {
        ...profile, trackedArticles: stats.trackedArticles,
        changedArticles: stats.changedArticles, articleCitationGain: stats.citationGain
      };
    });

    return await serializeWrite(async () => {
      // A newer configuration may have completed while Scholar was responding.
      if (revision !== configRevision) return false;
      // Other windows can mark events as read while this request is in flight.
      const { articleCitationEvents = [] } = await getFromStorage(['articleCitationEvents']);
      const events = pruneArticleEvents(
        [...diff.changes.map(event => ({ ...event, unread: true })), ...articleCitationEvents], new Set(ids), Date.parse(attemptedAt)
      );
      const monitor = summarizeArticles(profiles, diff.nextSnapshots, latest, events, diff.baselineProfileCount > 0 || reused.size > 0);
      await saveCitationState({
        ...config,
        citations: total === null ? null : formatNumber(total),
        citationTotal: total,
        ownCitations: Number.isFinite(ownTotal) ? formatNumber(ownTotal) : null,
        ownCitationTotal: ownTotal,
        ownCitationDelta: ownDelta,
        citationDelta: delta,
        previousCitationTotal: previousTotal,
        citationProfiles: storedProfiles,
        articleSnapshots: diff.nextSnapshots,
        articleCitationEvents: events,
        latestArticleChanges: latest,
        articleMonitorSummary: monitor,
        lastUpdated: anySuccess ? attemptedAt : previousState.lastUpdated || null,
        lastAttemptedAt: attemptedAt,
        syncNotBefore: pausedUntil > Date.now() ? pausedUntil : null,
        lastUpdateError: anySuccess || reused.size ? null : profiles[0].error
      });
      await updateToolbar();
      return anySuccess;
    });
  } catch (error) {
    return serializeWrite(async () => {
      if (revision !== configRevision) return false;
      chrome.action.setBadgeText({ text: 'ERR' });
      await setStorage({ lastAttemptedAt: attemptedAt, lastUpdateError: error.message });
      return false;
    });
  }
}

function updateCitations(resumeId) {
  if (!updateInFlight) {
    const request = performCitationUpdate(resumeId).finally(() => {
      if (updateInFlight === request) updateInFlight = null;
    });
    updateInFlight = request;
  }
  return updateInFlight;
}

// Apply removals locally even if the next refresh is offline. Never reuse totals
// from a different set of profiles when computing the next net change.
async function changeProfiles(message) {
  const state = await getFromStorage(STATE_KEYS);
  const current = ScholarConfig.fromStorage(state);
  let config;
  if (message.type === 'removeTrackedScholarId') {
    if (!current.trackedScholarIds.includes(message.id)) return { ok: false, error: 'profileChanged' };
    config = ScholarConfig.parseConfig(current.ownScholarId, current.trackedScholarIds.filter(id => id !== message.id));
  } else if (message.type === 'saveScholarIds') {
    const { ids, invalid } = ScholarConfig.parseList(message.ids);
    if (invalid.length) return { ok: false, error: 'invalidOther' };
    config = ScholarConfig.parseConfig(ids[0], ids.slice(1));
  } else {
    config = ScholarConfig.parseConfig(message.ownScholarId, message.trackedScholarIds);
  }
  if (config.error) return { ok: false, error: config.error };
  if (message.previousIds && current.scholarIds.join('|') !== message.previousIds.join('|')) {
    return { ok: false, error: 'profileChanged' };
  }
  if (config.scholarIds.join('|') === current.scholarIds.join('|')) return { ok: true };
  const active = new Set(config.scholarIds);
  const saved = new Map((state.citationProfiles || []).map(profile => [profile.id, profile]));
  const profiles = config.scholarIds.map(id => ({
    ...(saved.get(id) || profilePlaceholder(id)), isOwn: id === config.ownScholarId,
    changedArticles: 0, articleCitationGain: 0
  }));
  const snapshots = Object.fromEntries(Object.entries(state.articleSnapshots || {}).filter(([id]) => active.has(id)));
  const events = pruneArticleEvents(state.articleCitationEvents || [], active)
    .map(event => ({ ...event, isOwn: event.profileId === config.ownScholarId }));
  const favoritePaperKeys = (state.favoritePaperKeys || []).filter(key => active.has(key.split('|')[0]));
  const monitor = summarizeArticles(profiles, snapshots, [], events, Object.keys(snapshots).length > 0);
  const ownTotal = profiles[0].citationsNumber ?? null;
  const total = profiles.every(profile => Number.isFinite(profile.citationsNumber))
    ? profiles.reduce((sum, profile) => sum + profile.citationsNumber, 0) : null;

  await setStorage({
    ...config, citationProfiles: profiles, articleSnapshots: snapshots, favoritePaperKeys,
    avatarOverrides: Object.fromEntries(Object.entries(state.avatarOverrides || {}).filter(([id]) => active.has(id))),
    articleCitationEvents: events, latestArticleChanges: [], articleMonitorSummary: monitor,
    citations: total === null ? null : formatNumber(total), citationTotal: total,
    citationDelta: null, previousCitationTotal: null,
    ownCitationTotal: ownTotal, ownCitations: ownTotal === null ? null : formatNumber(ownTotal),
    ownCitationDelta: null, lastUpdateError: null,
    lastUpdated: profiles.some(profile => saved.has(profile.id)) ? state.lastUpdated || null : null
  });
  configRevision++;
  updateInFlight = null;
  await updateToolbar();
  return { ok: true };
}

async function setPaperFavorite({ profileId, articleId, favorite }) {
  const { favoritePaperKeys = [], articleSnapshots = {} } = await getFromStorage(['favoritePaperKeys', 'articleSnapshots']);
  const key = profileId + '|' + articleId;
  if (favorite && !articleSnapshots[profileId]?.articles?.some(article => article.id === articleId)) {
    return { ok: false, error: 'paperChanged' };
  }
  const keys = new Set(favoritePaperKeys);
  if (favorite) keys.add(key);
  else keys.delete(key);
  await setStorage({ favoritePaperKeys: [...keys] });
  return { ok: true, favoritePaperKeys: [...keys] };
}

async function updateReadStatus(ids, unread) {
  const { articleCitationEvents = [] } = await getFromStorage(['articleCitationEvents']);
  const selected = new Set(ids);
  const changedIds = [];
  const events = articleCitationEvents.map(event => {
    if (!selected.has(event.id) || Boolean(event.unread) === unread) return event;
    changedIds.push(event.id);
    return { ...event, unread };
  });
  if (changedIds.length) {
    await setStorage({ articleCitationEvents: events });
    if ((await getFromStorage(['toolbarBadge'])).toolbarBadge === 'unread') await updateToolbar();
  }
  return { ok: true, changedIds };
}

// Derive the alarm from the last attempt so restarting Chrome or opening a
// popup cannot create extra checks. Missed checks run once after startup.
async function configureSchedule(onlyIfMissing = false) {
  const state = await getFromStorage(['syncInterval', 'syncNotBefore', 'lastAttemptedAt', 'lastUpdated', 'ownScholarId', 'scholarIds']);
  const periodInMinutes = ScholarConfig.syncMinutes(state.syncInterval);
  if (!periodInMinutes) return chrome.alarms.clear(UPDATE_ALARM);
  if (onlyIfMissing && await chrome.alarms.get(UPDATE_ALARM)) return;
  const due = ScholarConfig.nextSyncAt(state);
  const when = ScholarConfig.fromStorage(state).ownScholarId
    ? Math.max(due, Date.now() + 5000) : Date.now() + periodInMinutes * 60000;
  await chrome.alarms.create(UPDATE_ALARM, { when, periodInMinutes });
}

async function scheduledUpdate() {
  const state = await getFromStorage(['syncInterval', 'syncNotBefore', 'lastAttemptedAt', 'lastUpdated']);
  const due = ScholarConfig.nextSyncAt(state);
  if (!due || due > Date.now() + 1000) return false;
  return updateCitations();
}

// Only a return to a tracked, previously blocked public profile can resume
// sync. Never inspect the verification page or store the tab URL.
function loadedProfile(url) {
  if (!url?.startsWith('https://scholar.google.com/citations')) return null;
  try {
    const page = new URL(url);
    if (page.origin !== 'https://scholar.google.com' || !/^\/citations\/?$/.test(page.pathname)
      || page.searchParams.getAll('view_op').some(op => op !== 'list_works')
      || page.searchParams.has('citation_for_view') || page.searchParams.getAll('user').length !== 1) return null;
    const id = page.searchParams.get('user');
    return id && ScholarConfig.parseId(id) === id ? id : null;
  } catch { return null; }
}

function resumeOnProfile(id, deferred = false) {
  // A second navigation can finish while the first response is still in
  // flight. Review it against the resulting state instead of dropping it.
  const result = pendingReturn.then(() => checkProfileReturn(id, deferred));
  pendingReturn = result.catch(() => {});
  return result;
}

async function checkProfileReturn(id, deferred) {
  if (!id && !deferred) return false;
  if (updateInFlight) await updateInFlight;
  const state = await getFromStorage(['ownScholarId', 'trackedScholarIds', 'scholarIds', 'syncInterval',
    'lastUpdateError', 'citationProfiles', 'syncNotBefore']);
  if (!ScholarConfig.syncMinutes(state.syncInterval) || state.syncNotBefore > Date.now()) return false;
  const issue = ScholarConfig.accessIssue(state, id);
  if (!issue?.id || issue.kind === 'limited' || (id && issue.id !== id)) return false;
  const { lastResumeAt = 0 } = await chrome.storage.session.get('lastResumeAt');
  if (deferred && !lastResumeAt) return false;
  const when = lastResumeAt + RESUME_COOLDOWN_MS;
  if (when > Date.now()) {
    // Some checks and the final profile share one URL. Retain the second
    // completed navigation as one delayed signal without keeping tab data.
    if (!deferred && !await chrome.alarms.get(RESUME_ALARM)) {
      await chrome.alarms.create(RESUME_ALARM, { when });
    }
    return false;
  }
  await chrome.alarms.clear(RESUME_ALARM);
  await chrome.storage.session.set({ lastResumeAt: Date.now() });
  const updated = await updateCitations(issue.id);
  if (updated) {
    const latest = await getFromStorage(['ownScholarId', 'trackedScholarIds', 'scholarIds', 'lastUpdateError', 'citationProfiles']);
    if (!ScholarConfig.accessIssue(latest, issue.id)) await chrome.storage.session.remove('lastResumeAt');
  }
  return updated;
}

async function getUpdateResponse(success) {
  if (success) {
    return { ok: true };
  }

  const { lastUpdateError } = await getFromStorage(['lastUpdateError']);
  return {
    ok: false,
    error: lastUpdateError || 'Google Scholar could not be refreshed. Previous data was preserved.'
  };
}

function initializeWorker() {
  configureSchedule();
  updateToolbar();
}

chrome.runtime.onInstalled.addListener(initializeWorker);
chrome.runtime.onStartup.addListener(initializeWorker);
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === UPDATE_ALARM) return scheduledUpdate();
  if (alarm.name === RESUME_ALARM) return resumeOnProfile(null, true);
});

chrome.tabs.onUpdated.addListener((_id, changes, tab) => {
  if (changes.status !== 'complete' || tab.incognito) return;
  const id = loadedProfile(tab.url);
  if (id) return resumeOnProfile(id);
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  if (changes.uiLanguage || changes.uiTheme || changes.toolbarBadge) updateToolbar();
  // A new check or changed configuration supersedes a queued return.
  if (changes.syncInterval || changes.scholarIds || changes.lastAttemptedAt || changes.syncNotBefore) {
    chrome.alarms.clear(RESUME_ALARM);
  }
  if (changes.syncInterval || changes.lastAttemptedAt || changes.syncNotBefore) configureSchedule();
});

async function handleMessage(message) {
  switch (message.type) {
    case 'getState': {
      if (message.ensureSchedule) configureSchedule(true).catch(() => {});
      const state = await getFromStorage(STATE_KEYS);
      return { ...state, avatarOverrides: state.avatarOverrides || {}, ...ScholarConfig.fromStorage(state) };
    }
    case 'saveScholarConfig':
    case 'saveScholarIds':
    case 'removeTrackedScholarId': {
      const result = await serializeWrite(() => ScholarConfig.withProfileLock(() => changeProfiles(message)));
      if (!result.ok) return result;
      return { ...await getUpdateResponse(await updateCitations()), saved: true };
    }
    case 'setAvatarOverride':
      // Also serve editors left open during an in-place update.
      return serializeWrite(() => ScholarConfig.saveAvatar(chrome.storage.local, message));
    case 'setPaperFavorite':
      return serializeWrite(() => setPaperFavorite(message));
    case 'markActivityRead':
    case 'restoreActivityUnread':
      return serializeWrite(() => updateReadStatus(message.ids, message.type === 'restoreActivityUnread'));
    case 'refreshCitations':
      return getUpdateResponse(await updateCitations());
    default:
      return { ok: false };
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message)
    .then(sendResponse)
    .catch(error => sendResponse({ ok: false, error: error.message }));
  return true;
});
