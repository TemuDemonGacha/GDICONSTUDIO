import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { createBitmap, getPixel, setPixel } from '../src/sprites/bitmap.js';
import { decodePng, encodePng } from '../src/sprites/png.js';
import { createSpriteStore, memoryBackend } from '../src/sprites/store.js';
import { createPackStore, memoryPackBackendForTests } from '../src/ui/pack-store.js';
import { plistText } from '../src/ui/sheet.js';
import { crc32, makeZip, readZip } from '../src/ui/zip.js';
import {
  addPngFrame, applyPackBrightness, applyPackRecolors, createPackFiles, extractFrame, inspectTexturePack, openPackAtlas,
  packAtlases, previewPackAtlas, savePackPalette, savePackRecolors, suggestPackRecolors, updatePackAtlas, updatePackFrame,
} from '../src/ui/texture-packs.js';

function deflatedZip(name, data) {
  const enc = new TextEncoder(), path = enc.encode(name), compressed = deflateRawSync(data), crc = crc32(data);
  const localSize = 30 + path.length + compressed.length, centralSize = 46 + path.length;
  const out = new Uint8Array(localSize + centralSize + 22), v = new DataView(out.buffer);
  v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true);
  v.setUint16(8, 8, true); v.setUint32(14, crc, true); v.setUint32(18, compressed.length, true);
  v.setUint32(22, data.length, true); v.setUint16(26, path.length, true); out.set(path, 30);
  out.set(compressed, 30 + path.length);
  let c = localSize;
  v.setUint32(c, 0x02014b50, true); v.setUint16(c + 4, 20, true); v.setUint16(c + 6, 20, true);
  v.setUint16(c + 8, 0x0800, true); v.setUint16(c + 10, 8, true); v.setUint32(c + 16, crc, true);
  v.setUint32(c + 20, compressed.length, true); v.setUint32(c + 24, data.length, true);
  v.setUint16(c + 28, path.length, true); v.setUint32(c + 42, 0, true); out.set(path, c + 46);
  c += centralSize;
  v.setUint32(c, 0x06054b50, true); v.setUint16(c + 8, 1, true); v.setUint16(c + 10, 1, true);
  v.setUint32(c + 12, centralSize, true); v.setUint32(c + 16, localSize, true);
  return out;
}

const original = createBitmap(2, 2);
setPixel(original, 0, 0, [255, 0, 0, 255]);
setPixel(original, 1, 0, [0, 255, 0, 255]);
setPixel(original, 0, 1, [0, 0, 255, 255]);
const originalPng = await encodePng(original);
const inflated = await readZip(deflatedZip('one.txt', new TextEncoder().encode('deflate works')));
assert.equal(new TextDecoder().decode(inflated[0].data), 'deflate works');
assert.deepEqual((await readZip(makeZip([{ name: 'one.txt', data: new TextEncoder().encode('stored') }]))).map((f) => f.name), ['one.txt']);

const atlas = createBitmap(5, 5);
setPixel(atlas, 0, 0, [9, 8, 7, 255]);
for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
  const i = (y * 2 + x) * 4;
  atlas.data.set(original.data.subarray(i, i + 4), ((y + 1) * 5 + x + 1) * 4);
}
const atlasBytes = await encodePng(atlas);
const sheetName = 'icons/demo-uhd.png';
const plistName = 'icons/demo-uhd.plist';
const packJson = new TextEncoder().encode(JSON.stringify({
  textureldr: '1.11.0', name: 'Demo', id: 'test.demo', author: 'Tester',
}));
const plist = new TextEncoder().encode(plistText([
  { name: 'sprite.png', x: 1, y: 1, w: 2, h: 2, ox: 0, oy: 0, sw: 2, sh: 2 },
], { width: 5, height: 5, textureName: sheetName }));
const files = [
  { name: 'pack.json', data: packJson },
  { name: sheetName, data: atlasBytes },
  { name: plistName, data: plist },
];
const details = inspectTexturePack(files);
assert.deepEqual([details.name, details.packId, details.frames.length], ['Demo', 'test.demo', 1]);
assert.deepEqual(details.atlases, [{
  atlasPath: sheetName, plistPath: plistName, width: 5, height: 5, frameCount: 1,
}]);
assert.deepEqual(extractFrame(atlas, details.frames[0].variants[0]).data, original.data);

const rotatedAtlas = createBitmap(5, 5);
for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
  const sx = 1 + 1 - y, sy = 1 + x;
  rotatedAtlas.data.set(original.data.subarray((y * 2 + x) * 4, (y * 2 + x + 1) * 4), (sy * 5 + sx) * 4);
}
const rotated = { x: 1, y: 1, regionW: 2, regionH: 2, width: 2, height: 2, rotated: true,
  frameName: 'rotated.png', atlasPath: 'rotated.png' };
