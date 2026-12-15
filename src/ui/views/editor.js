// Editor: preview with game colours, draw on any layer, export a Texture Loader pack.
import { h } from '../dom.js';
import { categoryOf, validIcon, loadIcon } from '../icons.js';
import { allowRetry } from '../thumb.js';
import { createWorkspace, render, buildPack, canvas as newCanvas, DEFAULT_COLORS } from '../workspace.js';
import { stroke, floodFill } from '../paint.js';
import { clamp, parseHex, toHex } from '../../sprites/color.js';

export function editorView({ store, args, open }) {
  const project = (args[0] && store.get(args[0])) || (!args[0] && store.list()[0]) || null;
  if (!project || !validIcon(project.type, project.icon)) {
    return h('div', { class: 'view' }, h('h1', {}, 'Editor'),
      h('p', { class: 'empty' }, args[0] ? 'That project is not on this device.' : 'Choose an icon to start a project.'),
      h('a', { class: 'btn primary', href: '#/library' }, 'Choose an icon'));
  }
  const { type, icon } = project;
  const label = `${categoryOf(type).label} ${icon}`;
  const colors = { ...DEFAULT_COLORS, ...project.colors };
  const edits = { ...project.edits };
  const hidden = new Set(['glow']);
  const undo = [];
  let ws = null, part = 0, active = 'primary', tool = 'brush', size = 8, paint = '#ffffff', zoom = 0;

  const view_ = h('canvas', { class: 'art', role: 'img', 'aria-label': `${label} drawing area` });
  const stage = h('div', { class: 'canvas-area' }, view_);
  const status = h('p', { class: 'note', 'aria-live': 'polite' }, 'Loading icon…');
  const layerList = h('ul', { class: 'layers' });
  const zoomLabel = h('output', {}, '');
  const current = () => ws.parts[part];
  const layer = () => current().layers.find((l) => l.key === active);

  const layout = () => {
    const fit = Math.max(0.25, Math.min((stage.clientWidth - 24) / view_.width, (stage.clientHeight - 24) / view_.height, 8));
    const z = zoom || fit;
    view_.style.width = `${view_.width * z}px`;
    view_.style.height = `${view_.height * z}px`;
    zoomLabel.textContent = `${Math.round(z * 100)}%`;
  };
  const draw = () => { if (ws) { render(view_, current(), colors, hidden); layout(); } };

  const save = () => {
    const preview = newCanvas(1, 1);
    render(preview, ws.parts[0], colors, new Set(['glow']));
    const small = newCanvas(96, Math.round(96 * preview.height / preview.width));
    small.getContext('2d').drawImage(preview, 0, 0, small.width, small.height);
    const ok = store.update(project.id, { colors, edits, preview: small.toDataURL() });
    status.textContent = ok ? 'Saved on this device.' : 'Could not save: browser storage is full or blocked. Export before leaving.';
  };
  const commit = (l) => { edits[l.name] = l.canvas.toDataURL(); save(); };
  const remember = (l) => {
    undo.push({ l, part, had: edits[l.name], data: l.canvas.getContext('2d').getImageData(0, 0, l.canvas.width, l.canvas.height) });
    if (undo.length > 30) undo.shift();
  };

  // ---------- drawing ----------
  const point = (e) => {
    const r = view_.getBoundingClientRect();
    return { x: (e.clientX - r.left) * view_.width / r.width, y: (e.clientY - r.top) * view_.height / r.height };
  };
  let last = null, pointer = null;
  view_.addEventListener('pointerdown', (e) => {
    if (!ws || tool === 'move' || pointer !== null || e.button > 0) return;
    const l = layer();
    if (hidden.has(l.key)) { status.textContent = `Turn on "${l.label}" to draw on it.`; return; }
    e.preventDefault();
    const p = point(e);
    const ctx = l.canvas.getContext('2d');
    remember(l);
    if (tool === 'fill') {
      const { width: w, height: hh } = l.canvas;
      const img = ctx.getImageData(0, 0, w, hh);
      const rgb = [1, 3, 5].map((i) => parseInt(paint.slice(i, i + 2), 16));
      if (floodFill(img.data, w, hh, Math.floor(p.x), Math.floor(p.y), rgb)) { ctx.putImageData(img, 0, 0); draw(); commit(l); }
      else undo.pop();
      return;
    }
    pointer = e.pointerId;
    view_.setPointerCapture(pointer);
    last = p;
    stroke(ctx, p, p, { size, color: paint, erase: tool === 'eraser' });
    draw();
  });
  view_.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pointer) return;
    const p = point(e);
    stroke(layer().canvas.getContext('2d'), last, p, { size, color: paint, erase: tool === 'eraser' });
    last = p;
    draw();
  });
  const end = (e) => {
    if (e.pointerId !== pointer) return;
    pointer = null;
    commit(layer());
  };
  view_.addEventListener('pointerup', end);
  view_.addEventListener('pointercancel', end);

  // ---------- controls ----------
  const press = (group, button) => { for (const b of group.children) b.setAttribute('aria-pressed', String(b === button)); };
  const toolBar = h('div', { class: 'parts', role: 'group', 'aria-label': 'Tool' },
    [['brush', 'Brush'], ['eraser', 'Eraser'], ['fill', 'Fill'], ['move', 'Move']].map(([key, text]) =>
      h('button', { class: 'btn', 'aria-pressed': String(key === tool), onclick: (e) => {
        tool = key;
        press(toolBar, e.currentTarget);
        view_.classList.toggle('pan', key === 'move');
      } }, text)));

  const paintInput = h('input', { type: 'color', value: paint, id: 'paint', oninput: (e) => { paint = e.target.value; } });
  const swatches = ['#ffffff', '#afafaf', '#5a5a5a', '#000000'].map((c) =>
    h('button', { class: 'chip', style: `background:${c}`, 'aria-label': `Paint ${c}`, onclick: () => { paint = paintInput.value = c; } }));
  const brush = h('div', { class: 'parts' }, h('label', { for: 'paint' }, 'Paint'), paintInput, swatches,
    h('label', { class: 'size' }, 'Size', h('input', { type: 'range', min: 1, max: 40, value: size,
      oninput: (e) => { size = Number(e.target.value); } })));

  const history = h('div', { class: 'parts' },
    h('button', { class: 'btn', onclick: () => {
      const u = undo.pop();
      if (!u) { status.textContent = 'Nothing to undo.'; return; }
      u.l.canvas.getContext('2d').putImageData(u.data, 0, 0);
      if (u.had) edits[u.l.name] = u.had; else delete edits[u.l.name];
      draw(); save();
    } }, 'Undo'),
    h('button', { class: 'btn quiet', onclick: async () => {
      if (!confirm('Remove your drawing and go back to the original icon?')) return;
      for (const k of Object.keys(edits)) delete edits[k];
      undo.length = 0;
      ws = await createWorkspace(ws.atlas, type, icon);
      showPart(); save();
    } }, 'Reset icon'));

  const zoomBar = h('div', { class: 'zoom', role: 'group', 'aria-label': 'Zoom' },
    h('button', { class: 'btn', 'aria-label': 'Zoom out', onclick: () => step(0.8) }, '−'), zoomLabel,
    h('button', { class: 'btn', 'aria-label': 'Zoom in', onclick: () => step(1.25) }, '+'),
    h('button', { class: 'btn', onclick: () => { zoom = 0; layout(); } }, 'Fit'));
  function step(k) { zoom = Math.min(8, Math.max(0.25, (view_.clientWidth / view_.width || 1) * k)); layout(); }

  const colorFields = new Map();
  const colorRow = h('div', { class: 'parts' }, [['primary', 'Colour 1'], ['secondary', 'Colour 2'], ['glow', 'Glow']].map(([key, text]) =>
    colorField(key, text)));

  function syncColorField(key) {
    const field = colorFields.get(key);
    if (!field) return;
    const rgb = parseHex(colors[key]) || parseHex(DEFAULT_COLORS[key]);
    field.picker.value = toHex(rgb, false);
    field.hex.value = colors[key];
    field.rgb.forEach((input, i) => { input.value = String(rgb[i]); });
  }
  function setColor(key, value) {
    colors[key] = value;
    syncColorField(key);
    draw();
  }
  function colorField(key, text) {
    const initial = parseHex(colors[key]) || parseHex(DEFAULT_COLORS[key]);
    const picker = h('input', { type: 'color', value: colors[key], 'aria-label': `${text} colour`,
      oninput: (e) => setColor(key, e.target.value), onchange: () => ws && save() });
    const hex = h('input', { type: 'text', value: colors[key], maxlength: 9, 'aria-label': `${text} HEX colour`,
      onchange: (e) => {
        const parsed = parseHex(e.target.value);
        if (!parsed) {
          e.target.value = colors[key];
          status.textContent = `Enter a valid HEX value for ${text}.`;
          return;
        }
        setColor(key, toHex(parsed, false));
        if (ws) save();
      } });
    const rgb = ['R', 'G', 'B'].map((channel, i) => h('label', { class: 'pack-rgb-channel' }, channel,
      h('input', { type: 'number', min: 0, max: 255, value: initial[i],
        'aria-label': `${text} ${channel} value`, onchange: (e) => {
          const value = Number(e.target.value);
          if (!Number.isInteger(value) || value < 0 || value > 255) {
            syncColorField(key);
            return;
          }
          const next = parseHex(colors[key]);
          next[i] = value;
          setColor(key, toHex(next, false));
          if (ws) save();
        } })));
    colorFields.set(key, { picker, hex, rgb: rgb.map((field) => field.lastChild) });
    return h('div', { class: 'pack-colour' }, h('label', { class: 'colour' }, picker, text), hex, rgb);
  }

  const palettes = Array.isArray(project.palettes) ? project.palettes.filter((p) => p?.name && p.colors) : [];
  const paletteSelect = h('select', { 'aria-label': 'Saved colour combinations', onchange: () => {
    if (paletteSelect.value === '') return;
    const palette = palettes[Number(paletteSelect.value)];
    if (!palette) return;
    Object.assign(colors, palette.colors);
    for (const key of colorFields.keys()) syncColorField(key);
    draw();
    save();
    status.textContent = `Applied "${palette.name}".`;
  } }, h('option', { value: '' }, 'Saved combinations'));
  const refreshPalettes = () => paletteSelect.replaceChildren(
    h('option', { value: '' }, 'Saved combinations'),
    ...palettes.map((palette, i) => h('option', { value: i }, palette.name)));
  const savePalette = h('button', { class: 'btn', onclick: () => {
    const paletteName = prompt('Name this colour combination:')?.trim();
    if (!paletteName) return;
    palettes.push({ name: paletteName.slice(0, 40), colors: { ...colors } });
    if (!store.update(project.id, { palettes })) {
      palettes.pop();
      status.textContent = 'Could not save this combination in browser storage.';
      return;
    }
    refreshPalettes();
    status.textContent = `Saved "${paletteName}".`;
  } }, 'Save combination');
  refreshPalettes();

  const showPart = () => {
    const layers = current().layers;
    if (!layers.some((l) => l.key === active)) active = 'primary';
    layerList.replaceChildren(...[...layers].reverse().map((l) => h('li', {},
      h('input', { type: 'checkbox', checked: !hidden.has(l.key), 'aria-label': `Show ${l.label}`, onchange: (e) => {
        e.target.checked ? hidden.delete(l.key) : hidden.add(l.key); draw();
      } }),
      h('label', {}, h('input', { type: 'radio', name: 'layer', checked: l.key === active, onchange: () => {
        active = l.key;
        if (hidden.delete(l.key)) showPart();
      } }), l.label))));
    draw();
  };

  const exportButton = h('button', { class: 'btn primary', disabled: true, onclick: async () => {
    exportButton.disabled = true;
    status.textContent = 'Building the pack…';
    try {
      const zip = await buildPack(ws, edits, name.value);
      const url = URL.createObjectURL(new Blob([zip], { type: 'application/zip' }));
      const file = `${name.value.replace(/[^\p{L}\p{N}]+/gu, '-') || ws.base}.zip`;
      h('a', { href: url, download: file }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      status.textContent = `Downloaded ${file}.`;
    } catch (e) {
      status.textContent = `Export failed: ${e.message}`;
    }
    exportButton.disabled = false;
  } }, 'Export .zip');

  const name = h('input', { id: 'pname', value: project.name, maxlength: 40, 'aria-label': 'Project name',
    onchange: () => {
      name.value = name.value.trim() || label;
      status.textContent = store.update(project.id, { name: name.value }) ? 'Name saved.' : 'This browser blocked saving.';
    } });

  const partBar = h('div', { class: 'parts', role: 'group', 'aria-label': 'Body part', hidden: true });

  const load = async () => {
    status.textContent = 'Loading icon…';
    try {
      ws = await createWorkspace(await loadIcon(type, icon, 'uhd'), type, icon, edits);
      status.textContent = '';
      partBar.hidden = ws.parts.length < 2;
      partBar.replaceChildren(...ws.parts.map((_, i) => h('button', { class: 'btn', 'aria-pressed': String(i === 0),
        onclick: (e) => { part = i; press(partBar, e.currentTarget); showPart(); } }, `Part ${i + 1}`)));
      exportButton.disabled = false;
      showPart();
    } catch (e) {
      allowRetry();
      status.replaceChildren(`${e.message}. Check your connection. `, h('button', { class: 'btn', onclick: load }, 'Try again'));
    }
  };

  const view = h('div', { class: 'view editor' },
    h('header', { class: 'toolbar' }, name, h('a', { class: 'btn', href: '#/library/' + type }, 'Change icon'), exportButton),
    h('section', { class: 'work' }, stage, zoomBar, partBar, toolBar, brush, history, status),
    h('section', { class: 'panel layers-panel' }, h('h2', {}, 'Layers'),
      h('p', { class: 'note' }, 'The dot picks the layer you draw on. The box shows or hides it.'), layerList),
    h('section', { class: 'panel details' }, h('h2', {}, 'Preview colours'), colorRow,
      h('div', { class: 'parts palette-controls' }, paletteSelect, savePalette),
      h('p', { class: 'note' }, 'In the game, your own colours are used. Paint white on Colour 1 or 2 to take that colour; paint on Detail to keep yours.'),
      h('p', { class: 'note' }, `The .zip replaces ${label} when applied in Texture Loader.`)));

  const onResize = () => { if (!view.isConnected) removeEventListener('resize', onResize); else if (ws) layout(); };
  addEventListener('resize', onResize);
  store.update(project.id, {});
  load();
  return view;
}
