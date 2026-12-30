// The worker receives a small, re-encoded square. The original file and its
// metadata stay in this dialog and are released as soon as the dialog closes.
(function exposePortrait(root) {
  const modes = ['scholar', 'initials', 'local'];

  function initials(name) {
    const words = String(name || '').normalize('NFC').trim().split(/\s+/u).filter(Boolean);
    if (!words.length) return '?';
    const first = [...words[0]][0];
    if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(first)) return first;
    const text = words.length > 1 ? first + [...words.at(-1)][0] : words[0];
    return [...text.toUpperCase()].slice(0, 2).join('');
  }

  function tone(id) {
    let seed = 0;
    for (const ch of id) seed = (seed * 31 + ch.codePointAt(0)) % 65521;
    return ['iris', 'brick', 'sea', 'amber', 'plum'][seed % 5];
  }

  // Pan distances are fractions of the visible square. Clamping after every
  // transform prevents empty edges, even for long panoramas rotated by 90°.
  function frame({ width, height }, { turns, zoom, x, y }) {
    const scale = zoom / Math.min(width, height);
    const w = width * scale;
    const h = height * scale;
    const limit = (offset, size) => {
      const max = Math.max(0, (size - 1) / 2);
      return Math.min(max, Math.max(-max, offset));
    };
    return { w, h, x: limit(x, turns % 2 ? h : w), y: limit(y, turns % 2 ? w : h) };
  }

  function mount({ get, t, makeAvatar, readChoice, save, didSave }) {
    const dialog = get('avatarDialog');
    const fileInput = get('avatarFile');
    const canvas = get('cropCanvas');
    const slider = get('cropScale');
    const text = get('avatarText');
    const colors = [...document.querySelectorAll('[data-avatar-color]')];
    const sourceButtons = [get('avatarAuto'), get('avatarMonogram'), get('avatarPick')];
    const sample = document.documentElement.getAttribute('data-sample') === 'true';
    let draft = null;
    let drag = null;
    let generation = 0;

    function showError(key) {
      const error = get('avatarError');
      error.textContent = key ? t(key) : '';
      error.hidden = !key;
      get('avatarHint').hidden = Boolean(key);
    }

    function monogramChoice() {
      const label = text.value.trim().normalize('NFC');
      if (!label && draft.color === 'auto') return 'initials';
      return 'initials:' + draft.color + ':' + label;
    }

    function draw() {
      const { bitmap, crop } = draft;
      const { w, h, x, y } = frame(bitmap, crop);
      crop.x = x;
      crop.y = y;
      const pen = canvas.getContext('2d');
      const size = canvas.width;
      pen.clearRect(0, 0, size, size);
      pen.save();
      pen.imageSmoothingQuality = 'high';
      pen.translate((0.5 + x) * size, (0.5 + y) * size);
      pen.rotate(crop.turns * Math.PI / 2);
      pen.drawImage(bitmap, -w * size / 2, -h * size / 2, w * size, h * size);
      pen.restore();
      slider.value = Math.round(crop.zoom * 100);
      slider.setAttribute('aria-valuetext', slider.value + '%');
      get('cropMinus').disabled = crop.zoom <= 1;
      get('cropPlus').disabled = crop.zoom >= 4;
    }

    function render() {
      const { item, mode, bitmap, original, loading, saving } = draft;
      const hasLocal = bitmap || ScholarConfig.isAvatarImage(original);
      const cropping = mode === 'local' && Boolean(bitmap);
      const letters = mode === 'initials';
      const choice = letters ? monogramChoice() : mode === 'local' ? original : null;
      const invalid = letters && !ScholarConfig.parseMonogram(choice);
      get('monogramTools').hidden = !letters;
      get('monogramTools').inert = saving || loading;
      text.placeholder = initials(item.name || item.id);
      text.setAttribute('aria-invalid', String(invalid));
      colors.forEach(input => { input.checked = input.value === draft.color; });
      if (invalid) showError('avatarTextInvalid');
      const preview = get('avatarPreview');
      preview.hidden = cropping;
      get('avatarCrop').hidden = !cropping;
      dialog.setAttribute('aria-busy', String(loading || saving));
      if (cropping) draw();
      else preview.replaceChildren(makeAvatar(item, invalid ? 'initials' : choice, true));
      get('avatarName').textContent = item.name || item.id;
      get('initialsSample').textContent = ScholarConfig.parseMonogram(monogramChoice())?.text || text.placeholder;
      const caption = cropping ? 'avatarCropHint' : mode === 'local' ? 'avatarLocalOnly'
        : mode === 'initials' ? 'avatarMonogram' : ScholarConfig.isAvatarImage(item.photo?.data)
          ? 'avatarSynced' : 'avatarFallback';
      get('avatarCaption').textContent = t(caption);
      get('avatarPickLabel').textContent = t(mode === 'local' ? 'avatarReplace' : hasLocal ? 'avatarLocal' : 'avatarChoose');
      const hint = mode !== 'local' && ScholarConfig.isAvatarImage(original)
        ? 'avatarClearHint' : letters ? 'avatarColorHint' : 'avatarHint';
      get('avatarHint').textContent = t(sample ? 'avatarDemo' : hint);
      sourceButtons.forEach((button, index) => {
        button.setAttribute('aria-pressed', String(mode === modes[index]));
        button.disabled = saving || loading;
      });
      get('avatarSave').disabled = loading || saving || invalid || (!cropping && choice === original);
      get('avatarSave').textContent = t(saving ? 'saving' : 'avatarSave');
      get('avatarClose').disabled = get('avatarCancel').disabled = saving;
      get('avatarCrop').inert = saving || loading;
    }

    function release() {
      generation++;
      draft?.bitmap?.close();
      if (draft?.bitmap) canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
      draft = drag = null;
      fileInput.value = '';
      text.value = text.placeholder = '';
      get('avatarPreview').replaceChildren();
      get('avatarName').textContent = '';
      get('initialsSample').textContent = '';
      dialog.classList.toggle('dragging', false);
    }

    function close() {
      if (!draft || draft.saving) return;
      release();
      dialog.close();
    }

    function open(item, file) {
      if (!item || dialog.open) return;
      const original = readChoice(item.id);
      const letters = ScholarConfig.parseMonogram(original);
      const mode = letters ? 'initials' : ScholarConfig.isAvatarImage(original) ? 'local' : 'scholar';
      text.value = letters?.text || '';
      draft = { item, mode, original, color: letters?.color || 'auto', loading: false, saving: false, bitmap: null };
      showError('');
      render();
      dialog.showModal();
      dialog.scrollTop = 0;
      sourceButtons[modes.indexOf(mode)].focus({ preventScroll: true });
      if (file) readFile(file);
    }

    async function readFile(file) {
      if (!draft || draft.saving || !file) return;
      const token = ++generation;
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
        || file.size === 0 || file.size > 10 * 1024 * 1024) {
        draft.loading = false;
        render();
        return showError('avatarInvalid');
      }
      showError('');
      draft.loading = true;
      render();
      let bitmap;
      try {
        bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
        if (token !== generation) return;
        if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 64000000) throw new Error();
        if (Math.max(bitmap.width, bitmap.height) > 2048) {
          const ratio = 2048 / Math.max(bitmap.width, bitmap.height);
          const smaller = await createImageBitmap(bitmap, {
            resizeWidth: Math.max(1, Math.round(bitmap.width * ratio)),
            resizeHeight: Math.max(1, Math.round(bitmap.height * ratio)), resizeQuality: 'high'
          });
          bitmap.close();
          bitmap = smaller;
        }
        if (token !== generation) return;
        draft.bitmap?.close();
        draft.bitmap = bitmap;
        bitmap = null;
        draft.crop = { x: 0, y: 0, turns: 0, zoom: 1 };
        draft.mode = 'local';
      } catch {
        if (token === generation) showError('avatarReadFailed');
      } finally {
        bitmap?.close();
        if (token === generation) {
          draft.loading = false;
          render();
          if (draft.mode === 'local' && draft.bitmap) canvas.focus({ preventScroll: true });
        }
      }
    }

    function thumbnail(small = false) {
      const result = document.createElement('canvas');
      const pen = result.getContext('2d');
      // WebP preserves alpha losslessly. Noisy transparency may exceed the
      // budget at every quality level, so also reduce dimensions as needed.
      for (const size of small ? [72] : [160, 128, 96]) {
        result.width = result.height = size;
        pen.imageSmoothingQuality = 'high';
        pen.drawImage(canvas, 0, 0, size, size);
        for (const quality of small ? [0.65] : [0.9, 0.75, 0.55]) {
          const data = result.toDataURL('image/webp', quality);
          if (ScholarConfig.isAvatarImage(data)) return data;
        }
      }
      return null;
    }

    async function commit() {
      if (!draft || draft.saving || draft.loading || get('avatarSave').disabled) return;
      const { item, mode, original, bitmap } = draft;
      try {
        draft.saving = true;
        render();
        const write = value => save({ type: 'setAvatarOverride', profileId: item.id, value, expected: original });
        let value = mode === 'initials' ? monogramChoice() : mode === 'local' && bitmap ? thumbnail() : null;
        if (mode === 'local' && !value) return showError('avatarReadFailed');
        let response = await write(value);
        if (mode === 'local' && response?.error === 'avatarStorageFull') {
          const smaller = thumbnail(true);
          if (smaller && smaller.length < value.length) {
            value = smaller;
            response = await write(value);
          }
        }
        if (!response?.ok) {
          showError(['avatarConflict', 'profileChanged', 'avatarInvalid', 'avatarStorageFull'].includes(response?.error)
            ? response.error : 'avatarWriteFailed');
          return;
        }
        release();
        dialog.close();
        didSave(item.id, value);
      } catch {
        showError('avatarWriteFailed');
      } finally {
        if (draft) {
          draft.saving = false;
          render();
        }
      }
    }

    function setZoom(percent) {
      const crop = draft.crop;
      const zoom = Math.max(100, Math.min(400, percent)) / 100;
      crop.x *= zoom / crop.zoom;
      crop.y *= zoom / crop.zoom;
      crop.zoom = zoom;
      draw();
    }

    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    dialog.addEventListener('close', () => { if (!dialog.open && draft) release(); });
    get('avatarCancel').addEventListener('click', close);
    get('avatarClose').addEventListener('click', close);
    get('avatarSave').addEventListener('click', commit);
    function previewText(event) {
      if (event.isComposing || !draft) return;
      showError('');
      render();
    }
    text.addEventListener('input', previewText);
    text.addEventListener('compositionend', previewText);
    text.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        commit();
      }
    });
    colors.forEach(input => input.addEventListener('change', () => {
      if (!draft || !input.checked) return;
      draft.color = input.value;
      showError('');
      render();
    }));
    sourceButtons.forEach((button, index) => button.addEventListener('click', () => {
      if (!draft || draft.loading || draft.saving) return;
      showError('');
      if (modes[index] === 'local' && (draft.mode === 'local' ||
        (!draft.bitmap && !ScholarConfig.isAvatarImage(draft.original)))) {
        fileInput.click();
        return;
      }
      draft.mode = modes[index];
      render();
    }));
    fileInput.addEventListener('change', () => {
      const file = fileInput.files[0];
      fileInput.value = '';
      readFile(file);
    });
    dialog.addEventListener('dragover', event => {
      event.preventDefault();
      if (event.dataTransfer.types.includes('Files')) {
        event.dataTransfer.dropEffect = 'copy';
        dialog.classList.toggle('dragging', true);
      }
    });
    dialog.addEventListener('dragleave', event => {
      if (!dialog.contains(event.relatedTarget)) dialog.classList.toggle('dragging', false);
    });
    dialog.addEventListener('drop', event => {
      event.preventDefault();
      dialog.classList.toggle('dragging', false);
      readFile(event.dataTransfer.files[0]);
    });
    dialog.addEventListener('paste', event => {
      const image = [...event.clipboardData.files].find(file => file.type.startsWith('image/'));
      if (image) {
        event.preventDefault();
        readFile(image);
      }
    });
    slider.addEventListener('input', () => setZoom(Number(slider.value)));
    get('cropMinus').addEventListener('click', () => setZoom(Number(slider.value) - 20));
    get('cropPlus').addEventListener('click', () => setZoom(Number(slider.value) + 20));
    get('cropRotate').addEventListener('click', () => {
      const crop = draft.crop;
      crop.turns = (crop.turns + 1) % 4;
      [crop.x, crop.y] = [-crop.y, crop.x];
      draw();
    });
    get('cropReset').addEventListener('click', () => {
      draft.crop = { turns: 0, x: 0, y: 0, zoom: 1 };
      draw();
    });
    canvas.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !event.isPrimary) return;
      const { x, y } = draft.crop;
      drag = { id: event.pointerId, x, y, left: event.clientX, top: event.clientY, size: canvas.clientWidth };
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', event => {
      if (drag?.id !== event.pointerId) return;
      draft.crop.x = drag.x + (event.clientX - drag.left) / drag.size;
      draft.crop.y = drag.y + (event.clientY - drag.top) / drag.size;
      draw();
    });
    canvas.addEventListener('lostpointercapture', () => { drag = null; });
    canvas.addEventListener('keydown', event => {
      const step = event.shiftKey ? 0.08 : 0.02;
      const crop = draft.crop;
      if (event.key === 'ArrowLeft') crop.x -= step;
      else if (event.key === 'ArrowRight') crop.x += step;
      else if (event.key === 'ArrowUp') crop.y -= step;
      else if (event.key === 'ArrowDown') crop.y += step;
      else return;
      event.preventDefault();
      draw();
    });

    function refresh(profiles) {
      if (!draft || draft.saving) return;
      const item = profiles.get(draft.item.id);
      if (!item) return close();
      draft.item = item;
      render();
    }

    // A drop or explicit paste on any editable portrait should require
    // just one confirmation. Never read the clipboard without a paste event.
    function bind(button, getItem) {
      button.addEventListener('dragover', event => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        button.classList.toggle('drop-target', true);
      });
      button.addEventListener('dragleave', event => {
        if (!button.contains(event.relatedTarget)) button.classList.toggle('drop-target', false);
      });
      button.addEventListener('drop', event => {
        event.preventDefault();
        button.classList.toggle('drop-target', false);
        const file = event.dataTransfer.files[0];
        if (file) open(getItem(), file);
      });
      button.addEventListener('paste', event => {
        const image = [...event.clipboardData.files].find(file => file.type.startsWith('image/'));
        if (!image) return;
        event.preventDefault();
        open(getItem(), image);
      });
    }

    return { open, refresh, bind };
  }

  const api = { initials, tone, frame, mount };
  root.CitationPortrait = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
