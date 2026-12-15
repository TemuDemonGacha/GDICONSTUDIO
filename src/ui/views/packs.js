import { h } from '../dom.js';
import { makeZip, readZip } from '../zip.js';
import { parseHex, toHex } from '../../sprites/color.js';
import {
  addPngFrame, applyPackBrightness, applyPackRecolors, createPackFiles, inspectTexturePack, openPackAtlas, openPackFrame,
  packAtlases, previewPackAtlas, savePackPalette, savePackRecolors, suggestPackRecolors,
} from '../texture-packs.js';

const encoder = new TextEncoder();

function colorInputs(label, initial, onCommit) {
  let value = initial;
  const picker = h('input', { type: 'color', value, 'aria-label': `${label} colour picker` });
  const hex = h('input', { type: 'text', value, maxlength: 9, 'aria-label': `${label} HEX colour` });
  const rgb = ['R', 'G', 'B'].map((channel, i) => h('label', { class: 'pack-rgb-channel' }, channel,
    h('input', { type: 'number', min: 0, max: 255, value: parseHex(value)[i],
      'aria-label': `${label} ${channel} value` })));
  const fields = rgb.map((field) => field.lastChild);
  function sync(next, commit = false) {
    const parsed = parseHex(next);
    if (!parsed) {
      picker.value = value;
      hex.value = value;
      fields.forEach((field, i) => { field.value = String(parseHex(value)[i]); });
      return;
    }
    value = toHex(parsed, false);
    picker.value = value;
    hex.value = value;
    fields.forEach((field, i) => { field.value = String(parsed[i]); });
    if (commit) onCommit(value);
  }
  picker.oninput = () => sync(picker.value);
  picker.onchange = () => onCommit(value);
  hex.onchange = () => sync(hex.value, true);
  fields.forEach((field, i) => {
    field.onchange = () => {
      const channel = Number(field.value);
      if (!field.value || !Number.isInteger(channel) || channel < 0 || channel > 255) {
        sync(value);
        return;
      }
      const parsed = parseHex(value);
      parsed[i] = channel;
      sync(toHex(parsed, false), true);
    };
  });
  return {
    element: h('div', { class: 'pack-palette-color' }, picker, hex, rgb),
    get value() { return value; },
  };
}

