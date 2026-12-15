// Hash router + shell. Routes: #/home, #/library/<category>, #/editor/<projectId>
import { createProjectStore } from './projects.js';
import { homeView } from './views/home.js';
import { libraryView } from './views/library.js';
import { editorView } from './views/editor.js';
import { spritesView } from './views/sprites.js';
import { spriteEditorView } from './views/sprite-editor.js';
import { createSpriteStore } from '../sprites/store.js';
import { createPackStore } from './pack-store.js';
import { packView, packsView } from './views/packs.js';

const views = { home: homeView, library: libraryView, editor: editorView, sprites: spritesView, sprite: spriteEditorView, packs: packsView, pack: packView };
const store = createProjectStore();
const spriteStore = createSpriteStore();
const packStore = createPackStore();
const main = document.getElementById('main');

function render() {
  const [, route = 'home', ...args] = location.hash.split('/');
  const name = Object.hasOwn(views, route) ? route : 'home';
  main.replaceChildren(views[name]({ store, spriteStore, packStore, args, open }));
  for (const a of document.querySelectorAll('.rail a[data-route]')) {
    a.removeAttribute('aria-current');
    const active = name === 'sprite' ? 'sprites' : name === 'pack' ? 'packs' : name;
    if (a.dataset.route === active) a.setAttribute('aria-current', 'page');
  }
  document.title = `GD Pack Studio – ${name[0].toUpperCase()}${name.slice(1)}`;
  scrollTo(0, 0);
}

function open(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

addEventListener('hashchange', () => {
  if (location.hash === '#main') return;   // skip link
  render();
});
render();