assert.deepEqual(extractFrame(rotatedAtlas, rotated).data, original.data);
const rotatedEdit = createBitmap(2, 2);
setPixel(rotatedEdit, 0, 0, [80, 90, 100, 255]);
const rotatedFiles = [{ name: 'rotated.png', data: await encodePng(rotatedAtlas) }];
const rotatedPacks = createPackStore(memoryPackBackendForTests());
const rotatedPack = await rotatedPacks.save({
  meta: { name: 'Rotated', packId: 'test.rotated' }, files: rotatedFiles, frames: [], root: '',
});
await updatePackFrame(rotatedPacks, { packId: rotatedPack.meta.id, variants: [rotated] }, rotatedEdit);
const rotatedResult = await decodePng((await rotatedPacks.load(rotatedPack.meta.id)).files[0].data);
assert.deepEqual(extractFrame(rotatedResult, rotated).data, rotatedEdit.data);

let now = 0;
const packs = createPackStore(memoryPackBackendForTests(), () => ++now);
const saved = await packs.save({
  meta: { name: details.name, packId: details.packId, manifestPath: 'pack.json', root: '' },
  files, frames: details.frames, atlases: details.atlases, root: '', manifestPath: 'pack.json',
});
assert.equal((await packs.list())[0].id, saved.meta.id);
const customPalette = await savePackPalette(packs, saved.meta.id, [
  { name: 'Ocean', hex: '#38a' }, { name: 'Sunset', hex: '#ff7043' },
]);
assert.deepEqual(customPalette.palette, [
  { name: 'Ocean', hex: '#3388aa' }, { name: 'Sunset', hex: '#ff7043' },
]);
assert.deepEqual((await packs.load(saved.meta.id)).files.find((f) => f.name === 'pack.json').data, packJson);
await assert.rejects(() => savePackPalette(packs, saved.meta.id, [
  { name: 'Same', hex: '#123456' }, { name: 'same', hex: '#abcdef' },
]), /already contains/);
await assert.rejects(() => savePackPalette(packs, saved.meta.id, [{ name: 'Broken', hex: 'nope' }]), /valid HEX/);
const recolorRules = await savePackRecolors(packs, saved.meta.id, [
  { name: 'Primary', from: '#ff0000', to: '#00aaff', tolerance: 0 },
  { name: 'Secondary', from: '#00ff00', to: '#ff8800', tolerance: 2 },
]);
assert.deepEqual(recolorRules.recolors, [
  { name: 'Primary', from: '#ff0000', to: '#00aaff', tolerance: 0 },
  { name: 'Secondary', from: '#00ff00', to: '#ff8800', tolerance: 2 },
]);
const recolorResult = await applyPackRecolors(packs, saved.meta.id, recolorRules.recolors);
assert.deepEqual(recolorResult, { changedFiles: 1, changedPixels: 2 });
const recoloredAtlas = await decodePng((await packs.load(saved.meta.id)).files.find((f) => f.name === sheetName).data);
assert.deepEqual(getPixel(recoloredAtlas, 1, 1), [0, 170, 255, 255]);
assert.deepEqual(getPixel(recoloredAtlas, 2, 1), [255, 136, 0, 255]);
assert.deepEqual((await packs.load(saved.meta.id)).files.find((f) => f.name === plistName).data, plist);
await assert.rejects(() => savePackRecolors(packs, saved.meta.id, [
  { name: 'Duplicate', from: '#123456', to: '#abcdef' },
  { name: 'duplicate', from: '#654321', to: '#fedcba' },
]), /already contains/);
const brightnessPacks = createPackStore(memoryPackBackendForTests());
const brightnessBitmap = createBitmap(2, 1);
setPixel(brightnessBitmap, 0, 0, [40, 80, 120, 128]);
const brightnessPlist = new TextEncoder().encode('untouched plist');
const brightnessPack = await brightnessPacks.save({
  meta: { name: 'Brightness', packId: 'test.brightness' },
  files: [
    { name: 'sheet.png', data: await encodePng(brightnessBitmap) },
    { name: 'sheet.plist', data: brightnessPlist },
  ],
});
assert.deepEqual(await applyPackBrightness(brightnessPacks, brightnessPack.meta.id, 150),
  { changedFiles: 1, changedPixels: 1 });
