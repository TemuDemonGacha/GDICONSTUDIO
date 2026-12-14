// Undo/redo. A change inside a same-sized bitmap is stored as the pixels of its bounding box only;
// anything that changes the size (resize canvas) is stored whole. Pure.
import { cloneBitmap, copyRegion, diffRect, blit } from './bitmap.js';

export function createHistory(maxBytes = 96 * 2 ** 20) {
  let undoS = [], redoS = [], bytes = 0;
  const cost = (e) => e.before.data.length + e.after.data.length;
  const entryFor = (before, after) => {
    if (before.w === after.w && before.h === after.h) {
      const rect = diffRect(before, after);
      return rect && { rect, before: copyRegion(before, rect), after: copyRegion(after, rect) };
    }
    return { rect: null, before: cloneBitmap(before), after: cloneBitmap(after) };
  };
  const apply = (bmp, e, side) => {
    if (!e.rect) return cloneBitmap(e[side]);        // whole-bitmap entry: hand back a copy
    blit(bmp, e[side], e.rect.x, e.rect.y);
    return bmp;
  };
  return {
    /** `before` is a snapshot nobody mutates afterwards; `after` is the bitmap as it is now. */
    record(before, after) {
      const e = entryFor(before, after);
      if (!e) return false;
      undoS.push(e); bytes += cost(e);
      for (const r of redoS) bytes -= cost(r);
      redoS = [];
      while (bytes > maxBytes && undoS.length > 1) bytes -= cost(undoS.shift());
      return true;
    },
    /** Returns the bitmap to continue with (the same object for in-place changes), or null. */
    undo(bmp) {
      const e = undoS.pop();
      if (!e) return null;
      redoS.push(e);
      return apply(bmp, e, 'before');
    },
    redo(bmp) {
      const e = redoS.pop();
      if (!e) return null;
      undoS.push(e);
      return apply(bmp, e, 'after');
    },
    canUndo: () => undoS.length > 0,
    canRedo: () => redoS.length > 0,
    clear() { undoS = []; redoS = []; bytes = 0; },
  };
}
