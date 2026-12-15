import { h } from '../dom.js';
import { makeZip, readZip } from '../zip.js';
import { addPngFrame, createPackFiles, inspectTexturePack, openPackAtlas, openPackFrame, packAtlases } from '../texture-packs.js';

const encoder = new TextEncoder();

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
  const PAGE = 80;
  const status = h('p', { class: 'note', 'aria-live': 'polite' }, 'Loading Texture Pack…');
  const name = h('input', { type: 'text', maxlength: 60, 'aria-label': 'Texture Pack name' });
  const packId = h('input', { type: 'text', maxlength: 80, 'aria-label': 'Package ID' });
  const author = h('input', { type: 'text', maxlength: 60, 'aria-label': 'Texture Pack author' });
  const filter = h('input', { type: 'search', placeholder: 'Filter frame names', 'aria-label': 'Filter sprite frames',
    oninput: (event) => { filterText = event.target.value.trim().toLowerCase(); shown = 0; renderFrames(); } });
  const list = h('ul', { class: 'sprite-list pack-frames', 'aria-label': 'Texture Pack sprite frames' });
  const atlasList = h('ul', { class: 'sprite-list pack-atlases', 'aria-label': 'Texture Pack spritesheets' });
  const more = h('button', { class: 'btn', onclick: () => { shown += PAGE; renderFrames(); } }, 'Show more');
  const frameName = h('input', { type: 'text', maxlength: 120, placeholder: 'player_01_001.png', 'aria-label': 'Sprite frame filename' });
  const pngFile = h('input', { type: 'file', accept: 'image/png,.png', 'aria-label': 'PNG sprite to add', onchange: addFrame });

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
      name.value = pack.meta.name;
      packId.value = pack.meta.packId;
      author.value = pack.meta.author;
      name.onchange = saveManifest;
      packId.onchange = saveManifest;
      author.onchange = saveManifest;
      renderAtlases();
      renderFrames();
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
  const frameSection = h('section', { class: 'panel' },
    h('h2', {}, 'Sprites'), h('div', { class: 'jump' }, h('label', { for: 'pack-filter' }, 'Filter'), filter),
    list, more);
  filter.id = 'pack-filter';
  load();
  return h('div', { class: 'view packs' },
    h('header', { class: 'toolbar' }, h('h1', {}, 'Texture Pack'), exportButton, h('a', { class: 'btn', href: '#/packs' }, 'All packs')),
    details, addForm, atlasSection, frameSection, status);
}
