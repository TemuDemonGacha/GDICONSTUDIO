// Editor workspace: canvas, layer visibility, zoom. Editing tools arrive in Phase 3.
import { h } from '../dom.js';
import { categoryOf, validIcon, loadIcon, layersOf, partsOf, compose } from '../icons.js';
import { allowRetry } from '../thumb.js';

export function editorView({ store, args, open }) {
  const project = (args[0] && store.get(args[0])) || (!args[0] && store.list()[0]) || null;
  if (!project || !validIcon(project.type, project.icon)) {
    return h('div', { class: 'view' }, h('h1', {}, 'Editor'),
      h('p', { class: 'empty' }, args[0] ? 'That project is not on this device.' : 'Choose an icon to start a project.'),
      h('a', { class: 'btn primary', href: '#/library' }, 'Choose an icon'));
  }
  const { type, icon } = project;
  const label = `${categoryOf(type).label} ${icon}`;
  let atlas = null, layers = [], zoom = 0, part = 1;   // zoom 0 = fit
  const hidden = new Set(['glow']);

  const canvas = h('canvas', { class: 'art', role: 'img', 'aria-label': `${label} preview` });
  const stage = h('div', { class: 'canvas-area' }, canvas);
  const status = h('p', { class: 'note', 'aria-live': 'polite' }, 'Loading icon…');
  const layerList = h('ul', { class: 'layers' });
  const details = h('dl', {});

  const draw = () => {
    if (!atlas) return;
    const art = compose(atlas, layers, (l) => !hidden.has(l.key));
    canvas.width = art.width; canvas.height = art.height;
    canvas.getContext('2d').drawImage(art, 0, 0);
    const fit = Math.max(0.5, Math.min((stage.clientWidth - 48) / art.width, (stage.clientHeight - 48) / art.height, 6));
    const z = zoom || fit;
    canvas.style.width = `${art.width * z}px`;
    canvas.style.height = `${art.height * z}px`;
    zoomLabel.textContent = `${Math.round(z * 100)}%`;
  };
  const step = (k) => { zoom = Math.min(8, Math.max(0.5, (zoom || canvas.clientWidth / canvas.width || 1) * k)); draw(); };
  const zoomLabel = h('output', {}, '');

  const showPart = () => {
    layers = layersOf(atlas, type, icon, part);
    layerList.replaceChildren(...[...layers].reverse().map((l) => h('li', {}, h('label', {},
      h('input', { type: 'checkbox', checked: !hidden.has(l.key), onchange: (e) => {
        e.target.checked ? hidden.delete(l.key) : hidden.add(l.key); draw();
      } }),
      h('span', { class: 'swatch', style: l.tint ? `background:${l.tint}` : null }),
      l.label))));
    details.replaceChildren(...layers.flatMap((l) => {
      const f = atlas.frame(l.name);
      return [h('dt', {}, l.name), h('dd', {}, `${f.w} × ${f.h} px`)];
    }));
    draw();
  };

  const load = async () => {
    status.textContent = 'Loading icon…';
    try {
      atlas = await loadIcon(type, icon, 'uhd');
      status.textContent = '';
      showPart();
    } catch (e) {
      allowRetry();
      status.replaceChildren(`${e.message}. Check your connection. `,
        h('button', { class: 'btn', onclick: load }, 'Try again'));
    }
  };

  const name = h('input', { id: 'pname', value: project.name, maxlength: 40, 'aria-label': 'Project name',
    onchange: () => {
      const v = name.value.trim() || label;
      name.value = v;
      status.textContent = store.update(project.id, { name: v }) ? 'Name saved.' : 'This browser blocked saving.';
    } });

  const parts = partsOf(type).length > 1 && h('div', { class: 'parts', role: 'group', 'aria-label': 'Body part' },
    partsOf(type).map((n) => h('button', { class: 'btn', 'aria-pressed': String(n === 1), onclick: (e) => {
      part = n;
      for (const b of e.target.parentNode.children) b.setAttribute('aria-pressed', String(b === e.target));
      if (atlas) showPart();
    } }, `Part ${n}`)));

  const zoomBar = h('div', { class: 'zoom', role: 'group', 'aria-label': 'Zoom' },
    h('button', { class: 'btn', 'aria-label': 'Zoom out', onclick: () => step(0.8) }, '−'),
    zoomLabel,
    h('button', { class: 'btn', 'aria-label': 'Zoom in', onclick: () => step(1.25) }, '+'),
    h('button', { class: 'btn', onclick: () => { zoom = 0; draw(); } }, 'Fit'));

  const view = h('div', { class: 'view editor' },
    h('header', { class: 'toolbar' }, name, h('a', { class: 'btn', href: '#/library/' + type }, 'Change icon')),
    h('section', { class: 'panel layers-panel' }, h('h2', {}, 'Layers'), layerList,
      h('p', { class: 'note' }, 'Colours are a fixed preview. Colour editing comes in Phase 3.')),
    h('section', { class: 'work' }, stage, zoomBar, parts, status),
    h('section', { class: 'panel details' }, h('h2', {}, label), details,
      h('p', { class: 'note' }, 'UHD sprites, game version 2.2.')));

  const onResize = () => { if (!view.isConnected) removeEventListener('resize', onResize); else draw(); };
  addEventListener('resize', onResize);
  store.update(project.id, {});          // opening counts as recent
  load();
  return view;
}
