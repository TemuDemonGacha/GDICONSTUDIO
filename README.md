# GDICONSTUDIO

GD Pack Studio. Plain HTML + ES modules, no build step.

- `index.html` — the app (dashboard, asset library, editor workspace)
- `assets.html` — the Phase 1 asset loader check
- `src/assets/` — manifest, loader, cache, plist parser
- `src/ui/` — interface, icon editor, sprite editor and Texture Loader pack tools
- `src/sprites/` — lossless PNG codec, pixel operations, viewport, history and IndexedDB storage

The **Sprites** section imports PNG files or creates transparent canvases. Pencil, eraser, fill,
eyedropper and rectangular selection operate on pixels; zoom and pan work directly on the canvas.
Sprites are saved in this browser with IndexedDB and can be exported as PNG. If IndexedDB is
unavailable, the editor reports that its fallback storage lasts only for the current session.
The icon editor also accepts HEX and RGB values for its game-colour layers and saves named colour
combinations with the project.
The **Packs** section imports ZIPs containing `pack.json` and PNG/PLIST sprite atlases, or creates
a new Texture Loader pack. Editing an atlas frame writes its pixels back to each matching
resolution while keeping the original PLIST geometry and untouched files. The full PNG
spritesheets can also be opened in the pixel editor and saved back to the pack; the editor keeps
sheet dimensions fixed so the PLIST remains compatible. Export rebuilds a compatible ZIP with the
edited PNGs and original pack metadata. Atlas edits are propagated to matching resolution
variants, so the same recolour is retained in UHD, HD and SD assets. In the pixel editor, the
Replace colour tool recolours matching visible pixels while preserving their alpha, and Brightness
can be applied to a selected area or the entire sheet. Each pack can also save custom named HEX/RGB
paint swatches for repeat use. Pack projects also support saved HEX/RGB recolour rules that apply
to every PNG resource in one operation; global brightness can also be adjusted across the pack.
Both operations preserve alpha and leave PLIST and other files intact. Imported packs containing
GameSheet03 or GameSheet04 can preview the current recolour and brightness settings before applying.
All imported files are listed in the pack editor: every PNG, including images without a PLIST entry,
can be opened directly, while PLIST/JSON and other resources remain downloadable and preserved.
Menu colour controls prepare a short list of the sheet's most-used visible colours automatically;
edit only the destination colours, preview the result, then apply it to the pack.

Icons come from Supernova3339/gavatar (labelled 2.2; patch number not stated).
Game assets are copyright RobTop Games and are fetched by the visitor's browser, not stored in this repo.

Run locally: `python3 -m http.server`, then open http://localhost:8000.
Tests: `node tests/loader.test.mjs && node tests/ui.test.mjs && node tests/sprites.test.mjs && node tests/packs.test.mjs`
