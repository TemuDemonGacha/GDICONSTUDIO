import { h } from '../dom.js';
import { adjustBrightness, cloneBitmap, drawLine, floodFill, getPixel, replaceRgbColor } from '../../sprites/bitmap.js';
import { parseHex, toHex } from '../../sprites/color.js';
import { decodePng, encodePng } from '../../sprites/png.js';
import { createHistory } from '../../sprites/history.js';
import { clampPan, createViewport, fitView, panBy, zoomAt } from '../../sprites/viewport.js';
import { updatePackAtlas, updatePackFrame } from '../texture-packs.js';

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

export function spriteEditorView({ spriteStore, packStore, args, open }) {
  let bitmap = null, meta = null, viewport = createViewport();
  let tool = 'brush', color = '#ffffff', alpha = 255, size = 1, tolerance = 0, brightness = 100;
  let selection = null, drag = null, beforeStroke = null, lastPoint = null;
  let saveQueue = Promise.resolve(), saveRevision = 0;
  const history = createHistory();
  const status = h('p', { class: 'note', 'aria-live': 'polite' }, 'Loading sprite…');
  const area = h('div', { class: 'sprite-canvas-area', 'aria-label': 'Transparent sprite canvas' });
  const canvas = h('canvas', { class: 'sprite-art', 'aria-label': 'Sprite pixel editor', role: 'img' });
  const selectionBox = h('div', { class: 'sprite-selection', hidden: true, 'aria-hidden': 'true' });
  area.append(canvas, selectionBox);
  const zoomLabel = h('output', {}, '100%');
  const colorInput = h('input', { type: 'color', value: color, 'aria-label': 'Paint colour', oninput: (e) => setColor(e.target.value) });
  const hexInput = h('input', { type: 'text', value: color, maxlength: 9, 'aria-label': 'Hex paint colour', onchange: (e) => {
    const parsed = parseHex(e.target.value);
    if (!parsed) { status.textContent = 'Enter a valid #RGB, #RRGGBB, or #RRGGBBAA colour.'; e.target.value = color; return; }
    alpha = parsed[3];
    alphaInput.value = String(alpha);
    setColor(toHex(parsed, false));
  } });
  const alphaInput = h('input', { type: 'range', min: 0, max: 255, value: alpha, 'aria-label': 'Paint opacity', oninput: (e) => {
    alpha = Number(e.target.value);
    hexInput.value = toHex([...(parseHex(color).slice(0, 3)), alpha], true);
  } });
  const toleranceInput = h('input', { type: 'range', min: 0, max: 255, value: tolerance, 'aria-label': 'Replace colour tolerance',
    oninput: (e) => { tolerance = Number(e.target.value); toleranceValue.textContent = String(tolerance); } });
  const toleranceValue = h('output', {}, String(tolerance));
  const brightnessValue = h('output', {}, `${brightness}%`);
  const brightnessInput = h('input', { type: 'range', min: 0, max: 200, value: brightness, 'aria-label': 'Spritesheet brightness',
    oninput: (e) => { brightness = Number(e.target.value); brightnessValue.textContent = `${brightness}%`; } });
  const applyBrightness = h('button', { class: 'btn', onclick: () => {
    if (!bitmap) return;
    const before = cloneBitmap(bitmap);
    const changed = adjustBrightness(bitmap, brightness, clip());
    if (!changed) { status.textContent = 'Brightness made no pixel changes.'; return; }
    markChanged(before);
    status.textContent = `Brightness applied to ${changed} pixels.`;
    save();
  } }, 'Apply brightness');
  const packPalette = h('div', { class: 'parts sprite-pack-palette', role: 'group', 'aria-label': 'Texture Pack colour palette', hidden: true });
  const undoButton = h('button', { class: 'btn', onclick: () => historyStep('undo') }, 'Undo');
  const redoButton = h('button', { class: 'btn', onclick: () => historyStep('redo') }, 'Redo');
  const nameInput = h('input', { type: 'text', maxlength: 80, 'aria-label': 'Sprite name' });
  const rgbInputs = ['R', 'G', 'B'].map((channel, i) => h('label', { class: 'rgb-channel' }, channel,
    h('input', { type: 'number', min: 0, max: 255, value: 255, 'aria-label': `${channel} paint value`, oninput: (e) => {
      const rgb = parseHex(color);
      rgb[i] = clamp(Number(e.target.value) || 0, 0, 255);
      setColor(toHex(rgb, false));
    } })));

  function setColor(next) {
    const rgb = parseHex(next);
    color = toHex(rgb, false);
    colorInput.value = color;
    hexInput.value = toHex([...rgb.slice(0, 3), alpha], true);
    rgbInputs.forEach((field, i) => { field.lastChild.value = String(rgb[i]); });
  }

  function currentColor() {
    const rgb = parseHex(color);
    return [rgb[0], rgb[1], rgb[2], alpha];
  }

  function updateHistory() {
    undoButton.disabled = !history.canUndo();
    redoButton.disabled = !history.canRedo();
  }

  function redraw() {
    if (!bitmap) return;
    if (canvas.width !== bitmap.w || canvas.height !== bitmap.h) {
      canvas.width = bitmap.w;
      canvas.height = bitmap.h;
    }
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const pixels = ctx.createImageData(bitmap.w, bitmap.h);
    pixels.data.set(bitmap.data);
    ctx.putImageData(pixels, 0, 0);
    canvas.style.width = `${bitmap.w * viewport.zoom}px`;
    canvas.style.height = `${bitmap.h * viewport.zoom}px`;
    canvas.style.left = `${viewport.x}px`;
    canvas.style.top = `${viewport.y}px`;
    zoomLabel.textContent = `${Math.round(viewport.zoom * 100)}%`;
    drawSelection();
    updateHistory();
  }

  function drawSelection() {
    if (!selection || !bitmap) { selectionBox.hidden = true; return; }
    selectionBox.hidden = false;
    selectionBox.style.left = `${viewport.x + selection.x * viewport.zoom}px`;
    selectionBox.style.top = `${viewport.y + selection.y * viewport.zoom}px`;
    selectionBox.style.width = `${selection.w * viewport.zoom}px`;
    selectionBox.style.height = `${selection.h * viewport.zoom}px`;
  }

  function fit() {
    if (!bitmap) return;
    viewport = fitView(bitmap.w, bitmap.h, area.clientWidth, area.clientHeight);
    redraw();
  }

  function screenPoint(event) {
    const rect = area.getBoundingClientRect();
    return {
      x: event.clientX - rect.left - area.clientLeft,
      y: event.clientY - rect.top - area.clientTop,
    };
  }

  function imagePoint(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: clamp(Math.floor((event.clientX - rect.left) * bitmap.w / rect.width), 0, bitmap.w - 1),
      y: clamp(Math.floor((event.clientY - rect.top) * bitmap.h / rect.height), 0, bitmap.h - 1),
    };
  }

  function clip() {
    return selection;
  }

  function markChanged(before) {
    history.record(before, bitmap);
    updateHistory();
    redraw();
  }

  async function save() {
    if (!bitmap || !meta) return;
    status.textContent = 'Saving PNG…';
    const revision = ++saveRevision;
    const snapshot = cloneBitmap(bitmap);
    const record = { id: meta.id, name: nameInput.value.trim() || 'Untitled sprite', source: meta.source };
    const persist = async () => {
      try {
        const bytes = await encodePng(snapshot);
        const saved = await spriteStore.save({ ...record, w: snapshot.w, h: snapshot.h, bytes });
        if (record.source?.kind === 'texture-pack-frame') {
          try {
            await updatePackFrame(packStore, record.source, snapshot);
          } catch (error) {
            if (revision === saveRevision) status.textContent = `Sprite saved, but Texture Pack update failed: ${error.message}`;
            return;
          }
        } else if (record.source?.kind === 'texture-pack-atlas') {
          try {
            await updatePackAtlas(packStore, record.source, snapshot);
          } catch (error) {
            if (revision === saveRevision) status.textContent = `Sprite saved, but spritesheet update failed: ${error.message}`;
            return;
          }
        }
        if (revision === saveRevision) {
          meta = saved;
          status.textContent = record.source?.kind === 'texture-pack-frame'
            ? `Saved ${meta.name} and updated its Texture Pack.`
            : record.source?.kind === 'texture-pack-atlas'
              ? `Saved ${meta.name} and updated the Texture Pack spritesheet.`
            : `Saved ${meta.name} · ${meta.w} × ${meta.h} px.`;
        }
      } catch (error) {
        if (revision === saveRevision) status.textContent = `Could not save sprite: ${error.message}`;
      }
    };
    saveQueue = saveQueue.then(persist, persist);
    await saveQueue;
  }

  function historyStep(direction) {
    if (!bitmap) return;
    const next = history[direction](bitmap);
    if (!next) return;
    bitmap = next;
    redraw();
    save();
  }

  function finishSelection(p) {
    const x = Math.min(drag.start.x, p.x), y = Math.min(drag.start.y, p.y);
    const right = Math.max(drag.start.x, p.x), bottom = Math.max(drag.start.y, p.y);
    selection = { x, y, w: right - x + 1, h: bottom - y + 1 };
    drag = null;
    redraw();
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (!bitmap || event.button > 0) return;
    event.preventDefault();
    const p = imagePoint(event), screen = screenPoint(event);
    if (tool === 'move') {
      drag = { kind: 'pan', screen };
    } else if (tool === 'select') {
      drag = { kind: 'select', start: { x: clamp(p.x, 0, bitmap.w - 1), y: clamp(p.y, 0, bitmap.h - 1) } };
      selection = null;
    } else if (tool === 'picker') {
      const picked = getPixel(bitmap, p.x, p.y);
      if (picked) {
        alpha = picked[3];
        alphaInput.value = String(alpha);
        setColor(toHex(picked, false));
      }
      return;
    } else if (tool === 'replace') {
      const picked = getPixel(bitmap, p.x, p.y);
      if (!picked) return;
      const before = cloneBitmap(bitmap);
      const changed = replaceRgbColor(bitmap, picked, currentColor(), tolerance, clip());
      if (changed) {
        markChanged(before);
        status.textContent = `Recoloured ${changed} pixels; transparency was preserved.`;
        save();
      } else {
        status.textContent = 'No matching pixels to recolour.';
      }
      return;
    } else {
      beforeStroke = cloneBitmap(bitmap);
      if (tool === 'fill') {
        const changed = floodFill(bitmap, p.x, p.y, currentColor(), { clip: clip() });
        if (changed) { markChanged(beforeStroke); save(); } else beforeStroke = null;
        return;
      }
      drag = { kind: 'paint', pointerId: event.pointerId };
      lastPoint = p;
      paintAt(p, p);
    }
    canvas.setPointerCapture(event.pointerId);
  });

  function paintAt(from, to) {
    if (tool === 'eraser') drawLine(bitmap, from.x, from.y, to.x, to.y, size, [0, 0, 0, 0], { clip: clip() });
    else drawLine(bitmap, from.x, from.y, to.x, to.y, size, currentColor(), { clip: clip() });
    redraw();
  }

  canvas.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const p = imagePoint(event);
    if (drag.kind === 'pan') {
      const screen = screenPoint(event);
      viewport = clampPan(panBy(viewport, screen.x - drag.screen.x, screen.y - drag.screen.y),
        bitmap.w, bitmap.h, area.clientWidth, area.clientHeight);
      drag.screen = screen;
      redraw();
    } else if (drag.kind === 'select') {
      const x = clamp(p.x, 0, bitmap.w - 1), y = clamp(p.y, 0, bitmap.h - 1);
      const a = drag.start;
      selection = { x: Math.min(a.x, x), y: Math.min(a.y, y), w: Math.abs(x - a.x) + 1, h: Math.abs(y - a.y) + 1 };
      drawSelection();
    } else if (drag.kind === 'paint') {
      paintAt(lastPoint, p);
      lastPoint = p;
    }
  });

  const endPointer = (event) => {
    if (!drag) return;
    if (drag.kind === 'select') finishSelection(imagePoint(event));
    else if (drag.kind === 'paint') {
      markChanged(beforeStroke);
      beforeStroke = null;
      lastPoint = null;
      save();
    }
    drag = null;
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  area.addEventListener('wheel', (event) => {
    if (!bitmap) return;
    event.preventDefault();
    const p = screenPoint(event);
    viewport = clampPan(zoomAt(viewport, Math.exp(-event.deltaY * 0.0015), p.x, p.y),
      bitmap.w, bitmap.h, area.clientWidth, area.clientHeight);
    redraw();
  }, { passive: false });

  const tools = [['brush', 'Pencil'], ['eraser', 'Eraser'], ['fill', 'Fill'], ['replace', 'Replace colour'],
    ['select', 'Select'], ['picker', 'Eyedropper'], ['move', 'Pan']]
    .map(([key, label]) => h('button', { class: 'btn', 'aria-pressed': String(tool === key), onclick: (event) => {
      tool = key;
      for (const button of tools) button.setAttribute('aria-pressed', String(button === event.currentTarget));
      canvas.classList.toggle('is-panning', key === 'move');
    } }, label));

  const exportPng = h('button', { class: 'btn', onclick: async () => {
    try {
      const bytes = await encodePng(bitmap);
      const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
      const link = h('a', { href: url, download: `${(nameInput.value.trim() || 'sprite').replace(/[^\p{L}\p{N}._-]+/gu, '-')}.png` });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      status.textContent = 'PNG exported without changing its transparency.';
    } catch (error) {
      status.textContent = `Could not export PNG: ${error.message}`;
    }
  } }, 'Export PNG');

  const saveButton = h('button', { class: 'btn primary', onclick: save }, 'Save sprite');
  const selectionButton = h('button', { class: 'btn quiet', onclick: () => { selection = null; redraw(); } }, 'Clear selection');
  const backLink = h('a', { class: 'btn', href: '#/sprites' }, 'All sprites');
  const controls = h('div', { class: 'sprite-controls' },
    h('div', { class: 'parts', role: 'group', 'aria-label': 'Sprite tools' }, tools),
    h('div', { class: 'parts sprite-colours' }, h('label', {}, 'Colour', colorInput), hexInput, rgbInputs,
      h('label', {}, 'Opacity', alphaInput),
      h('label', { class: 'size' }, 'Replace tolerance', toleranceInput, toleranceValue),
      h('label', { class: 'size' }, 'Brush size', h('input', { type: 'range', min: 1, max: 64, value: size, oninput: (e) => { size = Number(e.target.value); } })),
      h('label', { class: 'size' }, 'Brightness', brightnessInput, brightnessValue), applyBrightness),
    packPalette,
    h('div', { class: 'parts', role: 'group', 'aria-label': 'Canvas controls' },
      h('button', { class: 'btn', onclick: () => { viewport = zoomAt(viewport, 0.8, area.clientWidth / 2, area.clientHeight / 2); redraw(); } }, '−'),
      zoomLabel,
      h('button', { class: 'btn', onclick: () => { viewport = zoomAt(viewport, 1.25, area.clientWidth / 2, area.clientHeight / 2); redraw(); } }, '+'),
      h('button', { class: 'btn', onclick: fit }, 'Fit'),
      undoButton, redoButton, selectionButton));

  const load = async () => {
    try {
      const record = await spriteStore.load(args[0]);
      if (!record) throw new Error('This sprite is not saved in this browser.');
      meta = record.meta;
      bitmap = await decodePng(record.bytes);
      nameInput.value = meta.name;
      if (meta.source?.kind === 'texture-pack-frame' || meta.source?.kind === 'texture-pack-atlas') {
        backLink.href = `#/pack/${meta.source.packId}`;
        backLink.textContent = 'Back to Texture Pack';
        const pack = await packStore.load(meta.source.packId);
        packPalette.hidden = false;
        if (pack?.palette?.length) {
          packPalette.replaceChildren(h('strong', {}, 'Pack colours'),
            ...pack.palette.map((entry) => h('button', {
              class: 'chip pack-palette-chip',
              style: `background:${entry.hex}`,
              title: `${entry.name} · ${entry.hex}`,
              'aria-label': `Use ${entry.name} (${entry.hex})`,
              onclick: () => { alpha = 255; alphaInput.value = '255'; setColor(entry.hex); },
            }, entry.name)));
        } else {
          packPalette.replaceChildren(h('span', { class: 'note' }, 'No saved colours yet. Add them in the Texture Pack settings.'));
        }
      }
      if (meta.source?.kind === 'texture-pack-atlas') saveButton.textContent = 'Save spritesheet';
      fit();
      status.textContent = `${meta.w} × ${meta.h} px.`;
      nameInput.onchange = () => { meta.name = nameInput.value.trim() || 'Untitled sprite'; save(); };
    } catch (error) {
      status.textContent = error.message;
    }
  };

  addEventListener('resize', () => { if (area.isConnected && bitmap) fit(); });
  load();
  return h('div', { class: 'view sprite-editor' },
    h('header', { class: 'toolbar' }, nameInput,
      backLink, saveButton, exportPng),
    controls, area, status);
}
