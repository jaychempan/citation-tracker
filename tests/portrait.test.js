const assert = require('node:assert/strict');
const test = require('node:test');
const { initials, tone, frame } = require('../chrome/portrait.js');
const { isAvatarImage, parseMonogram, saveAvatar } = require('../chrome/scholar-config.js');

test('storage pressure leaves the old portrait intact and stale profile edits cannot overwrite it', async () => {
  const state = { ownScholarId: 'me', avatarOverrides: { me: 'initials', deleted: 'initials' } };
  const storage = {
    async get() { return state; },
    async set() { throw new Error('QUOTA_BYTES exceeded'); }
  };
  const message = { profileId: 'me', expected: 'initials', value: 'initials:rose:JP' };
  assert.equal((await saveAvatar(storage, message)).error, 'avatarStorageFull');
  assert.equal(state.avatarOverrides.me, 'initials');
  storage.set = async update => Object.assign(state, update);
  assert.equal((await saveAvatar(storage, message)).ok, true);
  assert.deepEqual(state.avatarOverrides, { me: 'initials:rose:JP' });
  assert.equal((await saveAvatar(storage, { ...message, value: null })).error, 'avatarConflict');
  assert.equal((await saveAvatar(storage, { ...message, profileId: 'deleted' })).error, 'profileChanged');
  assert.deepEqual(state.avatarOverrides, { me: 'initials:rose:JP' });
});

test('initials with a custom label or color are limited to the supported palette and two characters', () => {
  assert.deepEqual(parseMonogram('initials'), { color: 'auto', text: '' });
  for (const color of ['auto', 'blue', 'ocean', 'forest', 'violet', 'rose', 'graphite']) {
    for (const text of ['', '李', '小林', 'A5', 'É', 'AB', '김', '𝒜1']) {
      assert.deepEqual(parseMonogram(['initials', color, text].join(':')), { color, text });
    }
  }
  for (const invalid of [undefined, null, 42, {}, '', 'initials:bright:MC', 'initials:rose:ABC',
    'initials:blue:<>', 'initials:red;', 'initials:auto:!@', 'initials:forest:林:']) {
    assert.equal(parseMonogram(invalid), null);
  }
});

test('a portrait has stable initials and a consistent color based on the profile ID', () => {
  for (const [name, result] of [['  Alex Chen   ', 'AC'], ['潘建成', '潘'], ['李 梅', '李'], ['田中', '田'],
    ['박민지', '박'], ['sara', 'SA'], ['Sam O. Parker', 'SP'], ['e\u0301tienne André', 'ÉA'], ['', '?']]) {
    assert.equal(initials(name), result);
  }
  const ids = Array.from({ length: 25 }, (_, i) => 'scholar-' + i);
  assert.equal(new Set(ids.map(tone)).size, 5);
  assert.deepEqual(ids.map(tone), [...ids].reverse().map(tone).reverse());
});

test('local portraits allow only bounded WebP data, never a URL, markup, or an oversize file', () => {
  const valid = 'data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA';
  assert.equal(isAvatarImage(valid), true);
  for (const invalid of [null, 123, {}, 'initials', '', 'https://scholar.google.com/citations?view_op=view_photo&user=me',
    'data:image/svg+xml;base64,PHN2Zy8+', 'data:image/webp;base64,dGVzdA==', valid + '#x', valid + 'A'.repeat(33000)]) {
    assert.equal(isAvatarImage(invalid), false);
  }
});

test('crop pan is constrained for either orientation, including rotation at full zoom', () => {
  for (const [width, height] of [[500, 500], [1080, 2048], [640, 375], [5, 2048], [2048, 10]]) {
    for (const turns of [0, 1, 2, 3]) {
      for (const zoom of [1, 1.25, 2, 4]) {
        for (const offset of [-70, -0.2, 0, 0.2, 70]) {
          const { x, y, w, h } = frame({ width, height }, { turns, zoom, x: offset, y: -offset });
          const [horizontal, vertical] = turns % 2 ? [h, w] : [w, h];
          assert.ok(horizontal / 2 - Math.abs(x) >= 0.5 - 1e-8);
          assert.ok(vertical / 2 - Math.abs(y) >= 0.5 - 1e-8);
          assert.ok(Math.abs(w / h - width / height) < 1e-8);
        }
      }
    }
  }
  assert.deepEqual(frame({ width: 300, height: 150 }, { x: 2, y: 1, turns: 1, zoom: 1 }), { w: 2, h: 1, x: 0, y: 0.5 });
});