const brightenedPack = await brightnessPacks.load(brightnessPack.meta.id);
assert.deepEqual(getPixel(await decodePng(brightenedPack.files[0].data), 0, 0), [60, 120, 180, 128]);
assert.deepEqual(brightenedPack.files[1].data, brightnessPlist);
const previewBytes = await previewPackAtlas(brightnessPacks, brightnessPack.meta.id, 'sheet.png', [
  { name: 'Preview', from: '#3c78b4', to: '#ffffff', tolerance: 0 },
], 50);
assert.deepEqual(getPixel(await decodePng(previewBytes), 0, 0), [128, 128, 128, 128]);
assert.deepEqual(getPixel(await decodePng((await brightnessPacks.load(brightnessPack.meta.id)).files[0].data), 0, 0),
  [60, 120, 180, 128]);
const preparedColors = await suggestPackRecolors(brightnessPacks, brightnessPack.meta.id, 'sheet.png');
assert.deepEqual(preparedColors, [
  { name: 'Color 1', from: '#3c78b4', to: '#3c78b4', tolerance: 0, count: 1 },
]);
await assert.rejects(() => applyPackBrightness(brightnessPacks, brightnessPack.meta.id, 201), /between 0 and 200/);
assert.deepEqual(packAtlases({ files, frames: details.frames }), [{
  atlasPath: sheetName, plistPath: plistName, width: 0, height: 0, frameCount: 1,
}]);
const sprites = createSpriteStore(memoryBackend());
const openedSheet = await openPackAtlas(packs, sprites, saved.meta.id, sheetName);
assert.deepEqual([openedSheet.source.kind, openedSheet.source.atlasPath], ['texture-pack-atlas', sheetName]);
assert.deepEqual([openedSheet.w, openedSheet.h], [5, 5]);
assert.equal((await openPackAtlas(packs, sprites, saved.meta.id, sheetName)).id, openedSheet.id);

const sheetEdit = await decodePng((await sprites.load(openedSheet.id)).bytes);
setPixel(sheetEdit, 4, 4, [240, 10, 80, 190]);
await updatePackAtlas(packs, openedSheet.source, sheetEdit);
const directEdit = await packs.load(saved.meta.id);
const directAtlas = await decodePng(directEdit.files.find((f) => f.name === sheetName).data);
assert.deepEqual(getPixel(directAtlas, 4, 4), [240, 10, 80, 190]);
const reopenedSheet = await openPackAtlas(packs, sprites, saved.meta.id, sheetName);
assert.equal(reopenedSheet.id, openedSheet.id);
assert.deepEqual(getPixel(await decodePng((await sprites.load(reopenedSheet.id)).bytes), 4, 4), [240, 10, 80, 190]);
assert.deepEqual(directEdit.files.find((f) => f.name === plistName).data, plist);
assert.deepEqual(directEdit.files.find((f) => f.name === 'pack.json').data, packJson);
await assert.rejects(() => updatePackAtlas(packs, openedSheet.source, createBitmap(1, 1)), /dimensions must stay unchanged/);
const exportedSheetZip = await readZip(makeZip(directEdit.files));
assert.deepEqual((await decodePng(exportedSheetZip.find((f) => f.name === sheetName).data)).data, sheetEdit.data);
assert.deepEqual(exportedSheetZip.find((f) => f.name === plistName).data, plist);

const multiPacks = createPackStore(memoryPackBackendForTests());
const multiFiles = [];
const multiAtlases = [];
for (const [suffix, dimensions] of [['-uhd', 4], ['-hd', 2], ['', 1]]) {
  const atlasPath = `menu/GJ_GameSheet03${suffix}.png`, plistPath = `menu/GJ_GameSheet03${suffix}.plist`;
  const image = createBitmap(dimensions, dimensions);
  setPixel(image, dimensions - 1, dimensions - 1, [12, 34, 56, 255]);
  multiFiles.push({ name: atlasPath, data: await encodePng(image) },
    { name: plistPath, data: new TextEncoder().encode(`plist-${suffix}`) });
  multiAtlases.push({ atlasPath, plistPath, width: dimensions, height: dimensions, frameCount: 0 });
}
const multiPack = await multiPacks.save({
  meta: { name: 'Multi Resolution', packId: 'test.multi-resolution' },
  files: multiFiles, frames: [], atlases: multiAtlases,
});
const multiSheet = await openPackAtlas(multiPacks, sprites, multiPack.meta.id, 'menu/GJ_GameSheet03-uhd.png');
const multiEdit = await decodePng((await sprites.load(multiSheet.id)).bytes);
setPixel(multiEdit, 0, 0, [230, 40, 60, 128]);
await updatePackAtlas(multiPacks, multiSheet.source, multiEdit);
const multiUpdated = await multiPacks.load(multiPack.meta.id);
for (const [path, dimension] of [['menu/GJ_GameSheet03-uhd.png', 4], ['menu/GJ_GameSheet03-hd.png', 2], ['menu/GJ_GameSheet03.png', 1]]) {
  const image = await decodePng(multiUpdated.files.find((file) => file.name === path).data);
  assert.deepEqual(getPixel(image, 0, 0), [230, 40, 60, 128]);
  assert.deepEqual(getPixel(image, dimension - 1, dimension - 1), dimension > 1 ? [12, 34, 56, 255] : [230, 40, 60, 128]);
}
assert.deepEqual(multiUpdated.files.filter((file) => file.name.endsWith('.plist')).map((file) => file.data),
  multiFiles.filter((file) => file.name.endsWith('.plist')).map((file) => file.data));

