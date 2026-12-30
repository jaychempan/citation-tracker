const { t, translateError, localizeScholarUrl } = CitationI18n;
const get = id => document.getElementById(id);
const languageButton = get('languageButton');
const themePanel = get('themePanel');
const themeOptions = [...document.querySelectorAll('[data-theme-option]')];
const appearanceOptions = [...document.querySelectorAll('[data-appearance-option]')];
const idsInput = get('scholarIds');
const profileQuery = get('profileQuery');
const ownIdInput = get('ownScholarId');
const inputPanel = get('inputPanel');
const settingsButton = get('themeButton');
const settings = get('settings');
const settingsBack = get('settingsBack');
const settingsDialog = get('settingsDialog');
const settingsEntries = [
  { id: 'appearance', tab: get('appearanceTab'), panel: themePanel },
  { id: 'accounts', tab: get('accountsTab'), panel: inputPanel },
  { id: 'general', tab: get('generalTab'), panel: get('generalPanel') }
];
const densityOptions = [...document.querySelectorAll('[data-density-option]')];
const cancelInputButton = get('cancelInputButton');
const saveButton = get('saveButton');
const refreshButton = get('refreshButton');
const summary = get('summary');
const totalValue = get('totalValue');
const totalDelta = get('totalDelta');
const deltaMetric = get('deltaMetric');
const monitoredArticles = get('monitoredArticles');
const changedArticles = get('changedArticles');
const articleCitationGain = get('articleCitationGain');
const activity = get('activity');
const activityCaption = get('activityCaption');
const profileFilter = get('profileFilter');
const papers = get('papers');
const papersCaption = get('papersCaption');
const paperSearch = get('paperSearch');
const scholarSearchLink = get('scholarSearchLink');
const paperProfileFilter = get('paperProfileFilter');
const paperSort = get('paperSort');
const loadMorePapers = get('loadMorePapers');
const profiles = get('profiles');
const insights = get('insights');
const insightsProfileFilter = get('insightsProfileFilter');
const insightsTab = get('insightsTab');
const activityTab = get('activityTab');
const papersTab = get('papersTab');
const profilesTab = get('profilesTab');
const activityView = get('activityView');
const papersView = get('papersView');
const profilesView = get('profilesView');
const insightsView = get('insightsView');
const statusText = get('status');
const feedback = get('feedback');
const undoButton = get('undoButton');
let feedbackState = null;
let feedbackTimer;
let noticeTimer;
let cooldownTimer;

const PAPER_PAGE_SIZE = 20;
const viewEntries = [
  { id: 'profiles', tab: profilesTab, panel: profilesView },
  { id: 'insights', tab: insightsTab, panel: insightsView },
  { id: 'papers', tab: papersTab, panel: papersView },
  { id: 'activity', tab: activityTab, panel: activityView }
];

let currentState = null;
let stateLoadError = null;
let retryFocus = null;
let visiblePaperCount = PAPER_PAGE_SIZE;
let statusMessage = '';
let statusIsError = false;
let radarHelpOpen = false;
const comparisonState = { active: false, primary: '', secondary: '', relative: false, year: null };
let currentTheme = 'blue';
let currentAppearance = 'system';
let currentDensity = 'compact';
let settingsPage = null;
let settingsOrigin;
let keptIds = [];
let draftOwnerId = '';
let editingOwn = false;

const dashboard = get('dashboard');
const main = get('main');
const workspaceLink = get('workspaceLink');
const activityRange = get('activityRange');
const activityFavorites = get('activityFavorites');
const favoritesOnly = get('favoritesOnly');
const gainedOnly = get('gainedOnly');
const confirmDialog = get('confirmDialog');
const params = new URLSearchParams(location.search);
const workspace = params.has('workspace') || document.documentElement.getAttribute('data-layout') === 'workspace';
const desktop = window.matchMedia?.('(min-width: 850px)');
const openEvents = new Set();
const scrollPositions = new Map();
const selectedYears = new Map();
let summaryTrend = null;
const expandedHistories = new Set();
const profileDetails = new Map();
let activeView = 'profiles';
let wide = false;
let busy = false;
let draftIds = [];
let formError = '';
let confirmAction = null;
let stateRequest = 0;
let paperRows = [];
let papersByKey = new Map();
let profilesById = new Map();
let matchingPapers = [];
let paperTerms = [];
let matchingEvents = [];
let groupByPaper = false;
let paperGroups = [];
let selectedDay = null;
let historyPaper = null;
let orderedProfiles = [];
let numberFormatter;
let shortDateFormatter;
let longDateFormatter;

const portraitEditor = CitationPortrait.mount({
  get, t, makeAvatar: profileAvatar, readChoice: avatarChoice,
  // A development install can serve new popup files while its older worker
  // still ignores portrait messages. Local edits need no background request.
  save: message => location.protocol === 'chrome-extension:'
    ? ScholarConfig.saveAvatar(chrome.storage.local, message) : sendMessage(message),
  didSave(id, value) {
    const next = { ...currentState.avatarOverrides };
    if (value === null) delete next[id];
    else next[id] = value;
    showAvatarChoices(next);
    showFeedback('avatarSaved');
  }
});

function createIcon(name, className = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'ui-icon ' + className);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  use.setAttribute('href', 'icons/interface.svg#' + name);
  svg.append(use);
  return svg;
}

function control(name, className, label, handler) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.title = label;
  button.setAttribute('aria-label', label);
  if (name) button.append(createIcon(name));
  button.addEventListener('click', handler);
  return button;
}

// Native toggle events are queued. A fast selection change can replace the
// current list before those events run, so capture the open attribute first.
const disclosureHandlers = new WeakMap();
if (window.MutationObserver) {
  new MutationObserver(changes => {
    for (const { target } of changes) disclosureHandlers.get(target)?.(target.open);
  }).observe(dashboard, { subtree: true, attributes: true, attributeFilter: ['open'] });
}

function trackDisclosure(details, handler) {
  if (window.MutationObserver) disclosureHandlers.set(details, handler);
  else details.addEventListener('toggle', () => handler(details.open));
}

// The full tab receives a one-use copy of filters and any open editor.
// Keep queries and unsaved profile IDs out of the URL.
async function expandWorkspace(event) {
  if (!chrome.storage?.session || !currentState) return;
  event.preventDefault();
  const link = document.createElement('a');
  link.href = workspaceLink.href;
  link.target = '_blank';
  link.rel = 'noopener';
  const token = window.crypto?.randomUUID?.() || String(Date.now());
  const filters = {
    token, query: paperSearch.value, paperProfile: paperProfileFilter.value, sort: paperSort.value,
    settingsPage,
    editor: settings.hidden || busy ? null : {
      own: ownIdInput.value, others: idsInput.value, draftIds, keptIds, draftOwnerId, editingOwn, query: profileQuery.value,
      focusOwn: !ownIdInput.value || ownIdInput.value !== currentState.ownScholarId
    },
    favorites: favoritesOnly.getAttribute('aria-pressed') === 'true',
    gained: gainedOnly.getAttribute('aria-pressed') === 'true', visiblePaperCount,
    profile: profileFilter.value, range: activityRange.value, groupByPaper, selectedDay,
    favoriteActivity: activityFavorites.getAttribute('aria-pressed') === 'true',
    comparison: { ...comparisonState },
    insightsProfile: insightsProfileFilter.value, chart: insights.getAttribute('data-chart'), years: [...selectedYears], radarHelpOpen,
    expandedHistories: [...expandedHistories], profileDetails: [...profileDetails],
    historyPaper, openEvents: [...openEvents], rowAnchor: visibleRowKey()
  };
  try {
    await chrome.storage.session.set({ workspaceTransfer: filters });
    const target = new URL(link.href);
    target.searchParams.set('resume', token);
    link.href = target.href;
  } catch {
    // The active view still opens when optional session storage is unavailable.
  }
  link.click();
}

async function restoreWorkspace() {
  if (!workspace || !params.has('resume') || !chrome.storage?.session || !currentState) return;
  try {
    const { workspaceTransfer: filters } = await chrome.storage.session.get('workspaceTransfer');
    if (!filters || filters.token !== params.get('resume')) return;
    await chrome.storage.session.remove('workspaceTransfer');
    const cleanUrl = new URL(location.href);
    cleanUrl.searchParams.delete('resume');
    history.replaceState(null, '', cleanUrl);
    const restoreOption = (select, value) => {
      if ([...select.options].some(option => option.value === value)) select.value = value;
    };
    restoreOption(paperProfileFilter, filters.paperProfile);
    restoreOption(paperSort, filters.sort);
    restoreOption(profileFilter, filters.profile);
    restoreOption(activityRange, filters.range);
    restoreOption(insightsProfileFilter, filters.insightsProfile);
    if (filters.comparison) Object.assign(comparisonState, filters.comparison);
    setChartMode(filters.chart);
    paperSearch.value = filters.query;
    visiblePaperCount = filters.visiblePaperCount;
    favoritesOnly.setAttribute('aria-pressed', String(filters.favorites));
    gainedOnly.setAttribute('aria-pressed', String(filters.gained));
    activityFavorites.setAttribute('aria-pressed', String(Boolean(filters.favoriteActivity)));
    historyPaper = filters.historyPaper;
    groupByPaper = Boolean(filters.groupByPaper);
    selectedDay = filters.selectedDay ?? null;
    filters.openEvents.forEach(id => openEvents.add(id));
    filters.years.forEach(([id, year]) => selectedYears.set(id, year));
    filters.expandedHistories?.forEach(id => expandedHistories.add(id));
    filters.profileDetails?.forEach(([id, open]) => profileDetails.set(id, open));
    radarHelpOpen = filters.radarHelpOpen;
    renderState(currentState, { syncInputs: false });
    if (filters.rowAnchor) {
      const rows = activeView === 'papers' ? papers : activity;
      const row = [...rows.children].find(node => node.getAttribute('data-id') === filters.rowAnchor);
      row?.querySelector('button, summary')?.scrollIntoView({ block: 'start' });
    }
    if (filters.settingsPage) openSettings(filters.settingsPage);
    if (filters.editor) {
      ownIdInput.value = filters.editor.own;
      idsInput.value = filters.editor.others;
      draftIds = filters.editor.draftIds;
      keptIds = filters.editor.keptIds || [];
      draftOwnerId = filters.editor.draftOwnerId;
      editingOwn = filters.editor.editingOwn;
      profileQuery.value = filters.editor.query || '';
      renderEditor();
      if (!inputPanel.hidden) (filters.editor.focusOwn && !ownIdInput.hidden ? ownIdInput : idsInput).focus();
    }
  } catch {
    // The tab remains usable if its originating popup closed mid-transfer.
  }
}

function syncLayout() {
  wide = Boolean(workspace && desktop?.matches);
  document.body.classList.toggle('workspace', workspace);
  document.body.classList.toggle('wide', wide);
  workspaceLink.hidden = workspace;
  if (workspace) {
    if (wide) get('overview').append(profilesView);
    else get('tabs').after(profilesView);
  }
  profilesView.setAttribute('role', wide ? 'region' : 'tabpanel');
  profilesView.setAttribute('aria-labelledby', wide ? 'profileHeading' : 'profilesTab');
  profilesTab.hidden = wide;
  setActiveView(activeView);
  if (currentState) {
    renderRecent(currentState);
    renderProfiles(orderedProfiles);
  }
  if (settingsPage) renderSettings();
}

function applyTheme(value) {
  currentTheme = themeOptions.some(option => option.value === value) ? value : 'blue';
  document.documentElement.setAttribute('data-theme', currentTheme);
  themeOptions.forEach(option => { option.checked = option.value === currentTheme; });
}

function applyAppearance(value) {
  currentAppearance = appearanceOptions.some(option => option.value === value) ? value : 'system';
  document.documentElement.setAttribute('data-appearance', currentAppearance);
  appearanceOptions.forEach(option => { option.checked = option.value === currentAppearance; });
}

function applyDensity(value) {
  currentDensity = value === 'relaxed' ? 'relaxed' : 'compact';
  document.documentElement.setAttribute('data-density', currentDensity);
  densityOptions.forEach(option => { option.checked = option.value === currentDensity; });
}

function applyAvatars(value) {
  get('showAvatars').checked = value !== false;
  document.documentElement.setAttribute('data-avatars', value === false ? 'hide' : 'show');
}

const preferenceSelects = ['startView', 'syncInterval', 'toolbarBadge'];
function applySelect(key, value) {
  const select = get(key);
  if (key === 'syncInterval') value = ScholarConfig.syncMinutes(value);
  select.value = [...select.options].some(option => option.value === String(value))
    ? value : select.options[0].value;
  if (key === 'syncInterval' && currentState) renderAccessNotice();
}

