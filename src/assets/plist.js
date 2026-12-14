// Minimal Cocos2d/TexturePacker plist reader. No DOM needed (works in workers / Node).
// Verified against GDImageBrowser assets/2.209/WorldSheet-hd.plist (format 3).

/** Generic Apple XML plist -> JS value. */
export function parsePlistXml(src) {
  const re = /<(\/?)([A-Za-z]+)\s*(\/?)>/g;
  const stack = [];                  // containers: {type, value, key}
  let root, m, textStart = 0, openLeaf = null;

  const put = (v) => {
    const top = stack[stack.length - 1];
    if (!top) { root = v; return; }
    if (top.type === 'array') top.value.push(v);
    else { top.value[top.key] = v; top.key = null; }
  };

  while ((m = re.exec(src))) {
    const [, closing, tag, selfClose] = m;
    if (tag === 'dict' || tag === 'array') {
      if (closing) { const c = stack.pop(); put(c.value); }
      else if (selfClose) put(tag === 'dict' ? {} : []);
      else stack.push({ type: tag, value: tag === 'dict' ? {} : [], key: null });
    } else if (tag === 'true' || tag === 'false') {
      put(tag === 'true');
    } else if (['key', 'string', 'integer', 'real', 'data', 'date'].includes(tag)) {
      if (selfClose) { leaf(tag, ''); }
      else if (!closing) { openLeaf = tag; textStart = re.lastIndex; }
      else if (openLeaf === tag) { leaf(tag, src.slice(textStart, m.index)); openLeaf = null; }
    }
  }
  function leaf(tag, raw) {
    const text = raw.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'").replace(/&amp;/g, '&');
    if (tag === 'key') stack[stack.length - 1].key = text;
    else if (tag === 'integer' || tag === 'real') put(Number(text));
    else put(text);
  }
  if (root === undefined) throw new Error('Not a plist');
  return root;
}

const nums = (s) => (String(s).match(/-?\d+(?:\.\d+)?/g) || []).map(Number);

/**
 * Parse a sprite-sheet plist into a normalized atlas description.
 * Frame coordinates are in the pixel space of the *matching* PNG only.
 * Rotated frames: textureRect w/h are the UNROTATED sprite size; the region the
 * sprite occupies in the PNG is h wide by w tall (checked against WorldSheet-hd).
 */
export function parseSheetPlist(text) {
  const root = parsePlistXml(text);
  if (!root || typeof root !== 'object' || !root.frames) throw new Error('plist has no "frames"');
  const md = root.metadata || {};
  const [width = 0, height = 0] = nums(md.size);
  const frames = new Map();
  for (const [name, f] of Object.entries(root.frames)) {
    const [x, y, w, h] = nums(f.textureRect ?? f.frame);
    const [ox = 0, oy = 0] = nums(f.spriteOffset ?? f.offset);
    const [sw = w, sh = h] = nums(f.spriteSourceSize ?? f.sourceSize);
    const rotated = !!(f.textureRotated ?? f.rotated);
    frames.set(name, {
      name, x, y, w, h, rotated,
      // actual pixel region occupied in the PNG
      region: rotated ? { x, y, w: h, h: w } : { x, y, w, h },
      offset: { x: ox, y: oy },
      sourceSize: { w: sw, h: sh },
    });
  }
  return {
    meta: {
      format: md.format ?? null,
      width, height,
      pixelFormat: md.pixelFormat ?? null,
      textureFileName: md.realTextureFileName || md.textureFileName || null,
    },
    frames,
  };
}
