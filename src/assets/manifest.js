// GD Pack Studio — asset manifest (data + pure helpers, no I/O).
//
// Every fact below was observed on 2026-12-14:
//  - RobTop: http://robtopgames.com/Images/ directory listing
//  - GDImageBrowser: GitHub contents API, commit-pinned raw URLs
// Anything not observed is marked "unverified"; the loader never assumes it exists.

export const RESOLUTIONS = Object.freeze({
  sd: { suffix: '', label: 'SD' },
  hd: { suffix: '-hd', label: 'HD' },
  uhd: { suffix: '-uhd', label: 'UHD' },
});

// Sheets listed in GDImageBrowser assets/2.209 (png + plist at sd, hd, uhd for each).
const SHEETS_2209 = [
  'DungeonSheet', 'FireSheet_01', 'GJ_FontSheet', 'GJ_GameSheet', 'GJ_GameSheet02',
  'GJ_GameSheet03', 'GJ_GameSheet04', 'GJ_GameSheetEditor', 'GJ_GameSheetGlow',
  'GJ_LaunchSheet', 'GJ_ParticleSheet', 'GJ_PathSheet', 'GJ_ShopSheet', 'GJ_ShopSheet01',
  'GJ_ShopSheet02', 'GJ_ShopSheet03', 'GauntletSheet', 'PixelSheet_01', 'SecretSheet',
  'TowerSheet', 'TreasureRoomSheet', 'WorldSheet',
];

const GDIB_REF = '1dd0dd1919c67f4210ed7170c59b91521a089dc5'; // commit SHA => immutable URLs

// Per-icon files (one png + plist per icon) from gavatar assets/icons, commit df2023c.
// Highest id observed per gamemode; ids are contiguous from 01. The repo says "2.2" and
// states no patch number, so 2.2091 equivalence is UNVERIFIED.
export const ICON_VERSION = '2.2';
export const ICON_COUNTS = Object.freeze({
  player: 485, ship: 169, player_ball: 118, bird: 149, dart: 96,
  robot: 68, spider: 69, swing: 43, jetpack: 8,
});
export const iconSheet = (type, id) => `icons/${type}_${String(id).padStart(2, '0')}`;
const ICON_SHEETS = Object.entries(ICON_COUNTS)
  .flatMap(([type, n]) => Array.from({ length: n }, (_, i) => iconSheet(type, i + 1)));

export const MANIFEST = Object.freeze({
  schema: 1,
  cacheName: 'gdps-assets-v1',
  defaults: {
    version: '2.209',
    resolution: 'hd',            // mobile-friendly default; see pickDefaultResolution()
    timeoutMs: 20000,
    negativeTtlMs: { notFound: 24 * 3600e3, network: 10 * 60e3 },
  },

  sources: {
    'github-gdimagebrowser': {
      label: 'GitHub: undefined06855/GDImageBrowser',
      priority: 10,
      enabled: true,
      // https://raw.githubusercontent.com/{owner}/{repo}/{ref}/assets/{version}/{file}
      urlTemplate:
        'https://raw.githubusercontent.com/undefined06855/GDImageBrowser/{ref}/assets/{version}/{file}',
      ref: GDIB_REF,
      provides: { png: true, plist: true },
      // Version-specific inventory. `sheets: null` => folder exists but contents not inspected.
      versions: {
        '2.209': { sheets: SHEETS_2209, resolutions: ['sd', 'hd', 'uhd'] },
        '2.2081': { sheets: null, resolutions: null },
        '2.208': { sheets: null, resolutions: null },
        '2.2074': { sheets: null, resolutions: null },
        '2.2073': { sheets: null, resolutions: null },
        '2.204': { sheets: null, resolutions: null },
      },
      license: {
        status: 'unverified',
        note: 'Repo has no LICENSE file. Files are RobTop game assets (copyright RobTop Games). ' +
              'Fetched client-side by the visitor; never bundled or re-hosted by GD Pack Studio.',
        url: 'https://github.com/undefined06855/GDImageBrowser',
      },
    },

    'github-gavatar': {
      label: 'GitHub: Supernova3339/gavatar',
      priority: 30,
      enabled: true,
      urlTemplate: 'https://raw.githubusercontent.com/Supernova3339/gavatar/{ref}/assets/{file}',
      ref: 'df2023cd6360851b1c2058add6a3cfc4e579e99f',
      provides: { png: true, plist: true },
      versions: {
        [ICON_VERSION]: { sheets: ICON_SHEETS, resolutions: ['sd', 'hd', 'uhd'] },
      },
      license: {
        status: 'unverified',
        note: 'The repo\'s MIT license covers its code. The icons are RobTop game assets (copyright ' +
              'RobTop Games). Fetched client-side; never bundled or re-hosted by GD Pack Studio.',
        url: 'https://github.com/Supernova3339/gavatar',
      },
    },

    robtop: {
      label: 'RobTop Games /Images/',
      priority: 20,
      enabled: true,
      // Observed over plain http only. https is NOT verified, so none is invented.
      urlTemplate: 'http://robtopgames.com/Images/{file}',
      provides: { png: true, plist: false },   // no .plist files in the directory
      // Version of these PNGs is not stated anywhere => 'unknown'; never auto-paired with a plist.
      versions: {
        unknown: {
          sheets: ['GJ_GameSheet', 'GJ_GameSheet02', 'GJ_GameSheet03', 'GJ_GameSheet04', 'GauntletSheet'],
          resolutions: ['uhd'],              // only *-uhd.png observed
        },
      },
      pngOnly: true,
      license: {
        status: 'unverified',
        note: 'Public web directory on the developer\'s own site; no redistribution terms stated. ' +
              'Hotlinked for display only. CORS headers not verified.',
        url: 'https://robtopgames.com/Images/',
      },
    },
  },
});

