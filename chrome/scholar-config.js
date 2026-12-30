(function exposeScholarConfig(root) {
  // Only the ID leaves this parser. Requests always use the configured Scholar origin.
  function parseId(input) {
    const token = String(input ?? '').trim();
    let id = token;
    if (/^(?:https?:\/\/)?scholar\.google\./i.test(token)) {
      try {
        const url = new URL(/^https?:/i.test(token) ? token : `https://${token}`);
        if (!/^scholar\.google\.(?:com|[a-z]{2}|(?:co|com)\.[a-z]{2})$/.test(url.hostname)
          || !/^\/citations\/?$/.test(url.pathname) || url.username || url.password
          || url.searchParams.getAll('user').length !== 1) return null;
        id = url.searchParams.get('user');
      } catch {
        return null;
      }
    }
    // Profile IDs are also storage keys and option values in the profile filters.
    return /^[A-Za-z0-9_-]+$/.test(id) && id !== 'all' && !Object.hasOwn(Object.prototype, id)
      ? id : null;
  }

  function parseList(input) {
    const ids = new Set();
    const invalid = [];
    for (const part of Array.isArray(input) ? input : [input]) {
      for (const token of String(part ?? '').split(/[\s,;，；、]+/u).filter(Boolean)) {
        const id = parseId(token);
        if (id) ids.add(id);
        else invalid.push(token);
      }
    }
    return { ids: [...ids], invalid };
  }

  function parseConfig(own, others) {
    const ownScholarId = parseId(own);
    if (!ownScholarId) return { error: String(own ?? '').trim() ? 'invalidOwn' : 'enterId', field: 'own' };
    const { ids, invalid } = parseList(others);
    if (invalid.length) return { error: 'invalidOther', field: 'others', invalid };
    const trackedScholarIds = ids.filter(id => id !== ownScholarId);
    return { ownScholarId, trackedScholarIds, scholarIds: [ownScholarId, ...trackedScholarIds] };
  }

  function fromStorage(state) {
    const legacy = parseList(state.scholarIds).ids;
    const ownScholarId = parseId(state.ownScholarId) || legacy[0] || '';
    const others = parseList(state.trackedScholarIds ?? legacy.slice(1)).ids;
    const trackedScholarIds = others.filter(id => id !== ownScholarId);
    return { ownScholarId, trackedScholarIds, scholarIds: [ownScholarId, ...trackedScholarIds].filter(Boolean) };
  }

  // Also recognize errors saved by older releases and failures on later
  // publication pages. An opaque redirect alone doesn't prove a CAPTCHA.
  function accessKind(message) {
    if (!message) return null;
    if (/HTTP 429/.test(message)) return 'limited';
    if (/redirected this request to Google verification|redirected the profile request/.test(message)) return 'redirect';
    if (/HTTP 403/.test(message)) return 'access';
    if (/requested browser verification/.test(message)) return 'verification';
    return null;
  }

  function accessIssue(state, profileId) {
    const config = fromStorage(state);
    const ids = new Set(config.scholarIds);
    let match = null;
    for (const profile of state.citationProfiles || []) {
      if (profile.deferred || !ids.has(profile.id)) continue;
      const kind = accessKind(profile.error || profile.articleFetchError);
      if (kind === 'limited') return { kind, id: profile.id };
      if (kind && !match && (!profileId || profile.id === profileId)) match = { kind, id: profile.id };
    }
    const kind = accessKind(state.lastUpdateError);
    if (kind === 'limited' || (!match && kind && (!profileId || profileId === config.ownScholarId))) {
      return { kind, id: config.ownScholarId };
    }
    return match;
  }

  function syncMinutes(value) {
    return [0, 30, 60, 180, 360].includes(value) ? value : 30;
  }

  function nextSyncAt(state, now = Date.now()) {
    const minutes = syncMinutes(state.syncInterval);
    if (!minutes) return null;
    const last = Date.parse(state.lastAttemptedAt || state.lastUpdated);
    const due = Number.isFinite(last) ? Math.min(last, now) + minutes * 60000 : now;
    return Math.max(due, Number(state.syncNotBefore) || 0);
  }

  // Only compact, locally encoded WebP thumbnails may be rendered as photos.
  function isAvatarImage(value) {
    return typeof value === 'string' && value.length <= 32800
      && /^data:image\/webp;base64,UklGR[A-Za-z0-9+/]{6}XRUJQ[A-Za-z0-9+/]+={0,2}$/.test(value);
  }

  // Keep the override a scalar so a stale editor can compare its original
  // choice with the stored value. Empty text follows the public display name.
  function parseMonogram(value) {
    if (value === 'initials') return { color: 'auto', text: '' };
    if (typeof value !== 'string' || value.length > 30) return null;
    const match = /^initials:(auto|blue|ocean|forest|violet|rose|graphite):([\p{L}\p{N}]{0,2})$/u.exec(value);
    return match ? { color: match[1], text: match[2] } : null;
  }

  // The popup, full tab and service worker can all update local profile data.
  // Serialize the read/modify/write with removals across extension contexts.
  function withProfileLock(operation) {
    const locks = root.navigator?.locks;
    return locks ? locks.request('citation-tracker-profiles', operation) : operation();
  }

  function saveAvatar(storage, { profileId, value, expected }) {
    if (value !== null && !parseMonogram(value) && !isAvatarImage(value)) {
      return { ok: false, error: 'avatarInvalid' };
    }
    return withProfileLock(async () => {
      const state = await storage.get(['ownScholarId', 'trackedScholarIds', 'scholarIds', 'avatarOverrides']);
      const active = new Set(fromStorage(state).scholarIds);
      if (!active.has(profileId)) return { ok: false, error: 'profileChanged' };
      const avatarOverrides = Object.fromEntries(Object.entries(state.avatarOverrides || {}).filter(([id]) => active.has(id)));
      if ((avatarOverrides[profileId] ?? null) !== expected) return { ok: false, error: 'avatarConflict' };
      if (value === null) delete avatarOverrides[profileId];
      else avatarOverrides[profileId] = value;
      try {
        await storage.set({ avatarOverrides });
      } catch (error) {
        if (/quota/i.test(error.message)) return { ok: false, error: 'avatarStorageFull' };
        throw error;
      }
      return { ok: true };
    });
  }

  const api = { isAvatarImage, parseMonogram, withProfileLock, saveAvatar, parseId, parseList, parseConfig, fromStorage, accessKind, accessIssue, syncMinutes, nextSyncAt };
  root.ScholarConfig = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
