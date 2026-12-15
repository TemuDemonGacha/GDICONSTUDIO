import { parseSheetPlist } from '../assets/plist.js';
import { createBitmap } from '../sprites/bitmap.js';
import { parseHex, toHex } from '../sprites/color.js';
import { decodePng, encodePng } from '../sprites/png.js';
import { plistText } from './sheet.js';

const decoder = new TextDecoder();
const encoder = new TextEncoder();
const safePath = (path) => {
  const p = path.replaceAll('\\', '/').replace(/^\.\/+/, '');
  if (!p || /[\u0000-\u001f]/.test(p) || p.startsWith('/') || p.split('/').some((part) => part === '..')) {
    throw new Error(`Unsafe path in Texture Pack: ${path}`);
  }
  return p;
};
const directory = (path) => path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
const withoutExtension = (path) => path.replace(/\.[^.]+$/, '');

/** Read the pack manifest and index sprite frames across resolution-specific atlas pairs. */
export function inspectTexturePack(files) {
  const normalized = files.map((file) => ({ name: safePath(file.name), data: file.data }));
  const byName = new Map(normalized.map((file) => [file.name, file]));
  if (byName.size !== normalized.length) throw new Error('The Texture Pack contains colliding normalized paths.');
  const manifests = normalized.filter((file) => file.name.split('/').at(-1) === 'pack.json');
  if (manifests.length !== 1) throw new Error('Texture Pack must contain exactly one pack.json.');
  let manifest;
  try { manifest = JSON.parse(decoder.decode(manifests[0].data)); }
  catch { throw new Error('pack.json is not valid UTF-8 JSON.'); }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw new Error('pack.json must contain a JSON object.');
  const root = directory(manifests[0].name);
  const frames = new Map();
  const atlases = new Map();
  const warnings = [];
  for (const plistFile of normalized.filter((file) => /\.plist$/i.test(file.name))) {
    let atlas;
    try { atlas = parseSheetPlist(decoder.decode(plistFile.data)); }
    catch (error) { warnings.push(`${plistFile.name}: ${error.message}`); continue; }
    const textureName = atlas.meta.textureFileName;
    const candidates = [
      textureName && (textureName.startsWith(root) ? textureName : `${directory(plistFile.name)}${textureName}`),
      `${withoutExtension(plistFile.name)}.png`,
    ].filter(Boolean);
    const texture = candidates.map((path) => byName.get(path)).find(Boolean)
      || normalized.find((file) => /\.png$/i.test(file.name)
        && withoutExtension(file.name) === withoutExtension(plistFile.name));
    if (!texture) { warnings.push(`${plistFile.name}: matching PNG atlas not found.`); continue; }
    if (!atlases.has(texture.name)) {
      atlases.set(texture.name, {
        atlasPath: texture.name, plistPath: plistFile.name,
        width: atlas.meta.width, height: atlas.meta.height, frameCount: 0,
      });
    }
    for (const frame of atlas.frames.values()) {
      if (![frame.x, frame.y, frame.w, frame.h, frame.region.w, frame.region.h].every(Number.isFinite)
        || frame.w < 1 || frame.h < 1) continue;
      const variant = {
        atlasPath: texture.name, plistPath: plistFile.name, frameName: frame.name,
        x: frame.region.x, y: frame.region.y, regionW: frame.region.w, regionH: frame.region.h,
        width: frame.w, height: frame.h, rotated: frame.rotated,
      };
      atlases.get(texture.name).frameCount++;
      if (!frames.has(frame.name)) frames.set(frame.name, []);
      frames.get(frame.name).push(variant);
    }
  }
  for (const variants of frames.values()) variants.sort((a, b) => b.width * b.height - a.width * a.height);
  return {
    name: typeof manifest.name === 'string' && manifest.name.trim() ? manifest.name : 'Imported Texture Pack',
    packId: typeof manifest.id === 'string' ? manifest.id : '',
    author: typeof manifest.author === 'string' ? manifest.author : '',
    manifestPath: manifests[0].name,
    root,
    files: normalized,
    atlases: [...atlases.values()],
    frames: [...frames].map(([name, variants]) => ({ name, variants })),
    warnings,
  };
}

export function packAtlases(pack) {
  if (pack.atlases?.length) return pack.atlases;
  const atlases = new Map();
  for (const frame of pack.frames || []) {
    for (const variant of frame.variants || []) {
      if (!atlases.has(variant.atlasPath)) {
        atlases.set(variant.atlasPath, {
          atlasPath: variant.atlasPath, plistPath: variant.plistPath,
          width: 0, height: 0, frameCount: 0,
        });
      }
      atlases.get(variant.atlasPath).frameCount++;
    }
  }
  return [...atlases.values()];
}

