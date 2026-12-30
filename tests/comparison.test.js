const assert = require('node:assert/strict');
const test = require('node:test');
const { loadPopup } = require('./helpers/popup-harness');
const { align } = require('../chrome/comparison.js');

const history = (rows, incompleteFromYear = 2026) => ({
  history: rows.map(([year, citations]) => ({ year, citations })), incompleteFromYear
});

test('comparison distinguishes missing dates, actual zeros and partial years in two different snapshots', () => {
  const pair = [history([[2021, 0], [2023, 80], [2024, 320], [2025, 600], [2026, 201]]),
    history([[2021, 19], [2024, 130], [2025, 121]], 2025)];
  const { rows, index, max } = align(pair);
  assert.equal(rows[index].year, 2024);
  assert.equal(rows.length, 6);
  assert.deepEqual(rows[0].values, [0, 19]);
  assert.deepEqual(rows[1].values, [null, null]);
  assert.deepEqual(rows[2].ratios, [80 / max, null]);
  assert.deepEqual(rows[4].partial, [false, true]);
  assert.deepEqual(rows[5].values, [201, null]);
  assert.equal(align(pair, 2021).index, 0);
  const normalized = align(pair, 2025, true);
  assert.equal(normalized.rows[normalized.index].year, 2025);
  assert.deepEqual(normalized.rows[4].values, [600, 121]);
  assert.deepEqual(normalized.rows[4].ratios, [1, 121 / 130]);
  assert.equal(normalized.rows[3].ratios[1], 1);
  assert.equal(normalized.rows[0].ratios[0], 0);
  assert.equal(normalized.rows[1].ratios[0], null);
});

test('comparison keeps a 12-year window and handles all-zero, non-overlapping, single and missing histories', () => {
  assert.equal(align([history([]), history([])]).index, -1);
  const { rows, index } = align([history([[1973, 5]]), history([[2025, 101]])]);
  assert.equal(rows.length, 12);
  assert.equal(rows[0].year, 2014);
  assert.equal(rows[index].year, 2025);
  const zero = align([history([[2024, 0]]), history([])], null, true);
  assert.deepEqual(zero.rows[0].ratios, [0, null]);
  assert.equal(zero.index, 0);
  for (const count of [0, 1, 2, 8, 90, 104, 999, 2653, 2200000, 9999999]) {
    const { max, rows } = align([history([[2026, count]]), history([[2026, 0]])]);
    assert.ok(max >= count);
    assert.ok(rows[0].ratios.every(ratio => ratio >= 0 && ratio <= 1));
    assert.equal(max % 2, 0);
  }
});

test('compare only appears with two distinct profiles, swaps on collision and exits when one is removed', async () => {
  const { document, context, state } = await loadPopup({ browserLanguage: 'zh-CN' });
  const get = id => document.getElementById(id);
  await get('insightsTab').dispatch('click');
  assert.equal(get('compareButton').hidden, false);
  await get('compareButton').dispatch('click');
  assert.equal(get('insights').hidden, true);
  assert.equal(get('comparisonView').hidden, false);
  const [own, peer] = state.scholarIds;
  assert.equal(get('insightsProfileFilter').value, own);
  assert.equal(get('compareProfileFilter').value, peer);
  assert.equal(get('compareProfileFilter').options.length, 1);
  assert.match(get('comparisonMetrics').textContent, /820,884/);
  get('insightsProfileFilter').value = peer;
  await get('insightsProfileFilter').dispatch('change');
  assert.equal(get('compareProfileFilter').value, own);
  await get('compareRelative').dispatch('click');
  assert.equal(get('compareRelative').getAttribute('aria-pressed'), 'true');
  assert.match(get('comparisonPlot').textContent, /各自峰值/);
  state.citationProfiles[1].name = state.citationProfiles[0].name;
  context.renderState(state);
  assert.ok(get('insightsProfileFilter').options.every(option => option.textContent.includes(option.value)));
  context.renderState({ ...state, trackedScholarIds: [], scholarIds: [own], citationProfiles: [state.citationProfiles[0]] });
  assert.equal(get('compareButton').hidden, true);
  assert.equal(get('comparisonView').hidden, true);
  assert.equal(get('insights').hidden, false);
  assert.equal(get('comparisonMetrics').textContent, '');
});

test('missing annual data does not invent counts or prevent comparing the latest profile metrics', async () => {
  const { document, context, state } = await loadPopup();
  const get = id => document.getElementById(id);
  state.citationProfiles.forEach(profile => { profile.citationHistory = []; });
  context.renderState(state);
  await get('compareButton').dispatch('click');
  assert.equal(get('compareScale').hidden, true);
  assert.match(get('comparisonPlot').textContent, /No annual counts/);
  assert.match(get('comparisonMetrics').textContent, /h-index.*i10-index/);
  await get('compareButton').dispatch('click');
  assert.equal(get('comparisonView').hidden, true);
});
