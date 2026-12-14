// Brush, eraser and bucket on one layer canvas.
export function stroke(ctx, from, to, { size, color, erase }) {
  ctx.save();
  ctx.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
  ctx.strokeStyle = ctx.fillStyle = erase ? '#000' : color;
  ctx.lineWidth = size;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  if (from.x === to.x && from.y === to.y) { ctx.arc(to.x, to.y, size / 2, 0, Math.PI * 2); ctx.fill(); }
  else { ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke(); }
  ctx.restore();
}

/** Flood fill RGBA data in place from (x,y). Returns false when nothing changes. */
export function floodFill(data, w, h, x, y, rgb, tolerance = 48) {
  if (x < 0 || y < 0 || x >= w || y >= h) return false;
  const start = (y * w + x) * 4;
  const seed = data.slice(start, start + 4);
  const fill = [...rgb, 255];
  if (fill.every((v, i) => v === seed[i])) return false;
  const match = (i) => (seed[3] < tolerance
    ? data[i + 3] < 128                                  // empty area: stop at solid pixels
    : [0, 1, 2, 3].every((c) => Math.abs(data[i + c] - seed[c]) <= tolerance));
  const seen = new Uint8Array(w * h);
  const todo = [y * w + x];
  seen[todo[0]] = 1;
  while (todo.length) {
    const p = todo.pop();
    data.set(fill, p * 4);
    const px = p % w;
    for (const q of [px > 0 ? p - 1 : -1, px < w - 1 ? p + 1 : -1, p - w, p + w]) {
      if (q < 0 || q >= w * h || seen[q] || !match(q * 4)) continue;
      seen[q] = 1;
      todo.push(q);
    }
  }
  return true;
}