export async function savePackPalette(packStore, packId, colors) {
  const pack = await packStore.load(packId);
  if (!pack) throw new Error('This Texture Pack is not saved in this browser.');
  if (!Array.isArray(colors)) throw new Error('Texture Pack colours must be a list.');
  const names = new Set();
  const palette = colors.map((entry) => {
    const name = String(entry?.name || '').trim().slice(0, 40);
    const parsed = parseHex(entry?.hex || '');
    if (!name || !parsed) {
      throw new Error('Each palette colour needs a name and a valid HEX value.');
    }
    if (names.has(name.toLowerCase())) throw new Error(`The palette already contains "${name}".`);
    names.add(name.toLowerCase());
    return { name, hex: toHex(parsed, false) };
  });
  return packStore.save({ ...pack, palette });
}

export function extractFrame(atlas, variant) {
  const { x, y, regionW, regionH, width, height, rotated } = variant;
  if (x < 0 || y < 0 || x + regionW > atlas.w || y + regionH > atlas.h) {
    throw new Error(`Frame ${variant.frameName} lies outside ${variant.atlasPath}.`);
  }
  const frame = createBitmap(width, height);
  for (let fy = 0; fy < height; fy++) for (let fx = 0; fx < width; fx++) {
    const ax = rotated ? x + height - 1 - fy : x + fx;
    const ay = rotated ? y + fx : y + fy;
    const si = (ay * atlas.w + ax) * 4, di = (fy * width + fx) * 4;
    frame.data.set(atlas.data.subarray(si, si + 4), di);
  }
  return frame;
}

function resizeNearest(bitmap, width, height) {
  const resized = createBitmap(width, height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const sx = Math.min(bitmap.w - 1, Math.floor(x * bitmap.w / width));
    const sy = Math.min(bitmap.h - 1, Math.floor(y * bitmap.h / height));
    const si = (sy * bitmap.w + sx) * 4, di = (y * width + x) * 4;
    resized.data.set(bitmap.data.subarray(si, si + 4), di);
  }
  return resized;
}

function patchFrame(atlas, bitmap, variant) {
  const frame = resizeNearest(bitmap, variant.width, variant.height);
  for (let y = 0; y < frame.h; y++) for (let x = 0; x < frame.w; x++) {
    const ax = variant.rotated ? variant.x + frame.h - 1 - y : variant.x + x;
    const ay = variant.rotated ? variant.y + x : variant.y + y;
    const si = (y * frame.w + x) * 4, di = (ay * atlas.w + ax) * 4;
    atlas.data.set(frame.data.subarray(si, si + 4), di);
  }
}

export async function openPackFrame(packStore, spriteStore, packId, frameName) {
  const pack = await packStore.load(packId);
  if (!pack) throw new Error('This Texture Pack is not saved in this browser.');
  const existing = (await spriteStore.list()).find((sprite) =>
    sprite.source?.kind === 'texture-pack-frame' && sprite.source.packId === packId && sprite.source.frameName === frameName);
  if (existing) return existing;
  const frame = pack.frames.find((item) => item.name === frameName);
  if (!frame?.variants.length) throw new Error(`Sprite ${frameName} was not found in this Texture Pack.`);
  const variant = frame.variants[0];
  const atlasFile = pack.files.find((file) => file.name === variant.atlasPath);
  if (!atlasFile) throw new Error(`Atlas ${variant.atlasPath} is missing from this Texture Pack.`);
  const bitmap = extractFrame(await decodePng(atlasFile.data), variant);
  return spriteStore.save({
    name: frameName, w: bitmap.w, h: bitmap.h, bytes: await encodePng(bitmap),
    source: { kind: 'texture-pack-frame', packId, frameName, variants: frame.variants },
  });
}

export async function openPackAtlas(packStore, spriteStore, packId, atlasPath) {
  const pack = await packStore.load(packId);
  if (!pack) throw new Error('This Texture Pack is not saved in this browser.');
  const source = { kind: 'texture-pack-atlas', packId, atlasPath };
  const existing = (await spriteStore.list()).find((sprite) =>
    sprite.source?.kind === source.kind && sprite.source.packId === packId && sprite.source.atlasPath === atlasPath);
  const atlasFile = pack.files.find((file) => file.name === atlasPath);
  if (!atlasFile) throw new Error(`Atlas ${atlasPath} is missing from this Texture Pack.`);
  const bitmap = await decodePng(atlasFile.data);
  return spriteStore.save({
    ...(existing ? { id: existing.id } : {}),
    name: atlasPath, w: bitmap.w, h: bitmap.h, bytes: await encodePng(bitmap), source,
  });
}

