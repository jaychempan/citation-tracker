// Align public annual counts on calendar years, retaining gaps and true zeros.
// The normalized view changes only the vertical scale, never the readouts.
(function exposeComparison(root) {
  function scaleTop(value) {
    if (value <= 2) return 2;
    const power = 10 ** Math.floor(Math.log10(value));
    const step = Math.max(2, power / 2);
    return Math.ceil(Math.ceil(value / step) * step / 2) * 2;
  }

  function align(annual, selectedYear, relative = false) {
    const dates = annual.flatMap(profile => profile.history.map(row => row.year));
    if (!dates.length) return { rows: [], index: -1 };
    const end = Math.max(...dates);
    const start = Math.max(Math.min(...dates), end - 11);
    const series = annual.map(profile => new Map(profile.history.map(row => [row.year, row.citations])));
    const rows = Array.from({ length: end - start + 1 }, (_, i) => {
      const year = start + i;
      const values = series.map(data => data.get(year) ?? null);
      const partial = annual.map((profile, n) => values[n] !== null && year >= profile.incompleteFromYear);
      return { year, values, partial };
    });
    const peaks = series.map((_, n) => Math.max(1, ...rows.map(row => row.values[n] ?? 0)));
    const max = relative ? 100 : scaleTop(Math.max(...peaks));
    for (const row of rows) {
      row.ratios = row.values.map((value, n) => value === null ? null : value / (relative ? peaks[n] : max));
    }
    const both = row => !row.values.includes(null);
    let index = rows.findIndex(row => row.year === selectedYear);
    if (index < 0) index = rows.findLastIndex(row => both(row) && !row.partial.includes(true));
    if (index < 0) index = rows.findLastIndex(both);
    if (index < 0) index = rows.length - 1;
    return { rows, index, max };
  }

  function element(tag, className, value) {
    const node = document.createElement(tag);
    node.className = className;
    if (value !== undefined) node.textContent = value;
    return node;
  }

  function renderPlot({ target, pair, annual, relative, year, select, t, describe, locale }) {
    const { rows, index, max } = align(annual, year, relative);
    target.replaceChildren();
    if (!rows.length) {
      target.append(element('p', 'insight-empty', t('compareNoData')));
      return false;
    }
    const integer = new Intl.NumberFormat(locale);
    const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumSignificantDigits: 3 });
    const readout = element('div', 'compare-readout');
    readout.setAttribute('aria-live', 'polite');
    const yearText = element('span', 'compare-date');
    const amounts = pair.map((_, n) => element('strong', 'series-' + n));
    readout.append(amounts[0], yearText, amounts[1]);

    const chart = element('div', 'compare-chart');
    chart.setAttribute('role', 'group');
    chart.setAttribute('aria-label', t('chartHelp'));
    const plot = element('div', 'compare-grid');
    const x = i => rows.length === 1 ? 50 : i * 100 / (rows.length - 1);
    for (const ratio of [0, 0.5, 1]) {
      const label = relative ? String(max * ratio) + '%' :
        max < 10000 ? integer.format(max * ratio) : compact.format(max * ratio);
      const tick = element('span', 'compare-tick', label);
      tick.setAttribute('aria-hidden', 'true');
      tick.style.bottom = ratio * 100 + '%';
      plot.append(tick);
    }
    const ns = 'http://www.w3.org/2000/svg';
    const lines = document.createElementNS(ns, 'svg');
    lines.setAttribute('viewBox', '0 0 100 100');
    lines.setAttribute('preserveAspectRatio', 'none');
    lines.setAttribute('aria-hidden', 'true');
    for (let n = 0; n < pair.length; n++) {
      let path = '';
      let connected = false;
      rows.forEach((row, i) => {
        const ratio = row.ratios[n];
        if (ratio !== null) path += (connected ? ' L' : ' M') + x(i) + ' ' + (100 - ratio * 100);
        connected = ratio !== null;
      });
      if (!path) continue;
      const line = document.createElementNS(ns, 'path');
      line.setAttribute('d', path);
      line.setAttribute('class', 'series-' + n);
      line.setAttribute('vector-effect', 'non-scaling-stroke');
      lines.append(line);
    }
    plot.append(lines);

    const cursor = element('span', 'compare-cursor');
    plot.append(cursor);
    let current = index;
    const controls = [];
    const points = [];
    function show(i) {
      const row = rows[i];
      cursor.style.left = x(i) + '%';
      yearText.textContent = t('compareYear', { year: row.year }) + (row.partial.includes(true) ? '*' : '');
      amounts.forEach((count, n) => {
        const value = row.values[n];
        count.textContent = value === null ? '—' : integer.format(value);
        count.title = pair[n].name || pair[n].id;
      });
      points.forEach((markers, pos) => markers.forEach(mark => mark.classList.toggle('chosen', pos === i)));
    }
    function choose(i) {
      current = i;
      select(rows[i].year);
      controls.forEach((button, pos) => {
        button.tabIndex = pos === i ? 0 : -1;
        button.setAttribute('aria-pressed', String(pos === i));
      });
      show(i);
    }
    const yearsShown = new Set(Array.from({ length: 5 }, (_, i) => Math.round(i * (rows.length - 1) / 4)));
    rows.forEach((row, i) => {
      const markers = [];
      const overlap = row.ratios.every(value => value !== null) && Math.abs(row.ratios[0] - row.ratios[1]) < 0.03;
      row.ratios.forEach((ratio, n) => {
        if (ratio === null) return;
        const mark = element('span', 'compare-point series-' + n + (row.partial[n] ? ' unfinished' : ''));
        if (overlap) mark.classList.toggle('overlap', true);
        mark.style.left = x(i) + '%';
        mark.style.bottom = (ratio * 100) + '%';
        plot.append(mark);
        markers.push(mark);
      });
      points.push(markers);
      if (yearsShown.has(i)) {
        const year = element('span', 'compare-year', row.year + (row.partial.includes(true) ? '*' : ''));
        year.style.left = x(i) + '%';
        year.setAttribute('aria-hidden', 'true');
        plot.append(year);
      }
      const button = element('button', 'compare-hit');
      button.type = 'button';
      const left = i ? (x(i - 1) + x(i)) / 2 : 0;
      const right = i === rows.length - 1 ? 100 : (x(i) + x(i + 1)) / 2;
      button.style.left = left + '%';
      button.style.width = (right - left) + '%';
      const label = pair.map((p, n) => (p.name || p.id) + ' ' + (row.values[n] === null
        ? t('compareYear', { year: row.year }) + ' ' + t('compareGap')
        : describe({ year: row.year, citations: row.values[n] }, annual[n]))).join(' · ');
      button.setAttribute('aria-label', label);
      button.addEventListener('pointerenter', () => show(i));
      button.addEventListener('click', () => choose(i));
      button.addEventListener('focus', () => choose(i));
      button.addEventListener('keydown', event => {
        const target = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: rows.length - 1 }[event.key];
        if (!Number.isInteger(target)) return;
        event.preventDefault();
        controls[Math.max(0, Math.min(rows.length - 1, target))].focus({ preventScroll: true });
      });
      controls.push(button);
      plot.append(button);
    });
    plot.addEventListener('pointerleave', () => show(current));
    choose(index);
    chart.append(plot);
    target.append(readout, chart);
    const notes = [];
    if (relative) notes.push(t('comparePeak'));
    if (rows.some(row => row.partial.includes(true))) notes.push(t('comparePartial'));
    if (rows.some(row => row.values.includes(null))) notes.push(t('compareGap'));
    if (notes.length) {
      const note = element('p', 'comparison-note');
      for (const text of notes) note.append(element('span', '', text));
      if (relative) note.title = t('compareRelativeHint');
      target.append(note);
    }
    return true;
  }

  const api = { align, renderPlot };
  root.CitationComparison = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
