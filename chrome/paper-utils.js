(function exposeCitationPaperUtils(root) {
  function toSearchText(value) {
    return String(value ?? '').normalize('NFKC').toLowerCase();
  }

  function searchTerms(query) {
    return [...new Set(toSearchText(query).trim().split(/\s+/).filter(Boolean))];
  }

  const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

  function matchRanges(text, terms) {
    if (!terms.length || !text) return [];
    const normalized = toSearchText(text);
    const matches = [];
    for (const term of terms) {
      if (!term) continue;
      let at = normalized.indexOf(term);
      while (at >= 0) {
        matches.push([at, at + term.length]);
        at = normalized.indexOf(term, at + term.length);
      }
    }
    if (!matches.length) return [];
    // Compatibility forms like ligatures can change length. Map matches back
    // to whole graphemes in the original text so copying preserves the title.
    let offsets;
    if (normalized !== text.toLowerCase() || /[^\x00-\x7f]/.test(text)) {
      offsets = [];
      for (const { segment, index } of graphemes.segment(text)) {
        const length = toSearchText(segment).length;
        for (let i = 0; i < length; i++) offsets.push([index, index + segment.length]);
      }
    }
    const merged = [];
    for (const [from, to] of matches.sort((a, b) => a[0] - b[0])) {
      const start = offsets?.[from]?.[0] ?? from;
      const end = offsets?.[to - 1]?.[1] ?? to;
      const last = merged.at(-1);
      if (last && start <= last[1]) last[1] = Math.max(last[1], end);
      else merged.push([start, end]);
    }
    return merged;
  }

  function formatReference(paper) {
    const fields = [paper.authors, paper.title, paper.publication];
    if (paper.year && !paper.publication?.includes(String(paper.year))) fields.push(paper.year);
    return fields.filter(Boolean).map(value => String(value).trim()).filter(Boolean)
      .map(value => /[.!?。！？…]$/.test(value) ? value : value + '.').join(' ');
  }

  function getPaperKey(profileId, articleId) {
    return `${profileId || ''}|${articleId || ''}`;
  }

  function getScholarSearchUrl(query) {
    const value = String(query || '').trim();
    return value
      ? `https://scholar.google.com/scholar?hl=en&q=${encodeURIComponent(value)}`
      : 'https://scholar.google.com/';
  }

  function buildPaperRows(state = {}) {
    const favorites = new Set(state.favoritePaperKeys || []);
    const withHistory = new Set((state.articleCitationEvents || []).map(
      event => getPaperKey(event.profileId, event.articleId)
    ));
    const profilesById = new Map((state.citationProfiles || []).map(profile => [
      profile.id,
      profile
    ]));
    const latestChangesByPaper = new Map((state.latestArticleChanges || []).map(change => [
      getPaperKey(change.profileId, change.articleId),
      change
    ]));

    return Object.entries(state.articleSnapshots || {}).flatMap(([snapshotId, snapshot]) => {
      const profileId = snapshot.profileId || snapshotId;
      const profile = profilesById.get(profileId) || {};

      return (snapshot.articles || []).map(article => {
        const key = getPaperKey(profileId, article.id);
        const latestChange = latestChangesByPaper.get(key);

        return {
          ...article,
          profileId,
          profileName: snapshot.profileName || profile.name || profileId,
          isOwn: profileId === state.ownScholarId,
          favorite: favorites.has(key),
          hasHistory: withHistory.has(key),
          capturedAt: article.lastSeenAt || snapshot.capturedAt || state.lastUpdated || null,
          latestDelta: latestChange ? latestChange.delta : 0,
          latestChangeAt: latestChange ? latestChange.detectedAt : null
        };
      });
    });
  }

  function filterAndSortPapers(papers = [], options = {}) {
    const profileId = options.profileId || 'all';
    const terms = searchTerms(options.query);
    const sort = options.sort || 'citations';
    const filtered = papers.filter(paper => {
      if (profileId !== 'all' && paper.profileId !== profileId) {
        return false;
      }

      if (options.favoritesOnly && !paper.favorite) return false;
      if (options.gainedOnly && !(paper.latestDelta > 0)) return false;
      if (!terms.length) return true;
      const text = toSearchText([
        paper.title,
        paper.authors,
        paper.publication,
        paper.year,
        paper.profileName
      ].join(' '));
      return terms.every(term => text.includes(term));
    });

    return filtered.sort((a, b) => {
      if (sort === 'year') {
        return (Number.parseInt(b.year, 10) || 0) - (Number.parseInt(a.year, 10) || 0)
          || (b.citations || 0) - (a.citations || 0)
          || String(a.title).localeCompare(String(b.title));
      }

      if (sort === 'title') {
        return String(a.title).localeCompare(String(b.title))
          || (b.citations || 0) - (a.citations || 0);
      }

      if (sort === 'change') {
        return (b.latestDelta || 0) - (a.latestDelta || 0)
          || (b.citations || 0) - (a.citations || 0)
          || String(a.title).localeCompare(String(b.title));
      }

      return (b.citations || 0) - (a.citations || 0)
        || (Number.parseInt(b.year, 10) || 0) - (Number.parseInt(a.year, 10) || 0)
        || String(a.title).localeCompare(String(b.title));
    });
  }

  function getActivity(state, { profileId = 'all', articleId, range = 'all', favoritesOnly = false, now = Date.now() } = {}) {
    const latest = range === 'latest';
    const source = latest ? state.latestArticleChanges : state.articleCitationEvents;
    const favorites = favoritesOnly ? new Set(state.favoritePaperKeys || []) : null;
    // Use local calendar days, including today. A day is not always 24 hours.
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const days = ['7', '30'].includes(range) ? Number(range) : 0;
    if (days) start.setDate(start.getDate() - days + 1);
    const events = (source || []).filter(event => {
      if (profileId !== 'all' && event.profileId !== profileId) return false;
      if (articleId && event.articleId !== articleId) return false;
      if (favorites && !favorites.has(getPaperKey(event.profileId, event.articleId))) return false;
      if (range === 'unread') return Boolean(event.unread);
      if (!days) return true;
      const at = Date.parse(event.detectedAt);
      return at >= start.getTime() && at <= now;
    });
    return summarizeActivity(events);
  }

  function summarizeActivity(events) {
    return {
      events,
      papers: new Set(events.map(event => getPaperKey(event.profileId, event.articleId))).size,
      gain: events.reduce((sum, event) => sum + event.delta, 0)
    };
  }

  function dailyActivity(events, range, now = Date.now()) {
    if (!['7', '30'].includes(range)) return [];
    const days = new Map();
    const date = new Date(now);
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - Number(range) + 1);
    for (let i = 0; i < Number(range); i++) {
      days.set(date.getTime(), { at: date.getTime(), gain: 0, events: [] });
      date.setDate(date.getDate() + 1);
    }
    for (const event of events) {
      const detected = new Date(event.detectedAt);
      if (detected.getTime() > now) continue;
      const day = days.get(detected.setHours(0, 0, 0, 0));
      if (!day) continue;
      day.events.push(event);
      day.gain += event.delta;
    }
    return [...days.values()];
  }

  // Sum the saved positive changes, which can differ from the net change if a
  // citation disappeared between two checks. Keep coauthors' profiles separate.
  function groupActivityByPaper(events) {
    const groups = new Map();
    for (const event of events) {
      const key = getPaperKey(event.profileId, event.articleId);
      if (!groups.has(key)) groups.set(key, { key, events: [], gain: 0 });
      const group = groups.get(key);
      group.events.push(event);
      group.gain += event.delta;
    }
    const sorted = [...groups.values()];
    sorted.forEach(group => {
      group.events.sort((a, b) => Date.parse(b.detectedAt) - Date.parse(a.detectedAt));
      group.latest = group.events[0];
    });
    return sorted.sort((a, b) => b.gain - a.gain || Date.parse(b.latest.detectedAt) - Date.parse(a.latest.detectedAt));
  }

  function csvCell(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    let text = String(value ?? '');
    // Scholar metadata is untrusted. Prevent formula execution in spreadsheet apps.
    if (/^[\s\u0000-\u001f]*[=+@\-＝＋＠－]|^[\t\r\n]/u.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }

  function toCsv(rows, columns) {
    const lines = [columns.map(([label]) => csvCell(label)).join(',')];
    for (const row of rows) {
      lines.push(columns.map(([, key]) => csvCell(row[key])).join(','));
    }
    return '\ufeff' + lines.join('\r\n') + '\r\n';
  }

  const api = {
    buildPaperRows,
    filterAndSortPapers,
    searchTerms,
    matchRanges,
    formatReference,
    getPaperKey,
    getScholarSearchUrl,
    getActivity,
    summarizeActivity,
    dailyActivity,
    groupActivityByPaper,
    toCsv
  };

  root.CitationPaperUtils = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