function applyLanguage(value) {
  CitationI18n.setLanguage(value);
  const locale = CitationI18n.getLocale();
  numberFormatter = new Intl.NumberFormat(locale);
  const dateOptions = { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
  shortDateFormatter = new Intl.DateTimeFormat(locale, dateOptions);
  longDateFormatter = new Intl.DateTimeFormat(locale, { ...dateOptions, year: 'numeric' });
  CitationI18n.applyDocument(document);
  if (feedbackState) get('feedbackMessage').textContent = t(feedbackState.key, feedbackState.values);
  languageButton.value = CitationI18n.getLanguage();
  get('findProfile').href = localizeScholarUrl('https://scholar.google.com/citations');
  get('formError').textContent = formError ? t(formError) : '';
  const previousStatus = statusMessage;
  const previousError = statusIsError;
  if (stateLoadError) renderLoadError(stateLoadError);
  else if (currentState) renderState(currentState, { syncInputs: false });
  setStatus(previousStatus, previousError);
}

async function initializePopup() {
  dashboard.inert = true;
  settingsButton.disabled = refreshButton.disabled = true;
  if (workspace) desktop?.addEventListener('change', syncLayout);
  let preferences = {};
  try {
    preferences = await (window.initialDisplay || chrome.storage.local.get(window.displayKeys));
  } catch (_error) {
    // A missing preference should not prevent citation data from loading.
  }
  for (const key of Object.keys(preferenceHandlers)) reflectChoice(key, preferences[key]);
  applyLanguage(preferences.uiLanguage || CitationI18n.getBrowserLanguage());
  const version = chrome.runtime.getManifest?.().version;
  get('version').textContent = version ? 'v' + version : '';
  activeView = params.get('view') || get('startView').value;
  syncLayout();
  document.documentElement.classList.toggle('preparing', false);
  await loadState();
  settingsButton.disabled = false;
  renderAccessNotice();
  await restoreWorkspace();
}

function sendMessage(message) {
  return chrome.runtime.sendMessage(message);
}

function getScholarUrl(id) {
  return localizeScholarUrl(`https://scholar.google.com/citations?user=${encodeURIComponent(id)}&hl=en`);
}

function formatDate(value, includeYear = false) {
  if (!value || !Number.isFinite(new Date(value).getTime())) {
    return t('notUpdated');
  }

  return (includeYear ? longDateFormatter : shortDateFormatter).format(new Date(value));
}

function formatNumber(value) {
  return numberFormatter.format(value);
}

function quantity(count) {
  return { count: formatNumber(count), suffix: count === 1 ? '' : 's' };
}

function formatDelta(value) {
  if (value === null || value === undefined) {
    return '—';
  }

  return value > 0 ? `+${formatNumber(value)}` : formatNumber(value);
}

function parseMetricNumber(value) {
  const parsed = Number.parseInt(String(value ?? '').replace(/,/g, ''), 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatStoredMetric(value) {
  return value === null || value === undefined || value === '' || value === 'N/A' ? t('unavailable') : value;
}

function setBusy(isBusy) {
  busy = isBusy;
  for (const field of [saveButton, refreshButton, settingsButton, settingsBack, get('settingsClose'), cancelInputButton,
    get('manageButton'), ownIdInput, idsInput]) field.disabled = busy;
  inputPanel.inert = busy;
  if (busy && !inputPanel.hidden) saveButton.textContent = t('saving');
  else saveButton.textContent = t('saveAndSync');
  refreshButton.classList.toggle('refreshing', busy);
  document.body.classList.toggle('is-busy', busy);
  main.setAttribute('aria-busy', String(busy));
  if (!busy) renderAccessNotice();
}

function setStatus(message, isError = false) {
  statusMessage = message;
  statusIsError = isError;
  const localized = Object.hasOwn(CitationI18n.messages, message) ? t(message) : translateError(message);
  statusText.textContent = localized;
  statusText.title = localized;
  statusText.classList.toggle('error', isError);
}

function dismissFeedback() {
  clearTimeout(feedbackTimer);
  feedbackState = null;
  feedback.hidden = true;
  get('feedbackMessage').textContent = '';
}

function scheduleFeedbackDismissal() {
  clearTimeout(feedbackTimer);
  if (feedbackState && !feedback.matches?.(':hover, :focus-within')) {
    feedbackTimer = setTimeout(dismissFeedback, feedbackState.undo ? 8000 : 3500);
  }
}

function showFeedback(key, values = {}, undo = null) {
  // Success messages should not remove an available Undo action.
  if (feedbackState?.undo && !undo) {
    if (statusIsError || busy) return;
    clearTimeout(noticeTimer);
    setStatus(key);
    noticeTimer = setTimeout(() => {
      if (statusMessage === key) showSyncStatus();
    }, 3500);
    return;
  }
  feedbackState = { key, values, undo };
  undoButton.hidden = !undo;
  feedback.hidden = false;
  get('feedbackMessage').textContent = t(key, values);
  scheduleFeedbackDismissal();
}

feedback.addEventListener('mouseenter', () => clearTimeout(feedbackTimer));
feedback.addEventListener('mouseleave', scheduleFeedbackDismissal);
feedback.addEventListener('focusin', () => clearTimeout(feedbackTimer));
feedback.addEventListener('focusout', () => setTimeout(scheduleFeedbackDismissal, 0));
undoButton.addEventListener('click', () => {
  const undo = feedbackState?.undo;
  if (!undo) return;
  dismissFeedback();
  return undo();
});

function renderAccessNotice() {
  const notice = get('accessNotice');
  const state = currentState;
  clearTimeout(cooldownTimer);
  notice.hidden = true;
  if (!state) return;
  const interval = Number(get('syncInterval').value);
  const now = Date.now();
  const due = ScholarConfig.nextSyncAt({ ...state, syncInterval: interval }, now);
  const next = due ? t('nextSync', { date: formatDate(Math.max(due, now)) }) : '';
  get('nextSync').textContent = next;
  get('nextSync').hidden = !next || !state.ownScholarId;
  const paused = state.syncNotBefore > now;
  refreshButton.disabled = busy || paused;
  if (paused) {
    cooldownTimer = setTimeout(renderAccessNotice, Math.min(state.syncNotBefore - now + 10, 2147483647));
  }
  if (!state.ownScholarId || settingsPage || stateLoadError) return;
  const issue = paused ? { kind: 'limited' } : ScholarConfig.accessIssue(state);
  if (!issue) return;
  const limited = issue.kind === 'limited';
  const verification = issue.kind === 'verification';
  if (limited && !paused && !interval) return;
  notice.hidden = false;
  get('accessTitle').textContent = t(limited ? 'syncDelayed' : verification ? 'verifyAccess' : 'confirmAccess');
  get('verifyAction').textContent = t(verification ? 'verifyScholar' : 'openScholar');
  get('accessDetail').textContent = limited
    ? next || t('manualAfter', { date: formatDate(state.syncNotBefore) })
    : t(!interval ? 'manualAfterCheck' : verification ? 'afterVerification' : 'resumeSync');
  const link = get('verifyLink');
  link.hidden = limited;
  if (issue.id) {
    link.href = getScholarUrl(issue.id);
    link.title = t('openProfile') + ' · ' + (profilesById.get(issue.id)?.name || issue.id);
  }
}

function showSyncStatus() {
  if (currentState && (currentState.syncNotBefore > Date.now() || ScholarConfig.accessIssue(currentState))) setStatus('');
  else if (currentState?.lastUpdateError) setStatus('lastRefreshFailed', true);
  else if (orderedProfiles.some(profile => profile.error)) setStatus('partialRefresh', true);
  else if (currentState?.articleMonitorSummary?.partialProfiles) setStatus('partialCoverage');
  else setStatus('');
}

function showFormError(message = '', field) {
  formError = message;
  get('formError').textContent = message ? t(message) : '';
  ownIdInput.setAttribute('aria-invalid', String(field === ownIdInput));
  idsInput.setAttribute('aria-invalid', String(field === idsInput));
  field?.focus();
}

// Keep saved identities separate from new paste input. Changes take effect
// together on Save, against the exact list that was opened for editing.
function syncEditor() {
  const config = ScholarConfig.fromStorage(currentState || {});
  draftOwnerId = config.ownScholarId;
  ownIdInput.value = draftOwnerId;
  idsInput.value = '';
  profileQuery.value = '';
  get('trackedList').scrollTop = 0;
  draftIds = config.scholarIds;
  keptIds = config.trackedScholarIds;
  editingOwn = !draftOwnerId;
}

function draftChanged() {
  return ownIdInput.value !== (draftIds[0] || '') || Boolean(idsInput.value.trim()) ||
    keptIds.length !== Math.max(0, draftIds.length - 1);
}

function updateDraftCount() {
  const ownId = ScholarConfig.parseId(ownIdInput.value);
  const { ids, invalid } = ScholarConfig.parseList(idsInput.value);
  const fresh = ids.filter(id => id !== ownId && !keptIds.includes(id));
  get('draftCount').textContent = fresh.length ? t('newProfiles', quantity(fresh.length))
    : !invalid.length && ids.length ? t('alreadyTracked') : '';
}

function editorIdentity(node, id) {
  const profile = profilesById.get(id) || { id };
  const identity = document.createElement('div');
  identity.className = 'editor-identity';
  const name = document.createElement('strong');
  name.textContent = profile.name || id;
  identity.append(name);
  if (profile.name && profile.name !== id) {
    const scholarId = document.createElement('span');
    scholarId.textContent = id;
    identity.append(scholarId);
  }
  node.append(profilesById.has(id) ? avatarButton(profile) : profileAvatar(profile), identity);
  return profile.name || id;
}

function renderEditor(focusId) {
  const firstRun = !currentState?.ownScholarId;
  const sample = document.documentElement.getAttribute('data-sample') === 'true';
  const ownRow = get('ownProfileRow');
  const list = get('trackedList');
  const showingOwn = draftOwnerId && !editingOwn;
  get('editorIntro').hidden = !firstRun;
  cancelInputButton.hidden = firstRun;
  get('ownHint').hidden = Boolean(showingOwn);
  get('findProfile').hidden = Boolean(draftOwnerId);
  get('restoreOwn').hidden = !editingOwn || !draftOwnerId;
  ownIdInput.hidden = Boolean(showingOwn);
  ownRow.hidden = !showingOwn;
  ownRow.replaceChildren();
  if (showingOwn) {
    editorIdentity(ownRow, draftOwnerId);
    const change = control(null, 'text-action', t('changeProfile'), () => {
      editingOwn = true;
      renderEditor();
      ownIdInput.focus();
      ownIdInput.select();
    });
    change.textContent = t('changeProfile');
    if (!sample) ownRow.append(change);
  }
  get('otherLabel').textContent = t(firstRun ? 'otherIds' : 'following');
  const searchable = draftIds.length > 4;
  get('profileSearch').hidden = !searchable;
  const terms = searchable ? CitationPaperUtils.searchTerms(profileQuery.value) : [];
  const scroll = list.scrollTop;
  list.replaceChildren();
  for (const id of draftIds) {
    if (id === draftOwnerId) continue;
    const searchableName = (id + ' ' + (profilesById.get(id)?.name || '')).normalize('NFKC').toLowerCase();
    if (!terms.every(term => searchableName.includes(term))) continue;
    const kept = keptIds.includes(id);
    const row = document.createElement('div');
    row.className = 'editor-profile' + (kept ? '' : ' pending-removal');
    const name = editorIdentity(row, id);
    if (!sample && kept && showingOwn) {
      const swap = control(null, 'text-action make-own', t('makeOwn') + ' · ' + name, () => {
        keptIds = keptIds.map(other => other === id ? draftOwnerId : other);
        draftOwnerId = ownIdInput.value = id;
        profileQuery.value = '';
        showFormError();
        renderEditor();
        ownRow.querySelector('.text-action')?.focus();
      });
      swap.textContent = t('makeOwn');
      row.append(swap);
    }
    const toggle = control(kept ? 'remove' : 'undo', 'icon-button remove-button',
      t(kept ? 'removeName' : 'undoRemove', { name }), () => {
        keptIds = kept ? keptIds.filter(other => other !== id) : [...keptIds, id];
        renderEditor(id);
      });
    toggle.setAttribute('aria-pressed', String(!kept));
    if (!sample) row.append(toggle);
    list.append(row);
    if (id === focusId) toggle.focus({ preventScroll: true });
  }
  get('noTrackedMatch').hidden = !terms.length || list.childElementCount > 0;
  list.scrollTop = scroll;
  updateDraftCount();
}

function viewScroller() {
  return wide ? viewEntries.find(entry => entry.id === activeView)?.panel || main : main;
}

function visibleRowKey() {
  if (!['papers', 'activity'].includes(activeView) || !settings.hidden || viewScroller().scrollTop < 120) return null;
  const rows = activeView === 'papers' ? papers : activity;
  const controls = document.querySelector(activeView === 'papers' ? '.paper-controls' : '.activity-filters');
  const edge = Math.max(viewScroller().getBoundingClientRect().top, controls.getBoundingClientRect().bottom);
  const row = [...rows.children].find(node => node.getBoundingClientRect().bottom > edge + 12);
  return row?.getAttribute('data-id') || null;
}

function updateJumpTop() {
  const scroller = viewScroller();
  get('jumpTop').hidden = !settings.hidden || !(scroller.scrollTop > Math.min(210, scroller.clientHeight / 2));
}

function renderSettings() {
  const setup = Boolean(currentState && !currentState.ownScholarId);
  const panel = settingsPage || (setup ? 'accounts' : null);
  const useDialog = Boolean(wide && settingsPage);
  settings.hidden = !panel;
  dashboard.hidden = Boolean(!currentState || setup || (panel && !useDialog));
  settingsBack.hidden = !settingsPage || useDialog;
  document.body.classList.toggle('in-settings', Boolean(settingsPage && !useDialog));
  if (useDialog && !settingsDialog.open) {
    settingsDialog.append(settings, get('appFooter'));
    settingsDialog.showModal();
  } else if (!useDialog && settingsDialog.open) {
    settingsDialog.close();
    dashboard.before(settings);
    settingsDialog.before(get('appFooter'));
  }
  settingsButton.setAttribute('aria-expanded', String(Boolean(settingsPage)));
  get('settingsTabs').hidden = !settingsPage;
  get('accountsTab').disabled = Boolean(stateLoadError || !currentState);
  inputPanel.setAttribute('role', settingsPage ? 'tabpanel' : 'region');
  inputPanel.setAttribute('aria-labelledby', settingsPage ? 'accountsTab' : 'editorTitle');
  refreshButton.hidden = Boolean(setup || (!useDialog && settingsPage) || !currentState);
  for (const entry of settingsEntries) {
    const selected = entry.id === panel;
    entry.panel.hidden = !selected;
    entry.tab.tabIndex = selected ? 0 : -1;
    entry.tab.setAttribute('aria-selected', String(selected));
  }
  if (!inputPanel.hidden) renderEditor();
  renderAccessNotice();
  updateJumpTop();
}

function openSettings(page, origin = settingsButton) {
  if (busy) return;
  if (!settingsPage) {
    settingsOrigin = origin;
    if (settings.hidden) {
      scrollPositions.set(activeView, viewScroller().scrollTop);
      syncEditor();
      showFormError();
    }
  }
  settingsPage = page;
  renderSettings();
  main.scrollTop = settings.scrollTop = 0;
  settingsEntries.find(entry => entry.id === page)?.tab.focus({ preventScroll: true });
}

function closeSettings({ discard = false } = {}) {
  const setup = !currentState?.ownScholarId;
  if (discard || !setup) {
    syncEditor();
    showFormError();
  }
  settingsPage = null;
  renderSettings();
  settings.scrollTop = 0;
  if (!setup) viewScroller().scrollTop = scrollPositions.get(activeView) || 0;
  if (setup && !stateLoadError) ownIdInput.focus({ preventScroll: true });
  else (settingsOrigin || settingsButton).focus({ preventScroll: true });
  updateJumpTop();
}

function requestBack() {
  if (busy) return;
  if (currentState?.ownScholarId && draftChanged()) {
    get('confirmTitle').textContent = t('discardTitle');
    get('confirmDescription').textContent = t('discardHint');
    get('confirmRemove').textContent = t('discard');
    confirmAction = () => closeSettings({ discard: true });
    confirmDialog.showModal();
  } else closeSettings();
}

function setActiveView(view, focus = false, reset = false) {
  const previous = activeView;
  if (!historyPaper && previous !== view && settings.hidden) {
    scrollPositions.set(previous, viewScroller().scrollTop);
  }
  if (previous === 'activity' && view !== 'activity') leavePaperHistory();
  if (!viewEntries.some(entry => entry.id === view)) view = 'profiles';
  activeView = wide && view === 'profiles' ? 'insights' : view;
  viewEntries.forEach(entry => {
    const isActive = entry.id === activeView;
    entry.panel.hidden = !isActive && !(wide && entry.id === 'profiles');
    entry.tab.classList.toggle('active', isActive);
    entry.tab.setAttribute('aria-selected', String(isActive));
    entry.tab.tabIndex = isActive ? 0 : -1;
    if (isActive && focus) entry.tab.focus({ preventScroll: true });
  });
  dashboard.setAttribute('data-view', activeView);
  const query = new URLSearchParams(location.search);
  query.set('workspace', '1');
  query.set('view', activeView);
  workspaceLink.href = (location.pathname || 'popup.html') + '?' + query;
  if (reset || previous !== activeView) viewScroller().scrollTop = reset ? 0 : scrollPositions.get(activeView) || 0;
  updateJumpTop();
}

function setChartMode(mode) {
  const radar = mode === 'radar';
  insights.setAttribute('data-chart', radar ? 'radar' : 'annual');
  get('showAnnual').setAttribute('aria-pressed', String(!radar));
  get('showRadar').setAttribute('aria-pressed', String(radar));
}

function openInsights(id) {
  comparisonState.active = false;
  setChartMode('annual');
  insightsProfileFilter.value = id;
  renderInsights(currentState, orderedProfiles);
  setActiveView('insights', true, true);
}

function showPaperHistory(paper) {
  scrollPositions.set('papers', viewScroller().scrollTop);
  historyPaper = {
    articleId: paper.id, profileId: paper.profileId, title: paper.title,
    previousProfile: profileFilter.value, previousRange: activityRange.value,
    previousDay: selectedDay,
    scrollTop: (wide ? papersView : main).scrollTop
  };
  profileFilter.value = paper.profileId;
  selectedDay = null;
  activityRange.value = 'all';
  renderActivity(currentState);
  setActiveView('activity', true, true);
}

function leavePaperHistory() {
  if (!historyPaper) return;
  const { previousProfile, previousRange, previousDay } = historyPaper;
  historyPaper = null;
  profileFilter.value = [...profileFilter.options].some(option => option.value === previousProfile)
    ? previousProfile : 'all';
  activityRange.value = previousRange;
  selectedDay = previousDay;
  renderActivity(currentState);
}

function returnToPapers() {
  if (!historyPaper) return;
  const { scrollTop, articleId, profileId } = historyPaper;
  setActiveView('papers');
  const buttons = [...papers.querySelectorAll('.paper-history')];
  const button = buttons.find(node => node.getAttribute('data-paper') === CitationPaperUtils.getPaperKey(profileId, articleId));
  (button || paperSearch).focus({ preventScroll: true });
  (wide ? papersView : main).scrollTop = scrollTop;
  button?.scrollIntoView({ block: 'nearest' });
}

function openActivity(profileId = 'all', range = 'all') {
  historyPaper = null;
  selectedDay = null;
  activityFavorites.setAttribute('aria-pressed', 'false');
  profileFilter.value = profileId;
  activityRange.value = range;
  renderActivity(currentState);
  setActiveView('activity', true, true);
}

function openPapers(profileId = 'all', gained = false) {
  paperSearch.value = '';
  paperProfileFilter.value = profileId;
  paperSort.value = gained ? 'change' : 'citations';
  favoritesOnly.setAttribute('aria-pressed', 'false');
  gainedOnly.setAttribute('aria-pressed', String(gained));
  filterPapers();
  setActiveView('papers', true, true);
}

function previewSummaryYear(index) {
  if (!summaryTrend || summaryTrend.index === index) return;
  const { annual, rows, slots, label, title, value } = summaryTrend;
  const row = rows[index];
  const chart = get('summaryChart');
  summaryTrend.index = index;
  chart.classList.toggle('inspecting', Boolean(row));
  slots.forEach((slot, n) => slot.classList.toggle('selected', index === n));
  label.hidden = Boolean(row);
  value.textContent = row
    ? row.year + (row.year >= annual.incompleteFromYear ? '*' : '') + ' · ' + formatNumber(row.citations)
    : t('trendYears', { from: rows[0].year, to: rows.at(-1).year });
  chart.setAttribute('aria-label', row ? annualValue(row, annual) + ' · ' + title : title);
  chart.title = row ? '' : title;
}

function drawSummaryChart(state) {
  const chart = get('summaryChart');
  const profile = orderedProfiles.find(item => item.isOwn);
  const annual = profile && getAnnualCitationData(profile, state);
  const history = annual?.history.slice(-12) || [];
  const bars = get('summaryBars');
  bars.replaceChildren();
  get('summaryYears').replaceChildren();
  summaryTrend = null;
  chart.hidden = history.length < 2;
  if (chart.hidden) {
    chart.title = '';
    chart.setAttribute('aria-label', '');
    return;
  }
  const peak = Math.max(...history.map(row => row.citations), 1);
  const slots = history.map((row, index) => {
    const slot = document.createElement('span');
    const bar = document.createElement('i');
    bar.style.height = Math.max(row.citations > 0 ? 5 : 0, row.citations / peak * 100) + '%';
    if (row.year >= annual.incompleteFromYear) bar.className = 'partial';
    slot.append(bar);
    slot.addEventListener('pointerenter', () => previewSummaryYear(index));
    bars.append(slot);
    return slot;
  });
  const label = document.createElement('span');
  label.className = 'summary-period';
  label.textContent = t('annualShort');
  const value = document.createElement('span');
  get('summaryYears').append(label, value, createIcon('right'));
  summaryTrend = { annual, rows: history, slots, label, value, title: t('seeInsights', { name: profile.name || profile.id }) };
  chart.setAttribute('aria-description', t('summaryKeys'));
  previewSummaryYear(-1);
}

function renderMetrics(state) {
  const delta = state.citationDelta;
  const ownCitations = state.ownCitations ?? (state.scholarIds.length === 1 ? state.citations : null);
  const own = orderedProfiles.find(item => item.isOwn);
  const cached = ownCitations != null && Boolean(own?.error || state.lastUpdateError);
  const portrait = get('heroPortrait');
  portrait.hidden = !own;
  portrait.replaceChildren();
  if (own) portrait.append(avatarButton(own));
  get('totalMetric').setAttribute('data-digits', String(String(ownCitations || '').replace(/\D/g, '').length));
  get('netChange').hidden = state.scholarIds.length < 2;
  get('totalLabel').textContent = t(cached ? 'myCachedCitations' : 'myCitations');
  totalValue.title = cached && own?.lastSyncedAt ? t('cachedPaper', { date: formatDate(own.lastSyncedAt, true) }) : '';
  totalDelta.title = t('ownDeltaHint');
  deltaMetric.title = t('allNetHint');
  totalValue.textContent = ownCitations ?? '—';
  totalDelta.textContent = state.ownCitationDelta === null || state.ownCitationDelta === undefined
    ? ''
    : formatDelta(state.ownCitationDelta);

  totalDelta.classList.toggle('gain', state.ownCitationDelta > 0);
  totalDelta.classList.toggle('loss', state.ownCitationDelta < 0);
  deltaMetric.textContent = formatDelta(delta);
  deltaMetric.classList.toggle('gain', delta > 0);
  deltaMetric.classList.toggle('loss', delta < 0);
}

function renderMonitorSummary(state) {
  const monitor = state.articleMonitorSummary || {};
  monitoredArticles.textContent = Number.isFinite(monitor.trackedArticles)
    ? formatNumber(monitor.trackedArticles)
    : '—';
  changedArticles.textContent = !state.lastUpdateError && Number.isFinite(monitor.changedArticles)
    ? formatNumber(monitor.changedArticles)
    : '—';
  articleCitationGain.textContent = !state.lastUpdateError && Number.isFinite(monitor.citationGain)
    ? formatDelta(monitor.citationGain)
    : '—';
  changedArticles.classList.toggle('gain', !state.lastUpdateError && monitor.changedArticles > 0);
  articleCitationGain.classList.toggle('gain', !state.lastUpdateError && monitor.citationGain > 0);
  get('changedButton').disabled = get('gainsButton').disabled = Boolean(state.lastUpdateError);
}

function createExternalLink(label, href, className = '') {
  const link = document.createElement('a');
  link.textContent = label;
  link.className = className;
  // Old snapshots may contain missing or invalid links. Keep their text readable.
  if (!/^https:\/\/scholar\.google\.com\//i.test(href)) return link;
  link.href = localizeScholarUrl(href);
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function createEmptyState(title, description, isError = false) {
  const empty = document.createElement('div');
  empty.className = `empty-state${isError ? ' error-state' : ''}`;

  const heading = document.createElement('strong');
  heading.textContent = title;

  const body = document.createElement('p');
  body.textContent = description;

  empty.append(heading, body);
  return empty;
}

function createEmptyButton(label, handler) {
  const button = document.createElement('button');
  button.className = 'empty-button';
  button.type = 'button';
  button.textContent = label;
  button.addEventListener('click', async () => {
    button.disabled = true;
    try { await handler(); } finally { button.disabled = false; }
  });
  return button;
}

function populateProfiles(select, items, includeAll = true) {
  const selected = select.value;
  select.replaceChildren();
  if (includeAll) {
    const all = document.createElement('option');
    all.value = 'all';
    all.textContent = t('allProfiles');
    select.append(all);
  }
  const names = new Set();
  const repeated = new Set();
  for (const profile of orderedProfiles) {
    const name = profile.name || profile.id;
    if (names.has(name)) repeated.add(name);
    names.add(name);
  }
  items.forEach(item => {
    const option = document.createElement('option');
    option.value = item.id;
    const name = item.name || item.id;
    const annotate = item.isOwn && (includeAll || wide && !comparisonState.active);
    option.textContent = annotate ? t('ownName', { name }) : name;
    if (repeated.has(name) && name !== item.id) option.textContent += ' (' + item.id + ')';
    option.title = name + ' · ' + item.id;
    select.append(option);
  });
  select.value = items.some(item => item.id === selected) ? selected : select.options[0]?.value || '';
}

function getActivityCaption(state, visibleEvents, selectedProfile) {
  const monitor = state.articleMonitorSummary || {};
  const selected = orderedProfiles.find(profile => profile.id === selectedProfile);
  const watched = selected
    ? selected.trackedArticles ?? state.articleSnapshots?.[selected.id]?.articles?.length ?? 0
    : monitor.trackedArticles;
  const partial = selected ? Number(selected.articlesComplete === false) : monitor.partialProfiles;
  const latest = selectedProfile === 'all'
    ? state.latestArticleChanges || []
    : (state.latestArticleChanges || []).filter(event => event.profileId === selectedProfile);
  const latestGain = latest.reduce((sum, event) => sum + event.delta, 0);
  let caption;

  if (state.lastUpdateError || selected?.error) {
    caption = visibleEvents.length > 0
      ? t('checkFailedHistory')
      : t('checkFailedTotals');
  } else if (!monitor.baselineReady && watched > 0) {
    caption = t('baselineCreated', quantity(watched));
  } else if (latest.length > 0) {
    caption = t('activityGains', { papers: formatNumber(latest.length), citations: formatNumber(latestGain), paperSuffix: latest.length === 1 ? '' : 's', citationSuffix: latestGain === 1 ? '' : 's' });
  } else if (visibleEvents.length > 0) {
    caption = t('noNewIncreases');
  } else if (watched > 0) {
    caption = t('watchingPapers', quantity(watched));
  } else if (state.ownScholarId) {
    caption = t('noPaperCoverage');
  } else {
    caption = t('startMonitoring');
  }

  if (partial > 0) {
    caption += t('partialProfiles', quantity(partial));
  }

  return caption;
}

function createEventDetails(event, isLatest, unread, group = null) {
  const id = group ? 'paper:' + group.key : event.id;
  const gain = group ? group.gain : event.delta;
  const updateIds = group ? group.events.map(update => update.id) : [event.id];
  const unreadCount = updateIds.filter(key => unread.has(key)).length;
  const makeBody = () => createEventBody(event, unreadCount, group, updateIds, id);
  const details = document.createElement('details');
  details.className = `activity-item${isLatest ? ' latest' : ''}`;

  details.setAttribute('data-id', id);
  details.classList.toggle('paper-group', Boolean(group));
  details.classList.toggle('unread', unreadCount > 0);
  details.open = openEvents.has(id);
  trackDisclosure(details, open => {
    if (open) {
      openEvents.add(id);
      if (details.childElementCount === 1) details.append(makeBody());
    } else openEvents.delete(id);
  });
  const itemSummary = document.createElement('summary');

  const eventTop = document.createElement('div');
  eventTop.className = 'event-top';

  const profileName = document.createElement('span');
  profileName.className = 'event-profile';
  const source = profilesById.get(event.profileId);
  if (source && profilesById.size > 1 && profileFilter.value === 'all') {
    profileName.append(profileAvatar(source));
  }
  const name = document.createElement('span');
  name.className = 'event-name';
  name.textContent = event.isOwn ? t('ownName', { name: event.profileName }) : event.profileName;
  profileName.append(name);

  const detected = document.createElement('time');
  detected.dateTime = event.detectedAt;
  detected.textContent = formatDate(event.detectedAt, true);
  if (group) detected.title = t('latestGainDate', { date: detected.textContent });

  const delta = document.createElement('strong');
  delta.className = 'event-delta';
  delta.textContent = formatDelta(gain);
  delta.setAttribute('aria-label', t('newCitations', quantity(gain)));

  eventTop.append(profileName, detected, delta);

  const title = document.createElement('span');
  title.className = 'event-title';
  title.textContent = event.title;

  const count = document.createElement('span');
  count.className = 'event-count';
  count.textContent = group ? t('updates', quantity(group.events.length)) : t('citationChange', {
    before: formatNumber(event.previousCitations), current: formatNumber(event.currentCitations),
    suffix: event.currentCitations === 1 ? '' : 's'
  });

  if (group) {
    if (unreadCount) count.append(' · ', t('unreadCount', quantity(unreadCount)));
    const bar = document.createElement('span');
    bar.className = 'group-gain-bar';
    bar.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('i');
    fill.style.width = (gain / paperGroups[0].gain * 100) + '%';
    bar.append(fill);
    count.append(bar);
  } else if (isLatest) {
    const latestLabel = document.createElement('span');
    latestLabel.className = 'latest-label';
    latestLabel.textContent = t('latestCheck');
    count.append(' ', latestLabel);
  }

  itemSummary.append(eventTop, title, count);
  details.append(itemSummary);
  if (details.open) details.append(makeBody());
  return details;
}

function createEventBody(event, unreadCount, group, updateIds, id) {
  const body = document.createElement('div');
  body.className = 'event-details';

  if (group) {
    const history = document.createElement('ol');
    history.className = 'group-history';
    group.events.forEach(update => {
      const row = document.createElement('li');
      const date = document.createElement('time');
      date.dateTime = update.detectedAt;
      date.textContent = formatDate(update.detectedAt, true);
      const change = document.createElement('span');
      change.textContent = formatNumber(update.previousCitations) + ' → ' + formatNumber(update.currentCitations);
      const increase = document.createElement('strong');
      increase.textContent = formatDelta(update.delta);
      row.append(date, change, increase);
      history.append(row);
    });
    body.append(history);
  } else {
    body.append(createEventMetrics(event));
  }
  if (event.authors) {
    const authors = document.createElement('p');
    authors.className = 'event-authors';
    authors.textContent = event.authors;
    body.append(authors);
  }

  if (event.publication) {
    const publication = document.createElement('p');
    publication.className = 'event-publication';
    publication.textContent = event.publication;
    body.append(publication);
  }

  const links = document.createElement('div');
  links.className = 'event-links';
  const paper = papersByKey.get(CitationPaperUtils.getPaperKey(event.profileId, event.articleId));
  if (paper) links.append(createStar(paper, { eventId: id }));
  const reference = paper || event;
  links.append(control('copy', 'icon-button event-copy', t('copyReferenceFor', { title: reference.title }),
    () => copyReference(reference)));
  if (event.articleUrl) links.append(createExternalLink(t('articleDetails'), event.articleUrl));
  if (event.citationsUrl) links.append(createExternalLink(t('citingWorks'), event.citationsUrl));
  if (unreadCount) {
    const label = group ? t('paperRead', quantity(unreadCount)) : t('markRead');
    const read = control(null, 'text-action event-read', label, () => markVisibleRead(updateIds, id));
    read.textContent = group ? t('markMatchingRead', quantity(unreadCount)) : label;
    links.append(read);
  }
  if (links.childElementCount) body.append(links);
  return body;
}

function createEventMetrics(event) {
  const metadata = document.createElement('dl');
  [
    [t('before'), formatNumber(event.previousCitations)],
    [t('current'), formatNumber(event.currentCitations)],
    [t('year'), event.year || t('notListed')]
  ].forEach(([label, value]) => {
    const group = document.createElement('div');
    const term = document.createElement('dt');
    const description = document.createElement('dd');
    term.textContent = label;
    description.textContent = value;
    group.append(term, description);
    metadata.append(group);
  });

  return metadata;
}

// A new library has no deltas yet. Give it a useful starting point drawn
// from its own snapshot, without labelling baseline citations as gains.
function renderTopPapers(list) {
  list.hidden = false;
  const heading = document.createElement('div');
  heading.className = 'section-heading';
  const title = document.createElement('h2');
  title.textContent = t('topPapers');
  const all = control(null, 'text-action', t('seeAllPapers'), () => openPapers());
  all.append(t('allActivity'), createIcon('right'));
  heading.append(title, all);
  list.append(heading);
  const ranked = CitationPaperUtils.filterAndSortPapers(paperRows, { sort: 'citations' });
  ranked.slice(0, 3).forEach((paper, index) => {
    const count = formatNumber(paper.citations);
    const label = t('topPaperLabel', { title: paper.title, name: paper.profileName, count });
    const row = control(null, 'recent-event top-paper', label, () => {
      openPapers();
      const item = papers.children[index];
      const target = item?.querySelector('a.paper-title, .favorite-button');
      target?.focus({ preventScroll: true });
      item?.scrollIntoView({ block: 'nearest' });
    });
    const text = document.createElement('span');
    text.className = 'recent-title';
    text.textContent = paper.title;
    const score = document.createElement('strong');
    score.textContent = count;
    row.append(createIcon('papers'), text, score, createIcon('right'));
    list.append(row);
  });
}

function renderRecent(state) {
  const list = get('recentActivity');
  const events = state.articleCitationEvents || [];
  const unread = events.filter(event => event.unread);
  const showUnread = unread.length > 0;
  const visible = showUnread ? unread : events;
  list.replaceChildren();
  list.hidden = !events.length;
  if (list.hidden) {
    if (paperRows.length && !state.lastUpdateError) renderTopPapers(list);
    return;
  }
  const heading = document.createElement('div');
  heading.className = 'section-heading';
  const title = document.createElement('h2');
  title.textContent = t(showUnread ? 'unread' : 'recentActivity');
  if (showUnread) {
    const count = document.createElement('span');
    count.className = 'heading-count';
    count.textContent = formatNumber(unread.length);
    title.append(' ', count);
  }
  const all = control(null, 'text-action', t(showUnread ? 'viewUnread' : 'allActivity'),
    () => openActivity('all', showUnread ? 'unread' : 'all'));
  all.append(t('allActivity'), createIcon('right'));
  heading.append(title, all);
  list.append(heading);
  visible.slice(0, 3).forEach(event => {
    const name = event.profileName || event.profileId;
    const date = formatDate(event.detectedAt);
    const label = t('recentLabel', {
      title: event.title, profile: name, date: formatDate(event.detectedAt, true), delta: formatDelta(event.delta)
    });
    const row = control(null, 'recent-event' + (showUnread ? ' unread' : ''), label, () => {
      groupByPaper = false;
      openEvents.add(event.id);
      openActivity('all', showUnread ? 'unread' : 'all');
      const detail = [...activity.children].find(item => item.getAttribute('data-id') === event.id);
      const target = detail?.firstElementChild;
      target?.focus();
      target?.scrollIntoView({ block: 'nearest' });
    });
    const text = document.createElement('span');
    text.className = 'recent-title';
    text.textContent = event.title;
    const meta = document.createElement('span');
    meta.className = 'recent-meta';
    const source = document.createElement('span');
    source.textContent = name;
    const time = document.createElement('time');
    time.dateTime = event.detectedAt;
    time.textContent = date;
    meta.append(source, time);
    const gain = document.createElement('strong');
    gain.textContent = formatDelta(event.delta);
    row.append(text, meta, gain, createIcon('right'));
    list.append(row);
  });
}

function unreadIds(state) {
  return new Set((state.articleCitationEvents || []).filter(event => event.unread).map(event => event.id));
}

async function setReadStatus(ids, unread) {
  const result = await sendMessage({ type: unread ? 'restoreActivityUnread' : 'markActivityRead', ids });
  if (!result?.ok) throw new Error('readFailed');
  const changed = new Set(result.changedIds || ids);
  currentState.articleCitationEvents = (currentState.articleCitationEvents || []).map(event =>
    changed.has(event.id) ? { ...event, unread } : event);
  renderActivity(currentState);
  renderRecent(currentState);
  return [...changed];
}

async function undoRead(ids) {
  try {
    const changed = await setReadStatus(ids, true);
    showFeedback(changed.length ? 'restoredUnread' : 'noLongerSaved', quantity(changed.length));
    if (activeView === 'activity') activityRange.focus({ preventScroll: true });
  } catch {
    setStatus('readFailed', true);
  }
}

async function markVisibleRead(onlyIds, rowId) {
  const unread = unreadIds(currentState);
  const selected = onlyIds && new Set(onlyIds);
  const ids = matchingEvents.map(event => event.id).filter(id => unread.has(id) && (!selected || selected.has(id)));
  if (!ids.length) return;
  const oldIndex = [...activity.children].findIndex(item => item.getAttribute('data-id') === rowId);
  get('markRead').disabled = true;
  try {
    const changed = await setReadStatus(ids, false);
    if (changed.length) showFeedback('markedRead', quantity(changed.length), () => undoRead(changed));
    const target = oldIndex < 0 || !matchingEvents.length ? null
      : activity.children[Math.min(oldIndex, activity.children.length - 1)]?.firstElementChild;
    (target || activityRange).focus({ preventScroll: true });
  } catch {
    setStatus('readFailed', true);
  } finally {
    get('markRead').disabled = false;
  }
}

function renderDailyActivity(results, range, now) {
  const panel = get('dailyActivity');
  const bars = get('dailyBars');
  const readout = get('dayReadout');
  const days = CitationPaperUtils.dailyActivity(results.events, range, now);
  bars.replaceChildren();
  panel.hidden = !days.length || !results.events.length;
  if (panel.hidden) {
    selectedDay = null;
    return results;
  }
  const selected = days.find(day => day.at === selectedDay);
  if (!selected) selectedDay = null;
  const dates = new Intl.DateTimeFormat(CitationI18n.getLocale(), { month: 'short', day: 'numeric' });
  const describe = day => t('dailySelection', { date: dates.format(day.at), gain: formatNumber(day.gain) });
  const resetLabel = () => { readout.textContent = selected ? describe(selected) : t('dailyHint'); };
  const maximum = Math.max(...days.map(day => day.gain));
  const enabled = days.filter(day => day.gain);
  get('allDays').hidden = !selected;
  bars.classList.toggle('month', days.length === 30);
  const focusDay = (index, scroll = true) => {
    const target = bars.children[index];
    if (!target) return;
    for (const button of bars.children) button.tabIndex = button === target ? 0 : -1;
    target.focus({ preventScroll: true });
    if (scroll) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  days.forEach((day, index) => {
    const label = describe(day);
    const button = control(null, 'daily-bar', label, () => {
      selectedDay = selected === day ? null : day.at;
      renderActivity(currentState);
      focusDay(index, false);
      if (selectedDay === null) readout.textContent = t('dailyHint');
    });
    button.disabled = !day.gain;
    button.tabIndex = day === (selected?.gain ? selected : enabled.at(-1)) ? 0 : -1;
    button.setAttribute('aria-pressed', String(day === selected));
    const bar = document.createElement('i');
    bar.style.height = (day.gain / maximum * 100) + '%';
    const date = new Date(day.at);
    const tick = document.createElement('span');
    tick.textContent = (date.getMonth() + 1) + '/' + date.getDate();
    button.append(bar, tick);
    // Rebuilding the bars can fire mouseenter beneath a stationary pointer
    // and overwrite the date just selected with the keyboard.
    button.addEventListener('pointermove', event => {
      if (event.pointerType !== 'touch' && readout.textContent !== label) readout.textContent = label;
    });
    button.addEventListener('mouseleave', resetLabel);
    button.addEventListener('focus', () => { readout.textContent = label; });
    button.addEventListener('blur', resetLabel);
    button.addEventListener('keydown', event => {
      const offset = enabled.indexOf(day);
      const next = { ArrowLeft: offset - 1, ArrowRight: offset + 1, Home: 0, End: enabled.length - 1 }[event.key];
      if (Number.isInteger(next)) {
        event.preventDefault();
        if (enabled[next]) focusDay(days.indexOf(enabled[next]));
      }
    });
    bars.append(button);
  });
  resetLabel();
  return selected ? CitationPaperUtils.summarizeActivity(selected.events) : results;
}

function renderActivity(state) {
  const unread = unreadIds(state);
  const badge = get('unreadCount');
  badge.hidden = !unread.size;
  badge.textContent = unread.size > 99 ? '99+' : formatNumber(unread.size);
  badge.title = t('unreadCount', { count: formatNumber(unread.size) });
  badge.setAttribute('aria-label', badge.title);
  const profileId = profileFilter.value || 'all';
  const selected = orderedProfiles.find(profile => profile.id === profileId);
  updatePortrait('activityPortrait', selected);
  const failed = selected?.error || state.lastUpdateError;
  const range = activityRange.value || 'all';
  if (historyPaper && historyPaper.profileId !== profileId) historyPaper = null;
  activityFavorites.hidden = Boolean(historyPaper);
  const starred = !historyPaper && activityFavorites.getAttribute('aria-pressed') === 'true';
  get('clearActivity').hidden = Boolean(historyPaper) || (!starred && profileId === 'all' && range === 'all');
  get('paperScope').hidden = !historyPaper;
  get('scopeTitle').textContent = historyPaper?.title || '';
  profileFilter.disabled = Boolean(historyPaper);
  const now = Date.now();
  const results = CitationPaperUtils.getActivity(state, {
    profileId, range, favoritesOnly: starred, articleId: historyPaper?.articleId, now
  });
  const { events, papers, gain } = renderDailyActivity(results, range, now);
  matchingEvents = events;
  const grouped = !historyPaper && groupByPaper;
  paperGroups = grouped ? CitationPaperUtils.groupActivityByPaper(events) : [];
  get('activitySummary').hidden = !events.length;
  get('activityGrouping').hidden = Boolean(historyPaper);
  get('byTime').setAttribute('aria-pressed', String(!grouped));
  get('byPaper').setAttribute('aria-pressed', String(grouped));
  get('exportActivity').title = t(grouped ? 'exportGroups' : 'exportActivity');
  const visibleUnread = events.filter(event => unread.has(event.id)).length;
  get('markRead').hidden = !visibleUnread;
  get('markRead').textContent = t('markMatchingRead', quantity(visibleUnread));
  get('exportActivity').disabled = !events.length;
  const totals = get('activityTotals');
  totals.replaceChildren();
  totals.hidden = !events.length;
  if (events.length) {
    const amount = document.createElement('strong');
    amount.textContent = t('gainSummary', quantity(gain));
    const counts = document.createElement('span');
    counts.textContent = t('eventSummary', {
      papers: formatNumber(papers), paperSuffix: papers === 1 ? '' : 's',
      events: formatNumber(events.length), eventSuffix: events.length === 1 ? '' : 's'
    });
    totals.append(amount, counts);
  }
  const latestIds = new Set((state.latestArticleChanges || []).map(event => event.id));
  activity.replaceChildren();
  activity.setAttribute('aria-busy', 'false');
  const limited = range !== 'latest' && (state.articleCitationEvents || []).length >= 200;
  if ((range === 'all' && !historyPaper && !starred) || failed) {
    activityCaption.textContent = getActivityCaption(state, events, profileId);
  } else {
    activityCaption.textContent = '';
  }
  if (limited) activityCaption.textContent += ' ' + t('historyLimit');
  activityCaption.hidden = !activityCaption.textContent;

  if (!events.length) {
    const monitor = state.articleMonitorSummary || {};
    const baseline = !monitor.baselineReady && monitor.trackedArticles > 0;
    let empty;
    if (failed && ScholarConfig.accessKind(failed)) {
      empty = createEmptyState(t('waitForSync'), t('activityEmpty'));
    } else if (failed) {
      empty = createEmptyState(t('scholarCheckFailed'), translateError(failed), true);
      const id = selected?.id || state.ownScholarId;
      if (id) {
        empty.append(createExternalLink(t('openProfile'), getScholarUrl(id), 'empty-action'));
      }
    } else if (starred) {
      const noStars = !state.favoritePaperKeys?.length;
      empty = createEmptyState(t(noStars ? 'noFavorites' : 'noFavoriteActivity'), t(noStars ? 'favoriteHint' : 'rangeEmptyHint'));
      empty.append(createEmptyButton(t('allPapersActivity'), () => {
        activityFavorites.setAttribute('aria-pressed', 'false');
        renderActivity(currentState);
        activityFavorites.focus();
      }));
    } else if (baseline) {
      empty = createEmptyState(t('baselineReady'), t('nextRefresh'));
    } else if (range !== 'all') {
      empty = createEmptyState(t(range === 'unread' ? 'noUnread' : 'rangeEmpty'), t('rangeEmptyHint'));
      empty.append(createEmptyButton(t('allHistory'), () => {
        activityRange.value = 'all';
        renderActivity(currentState);
        activityRange.focus();
      }));
    } else {
      empty = createEmptyState(t('noIncreases'), t(profileId === 'all' ? 'activityEmpty' : 'profileActivityEmpty'));
    }
    activity.append(empty);
    return;
  }

  if (grouped) {
    paperGroups.forEach(group => activity.append(createEventDetails(group.latest, false, unread, group)));
  } else {
    events.forEach(event => activity.append(createEventDetails(event, latestIds.has(event.id), unread)));
  }
}

async function saveFavorite(profileId, articleId, favorite) {
  const result = await sendMessage({ type: 'setPaperFavorite', profileId, articleId, favorite });
  if (!result?.ok || !Array.isArray(result.favoritePaperKeys)) {
    setStatus(result?.error === 'paperChanged' ? 'paperChanged' : 'favoriteFailed', true);
    return false;
  }
  updateFavorites(result.favoritePaperKeys);
  return true;
}

function focusEventStar(id) {
  if (activeView !== 'activity') return;
  const row = [...activity.children].find(item => item.getAttribute('data-id') === id);
  const target = row?.open ? row.querySelector('.event-star') : row?.firstElementChild;
  (target || activityFavorites).focus({ preventScroll: true });
}

async function restoreFavorite(profileId, articleId, eventId) {
  try {
    if (!await saveFavorite(profileId, articleId, true)) return;
    showFeedback('starredAgain');
    if (eventId) focusEventStar(eventId);
    else if (activeView === 'papers') {
      const index = matchingPapers.findIndex(row => row.id === articleId && row.profileId === profileId);
      (papers.children[index]?.querySelector?.('.favorite-button') || favoritesOnly).focus({ preventScroll: true });
    }
  } catch {
    setStatus('favoriteFailed', true);
  }
}

function updateStar(button, paper) {
  const label = t(paper.favorite ? 'favoriteRemove' : 'favoriteAdd', { title: paper.title });
  button.title = label;
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-pressed', String(paper.favorite));
}

function createStar(paper, location) {
  const className = location.eventId ? 'event-star' : 'favorite-button';
  const button = control('star', 'icon-button ' + className, '', () => toggleFavorite(paper, button, location));
  button.setAttribute('data-paper', CitationPaperUtils.getPaperKey(paper.profileId, paper.id));
  updateStar(button, paper);
  return button;
}

async function toggleFavorite(paper, button, { index, eventId }) {
  if (button.disabled) return;
  button.disabled = true;
  try {
    const { profileId, id } = paper;
    const favorite = button.getAttribute('aria-pressed') === 'true';
    if (!await saveFavorite(profileId, id, !favorite)) return;
    if (favorite) showFeedback('unstarred', {}, () => restoreFavorite(profileId, id, eventId));
    else if (feedbackState?.key === 'unstarred') dismissFeedback();
    if (eventId) {
      button.disabled = false;
      focusEventStar(eventId);
      return;
    }
    const stars = papers.querySelectorAll?.('.favorite-button');
    const next = stars?.[Math.min(index, stars.length - 1)] || favoritesOnly;
    next.focus({ preventScroll: true });
  } catch {
    setStatus('favoriteFailed', true);
  } finally {
    button.disabled = false;
  }
}

function indexPapers() {
  paperRows = CitationPaperUtils.buildPaperRows(currentState);
  papersByKey = new Map(paperRows.map(paper => [CitationPaperUtils.getPaperKey(paper.profileId, paper.id), paper]));
}

function updateFavorites(keys) {
  if (!currentState) return;
  if (JSON.stringify(currentState.favoritePaperKeys) === JSON.stringify(keys)) return;
  currentState.favoritePaperKeys = keys;
  indexPapers();
  renderPapers(currentState);
  if (!historyPaper && activityFavorites.getAttribute('aria-pressed') === 'true') {
    renderActivity(currentState);
  } else {
    // Keep expanded updates in place, including other checks of the same paper.
    for (const button of activity.querySelectorAll?.('.event-star') || []) {
      const paper = papersByKey.get(button.getAttribute('data-paper'));
      if (paper) updateStar(button, paper);
    }
  }
}

function highlightPaperField(node) {
  const text = node.textContent;
  const ranges = CitationPaperUtils.matchRanges(text, paperTerms);
  if (!ranges.length) return;
  node.replaceChildren();
  let offset = 0;
  for (const [start, end] of ranges) {
    const mark = document.createElement('mark');
    mark.textContent = text.slice(start, end);
    node.append(text.slice(offset, start), mark);
    offset = end;
  }
  node.append(text.slice(offset));
}

async function copyReference(paper) {
  const reference = CitationPaperUtils.formatReference(paper);
  try {
    await navigator.clipboard.writeText(reference);
    showFeedback('referenceCopied');
  } catch {
    // Clipboard access can be unavailable in an embedded or offline preview.
    const text = get('referenceText');
    text.value = reference;
    get('copyDialog').showModal();
    text.select();
  }
}

function createPaperItem(paper, index) {
  const item = document.createElement('article');
  item.className = 'paper-item';
  item.setAttribute('data-id', CitationPaperUtils.getPaperKey(paper.profileId, paper.id));

  const main = document.createElement('div');
  main.className = 'paper-main';

  const title = paper.articleUrl
    ? createExternalLink(paper.title, paper.articleUrl, 'paper-title')
    : document.createElement('span');

  if (!paper.articleUrl) {
    title.className = 'paper-title';
    title.textContent = paper.title;
  }

  const authors = document.createElement('p');
  authors.className = 'paper-authors';
  authors.textContent = paper.authors || t('noAuthors');

  const publication = document.createElement('p');
  publication.className = 'paper-publication';
  publication.textContent = paper.publication || t('noPublication');

  title.title = paper.title;
  authors.title = authors.textContent;
  publication.title = publication.textContent;
  if (paperTerms.length) [title, authors, publication].forEach(highlightPaperField);
  main.append(title, authors, publication);

  const citation = paper.citationsUrl
    ? createExternalLink('', paper.citationsUrl, 'paper-citations')
    : document.createElement('span');
  citation.className = 'paper-citations';
  citation.setAttribute('aria-label', t('citationsCount', quantity(paper.citations || 0)));

  const citationValue = document.createElement('strong');
  citationValue.textContent = formatNumber(paper.citations || 0);
  const citationLabel = document.createElement('span');
  citationLabel.textContent = t('citationUnit', quantity(paper.citations || 0));
  citation.append(citationValue, citationLabel);

  const footer = document.createElement('div');
  footer.className = 'paper-footer';

  const profileName = document.createElement('span');
  profileName.className = 'paper-profile';
  profileName.textContent = paper.isOwn
    ? t('ownName', { name: paper.profileName })
    : paper.profileName;
  if (paperTerms.length) highlightPaperField(profileName);
  const profile = profilesById.get(paper.profileId);
  if (profile && orderedProfiles.length > 1 && paperProfileFilter.value === 'all') {
    const byline = document.createElement('span');
    byline.className = 'paper-byline';
    byline.append(profileAvatar(profile), profileName);
    footer.append(byline);
  } else footer.append(profileName);

  if (paper.year && !paper.publication?.includes(String(paper.year))) {
    const year = document.createElement('span');
    year.textContent = paper.year;
    if (paperTerms.length) highlightPaperField(year);
    footer.append(year);
  }

  if (paper.hasHistory) {
    const history = control('activity', 'text-action paper-history', t('paperHistoryLabel', { title: paper.title }),
      () => showPaperHistory(paper));
    history.setAttribute('data-paper', CitationPaperUtils.getPaperKey(paper.profileId, paper.id));
    history.append(t('paperHistory'));
    footer.append(history);
  }
  const copy = control('copy', 'text-action copy-reference', t('copyReferenceFor', { title: paper.title }),
    () => copyReference(paper));
  const copyLabel = document.createElement('span');
  copyLabel.textContent = t('copyReference');
  copy.append(copyLabel);
  footer.append(copy);
  if (paper.latestDelta > 0) {
    const gain = document.createElement('strong');
    gain.className = 'paper-gain';
    gain.textContent = t('latestGain', { delta: formatDelta(paper.latestDelta) });
    footer.append(gain);
  }

  if (paper.lastSeenAt) {
    const cached = document.createElement('span');
    cached.textContent = t('cachedPaper', { date: formatDate(paper.lastSeenAt, true) });
    footer.append(cached);
  }
  item.append(createStar(paper, { index }), main, citation, footer);
  return item;
}

function filterPapers() {
  visiblePaperCount = PAPER_PAGE_SIZE;
  if (activeView === 'papers') viewScroller().scrollTop = 0;
  if (currentState) renderPapers(currentState);
}

function showPaperPage(state, from = 0) {
  const end = Math.min(visiblePaperCount, matchingPapers.length);
  for (let i = from; i < end; i++) papers.append(createPaperItem(matchingPapers[i], i));
  const remaining = matchingPapers.length - end;
  loadMorePapers.hidden = !remaining;
  loadMorePapers.textContent = t('showMore', { count: formatNumber(Math.min(PAPER_PAGE_SIZE, remaining)) });
  papersCaption.textContent = t('showingPapers', {
    visible: formatNumber(end), total: formatNumber(matchingPapers.length),
    suffix: matchingPapers.length === 1 ? '' : 's'
  });
  const profile = orderedProfiles.find(item => item.id === paperProfileFilter.value);
  if (state.lastUpdateError || profile?.error) papersCaption.textContent += t('showingSaved');
  else if (profile ? profile.articlesComplete === false : state.articleMonitorSummary?.partialProfiles) {
    papersCaption.textContent += t('somePartial');
  }
}

function renderPapers(state) {
  updatePortrait('paperPortrait', orderedProfiles.find(profile => profile.id === paperProfileFilter.value));
  const query = paperSearch.value.trim();
  paperTerms = CitationPaperUtils.searchTerms(query);
  const starred = favoritesOnly.getAttribute('aria-pressed') === 'true';
  const gained = gainedOnly.getAttribute('aria-pressed') === 'true';
  matchingPapers = CitationPaperUtils.filterAndSortPapers(paperRows, {
    profileId: paperProfileFilter.value,
    query,
    sort: paperSort.value,
    favoritesOnly: starred,
    gainedOnly: gained
  });
  const favoriteCount = paperRows.filter(paper => paper.favorite).length;
  get('favoriteCount').textContent = formatNumber(favoriteCount);
  get('exportPapers').disabled = !matchingPapers.length;
  get('clearPapers').hidden = !matchingPapers.length || !(query || starred || gained
    || paperProfileFilter.value !== 'all' || paperSort.value !== 'citations');
  scholarSearchLink.hidden = !query;
  scholarSearchLink.href = localizeScholarUrl(CitationPaperUtils.getScholarSearchUrl(query));
  scholarSearchLink.title = query ? t('searchQuery', { query }) : '';
  papers.replaceChildren();
  papers.setAttribute('aria-busy', 'false');
  loadMorePapers.hidden = true;

  if (!matchingPapers.length) {
    const hasPapers = paperRows.length > 0;
    const noFavorites = hasPapers && starred && !favoriteCount;
    const accessPending = !hasPapers && ScholarConfig.accessKind(state.lastUpdateError);
    const title = hasPapers ? t(noFavorites ? 'noFavorites' : 'noMatches')
      : t(accessPending ? 'waitForSync' : state.lastUpdateError ? 'syncFailed' : 'noPapers');
    const description = hasPapers ? t(noFavorites ? 'favoriteHint' : 'noMatchesHint')
      : state.lastUpdateError && !accessPending ? translateError(state.lastUpdateError) : t('syncHint');
    const empty = createEmptyState(title, description, Boolean(state.lastUpdateError && !hasPapers && !accessPending));
    if (hasPapers) {
      empty.append(createEmptyButton(t('resetFilters'), () => openPapers()));
    } else if (state.ownScholarId && !accessPending) {
      const actions = document.createElement('div');
      actions.className = 'empty-actions';
      actions.append(createEmptyButton(t(state.lastUpdateError ? 'retrySync' : 'syncPapers'), refreshCitations));
      if (state.lastUpdateError) {
        actions.append(createExternalLink(t('openProfile'), getScholarUrl(state.ownScholarId), 'empty-action'));
      }
      empty.append(actions);
    }
    papers.append(empty);
    papersCaption.textContent = hasPapers && query ? t('noQueryMatches', { query }) : '';
    return;
  }

  showPaperPage(state);
}

function getExportData(type) {
  const isPaper = type === 'papers';
  const grouped = !isPaper && paperGroups.length > 0;
  const columns = [
    ['profile', 'profileName'], ['csvProfileId', 'profileId'], ['csvTitle', 'title'],
    ['csvAuthors', 'authors'], ['csvPublication', 'publication'], ['year', 'year'],
    ...(isPaper ? [
      ['citations', 'citations'], ['csvChange', 'latestDelta'], ['csvFavorite', 'favorite'], ['csvCaptured', 'capturedAt']
    ] : grouped ? [
      ['csvUpdates', 'updates'], ['csvChange', 'gain'], ['csvAtLastGain', 'currentCitations'], ['csvLatestGain', 'detectedAt']
    ] : [
      ['before', 'previousCitations'], ['current', 'currentCitations'], ['csvChange', 'delta'], ['csvDetected', 'detectedAt']
    ]),
    ['csvArticle', 'articleUrl'], ['csvCiting', 'citationsUrl']
  ].map(([key, field]) => [t(key), field]);
  const rows = grouped ? paperGroups.map(({ latest, events, gain }) => ({ ...latest, gain, updates: events.length }))
    : isPaper ? matchingPapers : matchingEvents;
  return CitationPaperUtils.toCsv(rows, columns);
}

function exportCsv(type) {
  try {
    const link = document.createElement('a');
    const file = new Blob([getExportData(type)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(file);
    link.href = url;
    const name = type === 'activity' && paperGroups.length ? 'activity-by-paper' : type;
    link.download = 'citation-tracker-' + name + '-' + new Date().toISOString().slice(0, 10) + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    showFeedback('exportStarted');
  } catch {
    setStatus('exportFailed', true);
  }
}

function avatarChoice(id) {
  return currentState?.avatarOverrides?.[id] ?? null;
}

function profileAvatar(item, choice = avatarChoice(item.id), preview = false) {
  const avatar = document.createElement('span');
  avatar.setAttribute('aria-hidden', 'true');
  avatar.className = 'avatar';
  if (!preview) avatar.setAttribute('data-avatar-id', item.id);
  paintAvatar(avatar, item, choice);
  return avatar;
}

function paintAvatar(avatar, item, choice) {
  const monogram = ScholarConfig.parseMonogram(choice);
  const initials = monogram?.text || CitationPortrait.initials(item.name || item.id);
  const autoTone = item.id === currentState?.ownScholarId ? 'own' : CitationPortrait.tone(item.id);
  avatar.textContent = initials;
  avatar.setAttribute('data-tone', monogram && monogram.color !== 'auto' ? monogram.color : autoTone);
  avatar.setAttribute('data-single', String([...initials].length === 1));
  avatar.setAttribute('data-wide', String([...initials].length > 1 && /[^\u0000-\u02ff]/u.test(initials)));
  const photo = monogram ? null : choice || item.photo?.data;
  if (ScholarConfig.isAvatarImage(photo)) {
    const image = document.createElement('img');
    image.alt = '';
    image.draggable = false;
    image.addEventListener('error', () => image.remove(), { once: true });
    image.src = photo;
    avatar.append(image);
  }
}

function avatarButton(profile) {
  const button = control(null, 'avatar-button', t('editAvatar', { name: profile.name || profile.id }),
    () => portraitEditor.open(profilesById.get(profile.id)));
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-controls', 'avatarDialog');
  portraitEditor.bind(button, () => profilesById.get(profile.id));
  button.append(profileAvatar(profile), createIcon('camera'));
  return button;
}

// Refresh only the affected portraits. Paper filters, open rows and the
// profile editor's unsaved inputs and focus stay intact across windows.
function showAvatarChoices(next = {}) {
  if (!currentState) return;
  const previous = currentState.avatarOverrides || {};
  currentState.avatarOverrides = next;
  for (const avatar of document.querySelectorAll('[data-avatar-id]')) {
    const id = avatar.getAttribute('data-avatar-id');
    const profile = profilesById.get(id);
    if (profile && previous[id] !== next[id]) paintAvatar(avatar, profile, next[id]);
  }
}

function updatePortrait(id, item) {
  const holder = get(id);
  if (holder.profile === item) return;
  holder.profile = item;
  if (item) holder.replaceChildren(profileAvatar(item));
  else holder.replaceChildren();
}

function renderProfiles(items) {
  profiles.replaceChildren();
  const issue = get('syncIssue');
  const problem = currentState.lastUpdateError;
  issue.hidden = !problem || Boolean(ScholarConfig.accessKind(problem));
  issue.replaceChildren();
  if (!issue.hidden) {
    const description = document.createElement('p');
    description.textContent = translateError(problem);
    issue.append(description);
    if (currentState.ownScholarId) {
      issue.append(createExternalLink(t('openProfile'), getScholarUrl(currentState.ownScholarId)));
    }
  }
  get('profileCount').textContent = formatNumber(items.length);
  if (!items.length) {
    profiles.append(createEmptyState(t('noProfiles'), t('addProfileHint')));
    return;
  }

  items.forEach(item => {
    const name = item.name || item.id;
    const card = document.createElement('article');
    card.className = 'profile-card' + (item.isOwn ? ' own-card' : '');
    const stats = document.createElement('div');
    stats.className = 'profile-stats';
    stats.id = 'profileStats-' + item.id;
    const count = formatStoredMetric(item.citations);
    const label = t('profileDetails', { name, count });
    const toggle = control(null, 'profile-top', label, () => {
      stats.hidden = !stats.hidden;
      profileDetails.set(item.id, !stats.hidden);
      toggle.setAttribute('aria-expanded', String(!stats.hidden));
      if (!stats.hidden) card.scrollIntoView?.({ block: 'nearest' });
    });
    stats.hidden = !(profileDetails.get(item.id) ?? (wide || items.length === 1));
    toggle.setAttribute('aria-controls', stats.id);
    toggle.setAttribute('aria-expanded', String(!stats.hidden));
    const displayName = document.createElement('span');
    displayName.className = 'profile-label';
    displayName.textContent = name;
    toggle.append(displayName);
    if (item.isOwn) {
      const badge = document.createElement('span');
      badge.className = 'own-badge';
      badge.textContent = t('you');
      toggle.append(badge);
    }
    const total = document.createElement('strong');
    total.className = 'profile-total';
    total.textContent = count;
    toggle.append(total);
    const hasGain = !problem && !item.error && item.changedArticles > 0;
    const tools = document.createElement('div');
    tools.className = 'profile-tools';
    if (hasGain) {
      const delta = formatDelta(item.articleCitationGain);
      const description = t('profileGains', { count: formatNumber(item.changedArticles), delta });
      const gain = document.createElement('span');
      gain.className = 'profile-gain';
      gain.textContent = delta;
      toggle.title = label + ' · ' + description;
      toggle.setAttribute('aria-label', toggle.title);
      toggle.append(gain);
    }
    toggle.append(createIcon('right'));
    const indices = document.createElement('div');
    indices.className = 'profile-indices';
    for (const [key, value] of [['hIndex', item.hIndex], ['i10Index', item.i10Index]]) {
      const metric = document.createElement('span');
      const number = document.createElement('strong');
      number.textContent = formatStoredMetric(value);
      metric.append(t(key) + ' ', number);
      indices.append(metric);
    }
    const identity = createExternalLink(t('scholarPage'), item.url || getScholarUrl(item.id), 'profile-name text-action');
    identity.title = name + ' (' + item.id + ')';
    if (identity.href) {
      identity.append(createIcon('out'));
      indices.append(identity);
    }
    const watched = item.trackedArticles ?? item.articleCount ?? 0;
    const browse = control('papers', 'text-action', t('showProfilePapers', { name }), () => openPapers(item.id));
    browse.append(t('profilePapers', quantity(watched)));
    const scope = t(item.articlesComplete ? 'fullProfile' : watched ? 'partialCoverage' : 'noPaperCoverage');
    browse.title += ' · ' + scope;
    const trends = control('insights', 'text-action', t('seeInsights', { name }), () => openInsights(item.id));
    trends.append(t('insights'));
    const latest = control('activity', 'text-action', t('showProfileActivity', { name }), () => openActivity(item.id));
    latest.append(t('activity'));
    tools.append(browse, trends, latest);
    stats.append(indices, tools);
    const row = document.createElement('div');
    row.className = 'profile-heading';
    row.append(avatarButton(item), toggle);
    card.append(row, stats);
    if (item.articlesComplete === false && !item.error && !item.articleFetchError) {
      const partial = document.createElement('p');
      partial.className = 'profile-error';
      partial.textContent = scope;
      card.append(partial);
    }
    const detail = item.error || item.articleFetchError;
    if (detail && detail !== problem && !ScholarConfig.accessKind(detail)) {
      const error = document.createElement('p');
      error.className = 'profile-error';
      error.textContent = translateError(item.error || item.articleFetchError);
      if (item.error && item.lastSyncedAt) {
        error.append(' ' + t('cachedPaper', { date: formatDate(item.lastSyncedAt, true) }));
      }
      error.append(' ', createExternalLink(t('openProfile'), getScholarUrl(item.id)));
      card.append(error);
    }
    profiles.append(card);
  });
}

function getAnnualCitationData(profile, state, currentYear = new Date().getFullYear()) {
  const syncedAt = [profile.citationHistoryUpdatedAt, state.lastUpdated]
    .find(value => value && Number.isFinite(new Date(value).getTime())) || null;
  // A year captured before it ended remains partial, even when viewing an old cache later.
  const incompleteFromYear = Math.min(currentYear, syncedAt ? new Date(syncedAt).getFullYear() : currentYear);
  const rows = new Map();
  (Array.isArray(profile.citationHistory) ? profile.citationHistory : []).forEach(item => {
    if (Number.isInteger(item.year) && item.year > 0 && item.year <= currentYear
      && Number.isFinite(item.citations) && item.citations >= 0) {
      rows.set(item.year, { year: item.year, citations: item.citations });
    }
  });
  const history = [...rows.values()].sort((a, b) => a.year - b.year);
  const completeHistory = history.filter(item => item.year < incompleteFromYear);
  const latest = completeHistory.at(-1);
  const previous = latest && completeHistory.find(item => item.year === latest.year - 1);
  const comparison = previous && previous.citations > 0 ? {
    year: latest.year,
    previousYear: previous.year,
    citations: latest.citations,
    previousCitations: previous.citations,
    change: Math.round((latest.citations - previous.citations) / previous.citations * 100)
  } : null;
  return { history, comparison, syncedAt, incompleteFromYear, currentYear };
}

function getRadarSignals(profile, state, annual) {
  const articles = (state.articleSnapshots || {})[profile.id]?.articles || [];
  const total = articles.length;
  const cited = articles.filter(article => article.citations > 0).length;
  const comparison = annual.comparison;
  return {
    reach: total ? cited / total * 100 : null,
    reachDescription: total
      ? t('paperReachHint', { total: formatNumber(total), cited: formatNumber(cited) })
      : t('paperReachUnavailable'),
    momentum: comparison ? Math.min(100, comparison.citations / comparison.previousCitations * 65) : null,
    momentumDescription: comparison
      ? t('momentumHint', { year: comparison.year, previousYear: comparison.previousYear })
      : t('momentumUnavailable')
  };
}

function createImpactRadar(profile, signals) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 280 207');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', t('radarLabel', { name: profile.name || profile.id }));
  const center = { x: 140, y: 112 };
  const radius = 76;
  const metrics = [
    [t('citations'), Math.min(100, Math.log10((profile.citationsNumber || 0) + 1) / 6 * 100)],
    [t('hIndex'), Math.min(100, (parseMetricNumber(profile.hIndex) || 0) / 100 * 100)],
    [t('i10Index'), Math.min(100, (parseMetricNumber(profile.i10Index) || 0) / 150 * 100)],
    [t('paperReach'), signals.reach, signals.reachDescription],
    [t('momentum'), signals.momentum, signals.momentumDescription]
  ];
  const point = (index, value = 100) => {
    const angle = -Math.PI / 2 + index * Math.PI * 2 / metrics.length;
    const scale = value / 100;
    return `${center.x + Math.cos(angle) * radius * scale},${center.y + Math.sin(angle) * radius * scale}`;
  };

  [1, .66, .33].forEach(scale => {
    const grid = document.createElementNS(svg.namespaceURI, 'polygon');
    grid.setAttribute('points', metrics.map((_, index) => point(index, scale * 100)).join(' '));
    grid.setAttribute('class', 'radar-grid');
    svg.append(grid);
  });
  metrics.forEach((metric, index) => {
    const axis = document.createElementNS(svg.namespaceURI, 'line');
    const [x, y] = point(index).split(',');
    axis.setAttribute('x1', center.x); axis.setAttribute('y1', center.y);
    axis.setAttribute('x2', x); axis.setAttribute('y2', y); axis.setAttribute('class', 'radar-axis');
    const label = document.createElementNS(svg.namespaceURI, 'text');
    const [labelX, labelY] = point(index, 122).split(',');
    label.setAttribute('x', labelX); label.setAttribute('y', labelY);
    label.setAttribute('class', 'radar-label'); label.textContent = metric[0];
    if (metric[2]) {
      const description = document.createElementNS(svg.namespaceURI, 'title');
      description.textContent = metric[2];
      label.append(description);
    }
    if (metric[1] === null) label.setAttribute('class', 'radar-label unavailable');
    svg.append(axis, label);
  });
  const shape = document.createElementNS(svg.namespaceURI, 'polygon');
  shape.setAttribute('points', metrics.map((metric, index) => point(index, metric[1] ?? 0)).join(' '));
  shape.setAttribute('class', 'radar-shape');
  svg.append(shape);
  return svg;
}

function createRadarHelp(signals) {
  const details = document.createElement('details'); details.className = 'radar-help';
  details.open = radarHelpOpen;
  trackDisclosure(details, open => { radarHelpOpen = open; });
  const heading = document.createElement('summary'); heading.textContent = t('radarHelp');
  const descriptions = document.createElement('dl');
  [[t('paperReach'), signals.reachDescription], [t('momentum'), signals.momentumDescription]].forEach(([label, description]) => {
    const term = document.createElement('dt'); term.textContent = label;
    const body = document.createElement('dd'); body.textContent = description;
    descriptions.append(term, body);
  });
  details.append(heading, descriptions);
  return details;
}

function createInsightHeading(title, description) {
  const group = document.createElement('div');
  const heading = document.createElement('h3'); heading.textContent = title;
  const caption = document.createElement('p'); caption.textContent = description;
  group.append(heading, caption);
  return group;
}

function annualValue(row, annual) {
  const partial = row.year >= annual.incompleteFromYear;
  const key = partial ? (row.year === annual.currentYear ? 'annualCurrentValue' : 'annualCachedValue') : 'annualValue';
  return t(key, { year: row.year, ...quantity(row.citations) });
}

function createAnnualChart(profile, annual) {
  const container = document.createElement('div');
  const chart = document.createElement('div');
  chart.className = 'annual-chart';
  chart.setAttribute('role', 'group');
  chart.setAttribute('aria-label', t('chartHelp'));
  const readout = document.createElement('p');
  readout.className = 'annual-readout';
  const rows = annual.history.slice(-12);
  const max = Math.max(...rows.map(row => row.citations), 1);
  const compact = new Intl.NumberFormat(CitationI18n.getLocale(), { notation: 'compact', maximumSignificantDigits: 3 });
  const columns = [];
  const selected = rows.findIndex(row => row.year === selectedYears.get(profile.id));
  let current = selected === -1 ? rows.length - 1 : selected;

  function highlight(index) {
    readout.textContent = annualValue(rows[index], annual);
    columns.forEach((column, i) => column.classList.toggle('highlight', i === index));
  }
  function choose(index) {
    current = index;
    selectedYears.set(profile.id, rows[index].year);
    columns.forEach((column, i) => {
      column.tabIndex = i === index ? 0 : -1;
      column.setAttribute('aria-pressed', String(i === index));
    });
    highlight(index);
  }

  rows.forEach((row, index) => {
    const partial = row.year >= annual.incompleteFromYear;
    const description = annualValue(row, annual);
    const column = control(null, 'annual-column' + (partial ? ' partial-year' : ''), description, () => choose(index));
    const track = document.createElement('span');
    track.className = 'annual-bar-track';
    const bar = document.createElement('i');
    bar.style.height = (row.citations ? Math.max(1.5, row.citations / max * 100) : 0) + '%';
    bar.title = annual.syncedAt ? t('annualAsOfDate', { value: description, date: formatDate(annual.syncedAt, true) }) : description;
    bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', bar.title);
    const value = document.createElement('span');
    value.className = 'annual-value';
    value.textContent = row.citations < 10000 ? formatNumber(row.citations) : compact.format(row.citations);
    const year = document.createElement('small');
    year.textContent = row.year + (partial ? '*' : '');
    if (partial) year.setAttribute('aria-label', t(row.year === annual.currentYear ? 'annualCurrentLabel' : 'annualCachedLabel', { year: row.year }));
    bar.append(value);
    track.append(bar);
    column.append(track, year);
    column.addEventListener('pointerenter', () => highlight(index));
    column.addEventListener('focus', () => choose(index));
    column.addEventListener('keydown', event => {
      const target = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: rows.length - 1 }[event.key];
      if (!Number.isInteger(target)) return;
      event.preventDefault();
      columns[Math.max(0, Math.min(target, rows.length - 1))].focus();
    });
    columns.push(column);
    chart.append(column);
  });
  chart.addEventListener('pointerleave', () => highlight(current));
  choose(current);
  container.append(readout, chart);
  if (annual.history.length > rows.length) {
    const full = document.createElement('details');
    full.className = 'year-list';
    full.open = expandedHistories.has(profile.id);
    trackDisclosure(full, open => {
      if (open) expandedHistories.add(profile.id);
      else expandedHistories.delete(profile.id);
    });
    const summary = document.createElement('summary');
    summary.textContent = t('fullHistory') + ' (' + annual.history.length + ')';
    full.append(summary);
    [...annual.history].reverse().forEach(row => {
      const line = document.createElement('p');
      line.textContent = annualValue(row, annual);
      full.append(line);
    });
    container.append(full);
  }
  return container;
}

function createRadarValues(profile, signals, annual) {
  const list = document.createElement('dl');
  list.className = 'radar-values';
  const growth = annual.comparison?.change;
  const values = [
    ['citations', formatStoredMetric(profile.citations)],
    ['hIndex', formatStoredMetric(profile.hIndex)],
    ['i10Index', formatStoredMetric(profile.i10Index)],
    ['paperReach', signals.reach === null ? '—' : formatNumber(Math.round(signals.reach * 10) / 10) + '%'],
    ['yearChange', growth === undefined ? '—' : formatDelta(growth) + '%']
  ];
  for (const [key, value] of values) {
    const term = document.createElement('dt');
    term.textContent = t(key);
    const number = document.createElement('dd');
    number.textContent = value;
    list.append(term, number);
  }
  return list;
}

function renderComparisonMetrics(pair) {
  const table = document.createElement('table');
  table.setAttribute('aria-label', t('compareSnapshot'));
  const titles = document.createElement('tr');
  const head = document.createElement('thead');
  const body = document.createElement('tbody');
  const label = document.createElement('th');
  label.textContent = t('compareSnapshot');
  label.scope = 'col';
  titles.append(label);
  for (const [i, profile] of pair.entries()) {
    const scholar = document.createElement('th');
    scholar.scope = 'col';
    scholar.className = 'series-' + i;
    scholar.textContent = profile.name || profile.id;
    scholar.title = scholar.textContent;
    titles.append(scholar);
  }
  head.append(titles);
  table.append(head, body);
  for (const [key, field] of [['citations', 'citations'], ['hIndex', 'hIndex'], ['i10Index', 'i10Index'], ['watchedLabel', 'trackedArticles']]) {
    const row = document.createElement('tr');
    const heading = document.createElement('th');
    heading.textContent = t(key);
    heading.scope = 'row';
    row.append(heading);
    for (const item of pair) {
      const cell = document.createElement('td');
      if (field === 'trackedArticles') {
        const held = item.trackedArticles ?? currentState.articleSnapshots?.[item.id]?.articles?.length;
        if (Number.isFinite(held)) {
          const button = control(null, 'text-action', t('showProfilePapers', { name: item.name || item.id }),
            () => openPapers(item.id));
          button.append(formatNumber(held), createIcon('right'));
          cell.append(button);
        } else cell.textContent = '—';
      } else cell.textContent = formatStoredMetric(item[field]);
      row.append(cell);
    }
    body.append(row);
  }
  const metrics = get('comparisonMetrics');
  metrics.replaceChildren(table);
  if (currentState.lastUpdateError || pair.some(item => item.error)) {
    const note = document.createElement('p');
    note.className = 'comparison-note';
    note.textContent = t('compareCached');
    metrics.append(note);
  }
}

function renderComparison(primary) {
  const button = get('compareButton');
  const comparison = get('comparisonView');
  const selector = get('compareProfileFilter');
  const candidates = orderedProfiles.filter(item => item.id !== primary?.id);
  button.hidden = !primary || !candidates.length;
  if (button.hidden) comparisonState.active = false;
  const { active, relative } = comparisonState;
  get('insightsView').classList.toggle('comparing', active);
  button.setAttribute('aria-pressed', String(active));
  button.title = t(active ? 'stopComparing' : 'compareProfiles');
  button.setAttribute('aria-label', button.title);
  button.replaceChildren(createIcon(active ? 'close' : 'compare'));
  if (!active) {
    const label = document.createElement('span');
    label.textContent = t('compare');
    button.append(label);
  }
  get('compareSelector').hidden = comparison.hidden = !active;
  insights.hidden = active;
  if (!active) {
    get('comparisonMetrics').replaceChildren();
    get('comparisonPlot').replaceChildren();
    get('comparePortrait').replaceChildren();
    get('comparePortrait').profile = null;
    selector.replaceChildren();
    if (button.hidden) {
      comparisonState.primary = comparisonState.secondary = '';
      comparisonState.year = null;
    }
    return;
  }
  const preferred = primary.id === comparisonState.secondary ? comparisonState.primary : comparisonState.secondary;
  const peer = candidates.find(candidate => candidate.id === preferred) || candidates[0];
  if (![comparisonState.primary, comparisonState.secondary].includes(primary.id)
    || ![comparisonState.primary, comparisonState.secondary].includes(peer.id)) comparisonState.year = null;
  comparisonState.primary = primary.id;
  comparisonState.secondary = peer.id;
  populateProfiles(selector, candidates, false);
  selector.value = peer.id;
  updatePortrait('comparePortrait', peer);
  const pair = [primary, peer];
  get('compareCounts').setAttribute('aria-pressed', String(!relative));
  get('compareRelative').setAttribute('aria-pressed', String(relative));
  get('compareRelative').title = t('compareRelativeHint');
  get('compareRelative').setAttribute('aria-description', t('compareRelativeHint'));
  const hasHistory = CitationComparison.renderPlot({
    target: get('comparisonPlot'), pair, relative, year: comparisonState.year, t, describe: annualValue,
    select: year => { comparisonState.year = year; }, locale: CitationI18n.getLocale(),
    annual: pair.map(profile => getAnnualCitationData(profile, currentState))
  });
  get('compareScale').hidden = !hasHistory;
  renderComparisonMetrics(pair);
}

function renderInsights(state, orderedProfiles) {
  populateProfiles(insightsProfileFilter, orderedProfiles, false);
  const profile = orderedProfiles.find(item => item.id === insightsProfileFilter.value) || orderedProfiles[0];
  updatePortrait('insightsPortrait', profile);
  renderComparison(profile);
  insights.replaceChildren();
  if (!profile) {
    insights.append(createEmptyState(t('noInsights'), t('insightsHint')));
    return;
  }
  const annual = getAnnualCitationData(profile, state);
  const { history, comparison } = annual;
  const chartCard = document.createElement('article'); chartCard.className = 'insight-card annual-card';
  const header = document.createElement('div'); header.className = 'insight-card-header';
  header.append(createInsightHeading(t('annualCitations'), t('publicHistory')));
  let comparisonText;
  if (comparison) {
    const delta = document.createElement('strong'); delta.className = 'insight-delta';
    delta.textContent = t('yearOverYear', { year: comparison.year, change: `${comparison.change >= 0 ? '+' : ''}${comparison.change}` });
    comparisonText = t('yearOverYearHint', {
      year: comparison.year, previousYear: comparison.previousYear,
      before: formatNumber(comparison.previousCitations), current: formatNumber(comparison.citations)
    });
    delta.title = comparisonText;
    delta.classList.toggle('loss', comparison.change < 0);
    header.append(delta);
  }
  chartCard.append(header);
  if (history.length) {
    chartCard.append(createAnnualChart(profile, annual));
    if (comparison) {
      const compare = document.createElement('p');
      compare.className = 'year-comparison';
      compare.textContent = comparisonText;
      chartCard.append(compare);
    }
    history.filter(item => item.year >= annual.incompleteFromYear).forEach(item => {
      const note = document.createElement('p'); note.className = 'annual-note';
      note.textContent = t(item.year === annual.currentYear ? 'annualPartialNote' : 'annualCachedNote', { year: item.year });
      chartCard.append(note);
    });
  } else {
    const empty = document.createElement('p'); empty.className = 'insight-empty'; empty.textContent = t('annualEmpty'); chartCard.append(empty);
  }
  const radarCard = document.createElement('article'); radarCard.className = 'insight-card radar-card';
  const radarHeader = document.createElement('div'); radarHeader.className = 'insight-card-header';
  radarHeader.append(createInsightHeading(t('impactRadar'), t('profileSnapshot')));
  radarCard.append(radarHeader);
  const signals = getRadarSignals(profile, state, annual);
  const radarBody = document.createElement('div');
  radarBody.className = 'radar-body';
  radarBody.append(createImpactRadar(profile, signals), createRadarValues(profile, signals, annual));
  radarCard.append(radarBody);
  const note = document.createElement('p'); note.className = 'radar-note'; note.textContent = t('radarNote'); radarCard.append(note);
  radarCard.append(createRadarHelp(signals));
  insights.append(chartCard, radarCard);
}

function renderState(state, { syncInputs = settings.hidden || !currentState } = {}) {
  const initial = !currentState;
  const config = ScholarConfig.fromStorage(state);
  currentState = { ...state, ...config };
  // Interrupted writes in old installations can leave the last good deltas
  // alongside a failed attempt. Keep the totals and history, suppress stale gains.
  if (state.lastUpdateError) {
    currentState.ownCitationDelta = null;
    currentState.citationDelta = null;
    currentState.latestArticleChanges = [];
  }
  stateLoadError = null;
  get('loadIssue').hidden = true;
  dashboard.inert = false;
  orderedProfiles = (state.citationProfiles || []).map(profile => ({
    ...profile, isOwn: profile.id === config.ownScholarId
  })).sort((a, b) => Number(b.isOwn) - Number(a.isOwn));
  profilesById = new Map(orderedProfiles.map(profile => [profile.id, profile]));
  portraitEditor.refresh(profilesById);
  if (syncInputs || (!draftChanged() && draftIds.join('|') !== config.scholarIds.join('|'))) syncEditor();
  renderSettings();
  if (initial && !inputPanel.hidden) ownIdInput.focus({ preventScroll: true });
  summary.textContent = state.lastUpdated ? t('updated', { date: formatDate(state.lastUpdated) }) : t('notUpdated');
  const updated = new Date(state.lastUpdated);
  const today = new Date();
  const stamp = state.lastUpdated && Number.isFinite(+updated)
    ? updated.toDateString() === today.toDateString()
      ? updated.toTimeString().slice(0, 5)
      : (updated.getMonth() + 1) + '/' + updated.getDate()
    : '';
  get('syncTime').textContent = stamp;
  refreshButton.title = t('refresh') + (stamp ? ' · ' + summary.textContent : '');
  refreshButton.setAttribute('aria-description', summary.textContent);
  summary.classList.toggle('failed', Boolean(state.lastUpdateError && !state.lastUpdated));
  summary.classList.toggle('synced', Boolean(state.lastUpdated && !state.lastUpdateError));
  renderMetrics(currentState);
  drawSummaryChart(currentState);
  renderMonitorSummary(currentState);
  populateProfiles(profileFilter, orderedProfiles);
  populateProfiles(paperProfileFilter, orderedProfiles);
  indexPapers();
  renderActivity(currentState);
  renderPapers(currentState);
  renderProfiles(orderedProfiles);
  renderRecent(currentState);
  renderInsights(currentState, orderedProfiles);
  if (!busy) showSyncStatus();
}

function renderLoadError(error) {
  // A storage read error is different from a failed network check. Keep any
  // draft and filters in place, but do not let an empty editor overwrite data.
  const issue = get('loadIssue');
  if (issue.hidden) {
    const field = document.activeElement;
    retryFocus = [ownIdInput, idsInput, paperSearch].includes(field)
      ? { field, start: field.selectionStart, end: field.selectionEnd } : null;
  }
  issue.hidden = false;
  get('loadIssue').title = translateError(error.message);
  get('accessNotice').hidden = true;
  get('accountsTab').disabled = true;
  dashboard.inert = true;
  dismissFeedback();
  if (!currentState) summary.textContent = '';
  setStatus('');
}

async function loadState() {
  const request = ++stateRequest;
  try {
    const state = await sendMessage({ type: 'getState', ensureSchedule: !currentState });
    if (location.protocol === 'chrome-extension:' && state && state.ok !== false && !state.avatarOverrides) {
      const { avatarOverrides } = await chrome.storage.local.get('avatarOverrides');
      state.avatarOverrides = avatarOverrides || {};
    }
    if (request !== stateRequest) return false;
    if (!state || state.ok === false) throw new Error(state?.error || t('loadDataFailed'));
    renderState(state);
    return true;
  } catch (error) {
    if (request !== stateRequest) return false;
    stateLoadError = error;
    renderLoadError(error);
    return false;
  }
}

function askToRemove(ids, action) {
  get('confirmTitle').textContent = t('confirmTitle');
  get('confirmRemove').textContent = t('confirmRemove');
  const names = ids.map(id => orderedProfiles.find(profile => profile.id === id)?.name || id);
  get('confirmDescription').textContent = t('confirmDescription', {
    names: names.join(CitationI18n.getLanguage() === 'en' ? ', ' : '、')
  });
  confirmAction = action;
  confirmDialog.showModal();
}

async function performAction(message, pending, done, failed) {
  if (busy) return;
  setBusy(true);
  setStatus(pending);
  try {
    const response = await sendMessage(message);
    const edit = message.type !== 'refreshCitations';
    if (edit && !response?.ok && !response?.saved) {
      const key = response?.error === 'profileChanged' ? 'profileChanged' : 'saveFailed';
      if (!inputPanel.hidden) showFormError(key);
      setStatus(key, true);
      return;
    }
    if (!await loadState()) return;
    if (message.type === 'saveScholarConfig') closeSettings({ discard: true });
    if (ScholarConfig.accessIssue(currentState) || currentState.syncNotBefore > Date.now()) showSyncStatus();
    else if (!response?.ok) setStatus(failed, true);
    else if (currentState.articleMonitorSummary?.partialProfiles) showSyncStatus();
    else {
      setStatus('');
      if (!feedbackState?.undo) showFeedback(done);
    }
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    setBusy(false);
  }
}

function saveIds() {
  if (busy) return;
  const config = ScholarConfig.parseConfig(ownIdInput.value, [...keptIds, idsInput.value]);
  if (config.error) {
    showFormError(config.error, config.field === 'own' ? ownIdInput : idsInput);
    return;
  }
  showFormError();
  const removed = draftIds.filter(id => !config.scholarIds.includes(id));
  const save = () => performAction({
    type: 'saveScholarConfig', ownScholarId: config.ownScholarId,
    trackedScholarIds: config.trackedScholarIds, previousIds: draftIds
  }, 'saving', 'saved', 'savedRefreshFailed');
  if (removed.length) return askToRemove(removed, save);
  return save();
}

function refreshCitations() {
  return performAction({ type: 'refreshCitations' }, 'checking', 'refreshed', 'refreshFailed');
}

// All visual choices are local. Applying one should never trigger a Scholar
// request, discard profile edits or rebuild the list the reader is browsing.
const appearanceDefaults = { uiTheme: 'blue', uiAppearance: 'system', uiDensity: 'compact', showAvatars: true };
const preferenceHandlers = {
  uiTheme: applyTheme, uiAppearance: applyAppearance, uiDensity: applyDensity, showAvatars: applyAvatars,
  ...Object.fromEntries(preferenceSelects.map(key => [key, value => applySelect(key, value)]))
};
const preferenceErrors = new Set(['themeSaveFailed', 'preferencesFailed', 'languageSaveFailed']);
const savedChoices = {};
function reflectChoice(key, value) {
  savedChoices[key] = value;
  preferenceHandlers[key](value);
}

async function savePreferences(changes, error = 'preferencesFailed') {
  const previous = { ...savedChoices };
  for (const [key, value] of Object.entries(changes)) reflectChoice(key, value);
  try {
    await chrome.storage.local.set(changes);
    if (preferenceErrors.has(statusMessage)) showSyncStatus();
    return true;
  } catch {
    for (const [key, value] of Object.entries(changes)) {
      if (savedChoices[key] === value) reflectChoice(key, previous[key]);
    }
    setStatus(error, true);
    return false;
  }
}

function bindPreference(options, key) {
  options.forEach(option => option.addEventListener('change', () =>
    savePreferences({ [key]: option.value }, 'themeSaveFailed')));
}
bindPreference(themeOptions, 'uiTheme');
bindPreference(appearanceOptions, 'uiAppearance');
bindPreference(densityOptions, 'uiDensity');
get('showAvatars').addEventListener('change', event => savePreferences({ showAvatars: event.target.checked }));
get('resetAppearance').addEventListener('click', async () => {
  if (await savePreferences(appearanceDefaults, 'themeSaveFailed')) showFeedback('appearanceReset');
});
preferenceSelects.forEach(key => get(key).addEventListener('change', event =>
  savePreferences({ [key]: key === 'syncInterval' ? Number(event.target.value) : event.target.value })));

languageButton.addEventListener('change', async () => {
  const nextLanguage = languageButton.value;
  languageButton.disabled = true;
  try {
    await chrome.storage.local.set({ uiLanguage: nextLanguage });
    if (CitationI18n.getLanguage() !== nextLanguage) applyLanguage(nextLanguage);
    if (statusMessage === 'languageSaveFailed') showSyncStatus();
  } catch (_error) {
    languageButton.value = CitationI18n.getLanguage();
    setStatus('languageSaveFailed', true);
  } finally {
    languageButton.disabled = false;
  }
});
profileQuery.addEventListener('input', () => {
  get('trackedList').scrollTop = 0;
  renderEditor();
});
get('restoreOwn').addEventListener('click', () => {
  editingOwn = false;
  ownIdInput.value = draftOwnerId;
  showFormError();
  renderEditor();
  get('ownProfileRow').querySelector('.text-action')?.focus();
});
saveButton.addEventListener('click', saveIds);
get('retryLoad').addEventListener('click', async () => {
  const retry = get('retryLoad');
  retry.disabled = true;
  try {
    if (await loadState()) {
      await restoreWorkspace();
      if (retryFocus?.field.offsetWidth) {
        const { field, start, end } = retryFocus;
        field.focus();
        field.setSelectionRange(start, end);
      } else if (!inputPanel.hidden) (ownIdInput.value ? idsInput : ownIdInput).focus();
      else viewEntries.find(entry => entry.id === activeView).tab.focus({ preventScroll: true });
      retryFocus = null;
    }
  } finally {
    retry.disabled = false;
    if (stateLoadError) retry.focus();
  }
});
refreshButton.addEventListener('click', refreshCitations);
settingsButton.addEventListener('click', () => openSettings('appearance'));
settingsBack.addEventListener('click', requestBack);
get('settingsClose').addEventListener('click', requestBack);
settingsDialog.addEventListener('cancel', event => {
  event.preventDefault();
  requestBack();
});
settingsDialog.addEventListener('click', event => {
  if (event.target !== settingsDialog) return;
  const rect = settingsDialog.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right ||
      event.clientY < rect.top || event.clientY > rect.bottom) requestBack();
});
cancelInputButton.addEventListener('click', requestBack);
settingsEntries.forEach(entry => {
  entry.tab.addEventListener('click', () => openSettings(entry.id));
  entry.tab.addEventListener('keydown', event => {
    const tabs = settingsEntries.filter(item => !item.tab.disabled);
    const index = tabs.indexOf(entry);
    const next = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length,
      Home: 0, End: tabs.length - 1 }[event.key];
    if (!Number.isInteger(next)) return;
    event.preventDefault();
    openSettings(tabs[next].id);
  });
});
workspaceLink.addEventListener('click', expandWorkspace);
[main, papersView, activityView, insightsView].forEach(node => node.addEventListener('scroll', updateJumpTop, { passive: true }));
get('jumpTop').addEventListener('click', () => {
  viewScroller().scrollTop = 0;
  viewEntries.find(entry => entry.id === activeView).tab.focus({ preventScroll: true });
  updateJumpTop();
});
get('manageButton').addEventListener('click', () => openSettings('accounts', get('manageButton')));
get('confirmRemove').addEventListener('click', () => {
  const action = confirmAction;
  confirmAction = null;
  confirmDialog.close();
  return action?.();
});
get('confirmCancel').addEventListener('click', () => confirmDialog.close());
confirmDialog.addEventListener('close', () => { confirmAction = null; });
[ownIdInput, idsInput].forEach(field => {
  field.addEventListener('input', () => { showFormError(); updateDraftCount(); });
  field.addEventListener('keydown', event => {
    if (!event.isComposing && event.key === 'Enter' && (field === ownIdInput || event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      saveIds();
    }
  });
});
get('summaryBars').addEventListener('pointerleave', () => previewSummaryYear(-1));
get('summaryChart').addEventListener('blur', () => previewSummaryYear(-1));
get('summaryChart').addEventListener('keydown', event => {
  if (!summaryTrend || event.ctrlKey || event.metaKey || event.altKey) return;
  const { rows, index } = summaryTrend;
  const last = rows.length - 1;
  const current = index < 0 ? last : index;
  const next = { ArrowLeft: Math.max(0, current - 1), ArrowRight: Math.min(last, current + 1),
    Home: 0, End: last, Escape: -1 }[event.key];
  if (!Number.isInteger(next) || next === -1 && index < 0) return;
  event.preventDefault();
  previewSummaryYear(next);
});
get('summaryChart').addEventListener('click', () => {
  const row = summaryTrend?.rows[summaryTrend.index];
  if (row) selectedYears.set(currentState.ownScholarId, row.year);
  previewSummaryYear(-1);
  openInsights(currentState.ownScholarId);
});
get('watchedButton').addEventListener('click', () => openPapers());
get('changedButton').addEventListener('click', () => openPapers('all', true));
get('gainsButton').addEventListener('click', () => openActivity('all', 'latest'));
get('backToPapers').addEventListener('click', returnToPapers);
get('clearPaperScope').addEventListener('click', () => {
  leavePaperHistory();
  profileFilter.focus();
});
get('markRead').addEventListener('click', () => markVisibleRead());
get('clearActivity').addEventListener('click', () => {
  openActivity();
  profileFilter.focus({ preventScroll: true });
});
for (const mode of ['byTime', 'byPaper']) {
  get(mode).addEventListener('click', () => {
    groupByPaper = mode === 'byPaper';
    if (currentState) renderActivity(currentState);
    (wide ? activityView : main).scrollTop = 0;
  });
}
activityFavorites.addEventListener('click', () => {
  selectedDay = null;
  activityFavorites.setAttribute('aria-pressed', String(activityFavorites.getAttribute('aria-pressed') !== 'true'));
  (wide ? activityView : main).scrollTop = 0;
  if (currentState) renderActivity(currentState);
});
get('exportActivity').addEventListener('click', () => exportCsv('activity'));
get('exportPapers').addEventListener('click', () => exportCsv('papers'));
[profileFilter, activityRange].forEach(select => select.addEventListener('change', () => {
  selectedDay = null;
  (wide ? activityView : main).scrollTop = 0;
  if (currentState) renderActivity(currentState);
}));
get('allDays').addEventListener('click', () => {
  selectedDay = null;
  renderActivity(currentState);
  activityRange.focus({ preventScroll: true });
});
for (const [id, mode] of [['showAnnual', 'annual'], ['showRadar', 'radar']]) {
  get(id).addEventListener('click', () => {
    setChartMode(mode);
    viewScroller().scrollTop = 0;
  });
}
get('compareButton').addEventListener('click', () => {
  comparisonState.active = !comparisonState.active;
  renderInsights(currentState, orderedProfiles);
  viewScroller().scrollTop = 0;
});
get('compareProfileFilter').addEventListener('change', event => {
  comparisonState.secondary = event.target.value;
  comparisonState.year = null;
  renderComparison(profilesById.get(insightsProfileFilter.value));
});
for (const [button, relative] of [['compareCounts', false], ['compareRelative', true]]) {
  get(button).addEventListener('click', () => {
    comparisonState.relative = relative;
    renderComparison(profilesById.get(insightsProfileFilter.value));
  });
}
insightsProfileFilter.addEventListener('change', () => {
  if (currentState) renderInsights(currentState, orderedProfiles);
});
paperSearch.addEventListener('input', filterPapers);
get('clearPapers').addEventListener('click', () => {
  openPapers();
  paperSearch.focus();
});
paperSearch.addEventListener('keydown', event => {
  if (event.isComposing || event.key !== 'ArrowDown' || !matchingPapers.length) return;
  event.preventDefault();
  const row = papers.firstElementChild;
  (row.querySelector('.paper-title[href]') || row.querySelector('.favorite-button')).focus();
});
papers.addEventListener('keydown', event => {
  if (event.isComposing || event.metaKey || event.altKey || event.ctrlKey) return;
  const row = event.target.closest('.paper-item');
  if (!row || !['ArrowDown', 'ArrowUp', 'Escape'].includes(event.key)) return;
  event.preventDefault();
  if (event.key === 'Escape' || (event.key === 'ArrowUp' && !row.previousElementSibling)) {
    paperSearch.focus();
    return;
  }
  if (event.key === 'ArrowDown' && !row.nextElementSibling && !loadMorePapers.hidden) {
    const from = visiblePaperCount;
    visiblePaperCount += PAPER_PAGE_SIZE;
    showPaperPage(currentState, from);
  }
  const next = event.key === 'ArrowDown' ? row.nextElementSibling : row.previousElementSibling;
  if (!next) return;
  const selector = ['.favorite-button', '.paper-history', '.copy-reference', '.paper-citations[href]']
    .find(part => event.target.matches(part));
  const target = (selector && next.querySelector(selector)) || next.querySelector('.paper-title[href]') || next.querySelector('.favorite-button');
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'nearest' });
});
paperProfileFilter.addEventListener('change', filterPapers);
paperSort.addEventListener('change', filterPapers);
[favoritesOnly, gainedOnly].forEach(button => {
  button.addEventListener('click', () => {
    button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
    filterPapers();
  });
});
loadMorePapers.addEventListener('click', event => {
  if (!currentState || visiblePaperCount >= matchingPapers.length) return;
  const from = visiblePaperCount;
  visiblePaperCount += PAPER_PAGE_SIZE;
  showPaperPage(currentState, from);
  if (event.detail === 0) papers.children[from]?.querySelector?.('button')?.focus();
});

viewEntries.forEach(entry => {
  entry.tab.addEventListener('click', () => setActiveView(entry.id));
  entry.tab.addEventListener('keydown', event => {
    const visible = viewEntries.filter(item => !item.tab.hidden);
    const index = visible.indexOf(entry);
    const target = {
      ArrowRight: (index + 1) % visible.length,
      ArrowLeft: (index + visible.length - 1) % visible.length,
      Home: 0, End: visible.length - 1
    }[event.key];
    if (Number.isInteger(target)) {
      event.preventDefault();
      setActiveView(visible[target].id, true);
    }
  });
});

document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.isComposing || event.altKey || confirmDialog.open || get('copyDialog').open || get('avatarDialog').open) return;
  if (settingsPage) {
    if (event.key === 'Escape') {
      event.preventDefault();
      requestBack();
    }
    return;
  }
  if (stateLoadError || !currentState) return;
  if (event.metaKey || event.ctrlKey) {
    if (event.key.toLowerCase() === 'z' && !event.shiftKey && !event.repeat && feedbackState?.undo
        && inputPanel.hidden && !event.target.isContentEditable && !/^(INPUT|TEXTAREA)$/i.test(event.target.tagName)) {
      event.preventDefault();
      undoButton.click();
    }
    return;
  }
  if (event.key === 'Escape' && activeView === 'insights' && comparisonState.active && event.target.tagName !== 'SELECT') {
    event.preventDefault();
    get('compareButton').click();
    get('compareButton').focus();
  } else if (event.key === 'Escape' && inputPanel.hidden && historyPaper) {
    event.preventDefault();
    returnToPapers();
  } else if (event.key === '/' && inputPanel.hidden && !/^(INPUT|TEXTAREA|SELECT)$/i.test(event.target.tagName)) {
    event.preventDefault();
    setActiveView('papers', true, true);
    paperSearch.focus();
    paperSearch.select();
  }
});

chrome.storage?.onChanged?.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  for (const key of Object.keys(preferenceHandlers)) {
    if (changes[key]) reflectChoice(key, changes[key].newValue);
  }
  if (changes.uiLanguage) {
    const next = changes.uiLanguage.newValue || CitationI18n.getBrowserLanguage();
    if (CitationI18n.getLanguage() !== next) applyLanguage(next);
  }
  if (changes.articleCitationEvents && !changes.lastAttemptedAt && currentState) {
    currentState.articleCitationEvents = changes.articleCitationEvents.newValue || [];
    renderActivity(currentState);
    renderRecent(currentState);
  }
  if (changes.avatarOverrides) showAvatarChoices(changes.avatarOverrides.newValue);
  if (changes.favoritePaperKeys) updateFavorites(changes.favoritePaperKeys.newValue || []);
  if (!busy && (changes.articleSnapshots || changes.latestArticleChanges || changes.lastUpdated
    || changes.lastAttemptedAt || changes.syncNotBefore || changes.lastUpdateError || changes.citationProfiles || changes.ownScholarId)) loadState();
});

document.addEventListener('DOMContentLoaded', initializePopup);
