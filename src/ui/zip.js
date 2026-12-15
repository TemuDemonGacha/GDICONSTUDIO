// Minimal ZIP writer (stored, no compression: PNGs are already compressed).
const TABLE = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
export function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** files: [{name, data: Uint8Array}] -> Uint8Array */
export function makeZip(files) {
  if (files.length > 0xffff) throw new RangeError('ZIP contains too many files');
  const enc = new TextEncoder();
  const chunks = [], central = [];
  let offset = 0;
  const record = (size, fields) => {
    const v = new DataView(new ArrayBuffer(size));
    for (const [at, value, bytes] of fields) v[bytes === 4 ? 'setUint32' : 'setUint16'](at, value, true);
    return new Uint8Array(v.buffer);
  };
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), n = f.data.length;
    // 0x21 = 1980-01-01, the earliest valid DOS date
    if (name.length > 0xffff || n > 0xffffffff || offset > 0xffffffff) throw new RangeError('ZIP file is too large');
    const local = record(30, [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [12, 0x21, 2], [14, crc, 4], [18, n, 4], [22, n, 4], [26, name.length, 2]]);
    const dir = record(46, [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [14, 0x21, 2], [16, crc, 4], [20, n, 4], [24, n, 4], [28, name.length, 2], [42, offset, 4]]);
    chunks.push(local, name, f.data);
    central.push(dir, name);
    offset += 30 + name.length + n;
  }
  const dirSize = central.reduce((s, c) => s + c.length, 0);
  const end = record(22, [[0, 0x06054b50, 4], [8, files.length, 2], [10, files.length, 2], [12, dirSize, 4], [16, offset, 4]]);
  const all = [...chunks, ...central, end];
  const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
  let p = 0;
  for (const c of all) { out.set(c, p); p += c.length; }
  return out;
}

const MAX_ZIP_FILES = 20000;
const MAX_ZIP_FILE_BYTES = 128 * 2 ** 20;
const MAX_ZIP_TOTAL_BYTES = 512 * 2 ** 20;

async function unzipBytes(bytes, expectedSize) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > expectedSize || length > MAX_ZIP_FILE_BYTES) {
        await reader.cancel();
        throw new Error('Unpacked data exceeds the declared ZIP entry size.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const data = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.length; }
  return data;
}

/** Read ordinary single-disk ZIP archives (stored or deflate). Returns [{name,data}]. */
export async function readZip(bytes) {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
  if (bytes.length > MAX_ZIP_TOTAL_BYTES) throw new Error('The ZIP archive exceeds the 512 MiB safety limit.');
  if (bytes.length < 22) throw new Error('This is not a complete ZIP archive.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at) => { if (at < 0 || at + 2 > bytes.length) throw new Error('The ZIP directory is damaged.'); return view.getUint16(at, true); };
  const u32 = (at) => { if (at < 0 || at + 4 > bytes.length) throw new Error('The ZIP directory is damaged.'); return view.getUint32(at, true); };
  let end = -1;
  for (let at = bytes.length - 22, min = Math.max(0, bytes.length - 65557); at >= min; at--) {
    if (u32(at) === 0x06054b50 && at + 22 + u16(at + 20) === bytes.length) { end = at; break; }
  }
  if (end < 0) throw new Error('The ZIP archive has no end-of-directory record.');
  const disk = u16(end + 4), directoryDisk = u16(end + 6);
  const onDisk = u16(end + 8), count = u16(end + 10);
  const directorySize = u32(end + 12), directoryOffset = u32(end + 16);
  if (disk || directoryDisk || onDisk !== count) throw new Error('Multi-disk ZIP archives are not supported.');
  if (count === 0xffff || directoryOffset === 0xffffffff || directorySize === 0xffffffff) {
    throw new Error('ZIP64 archives are not supported yet.');
  }
  if (count > MAX_ZIP_FILES || directoryOffset + directorySize > end) throw new Error('The ZIP directory is invalid or too large.');

  const decoder = new TextDecoder('utf-8');
  const files = [], names = new Set();
  let cursor = directoryOffset, total = 0;
  for (let index = 0; index < count; index++) {
    if (u32(cursor) !== 0x02014b50) throw new Error('The ZIP directory is damaged.');
    const flags = u16(cursor + 8), method = u16(cursor + 10);
    const crc = u32(cursor + 16), compressedSize = u32(cursor + 20), size = u32(cursor + 24);
    const nameLength = u16(cursor + 28), extraLength = u16(cursor + 30), commentLength = u16(cursor + 32);
    const localOffset = u32(cursor + 42), nameStart = cursor + 46;
    const next = nameStart + nameLength + extraLength + commentLength;
    if (next > directoryOffset + directorySize) throw new Error('The ZIP directory is damaged.');
    let name;
    try { name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength)); }
    catch { throw new Error('A ZIP entry has an invalid filename encoding.'); }
    cursor = next;
    if (!name || name.endsWith('/')) continue;
    if (flags & 1) throw new Error(`Encrypted ZIP entry is not supported: ${name}`);
    if (names.has(name)) throw new Error(`The ZIP contains a duplicate path: ${name}`);
    names.add(name);
    if (size > MAX_ZIP_FILE_BYTES || total + size > MAX_ZIP_TOTAL_BYTES) throw new Error('The unpacked Texture Pack exceeds the 512 MiB safety limit.');
    if (method !== 0 && method !== 8) throw new Error(`Unsupported ZIP compression method ${method}: ${name}`);
    if (u32(localOffset) !== 0x04034b50) throw new Error(`Invalid ZIP entry header: ${name}`);
    const localFlags = u16(localOffset + 6), localMethod = u16(localOffset + 8);
    const localNameLength = u16(localOffset + 26), localExtraLength = u16(localOffset + 28);
    if (localMethod !== method || (localFlags & 1)) throw new Error(`ZIP header mismatch: ${name}`);
    const localName = decoder.decode(bytes.subarray(localOffset + 30, localOffset + 30 + localNameLength));
    if (localName !== name) throw new Error(`ZIP filename mismatch: ${name}`);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    if (dataStart + compressedSize > directoryOffset) throw new Error(`Truncated ZIP entry: ${name}`);
    const compressed = bytes.subarray(dataStart, dataStart + compressedSize);
    let data;
    try {
      data = method === 0 ? compressed.slice() : await unzipBytes(compressed, size);
    } catch (error) {
      throw new Error(`Could not decompress ${name}: ${error.message}`);
    }
    if (data.length !== size) throw new Error(`Unexpected unpacked size for ${name}.`);
    if (crc32(data) !== crc) throw new Error(`Checksum failed for ${name}.`);
    files.push({ name, data });
    total += size;
  }
  if (cursor !== directoryOffset + directorySize) throw new Error('The ZIP directory has trailing or missing records.');
  return files;
}