export function packsView({ packStore, spriteStore, open }) {
  const status = h('p', { class: 'note', 'aria-live': 'polite' }, 'Loading Texture Packs…');
  const list = h('ul', { class: 'sprite-list' });
  const upload = h('input', { type: 'file', accept: '.zip,application/zip', 'aria-label': 'Import Texture Pack ZIP', onchange: importPack });
  const name = h('input', { type: 'text', maxlength: 60, value: 'My Texture Pack', 'aria-label': 'New pack name' });
  const packId = h('input', { type: 'text', maxlength: 80, value: 'gdpackstudio.custom-pack', 'aria-label': 'New pack identifier' });
  const author = h('input', { type: 'text', maxlength: 60, placeholder: 'Author', 'aria-label': 'New pack author' });

  async function importPack() {
    const file = upload.files?.[0];
    if (!file) return;
    status.textContent = `Reading ${file.name}…`;
    try {
      const entries = await readZip(new Uint8Array(await file.arrayBuffer()));
      const details = inspectTexturePack(entries);
      const saved = await packStore.save({
        meta: {
          name: details.name, packId: details.packId, author: details.author,
          manifestPath: details.manifestPath, root: details.root, warnings: details.warnings,
        },
        files: details.files, frames: details.frames, atlases: details.atlases,
        root: details.root, manifestPath: details.manifestPath,
      });
      status.textContent = `Imported ${details.name}: ${details.frames.length} sprite frames.`;
      open(`#/pack/${saved.meta.id}`);
    } catch (error) {
      status.textContent = `Could not import Texture Pack: ${error.message}`;
    } finally {
      upload.value = '';
    }
  }

  async function createPack(event) {
    event.preventDefault();
    const title = name.value.trim(), id = packId.value.trim(), authorName = author.value.trim();
    if (!title) { status.textContent = 'Enter a name for the Texture Pack.'; return; }
    if (!/^[a-z0-9][a-z0-9._-]{1,79}$/i.test(id)) {
      status.textContent = 'Pack identifier must be 2–80 letters, numbers, dots, underscores or hyphens.';
      return;
    }
    try {
      if ((await packStore.list()).some((savedPack) => savedPack.packId === id)) {
        status.textContent = `A Texture Pack with ID "${id}" is already saved here.`;
        return;
      }
      const files = createPackFiles({ name: title, id, author: authorName || 'Unknown' });
      const saved = await packStore.save({
        meta: { name: title, packId: id, author: authorName || 'Unknown', manifestPath: 'pack.json', root: '' },
        files, frames: [], root: '', manifestPath: 'pack.json',
      });
      open(`#/pack/${saved.meta.id}`);
    } catch (error) {
      status.textContent = `Could not create Texture Pack: ${error.message}`;
    }
  }

  async function refresh() {
    try {
      const packs = await packStore.list();
      list.replaceChildren(...packs.map((pack) => h('li', { class: 'sprite-row' },
        h('span', { class: 'sprite-swatch pack-swatch', 'aria-hidden': 'true' }),
        h('span', { class: 'sprite-meta' }, h('strong', {}, pack.name),
          h('small', {}, `${pack.packId || 'No package ID'} · ${pack.frameCount} frames`)),
        h('a', { class: 'btn', href: `#/pack/${pack.id}` }, 'Open'),
        h('button', { class: 'btn', onclick: async () => exportPack(pack.id) }, 'Export ZIP'),
        h('button', { class: 'btn quiet', onclick: async () => {
          if (!confirm(`Delete "${pack.name}"?`)) return;
          const sprites = await spriteStore.list();
          await Promise.all(sprites.filter((sprite) => sprite.source?.packId === pack.id)
            .map((sprite) => spriteStore.remove(sprite.id)));
          await packStore.remove(pack.id);
          await refresh();
        } }, 'Delete'))));
      status.textContent = packs.length
        ? `${packs.length} Texture Pack project${packs.length === 1 ? '' : 's'} · ${await packStore.isPersistent() ? 'saved in this browser' : 'session-only storage is active'}`
        : 'No Texture Packs yet. Import a ZIP or create a new pack.';
    } catch (error) {
      status.textContent = `Could not load Texture Packs: ${error.message}`;
    }
  }

  async function exportPack(id) {
    try {
      const pack = await packStore.load(id);
      if (!pack) throw new Error('Texture Pack not found.');
      const bytes = makeZip(pack.files);
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
      const filename = `${(pack.meta.name || 'texture-pack').replace(/[^\p{L}\p{N}._-]+/gu, '-')}.zip`;
      h('a', { href: url, download: filename }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      status.textContent = `Exported ${filename}.`;
    } catch (error) {
      status.textContent = `Could not export Texture Pack: ${error.message}`;
    }
  }

  const createForm = h('form', { class: 'pack-create', onsubmit: createPack },
    h('label', {}, 'Pack name', name), h('label', {}, 'Package ID', packId), h('label', {}, 'Author', author),
    h('button', { class: 'btn primary' }, 'Create new pack'));
  refresh();
  return h('div', { class: 'view packs' },
    h('header', {}, h('h1', {}, 'Texture Packs'), h('p', { class: 'note' }, 'Import, edit, create and export Geode Texture Loader packs. Original files are retained unless you edit them.')),
    h('section', { class: 'panel' }, h('h2', {}, 'Import an existing pack'), upload),
    h('section', { class: 'panel' }, h('h2', {}, 'Create from scratch'), createForm),
    h('section', { class: 'panel', 'aria-labelledby': 'saved-packs' }, h('h2', { id: 'saved-packs' }, 'Your packs'), status, list));
}

export function packView({ packStore, spriteStore, args, open }) {
  let pack = null, shown = 0, filterText = '';
  let palette = [], savedPalette = [], paletteSaveQueue = Promise.resolve(), paletteRevision = 0;
  let recolors = [], savedRecolors = [], recolorSaveQueue = Promise.resolve(), recolorRevision = 0;
  const PAGE = 80;
  const status = h('p', { class: 'note', 'aria-live': 'polite' }, 'Loading Texture Pack…');
  const name = h('input', { type: 'text', maxlength: 60, 'aria-label': 'Texture Pack name' });
  const packId = h('input', { type: 'text', maxlength: 80, 'aria-label': 'Package ID' });
  const author = h('input', { type: 'text', maxlength: 60, 'aria-label': 'Texture Pack author' });
  const filter = h('input', { type: 'search', placeholder: 'Filter frame names', 'aria-label': 'Filter sprite frames',
    oninput: (event) => { filterText = event.target.value.trim().toLowerCase(); shown = 0; renderFrames(); } });
  const list = h('ul', { class: 'sprite-list pack-frames', 'aria-label': 'Texture Pack sprite frames' });
  const atlasList = h('ul', { class: 'sprite-list pack-atlases', 'aria-label': 'Texture Pack spritesheets' });
  const resourceList = h('ul', { class: 'sprite-list pack-resources', 'aria-label': 'All Texture Pack resources' });
  const paletteList = h('ul', { class: 'pack-palette-list', 'aria-label': 'Custom Texture Pack colours' });
  const recolorList = h('ul', { class: 'pack-palette-list', 'aria-label': 'Texture Pack colour replacements' });
  const more = h('button', { class: 'btn', onclick: () => { shown += PAGE; renderFrames(); } }, 'Show more');
  const frameName = h('input', { type: 'text', maxlength: 120, placeholder: 'player_01_001.png', 'aria-label': 'Sprite frame filename' });
  const pngFile = h('input', { type: 'file', accept: 'image/png,.png', 'aria-label': 'PNG sprite to add', onchange: addFrame });
  const newColorName = h('input', { type: 'text', maxlength: 40, placeholder: 'Ocean blue', 'aria-label': 'New palette colour name' });
  const newColorFields = colorInputs('New palette colour', '#35a7ff', () => {});
  const packBrightnessValue = h('output', {}, '100%');
  const packBrightnessInput = h('input', { type: 'range', min: 0, max: 200, value: 100,
    'aria-label': 'Texture Pack global brightness',
    oninput: (event) => { packBrightnessValue.textContent = `${event.target.value}%`; queuePreview(); } });
  let previewTimer = 0, previewRequest = 0, detectionRequest = 0;
  const previewSheet = h('select', { 'aria-label': 'Preview GameSheet03 or GameSheet04',
    onchange: () => prepareRecolors(true) });
  const previewImage = h('img', { class: 'pack-atlas-preview', alt: 'Texture Pack menu sheet preview', hidden: true });
  const previewStatus = h('p', { class: 'note', 'aria-live': 'polite' }, 'Preview GameSheet03 or GameSheet04 from an imported Texture Pack.');
  let previewUrl = null;

  function persistPalette(next) {
    const revision = ++paletteRevision;
    const snapshot = next.map((entry) => ({ ...entry }));
    palette = snapshot;
    pack = { ...pack, palette: snapshot };
    paletteSaveQueue = paletteSaveQueue.catch(() => {}).then(async () => {
      try {
        const saved = await savePackPalette(packStore, pack.meta.id, snapshot);
        savedPalette = saved.palette;
        if (revision === paletteRevision) {
          pack = saved;
          status.textContent = 'Custom Texture Pack colours saved.';
        }
      } catch (error) {
        if (revision === paletteRevision) {
          palette = savedPalette;
          pack = { ...pack, palette: savedPalette };
          renderPalette();
        }
        status.textContent = `Could not save palette: ${error.message}`;
      }
    });
    return paletteSaveQueue;
  }

  function renderPalette() {
    paletteList.replaceChildren(...palette.map((entry, index) => h('li', { class: 'pack-palette-row' },
      h('input', { type: 'text', value: entry.name, maxlength: 40, 'aria-label': `Name for ${entry.name}`,
        onchange: (event) => {
          const next = [...palette];
          next[index] = { ...entry, name: event.target.value.trim() };
          persistPalette(next);
        } }),
      colorInputs(entry.name, entry.hex, (hex) => {
        const next = [...palette];
        next[index] = { ...entry, hex };
        persistPalette(next);
      }).element,
      h('button', { class: 'btn quiet', 'aria-label': `Remove ${entry.name}`, onclick: () => {
        persistPalette(palette.filter((_, i) => i !== index));
        renderPalette();
      } }, 'Remove'))));
    if (!palette.length) paletteList.replaceChildren(h('li', { class: 'empty' }, 'Add custom colours for this pack. They will be available in the sprite editor.'));
  }

  function persistRecolors(next) {
    const revision = ++recolorRevision;
    const snapshot = next.map((entry) => ({ ...entry }));
    recolors = snapshot;
    pack = { ...pack, recolors: snapshot };
    recolorSaveQueue = recolorSaveQueue.catch(() => {}).then(async () => {
      try {
        const saved = await savePackRecolors(packStore, pack.meta.id, snapshot);
        if (revision === recolorRevision) {
          pack = saved;
          savedRecolors = saved.recolors;
          status.textContent = 'Colour replacement rules saved with this project.';
        }
      } catch (error) {
        if (revision === recolorRevision) {
          recolors = savedRecolors;
          pack = { ...pack, recolors: savedRecolors };
          renderRecolors();
        }
        status.textContent = `Could not save colour replacement rules: ${error.message}`;
      }
    });
    return recolorSaveQueue;
  }

  function renderRecolors() {
    recolorList.replaceChildren(...recolors.map((entry, index) => h('li', { class: 'pack-palette-row' },
      h('strong', {}, entry.name),
      h('span', { class: 'recolor-source', title: `Original colour ${entry.from}` },
        h('span', { class: 'recolor-swatch', style: `background:${entry.from}` }),
        h('code', {}, entry.from)),
      h('span', { class: 'note' }, '→'),
      colorInputs(`${entry.name} target`, entry.to, (to) => {
        const next = [...recolors];
        next[index] = { ...recolors[index], to };
        persistRecolors(next);
        queuePreview();
      }).element,
      h('button', { class: 'btn quiet', 'aria-label': `Remove ${entry.name} replacement`, onclick: () => {
        persistRecolors(recolors.filter((_, i) => i !== index));
        renderRecolors();
      } }, 'Remove'))));
    if (!recolors.length) recolorList.replaceChildren(h('li', { class: 'empty' }, 'Select a sheet and prepare its colours to create the ready-to-edit colour list.'));
  }

  async function prepareRecolors(force = false) {
    if (!pack || !previewSheet.value || (recolors.length && !force)) return;
    const request = ++detectionRequest;
    previewStatus.textContent = 'Detecting the most-used colours in this sheet…';
    try {
      const suggestions = await suggestPackRecolors(packStore, pack.meta.id, previewSheet.value);
      if (request !== detectionRequest) return;
      if (!suggestions.length) {
        recolors = [];
        renderRecolors();
        previewStatus.textContent = 'This image has no visible colours to prepare.';
        return;
      }
      await persistRecolors(suggestions);
      if (request !== detectionRequest) return;
      renderRecolors();
      previewStatus.textContent = `${suggestions.length} common colours prepared. Change only the destination colours, then preview or apply.`;
      queuePreview();
    } catch (error) {
      if (request === detectionRequest) previewStatus.textContent = `Could not prepare colours: ${error.message}`;
    }
  }

  function queuePreview() {
    clearTimeout(previewTimer);
    if (!previewSheet.value) return;
    previewTimer = setTimeout(() => showPreview(), 180);
  }

  async function applyRecolors() {
    if (!recolors.length) { status.textContent = 'Add at least one colour replacement rule first.'; return; }
    await recolorSaveQueue;
    status.textContent = 'Recolouring PNG files in this Texture Pack…';
    try {
      const result = await applyPackRecolors(packStore, pack.meta.id, recolors);
      pack = await packStore.load(pack.meta.id);
      renderResources();
      renderAtlases();
      status.textContent = result.changedFiles
        ? `Recoloured ${result.changedPixels} pixels across ${result.changedFiles} PNG file(s); PLIST and other files were preserved.`
        : 'No PNG pixels matched these colour rules.';
    } catch (error) {
      status.textContent = `Could not recolour Texture Pack: ${error.message}`;
    }
  }

  async function applyGlobalBrightness() {
    if (!pack) return;
    status.textContent = `Applying ${packBrightnessInput.value}% brightness to pack PNGs…`;
    try {
      const result = await applyPackBrightness(packStore, pack.meta.id, Number(packBrightnessInput.value));
      pack = await packStore.load(pack.meta.id);
      renderResources();
      renderAtlases();
      status.textContent = result.changedFiles
        ? `Adjusted ${result.changedPixels} pixels across ${result.changedFiles} PNG file(s); transparency and PLIST files were preserved.`
        : 'Brightness made no pixel changes.';
    } catch (error) {
      status.textContent = `Could not adjust Texture Pack brightness: ${error.message}`;
    }
  }

  async function showPreview() {
    if (!pack || !previewSheet.value) return;
    const request = ++previewRequest;
    previewStatus.textContent = 'Rendering preview with current colour rules and brightness…';
    try {
      await recolorSaveQueue;
      const bytes = await previewPackAtlas(packStore, pack.meta.id, previewSheet.value, recolors,
        Number(packBrightnessInput.value));
      if (request !== previewRequest) return;
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
      previewImage.src = previewUrl;
      previewImage.hidden = false;
      previewStatus.textContent = `Preview only: ${previewSheet.value}. Apply the changes to save them in the pack.`;
    } catch (error) {
      if (request === previewRequest) previewStatus.textContent = `Could not render preview: ${error.message}`;
    }
  }

  function renderPreviewOptions() {
    const images = pack.files.filter((file) => /\.png$/i.test(file.name));
    const gameSheets = images.filter((file) => /(?:^|\/)GJ_GameSheet0[34](?:-(?:uhd|hd|sd))?\.png$/i.test(file.name));
    const choices = gameSheets.length ? gameSheets : images;
    previewSheet.replaceChildren(...choices.map((file) => h('option', { value: file.name }, file.name)));
    const preferred = choices.find((file) => /GameSheet03/i.test(file.name))
      || choices.find((file) => /GameSheet04/i.test(file.name)) || choices[0];
    if (preferred) {
      previewSheet.value = preferred.name;
      previewButton.disabled = false;
      void prepareRecolors().then(() => {
        if (recolors.length) queuePreview();
      });
    } else {
      previewStatus.textContent = 'Import a pack with PNG images to prepare colours and preview changes.';
      previewButton.disabled = true;
      previewImage.hidden = true;
    }
  }

  async function addPaletteColor() {
    const colorName = newColorName.value.trim();
    if (!colorName) { status.textContent = 'Enter a name for this colour.'; return; }
    if (palette.some((entry) => entry.name.toLowerCase() === colorName.toLowerCase())) {
      status.textContent = `The palette already contains "${colorName}".`;
      return;
    }
    if (!parseHex(newColorFields.value)) { status.textContent = 'Enter a valid HEX or RGB colour.'; return; }
    await persistPalette([...palette, { name: colorName.slice(0, 40), hex: newColorFields.value }]);
    newColorName.value = '';
    renderPalette();
  }

  function filteredFrames() {
    return (pack?.frames || []).filter((frame) => frame.name.toLowerCase().includes(filterText));
  }

  function renderFrames() {
    if (!pack) return;
    const matches = filteredFrames();
    const visible = matches.slice(0, shown + PAGE);
    list.replaceChildren(...visible.slice(shown).map((frame) => h('li', { class: 'sprite-row' },
      h('span', { class: 'sprite-meta' }, h('strong', {}, frame.name),
        h('small', {}, `${frame.variants[0].width} × ${frame.variants[0].height} px · ${frame.variants.length} resolution${frame.variants.length === 1 ? '' : 's'}`)),
      h('button', { class: 'btn', onclick: async () => {
        try {
          const sprite = await openPackFrame(packStore, spriteStore, pack.meta.id, frame.name);
          open(`#/sprite/${sprite.id}`);
        } catch (error) {
          status.textContent = `Could not open ${frame.name}: ${error.message}`;
        }
      } }, 'Edit sprite'))));
    shown = visible.length;
    more.hidden = shown >= matches.length;
    if (!matches.length) list.replaceChildren(h('li', { class: 'empty' }, 'No matching frames in this pack.'));
  }

  function renderAtlases() {
    if (!pack) return;
    atlasList.replaceChildren(...packAtlases(pack).map((atlas) => h('li', { class: 'sprite-row' },
      h('span', { class: 'sprite-meta' }, h('strong', {}, atlas.atlasPath),
        h('small', {}, `${atlas.width && atlas.height ? `${atlas.width} × ${atlas.height} px · ` : ''}${atlas.frameCount} frames · ${atlas.plistPath}`)),
      h('button', { class: 'btn', onclick: async () => {
        try {
          const sheet = await openPackAtlas(packStore, spriteStore, pack.meta.id, atlas.atlasPath);
          open(`#/sprite/${sheet.id}`);
        } catch (error) {
          status.textContent = `Could not open spritesheet ${atlas.atlasPath}: ${error.message}`;
        }
      } }, 'Draw on spritesheet'))));
  }

  function renderResources() {
    if (!pack) return;
    resourceList.replaceChildren(...pack.files.map((file) => {
      const isPng = /\.png$/i.test(file.name);
      const lowerName = file.name.toLowerCase();
      return h('li', { class: 'sprite-row' },
        h('span', { class: 'sprite-meta' }, h('strong', {}, file.name),
          h('small', {}, `${isPng ? 'PNG image' : lowerName.endsWith('.plist') ? 'PLIST metadata' : lowerName.endsWith('.json') ? 'JSON metadata' : 'Pack resource'} · ${file.data.byteLength.toLocaleString()} bytes`)),
        isPng
          ? h('button', { class: 'btn', onclick: async () => {
            try {
              const image = await openPackAtlas(packStore, spriteStore, pack.meta.id, file.name);
              open(`#/sprite/${image.id}`);
            } catch (error) {
              status.textContent = `Could not open ${file.name}: ${error.message}`;
            }
          } }, 'Edit PNG')
          : h('button', { class: 'btn quiet', onclick: () => {
            const type = lowerName.endsWith('.json') ? 'application/json'
              : lowerName.endsWith('.plist') ? 'application/xml' : 'application/octet-stream';
            const url = URL.createObjectURL(new Blob([file.data], { type }));
            const filename = file.name.split('/').at(-1);
            h('a', { href: url, download: filename }).click();
            setTimeout(() => URL.revokeObjectURL(url), 60000);
          } }, 'Download'));
    }));
    if (!pack.files.length) resourceList.replaceChildren(h('li', { class: 'empty' }, 'This pack has no resources yet.'));
  }

  async function addFrame() {
    const file = pngFile.files?.[0];
    if (!file || !pack) return;
    const safeName = frameName.value.trim() || file.name;
    status.textContent = `Adding ${safeName}…`;
    try {
      await addPngFrame(packStore, pack.meta.id, safeName, new Uint8Array(await file.arrayBuffer()));
      pack = await packStore.load(pack.meta.id);
      frameName.value = '';
      filter.value = '';
      filterText = '';
      shown = 0;
      renderAtlases();
      renderResources();
      renderPreviewOptions();
      renderFrames();
      status.textContent = `Added ${safeName} to the pack.`;
    } catch (error) {
      status.textContent = `Could not add sprite: ${error.message}`;
    } finally {
      pngFile.value = '';
    }
  }

  async function saveManifest() {
    if (!pack) return;
    const nextName = name.value.trim(), nextId = packId.value.trim();
    if (!nextName || !/^[a-z0-9][a-z0-9._-]{1,79}$/i.test(nextId)) {
      status.textContent = 'Enter a pack name and a valid package ID (2–80 letters, digits, dots, underscores or hyphens).';
      return;
    }
    try {
      if ((await packStore.list()).some((savedPack) => savedPack.id !== pack.meta.id && savedPack.packId === nextId)) {
        status.textContent = `A different Texture Pack already uses ID "${nextId}".`;
        return;
      }
      const manifestFile = pack.files.find((file) => file.name === pack.manifestPath);
      const manifest = JSON.parse(decoder.decode(manifestFile.data));
      manifest.name = nextName;
      manifest.id = nextId;
      manifest.author = author.value.trim() || 'Unknown';
      const files = pack.files.map((file) => file.name === pack.manifestPath
        ? { ...file, data: encoder.encode(`${JSON.stringify(manifest, null, 2)}\n`) } : file);
      pack = await packStore.save({
        ...pack, files, meta: { ...pack.meta, name: nextName, packId: nextId, author: manifest.author },
      });
      status.textContent = 'Texture Pack details saved.';
    } catch (error) {
      status.textContent = `Could not save pack details: ${error.message}`;
    }
  }

  async function exportPack() {
    try {
      const bytes = makeZip(pack.files);
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
      const filename = `${(pack.meta.name || 'texture-pack').replace(/[^\p{L}\p{N}._-]+/gu, '-')}.zip`;
      h('a', { href: url, download: filename }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      status.textContent = `Exported ${filename}.`;
    } catch (error) {
      status.textContent = `Could not export Texture Pack: ${error.message}`;
    }
  }

  const load = async () => {
    try {
      pack = await packStore.load(args[0]);
      if (!pack) throw new Error('This Texture Pack project is not saved in this browser.');
      palette = (pack.palette || []).map((entry) => ({ ...entry }));
      savedPalette = palette;
      recolors = (pack.recolors || []).map((entry) => ({ ...entry }));
      savedRecolors = recolors;
      name.value = pack.meta.name;
      packId.value = pack.meta.packId;
      author.value = pack.meta.author;
      name.onchange = saveManifest;
      packId.onchange = saveManifest;
      author.onchange = saveManifest;
      renderAtlases();
      renderResources();
      renderFrames();
      renderPalette();
      renderRecolors();
      renderPreviewOptions();
      status.textContent = `${pack.meta.frameCount} sprites · ${pack.files.length} files in the pack.`;
      if (pack.meta.warnings?.length) status.textContent += ` ${pack.meta.warnings.length} plist/atlas warning(s).`;
    } catch (error) {
      status.textContent = error.message;
    }
  };

  const exportButton = h('button', { class: 'btn primary', onclick: exportPack }, 'Export ZIP');
  const details = h('section', { class: 'panel pack-details' },
    h('h2', {}, 'Pack details'),
    h('label', {}, 'Name', name), h('label', {}, 'Package ID', packId), h('label', {}, 'Author', author),
    h('button', { class: 'btn', onclick: saveManifest }, 'Save details'));
  const addForm = h('section', { class: 'panel' }, h('h2', {}, 'Add a PNG sprite'),
    h('div', { class: 'pack-add' }, frameName, pngFile));
  const atlasSection = h('section', { class: 'panel' }, h('h2', {}, 'Spritesheets'), atlasList);
  const resourceSection = h('section', { class: 'panel' },
    h('h2', {}, 'All pack resources'),
    h('p', { class: 'note' }, 'Every PNG can be opened and edited here. Pack-wide colour and brightness operations affect all PNGs, including images not indexed by a PLIST; other files are preserved and downloadable.'),
    resourceList);
  const paletteSection = h('section', { class: 'panel pack-palette' },
    h('h2', {}, 'Custom colours'),
    h('p', { class: 'note' }, 'Create your own named HEX/RGB colours. Select them in the sprite editor to paint and save them into this Texture Pack.'),
    h('div', { class: 'pack-palette-add' }, newColorName, newColorFields.element,
      h('button', { class: 'btn', onclick: addPaletteColor }, 'Add colour')),
    paletteList);
  const recolorSection = h('section', { class: 'panel pack-palette' },
    h('h2', {}, 'Menu recolours'),
    h('p', { class: 'note' }, 'The common colours are detected and prepared from the selected sheet. Change only each destination colour; the source colours stay fixed.'),
    h('div', { class: 'parts' },
      h('button', { class: 'btn', onclick: () => prepareRecolors(true) }, 'Prepare colours from sheet'),
      h('button', { class: 'btn primary', onclick: applyRecolors }, 'Apply recolours to pack')),
    recolorList);
  const brightnessSection = h('section', { class: 'panel pack-palette' },
    h('h2', {}, 'Global brightness'),
    h('p', { class: 'note' }, 'Scale RGB brightness across every PNG in this pack without changing transparency or PLIST geometry.'),
    h('label', { class: 'size' }, 'Brightness', packBrightnessInput, packBrightnessValue),
    h('button', { class: 'btn', onclick: applyGlobalBrightness }, 'Apply brightness to pack'));
  const previewButton = h('button', { class: 'btn', onclick: showPreview, disabled: true }, 'Preview sheet');
  const previewSection = h('section', { class: 'panel pack-palette' },
    h('h2', {}, 'Menu preview'),
    h('p', { class: 'note' }, 'Preview the current PNG using your selected colours and brightness. The preview does not save edits.'),
    h('div', { class: 'parts' }, previewSheet, previewButton),
    previewImage, previewStatus);
  const frameSection = h('section', { class: 'panel' },
    h('h2', {}, 'Sprites'), h('div', { class: 'jump' }, h('label', { for: 'pack-filter' }, 'Filter'), filter),
    list, more);
  filter.id = 'pack-filter';
  load();
  return h('div', { class: 'view packs' },
    h('header', { class: 'toolbar' }, h('h1', {}, 'Texture Pack'), exportButton, h('a', { class: 'btn', href: '#/packs' }, 'All packs')),
    details, addForm, paletteSection, recolorSection, brightnessSection, previewSection, resourceSection, atlasSection, frameSection, status);
}