const looseResourcePacks = createPackStore(memoryPackBackendForTests());
const looseResource = await looseResourcePacks.save({
  meta: { name: 'Loose PNG', packId: 'test.loose-png' },
  files: [
    { name: 'pack.json', data: packJson },
    { name: 'extra/banner.png', data: originalPng },
    { name: 'extra/readme.txt', data: new TextEncoder().encode('keep me') },
  ],
  frames: [], atlases: [],
});
const looseSprite = await openPackAtlas(looseResourcePacks, sprites, looseResource.meta.id, 'extra/banner.png');
const looseEdit = await decodePng((await sprites.load(looseSprite.id)).bytes);
setPixel(looseEdit, 0, 0, [100, 100, 100, 64]);
await updatePackAtlas(looseResourcePacks, looseSprite.source, looseEdit);
const looseRules = [{ name: 'Banner', from: '#646464', to: '#abcdef', tolerance: 0 }];
assert.deepEqual(await applyPackRecolors(looseResourcePacks, looseResource.meta.id, looseRules),
  { changedFiles: 1, changedPixels: 1 });
const looseUpdated = await looseResourcePacks.load(looseResource.meta.id);
assert.deepEqual(getPixel(await decodePng(looseUpdated.files.find((file) => file.name === 'extra/banner.png').data), 0, 0),
  [171, 205, 239, 64]);
assert.equal(new TextDecoder().decode(looseUpdated.files.find((file) => file.name.endsWith('.txt')).data), 'keep me');

const edited = createBitmap(2, 2);
setPixel(edited, 1, 1, [255, 255, 0, 128]);
await updatePackFrame(packs, { packId: saved.meta.id, variants: details.frames[0].variants }, edited);
const updated = await packs.load(saved.meta.id);
const updatedAtlas = await decodePng(updated.files.find((f) => f.name === sheetName).data);
assert.deepEqual(getPixel(updatedAtlas, 0, 0), [9, 8, 7, 255]);
assert.deepEqual(getPixel(updatedAtlas, 2, 2), [255, 255, 0, 128]);
assert.deepEqual(updated.files.find((f) => f.name === plistName).data, plist);

const added = await addPngFrame(packs, saved.meta.id, 'new_sprite.png', originalPng);
assert.equal(added.name, 'new_sprite.png');
assert.equal(added.variants.length, 3);
const withNewSprite = await packs.load(saved.meta.id);
assert.deepEqual(withNewSprite.palette, customPalette.palette);
const reindexed = inspectTexturePack(withNewSprite.files);
const addedFrame = reindexed.frames.find((frame) => frame.name === 'new_sprite.png');
assert.equal(addedFrame.variants.length, 3);
assert.deepEqual(addedFrame.variants.map((variant) => [variant.width, variant.height]), [[2, 2], [1, 1], [1, 1]]);
const recoloured = createBitmap(2, 2);
for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) setPixel(recoloured, x, y, [9, 20, 30, 255]);
await updatePackFrame(packs, { packId: saved.meta.id, variants: addedFrame.variants }, recoloured);
const exported = await packs.load(saved.meta.id);
for (const variant of addedFrame.variants) {
  const image = await decodePng(exported.files.find((file) => file.name === variant.atlasPath).data);
  assert.deepEqual(getPixel(image, 0, 0), [9, 20, 30, 255]);
  assert.deepEqual([image.w, image.h], [variant.width, variant.height]);
}
assert.equal(JSON.parse(new TextDecoder().decode(createPackFiles({
  name: 'Blank', id: 'test.blank', author: 'Builder',
})[0].data)).id, 'test.blank');

await assert.rejects(() => readZip(makeZip([{ name: '../unsafe', data: new Uint8Array([1]) }])).then(inspectTexturePack),
  /Unsafe path/);
console.log('texture pack tests passed');
