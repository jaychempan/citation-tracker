// Begin the extension storage read before parsing the dashboard. Reuse it in
// initializePopup so opening a dark popup never draws a default light toolbar.
window.displayKeys = [
  'uiLanguage', 'uiTheme', 'uiAppearance', 'uiDensity', 'showAvatars', 'startView', 'syncInterval', 'toolbarBadge'
];
if (location.protocol === 'chrome-extension:') {
  const root = document.documentElement;
  root.classList.add('preparing');
  window.initialDisplay = (async () => {
    let settings = {};
    try {
      settings = await chrome.storage.local.get(window.displayKeys);
    } catch { /* Keep the system appearance if preferences are unavailable. */ }
    const { uiTheme, uiAppearance, uiLanguage } = settings;
    if (settings.uiDensity === 'relaxed') root.dataset.density = 'relaxed';
    if (uiTheme) root.dataset.theme = uiTheme;
    if (uiAppearance) root.dataset.appearance = uiAppearance;
    root.lang = /^zh(?:[-_]|$)/i.test(uiLanguage || chrome.i18n.getUILanguage()) ? 'zh-CN' : 'en';
    return settings;
  })();
}