/** Write an edited frame back into every resolution of its original atlas, leaving PLIST layout intact. */
export async function updatePackFrame(packStore, source, bitmap) {
  const pack = await packStore.load(source.packId);
  if (!pack) throw new Error('The source Texture Pack for this sprite is missing.');
  const files = pack.files.map((file) => ({ name: file.name, data: file.data }));
  for (const variant of source.variants) {
    const index = files.findIndex((file) => file.name === variant.atlasPath);
    if (index < 0) throw new Error(`Atlas ${variant.atlasPath} is missing from this Texture Pack.`);
    const atlas = await decodePng(files[index].data);
    patchFrame(atlas, bitmap, variant);
    files[index] = { ...files[index], data: await encodePng(atlas) };
  }
  await packStore.save({ ...pack, files });
}

/** Replace an atlas PNG directly; its matching PLIST and all other pack resources remain untouched. */
export async function updatePackAtlas(packStore, source, bitmap) {
  const pack = await packStore.load(source.packId);
  if (!pack) throw new Error('The source Texture Pack for this spritesheet is missing.');
  const index = pack.files.findIndex((file) => file.name === source.atlasPath);
  if (index < 0) throw new Error(`Atlas ${source.atlasPath} is missing from this Texture Pack.`);
  const original = await decodePng(pack.files[index].data);
  if (bitmap.w !== original.w || bitmap.h !== original.h) {
    throw new Error('Spritesheet dimensions must stay unchanged so its PLIST remains compatible.');
  }
  const png = await encodePng(bitmap);
  const files = pack.files.map((file, i) => i === index
    ? { ...file, data: png } : file);
  await packStore.save({ ...pack, files });
}

export async function addPngFrame(packStore, packId, frameName, pngBytes) {
  const pack = await packStore.load(packId);
  if (!pack) throw new Error('This Texture Pack is not saved in this browser.');
  const name = frameName.trim();
  if (!name || name.includes('/') || name.includes('\\') || !/^[\w.-]+\.png$/i.test(name)) {
    throw new Error('Use a simple frame filename ending in .png, for example player_01_001.png.');
  }
  if (pack.frames.some((frame) => frame.name === name)) throw new Error(`The Texture Pack already contains ${name}.`);
  const bitmap = await decodePng(pngBytes);
  const stem = name.replace(/\.png$/i, '').replace(/[^\w.-]+/g, '-');
  const files = [...pack.files], variants = [], atlases = packAtlases(pack);
  for (const [suffix, scale] of [['-uhd', 1], ['-hd', 0.5], ['', 0.25]]) {
    const width = Math.max(1, Math.round(bitmap.w * scale));
    const height = Math.max(1, Math.round(bitmap.h * scale));
    const scaled = resizeNearest(bitmap, width, height);
    const atlasPath = `${pack.root}icons/${stem}${suffix}.png`;
    const plistPath = `${pack.root}icons/${stem}${suffix}.plist`;
    if (files.some((file) => file.name === atlasPath || file.name === plistPath)) {
      throw new Error(`Texture paths for ${name} already exist.`);
    }
    files.push({ name: atlasPath, data: await encodePng(scaled) },
      { name: plistPath, data: encoder.encode(plistText([{
        name, x: 0, y: 0, w: width, h: height, ox: 0, oy: 0, sw: width, sh: height,
      }], { width, height, textureName: atlasPath })) });
    variants.push({ atlasPath, plistPath, frameName: name, x: 0, y: 0, regionW: width, regionH: height,
      width, height, rotated: false });
    atlases.push({ atlasPath, plistPath, width, height, frameCount: 1 });
  }
  const frames = [...pack.frames, { name, variants }];
  await packStore.save({ ...pack, files, frames, atlases });
  return { name, variants };
}

export function createPackFiles({ name, id, author }) {
  const manifest = { textureldr: '1.11.0', name: name.trim(), id: id.trim(), version: '1.0.0', author: author.trim() };
  return [{ name: 'pack.json', data: encoder.encode(`${JSON.stringify(manifest, null, 2)}\n`) }];
}
