import { h } from '../dom.js';
import { CATEGORIES, categoryOf } from '../icons.js';
import { thumb } from '../thumb.js';

export function homeView({ store, open }) {
  const projects = store.list();
  const last = projects[0];
  const show = last ? [last.type, last.icon] : ['player', 1];

  const stage = h('section', { class: 'stage' },
    h('div', { class: 'stage-text' },
      h('h1', {}, last ? last.name : 'Start your first icon'),
      h('p', {}, last
        ? `${categoryOf(last.type).label} ${last.icon}, edited ${ago(last.updatedAt)}.`
        : 'Pick any icon from the game, then work on it in the editor.'),
      h('div', { class: 'actions' },
        last
          ? h('a', { class: 'btn primary', href: `#/editor/${last.id}` }, 'Continue editing')
          : h('a', { class: 'btn primary', href: '#/library' }, 'Choose an icon'),
        h('a', { class: 'btn', href: '#/library' }, last ? 'New project' : 'Browse the library'))),
    h('div', { class: 'stage-icon' }, last?.preview
      ? h('span', { class: 'thumb' }, h('img', { src: last.preview, alt: last.name }))
      : thumb(...show, `${categoryOf(show[0]).label} ${show[1]}`)));

  const recent = h('section', { 'aria-labelledby': 'recent-h' },
    h('h2', { id: 'recent-h' }, 'Recent projects'),
    projects.length
      ? h('ul', { class: 'projects' }, projects.slice(0, 8).map((p) => h('li', {},
        h('a', { href: `#/editor/${p.id}` },
          p.preview ? h('span', { class: 'thumb' }, h('img', { src: p.preview, alt: '' })) : thumb(p.type, p.icon),
          h('span', {}, h('strong', {}, p.name),
            h('small', {}, `${categoryOf(p.type)?.label} ${p.icon}, ${ago(p.updatedAt)}`))),
        h('button', { class: 'btn quiet', 'aria-label': `Delete ${p.name}`,
          onclick: () => { if (confirm(`Delete "${p.name}"?`)) { store.remove(p.id); open('#/home'); } } }, 'Delete'))))
      : h('p', { class: 'empty' }, 'No projects yet. They are saved on this device when you open an icon in the editor.'));

  const cats = h('section', { 'aria-labelledby': 'cats-h' },
    h('h2', { id: 'cats-h' }, 'Gamemodes'),
    h('ul', { class: 'modes' }, CATEGORIES.map((c) => h('li', {},
      h('a', { href: `#/library/${c.type}` }, thumb(c.type, 1), h('strong', {}, c.label),
        h('small', {}, `${c.count} icons`))))));

  return h('div', { class: 'view home' }, stage, recent, cats);
}

function ago(t) {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return new Date(t).toLocaleDateString();
}
