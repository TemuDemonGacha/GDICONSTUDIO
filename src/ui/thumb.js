// Lazy icon thumbnails: nothing downloads until the tile is near the screen.
import { h } from './dom.js';
import { loadIcon, layersOf, compose, service } from './icons.js';

const jobs = new WeakMap();
const queue = [];
let active = 0;
const MAX = 6;

const observer = 'IntersectionObserver' in globalThis
  ? new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      observer.unobserve(e.target);
      queue.push(e.target);
    }
    pump();
  }, { rootMargin: '200px' })
  : null;

function pump() {
  while (active < MAX && queue.length) {
    const box = queue.shift();
    if (!box.isConnected) continue;        // user already moved on
    active++;
    jobs.get(box)().finally(() => { active--; pump(); });
  }
}

export function thumb(type, id, label = '') {
  const box = h('span', { class: 'thumb loading', role: 'img', 'aria-label': label });
  jobs.set(box, async () => {
    try {
      const atlas = await loadIcon(type, id);
      box.replaceChildren(compose(atlas, layersOf(atlas, type, id)));
      box.classList.remove('loading');
    } catch {
      box.classList.replace('loading', 'failed');
      box.textContent = '!';
      box.title = 'Could not load this icon';
    }
  });
  if (observer) observer.observe(box);
  else { queue.push(box); queueMicrotask(pump); }
  return box;
}

/** After a failure: forget the short-lived "don't retry" records. */
export const allowRetry = () => service.cache.clearNegative();
