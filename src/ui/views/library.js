import { h } from '../dom.js';
import { CATEGORIES, categoryOf, service } from '../icons.js';
import { thumb, allowRetry } from '../thumb.js';
import { MANIFEST } from '../../assets/index.js';

const PAGE = 48;
let selected = null;

export function libraryView({ store, open, args }) {
  if (args[0] === 'sheets') return sheetsView();
  const cat = categoryOf(args[0]) || CATEGORIES[0];
  let shown = 0;

  const grid = h('ul', { class: 'grid', 'aria-label': `${cat.label} icons` });
  const more = h('button', { class: 'btn', onclick: () => add(PAGE) }, 'Show more');
  const tile = (id) => h('li', {}, h('button', {
    class: 'tile', 'aria-pressed': 'false', onclick: (e) => select(id, e.currentTarget),
  }, thumb(cat.type, id), h('span', {}, String(id))));

  function add(n) {
    const end = Math.min(cat.count, shown + n);
    for (let id = shown + 1; id <= end; id++) grid.append(tile(id));
    shown = end;
    more.hidden = shown >= cat.count;
  }

  const bar = h('div', { class: 'pickbar', hidden: true, 'aria-live': 'polite' });
  function select(id, button) {
    grid.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-pressed', 'true');
    selected = id;
    bar.hidden = false;
    bar.replaceChildren(
      thumb(cat.type, id),
      h('strong', {}, `${cat.label} ${id}`),
      h('button', { class: 'btn primary', onclick: () => {
        const p = store.create({ type: cat.type, icon: selected, name: `${cat.label} ${selected}` });
        open(`#/editor/${p.id}`);
      } }, 'Open in editor'));
  }

  const search = h('input', { type: 'number', inputmode: 'numeric', min: 1, max: cat.count,
    placeholder: `1 to ${cat.count}`, id: 'jump' });
  const jump = h('form', { class: 'jump', onsubmit: (e) => {
    e.preventDefault();
    const id = Number(search.value);
    if (!Number.isInteger(id) || id < 1 || id > cat.count) return;
    if (id > shown) add(id - shown);
    const b = grid.children[id - 1].firstChild;
    select(id, b); b.scrollIntoView({ block: 'center' }); b.focus({ preventScroll: true });
  } }, h('label', { for: 'jump' }, 'Go to number'), search, h('button', { class: 'btn' }, 'Go'));

  add(PAGE);
  return h('div', { class: 'view library' },
    head(cat.type),
    jump, grid, more,
    h('p', { class: 'note' }, cat.type === 'robot' || cat.type === 'spider'
      ? 'Robot and spider thumbnails show the first body part. All four parts are in the editor.' : ''),
    h('button', { class: 'btn quiet', onclick: () => { allowRetry(); open(location.hash); } }, 'Retry failed icons'),
    bar);
}

function head(current) {
  const tab = (type, label) => h('a', { href: `#/library/${type}`, 'aria-current': type === current ? 'page' : null }, label);
  return h('header', {},
    h('h1', {}, 'Asset library'),
    h('nav', { class: 'tabs', 'aria-label': 'Icon categories' },
      CATEGORIES.map((c) => tab(c.type, c.label)), tab('sheets', 'Sprite sheets')));
}

// Browse the game sheets the Phase 1 manifest already lists.
function sheetsView() {
  const { version } = MANIFEST.defaults;
  const sheets = MANIFEST.sources['github-gdimagebrowser'].versions[version].sheets;
  const pick = h('select', { id: 'sheet' }, sheets.map((s) => h('option', { value: s }, s)));
  pick.value = 'GJ_GameSheet02';
  const filter = h('input', { id: 'filter', type: 'search', placeholder: 'Part of a sprite name' });
  const status = h('p', { class: 'note', 'aria-live': 'polite' }, `Version ${version}. A sheet downloads only when you load it.`);
  const grid = h('ul', { class: 'grid' });
  const more = h('button', { class: 'btn', hidden: true }, 'Show more');
  let atlas = null, names = [], shown = 0;

  const add = () => {
    for (const name of names.slice(shown, shown + PAGE)) {
      const f = atlas.frame(name);
      const c = h('canvas', { width: f.w, height: f.h });
      atlas.drawFrame(c.getContext('2d'), name);
      grid.append(h('li', {}, h('div', { class: 'tile', title: name }, h('span', { class: 'thumb' }, c), h('span', {}, name))));
    }
    shown = Math.min(shown + PAGE, names.length);
    more.hidden = shown >= names.length;
  };
  const apply = () => {
    if (!atlas) return;
    names = atlas.frameNames().filter((n) => n.toLowerCase().includes(filter.value.trim().toLowerCase()));
    shown = 0; grid.replaceChildren(); add();
    status.textContent = `${names.length} sprites`;
  };
  more.onclick = add;
  filter.oninput = apply;
  const load = async () => {
    status.textContent = 'Loading sheet…';
    atlas = null; grid.replaceChildren(); more.hidden = true;
    const sheet = pick.value;
    try {
      const a = await service.getAtlas({ sheet, version, resolution: 'hd' });
      if (sheet !== pick.value) return;
      atlas = a; apply();
    } catch (e) {
      status.textContent = `${e.message}. ${(e.attempts || []).filter((a) => a.kind !== 'skipped').map((a) => a.kind).join(', ')}. Check your connection, then press Load sheet again.`;
      allowRetry();
    }
  };

  return h('div', { class: 'view library' }, head('sheets'),
    h('div', { class: 'jump' }, h('label', { for: 'sheet' }, 'Sheet'), pick,
      h('button', { class: 'btn primary', onclick: load }, 'Load sheet')),
    h('div', { class: 'jump' }, h('label', { for: 'filter' }, 'Filter'), filter),
    status, grid, more);
}
