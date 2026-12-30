// Apply preferences before the first paint on both the demo and the privacy page.
const siteAppearance = (() => {
  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: dark)');
  const colors = new Set(['blue', 'ocean', 'forest', 'violet', 'rose', 'graphite']);
  const modes = new Set(['system', 'light', 'dark']);
  const meta = document.querySelector('meta[name="theme-color"]');
  let dark;

  function apply(color, mode) {
    const theme = colors.has(color) ? color : 'blue';
    const appearance = modes.has(mode) ? mode : 'system';
    const nextDark = appearance === 'dark' || (appearance === 'system' && system.matches);
    if (root.dataset.theme === theme && root.dataset.appearance === appearance && dark === nextDark) return;
    root.dataset.theme = theme;
    root.dataset.appearance = appearance;
    dark = nextDark;
    meta.content = dark ? '#101520' : '#f6f8fd';
    document.dispatchEvent(new Event('citation-appearance-change'));
  }

  function restore() {
    try {
      apply(localStorage.getItem('previewTheme'), localStorage.getItem('previewAppearance'));
    } catch {
      apply('blue', 'system');
    }
  }

  function choose({ theme, appearance }) {
    if (theme !== undefined && !colors.has(theme)) return;
    if (appearance !== undefined && !modes.has(appearance)) return;
    apply(theme ?? root.dataset.theme, appearance ?? root.dataset.appearance);
    try {
      if (theme) localStorage.setItem('previewTheme', theme);
      if (appearance) localStorage.setItem('previewAppearance', appearance);
    } catch { /* Preferences can still be used for this page. */ }
  }

  restore();
  system.addEventListener('change', () => apply(root.dataset.theme, root.dataset.appearance));
  window.addEventListener('storage', event => {
    if (!event.key || event.key === 'previewTheme' || event.key === 'previewAppearance') restore();
  });
  window.addEventListener('pageshow', event => { if (event.persisted) restore(); });
  return { choose, get dark() { return dark; } };
})();