/** Build the file name for a sheet. `sheet` is the base name without suffix/extension. */
export function sheetFile(sheet, resolution, ext) {
  const r = RESOLUTIONS[resolution];
  if (!r) throw new Error(`Unknown resolution "${resolution}"`);
  if (ext !== 'png' && ext !== 'plist') throw new Error(`Unknown extension "${ext}"`);
  return `${sheet}${r.suffix}.${ext}`;
}

/** Fill a source's URL template. Returns null when a required placeholder is missing. */
export function buildUrl(source, { version, file }) {
  let missing = false;
  const url = source.urlTemplate.replace(/\{(\w+)\}/g, (_, k) => {
    const v = { ref: source.ref, version, file }[k];
    if (v == null) missing = true;
    return v == null ? '' : encodeURI(v);
  });
  return missing ? null : url;
}

/** Light structural validation so a bad edit to the manifest fails loudly at startup. */
export function validateManifest(m) {
  const errors = [];
  if (m.schema !== 1) errors.push('unsupported schema');
  for (const [id, s] of Object.entries(m.sources || {})) {
    if (!s.urlTemplate) errors.push(`${id}: missing urlTemplate`);
    if (/\{ref\}/.test(s.urlTemplate || '') && !s.ref) errors.push(`${id}: template uses {ref} but no ref`);
    if (!s.license || !s.license.status) errors.push(`${id}: missing license.status`);
    if (!s.versions || !Object.keys(s.versions).length) errors.push(`${id}: no versions`);
  }
  return errors;
}

/** Default resolution for the device: HD on data-saver / low-memory, else the manifest default. */
export function pickDefaultResolution(nav = globalThis.navigator) {
  const conn = nav && nav.connection;
  const lowMem = nav && typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 2;
  if ((conn && conn.saveData) || lowMem) return 'hd';
  return MANIFEST.defaults.resolution;
}

/**
 * Does `source` claim to have this exact request? Returns {ok, reason}.
 * 'unverified' inventory counts as ok (we try it and handle a 404); a known inventory
 * that lacks the sheet is a definite no.
 */
export function sourceCanServe(source, { sheet, ext, version, resolution }) {
  if (!source.enabled) return { ok: false, reason: 'disabled' };
  if (!source.provides[ext]) return { ok: false, reason: `source has no .${ext} files` };
  const v = source.versions[version];
  if (!v) return { ok: false, reason: `version ${version} not offered` };
  if (v.resolutions && !v.resolutions.includes(resolution)) {
    return { ok: false, reason: `resolution ${resolution} not offered for ${version}` };
  }
  if (v.sheets && !v.sheets.includes(sheet)) return { ok: false, reason: `sheet ${sheet} not listed` };
  return { ok: true };
}
