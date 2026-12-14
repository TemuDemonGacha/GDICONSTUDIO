# GDICONSTUDIO

GD Pack Studio. Plain HTML + ES modules, no build step.

- `index.html` — the app (dashboard, asset library, editor workspace)
- `assets.html` — the Phase 1 asset loader check
- `src/assets/` — manifest, loader, cache, plist parser
- `src/ui/` — interface

Icons come from Supernova3339/gavatar (labelled 2.2; patch number not stated).
Game assets are copyright RobTop Games and are fetched by the visitor's browser, not stored in this repo.

Run locally: `python3 -m http.server`, then open http://localhost:8000.
Tests: `node tests/loader.test.mjs && node tests/ui.test.mjs`
