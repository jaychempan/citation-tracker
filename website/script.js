(() => {
  const preview = document.getElementById('livePreview');
  const fallback = document.getElementById('productPreview');
  const fullDemo = document.getElementById('fullDemo');
  const workspacePreview = document.getElementById('workspacePreview');
  const workspaceShot = document.getElementById('workspaceShot');
  const buttons = [...document.querySelectorAll('[data-preview-theme]')];
  const appearance = document.getElementById('previewAppearance');
  const copyButton = document.getElementById('copyAddress');
  const sample = preview.closest('.preview-wrap');
  let live = false;
  let resetCopy;

  function render() {
    const lang = document.documentElement.lang === 'en' ? 'en' : 'zh';
    const dict = lang === 'en' ? EN : ZH;
    const { theme, appearance: mode } = document.documentElement.dataset;
    appearance.value = mode;
    const dark = siteAppearance.dark ? '-dark' : '';
    fallback.src = 'screenshots/' + theme + dark + '-' + lang + '@2x.png';
    fallback.alt = dict.preview_alt + ' · ' + dict['theme_' + theme];
    const suffix = theme === 'blue' ? '' : '-' + theme;
    workspaceShot.src = 'screenshots/workspace' + suffix + dark + '-' + lang + '.png';
    workspaceShot.alt = dict.workspace_alt;
    preview.title = dict.preview_title;
    buttons.forEach(button => {
      button.title = dict['theme_' + button.dataset.previewTheme];
      button.setAttribute('aria-pressed', String(button.dataset.previewTheme === theme));
    });
    const src = new URL(preview.dataset.previewSrc, location.href);
    src.search = new URLSearchParams({ demo: '1', theme, lang, appearance: mode });
    const expanded = new URL(src);
    expanded.searchParams.set('workspace', '1');
    fullDemo.href = workspacePreview.href = expanded.href;
    if (live) {
      preview.contentWindow.postMessage({ type: 'sample-view', theme, lang, appearance: mode }, location.origin);
    } else if (location.protocol !== 'file:' && !preview.hasAttribute('src')) {
      preview.src = src.href;
    } else if (!live) {
      document.querySelector('.demo-caption').textContent = dict.static_preview;
    }
  }

  preview.addEventListener('load', () => {
    live = Boolean(preview.contentDocument?.getElementById('profiles'));
    sample.dataset.density = preview.contentDocument?.documentElement.dataset.density || 'compact';
    preview.hidden = !live;
    fallback.hidden = live;
    document.querySelector('.demo-caption').textContent = (currentLang === 'en' ? EN : ZH)[live ? 'preview_caption' : 'static_preview'];
    render();
  });
  window.addEventListener('message', event => {
    if (event.origin !== location.origin || event.source !== preview.contentWindow || event.data?.type !== 'sample-preferences') return;
    if (event.data.uiDensity) sample.dataset.density = event.data.uiDensity === 'relaxed' ? 'relaxed' : 'compact';
    if (event.data.uiTheme || event.data.uiAppearance) {
      siteAppearance.choose({ theme: event.data.uiTheme, appearance: event.data.uiAppearance });
    }
    if (event.data.uiLanguage) applyLang(event.data.uiLanguage === 'en' ? 'en' : 'zh');
  });
  buttons.forEach(button => button.addEventListener('click', () => siteAppearance.choose({ theme: button.dataset.previewTheme })));
  document.addEventListener('citation-language-change', render);
  document.addEventListener('citation-appearance-change', render);
  appearance.addEventListener('change', () => siteAppearance.choose({ appearance: appearance.value }));
  copyButton.addEventListener('click', async () => {
    const label = copyButton.querySelector('span');
    const text = document.querySelector('.copy-row code');
    const dict = currentLang === 'en' ? EN : ZH;
    try {
      await navigator.clipboard.writeText(text.textContent);
      label.textContent = dict.copied;
    } catch {
      const selection = window.getSelection();
      selection.selectAllChildren(text);
      label.textContent = dict.copy_failed;
    }
    clearTimeout(resetCopy);
    resetCopy = setTimeout(() => {
      label.textContent = (currentLang === 'en' ? EN : ZH).copy;
    }, 2200);
  });
  render();
})();
