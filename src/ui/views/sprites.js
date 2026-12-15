import { h } from '../dom.js';

export function spritesView({ spriteStore, open }) {
  const status = h('p', { class: 'note', 'aria-live': 'polite' }, 'Loading saved sprites…');
  const list = h('ul', { class: 'sprite-list' });
  const name = h('input', { type: 'text', maxlength: 80, placeholder: 'Sprite name', 'aria-label': 'New sprite name' });
  const width = h('input', { type: 'number', min: 1, max: 4096, value: 32, 'aria-label': 'New sprite width' });
  const height = h('input', { type: 'number', min: 1, max: 4096, value: 32, 'aria-label': 'New sprite height' });
  const file = h('input', { type: 'file', accept: 'image/png,.png', 'aria-label': 'Import PNG sprite', onchange: importPng });

  async function importPng() {
    const selected = file.files?.[0];
    if (!selected) return;
    status.textContent = `Importing ${selected.name}…`;
    try {
      const { decodePng } = await import('../../sprites/png.js');
      const bitmap = await decodePng(new Uint8Array(await selected.arrayBuffer()));
      const { encodePng } = await import('../../sprites/png.js');
      const bytes = await encodePng(bitmap);
      const stem = selected.name.replace(/\.png$/i, '').trim() || 'Imported sprite';
      const saved = await spriteStore.save({ name: stem.slice(0, 80), w: bitmap.w, h: bitmap.h, bytes });
      status.textContent = `${selected.name} imported${await spriteStore.isPersistent() ? ' and saved on this device' : ' for this session only'}.`;
      open(`#/sprite/${saved.id}`);
    } catch (error) {
      status.textContent = `Could not import PNG: ${error.message}`;
    } finally {
      file.value = '';
    }
  }

  async function createBlank(event) {
    event.preventDefault();
    const w = Number(width.value), hh = Number(height.value);
    if (!Number.isInteger(w) || !Number.isInteger(hh) || w < 1 || hh < 1 || w > 4096 || hh > 4096) {
      status.textContent = 'Sprite dimensions must be whole numbers from 1 to 4096.';
      return;
    }
    try {
      const { createBitmap } = await import('../../sprites/bitmap.js');
      const { encodePng } = await import('../../sprites/png.js');
      const bitmap = createBitmap(w, hh);
      const bytes = await encodePng(bitmap);
      const saved = await spriteStore.save({ name: name.value.trim().slice(0, 80) || 'Untitled sprite', w, h: hh, bytes });
      open(`#/sprite/${saved.id}`);
    } catch (error) {
      status.textContent = `Could not create sprite: ${error.message}`;
    }
  }

  async function refresh() {
    try {
      const sprites = await spriteStore.list();
      list.replaceChildren(...sprites.map((sprite) => h('li', { class: 'sprite-row' },
        h('span', { class: 'sprite-swatch', 'aria-hidden': 'true' }),
        h('span', { class: 'sprite-meta' }, h('strong', {}, sprite.name),
          h('small', {}, `${sprite.w} × ${sprite.h} px${sprite.source?.name ? ` · ${sprite.source.name}` : ''}`)),
        h('a', { class: 'btn', href: `#/sprite/${sprite.id}` }, 'Edit'),
        h('button', { class: 'btn quiet', onclick: async () => {
          if (!confirm(`Delete "${sprite.name}"?`)) return;
          await spriteStore.remove(sprite.id);
          await refresh();
        } }, 'Delete'))));
      status.textContent = sprites.length
        ? `${sprites.length} saved sprite${sprites.length === 1 ? '' : 's'} · ${await spriteStore.isPersistent() ? 'stored in this browser' : 'session-only storage is active'}`
        : 'No sprites yet. Import a PNG or create a blank sprite to begin.';
    } catch (error) {
      status.textContent = `Could not load saved sprites: ${error.message}`;
    }
  }

  const createForm = h('form', { class: 'sprite-create', onsubmit: createBlank },
    h('label', {}, 'Name', name),
    h('label', {}, 'Width', width),
    h('label', {}, 'Height', height),
    h('button', { class: 'btn primary' }, 'Create blank sprite'));

  refresh();
  return h('div', { class: 'view sprites' },
    h('header', {}, h('h1', {}, 'Sprite editor'), h('p', { class: 'note' }, 'Import PNG files, edit pixels with transparency, and save the original sprite in this browser.')),
    h('section', { class: 'panel' }, h('h2', {}, 'Import a PNG'), file),
    h('section', { class: 'panel' }, h('h2', {}, 'Create a sprite'), createForm),
    h('section', { class: 'panel', 'aria-labelledby': 'saved-sprites' },
      h('h2', { id: 'saved-sprites' }, 'Saved sprites'), status, list));
}
