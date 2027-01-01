(function () {
  'use strict';

  // ── Leaflet loader — shared promise so CSS+JS are fetched only once ───────
  let _leafletPromise = null;
  function loadLeaflet() {
    if (_leafletPromise) return _leafletPromise;
    _leafletPromise = Promise.all([
      import('https://esm.sh/leaflet@1.9.4'),
      fetch('https://esm.sh/leaflet@1.9.4/dist/leaflet.css').then(r => r.text())
    ]).then(([mod, css]) => ({ L: mod.default, css }));
    return _leafletPromise;
  }

  // ── Localisation ──────────────────────────────────────────────────────────
  // English is built in (it is also the fallback for any key a translation lacks, and the
  // only language available when locale files can't be fetched, e.g. from file://).
  // Every other language lives in joinfs-map-<lang>.json in the same folder as this script
  // and is fetched on demand. Language: the element's `lang` attribute, else the browser's
  // languages.
  const EN = {
    'layer.dark': 'Dark', 'layer.light': 'Light (OSM)', 'layer.satellite': 'Satellite',
    'layer.title': 'Map layer: {current} (click, or press L, for {next})',
    'traffic.pilotOnly': 'Showing pilots only (click, or press T, to also show replayed/AI traffic)',
    'traffic.all': 'Showing all traffic incl. replayed/AI (click, or press T, for pilots only)',
    'status.connecting': 'connecting…',
    'badge.recorded': 'Replay', 'badge.ai': 'AI',
    'chooser.title': '{n} aircraft here — pick one:',
    'follow.start': 'Follow on map', 'follow.stop': 'Stop following', 'follow.waiting': 'Waiting for {name}…', 'follow.several': 'Several pilots are called {name}. Pick yours.',
    'default.set': 'Set {name} as default pilot', 'default.remove': 'Remove default pilot',
    'pick.title': 'Which aircraft are you?', 'pick.close': 'Close (Esc)', 'pick.offline': 'Not online', 'pick.empty': 'No aircraft online yet',
    'pick.callsign': 'Callsign', 'pick.type': 'Type', 'help.choose': 'Choose your aircraft',
    'help.defaultPilot': 'Choose a default pilot with the star in an aircraft popup to follow them whenever the map opens.',
    'trail.show': 'Show trail', 'trail.hide': 'Hide trail', 'trail.clear': 'Clear', 'trail.points': '({n} pts)',
    'popup.pilot': 'Pilot', 'popup.route': 'Route', 'popup.airline': 'Airline', 'popup.flightNo': 'Flight No.',
    'popup.registration': 'Registration', 'popup.rules': 'Rules', 'popup.altitude': 'Altitude',
    'popup.speed': 'Speed', 'popup.heading': 'Heading', 'popup.squawk': 'Squawk',
    'popup.com1': 'COM 1', 'popup.com2': 'COM 2', 'popup.gear': 'Gear', 'popup.flaps': 'Flaps',
    'popup.lights': 'Lights', 'popup.engines': 'Engines', 'popup.rotor': 'Rotor', 'popup.livery': 'Livery',
    'popup.gearDown': 'down',
    'unit.ft': 'ft', 'unit.kts': 'kts', 'unit.rpm': 'rpm',
    'help.button': 'Help and keyboard shortcuts (?)', 'help.title': 'Help', 'help.intro': 'These keys work while the page has focus.',
    'help.close': 'Close help (Esc or ?)', 'help.key': 'Key', 'help.action': 'Action',
    'help.layer': 'Cycle the map layer', 'help.traffic': 'Show or hide replayed and AI traffic',
    'help.zoomIn': 'Zoom in (magnify)', 'help.zoomOut': 'Zoom out (more area)',
    'help.unfollow': 'Stop following the aircraft', 'help.help': 'Show or hide this help',
    'help.pointer': 'Click or tap an aircraft for details and to follow it. Drag to pan, scroll or pinch to zoom.',
    'help.controls': 'The buttons only appear when the view is large enough; open it fullscreen to use them.',
    'help.dblclickZoom': 'Double-click the map to zoom in.', 'help.dblclickFullscreen': 'Double-click the map to enter or leave fullscreen.',
    'light.nav': 'Nav', 'light.beacon': 'Beacon', 'light.landing': 'Landing', 'light.taxi': 'Taxi', 'light.strobe': 'Strobe',
  };
  // One list drives both the key handler and the help dialog, so they cannot drift apart.
  const SHORTCUTS = [
    { keys: ['l'],      label: 'L',   desc: 'help.layer',    run: m => m.cycleLayer() },
    { keys: ['t'],      label: 'T',   desc: 'help.traffic',  run: m => m.toggleTraffic() },
    { keys: ['+', '='], label: '+',   desc: 'help.zoomIn',   run: m => m._map && m._map.zoomIn() },
    { keys: ['-'],      label: '-',   desc: 'help.zoomOut',  run: m => m._map && m._map.zoomOut() },
    { keys: ['escape'], label: 'Esc', desc: 'help.unfollow', run: m => {
      if (!m._help.hidden) m._toggleHelp(false);
      else if (m._follow) m.unfollow();
    } },
    { keys: ['c'],      label: 'C',   desc: 'help.choose',   run: m => m._userChoose() },
    { keys: ['?'],      label: '?',   desc: 'help.help',     run: m => m._toggleHelp() },
  ];
  const LOCALES = ['en', 'de', 'es', 'fr', 'it', 'ko', 'nl', 'pt', 'uk'];

  // document.currentScript is only set while the script first runs — capture it now.
  // Null when loaded some other way (module import, inlined): English only then.
  const SCRIPT_URL = document.currentScript && document.currentScript.src;

  // lang → Promise<dictionary>, fetched once per page however many maps there are
  const _localeCache = new Map();
  function loadLocale(lang) {
    if (lang === 'en' || !SCRIPT_URL) return Promise.resolve({});
    if (!_localeCache.has(lang)) {
      const url = new URL(`joinfs-map-${lang}.json`, SCRIPT_URL);
      _localeCache.set(lang, fetch(url)
        .then(r => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .catch(err => {
          // still usable in English, but say why the translation is missing
          console.warn(`<joinfs-map>: could not load translation "${lang}" from ${url} (${err.message}) — using English`);
          return {};
        }));
    }
    return _localeCache.get(lang);
  }

  // "de-AT" → "de". The attribute wins; otherwise the first browser language we support.
  function resolveLang(attr) {
    for (const tag of [attr, ...(navigator.languages || [navigator.language])]) {
      const primary = String(tag || '').split('-')[0].toLowerCase();
      if (LOCALES.includes(primary)) return primary;
    }
    return 'en';
  }

  // ── Tile layer URLs ───────────────────────────────────────────────────────
  // Each theme is a list of stacked tile layers, drawn bottom-to-top.
  // CARTO's dark basemap was dropped when CARTO began requiring an API key
  // (Aug 2026) — unauthenticated tiles now carry an "API KEY REQUIRED" watermark.
  // Esri's Dark Gray Canvas is still served keyless, but splits basemap and
  // place-name labels into two layers, so dark needs both. Its raster LODs stop
  // at zoom 16 (maxNativeZoom); Leaflet upscales past that instead of blanking.
  const TILES = {
    light: [{
      url:         'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom:     19,
    }],
    dark: [{
      url:           'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      attribution:   'Tiles © <a href="https://www.esri.com/">Esri</a> — Esri, HERE, Garmin, © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxNativeZoom: 16,
      maxZoom:       19,
    }, {
      // place-name labels — transparent overlay, stacked above the base layer.
      // className marks it as the layer the `label-css` attribute restyles
      // (raster tiles → CSS filter/opacity, see _labelCss).
      url:           'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
      maxNativeZoom: 16,
      maxZoom:       19,
      className:     'joinfs-labels',
    }],
    // Esri World Imagery — no label overlay. Native tiles are available up to z19
    // in most areas; Leaflet upscales beyond that.
    satellite: [{
      url:         'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      attribution: 'Tiles © <a href="https://www.esri.com/">Esri</a> — Esri, Maxar, Earthstar Geographics, and the GIS User Community',
      maxZoom:     19,
    }],
  };

  // Idle fade of the map controls (zoom, traffic, layer, connected badge).
  const CONTROLS_IDLE_MS       = 15000; // no mouse movement in the top strip for this long → dim
  const CONTROLS_TOP_ZONE      = 0.2;   // the "top strip": this fraction of the map's height…
  const CONTROLS_MIN_ZONE_PX   = 64;    // …but at least this many px, so small maps still cover the buttons

  // Layer button cycles through these; `theme="auto"` resolves to dark/light first.
  const LAYER_ORDER  = ['dark', 'light', 'satellite'];

  // Single "layer stack" glyph (same as the joinfs-jfs-toolkit's <jfs-map>).
  const ICON_ATTRS = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
  const LAYER_STACK_ICON =
    `<svg ${ICON_ATTRS}><path d="M12 3 2 8l10 5 10-5-10-5Z"/><path d="M2 13l10 5 10-5"/><path d="M2 17.5l10 5 10-5"/></svg>`;

  // "Centre on this aircraft" glyph: a bullseye inside crosshair ticks. Used for the follow
  // badge and the popup's follow link (a play triangle there suggested starting a replay).
  // `off` adds a diagonal slash for "stop following".
  const targetIcon = (size, off = false) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" ` +
    `stroke="currentColor" stroke-width="2.2" stroke-linecap="round">` +
    `<circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/>` +
    `<path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4"/>${off ? '<path d="M4 20 20 4"/>' : ''}</svg>`;

  // Traffic-visibility icons: the top-down airplane silhouette the map itself draws.
  // One plane = pilots only; a small formation of three = all traffic.
  const PLANE_PATH = 'M12 2L14 9L22 13V15L14 13L13 19L16 21V22L12 21L8 22V21L11 19L10 13L2 15V13L10 9Z';
  const TRAFFIC_ICON_PILOT = `<svg ${ICON_ATTRS}><path d="${PLANE_PATH}"/></svg>`;
  const TRAFFIC_ICON_ALL =
    `<svg ${ICON_ATTRS.replace('stroke-width="1.8"', 'stroke-width="3"')}>` +
    ['6 0', '0 12', '12 12']
      .map(t => `<g transform="translate(${t}) scale(.5)"><path d="${PLANE_PATH}"/></g>`).join('') +
    '</svg>';

  // Traffic types the server tags aircraft with (`trafficType`); anything else
  // (including a missing field from an older server) counts as a real pilot.
  const TRAFFIC_TYPES = ['pilot', 'recorded', 'ai'];
  function trafficTypeOf(ac) {
    return ac && (ac.trafficType === 'recorded' || ac.trafficType === 'ai') ? ac.trafficType : 'pilot';
  }
  const TRAFFIC_PREFIX = { recorded: '(R) ', ai: '(A) ' };
  // Outline colours distinguishing non-pilot traffic from real pilots.
  const TRAFFIC_STROKE = { recorded: '#06b6d4', ai: '#9ca3af' };

  // ── Identity & escaping ───────────────────────────────────────────────────
  // The server's guid is unique per aircraft. Without one (older server), fall
  // back to callsign|nickname — the best available, though twins can't be told apart.
  // The viewer's default pilot: one nickname, shared by all JoinFS components of the same origin.
  const DEFAULT_PILOT_KEY = 'joinfs.defaultPilot';
  const DEFAULT_PILOT_EVENT = 'joinfs-default-pilot';
  function readDefaultPilot() { try { return localStorage.getItem(DEFAULT_PILOT_KEY) || ''; } catch (e) { return ''; } }
  function writeDefaultPilot(name) {
    try { if (name) localStorage.setItem(DEFAULT_PILOT_KEY, name); else localStorage.removeItem(DEFAULT_PILOT_KEY); } catch (e) { /* ignore */ }
    window.dispatchEvent(new CustomEvent(DEFAULT_PILOT_EVENT, { detail: { pilot: name || null } }));
  }
  const FOLLOW_NEWER_MS = 2000;   // a newer record of the followed pilot takes over only once it is this much newer
  // Two different people under one followed nickname, as opposed to one pilot who changed aircraft (whose old record just goes
  // quiet): with nobody followed yet, two live records are enough; otherwise both must have kept reporting side by side.
  const LIVE_MS = 35000;
  // The starred (default) pilot: with exactly one of them online, that one is followed without asking; otherwise the pilot list opens.
  const ONLINE_MS = 45000, SIDE_BY_SIDE_MS = 5000, NEWER_MS = 2000;
  // records: the real pilots carrying the starred name [{ key, first, last }]. Two records count as two pilots when nobody is
  // selected yet, or both keep reporting side by side; a pilot who changes aircraft only leaves a quiet record behind.
  function starredChoice(records, currentKey, now = Date.now()) {
    const online = records.filter(r => now - r.last < ONLINE_MS).sort((a, b) => b.last - a.last);
    if (!online.length) return { key: null, count: 0 };
    const current = online.find(r => r.key === currentKey);
    const sideBySide = (a, b) => Math.min(a.last, b.last) - Math.max(a.first, b.first) > SIDE_BY_SIDE_MS;
    if (online.length > 1 && (!current || online.some(r => r !== current && sideBySide(r, current)))) return { key: current ? current.key : null, count: online.length };
    return { key: current && online[0].last - current.last <= NEWER_MS ? current.key : online[0].key, count: 1 };
  }
  function severalPilots(records, following, now = Date.now()) {
    const live = records.filter(r => now - r.last < LIVE_MS);
    if (live.length < 2) return false;
    return !following || live.some((a, i) => live.slice(i + 1).some(b => Math.min(a.last, b.last) - Math.max(a.first, b.first) > SIDE_BY_SIDE_MS));
  }
  const STAR_PATH = 'M12 3l2.7 5.6 6.1.8-4.5 4.2 1.2 6.1-5.5-3-5.5 3 1.2-6.1-4.5-4.2 6.1-.8z';

  // The pilot list: who flies, with the star that sets the default pilot. A native modal dialog, so a small tile does not squeeze it.
  const PILOT_LIST_CSS = `
    dialog.joinfs-pilots { width: min(26rem, calc(100vw - 16px)); max-height: min(32rem, calc(100vh - 16px)); box-sizing: border-box; padding: 0; border: 0;
      border-radius: 10px; overflow: auto; background: #fff; color: #1e293b; box-shadow: 0 8px 28px rgba(0,0,0,.55);
      font: 14px/1.4 system-ui, sans-serif; letter-spacing: normal; text-align: start; text-transform: none; cursor: auto; }
    dialog.joinfs-pilots.dark { background: #14161c; color: #e2e8f0; }
    dialog.joinfs-pilots::backdrop { background: rgba(0,0,0,.55); }
    .joinfs-pilots .sheet { padding: 8px 12px 12px; }
    .joinfs-pilots header { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .joinfs-pilots h2 { margin: 0; font-size: 16px; }
    .joinfs-pilots button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; text-align: start; }
    .joinfs-pilots button.close { flex: none; min-width: 40px; min-height: 40px; font-size: 22px; text-align: center; }
    .joinfs-pilots table { width: 100%; border-collapse: collapse; }
    .joinfs-pilots th, .joinfs-pilots td { text-align: start; padding: 2px 8px 2px 0; vertical-align: middle; }
    .joinfs-pilots th { font-weight: 400; font-size: 12px; opacity: .7; }
    .joinfs-pilots .who { display: flex; align-items: center; gap: 4px; }
    .joinfs-pilots .name { min-height: 40px; font-weight: 600; overflow-wrap: anywhere; }
    .joinfs-pilots .star { flex: none; display: inline-grid; place-items: center; width: 40px; height: 40px; }
    .joinfs-pilots .star svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linejoin: round; pointer-events: none; }
    .joinfs-pilots .star[aria-pressed="true"] svg { fill: #2563eb; stroke: #2563eb; }
    .joinfs-pilots .tag { font-size: 12px; opacity: .7; }
    .joinfs-pilots p { margin: 8px 0 0; }
    .joinfs-pilots [hidden] { display: none; }
  `;
  // t: translator, choose(key): follow that aircraft, star(name | null): set or remove the default pilot, closed(): dismissed
  function createPilotList(parent, { t, choose, star, closed }) {
    const h = (tag, props, into) => { const e = Object.assign(document.createElement(tag), props); if (into) into.appendChild(e); return e; };
    const el = h('dialog', { className: 'joinfs-pilots' }, parent);
    h('style', { textContent: PILOT_LIST_CSS }, el);
    const body = h('div', { className: 'sheet' }, el), head = h('header', {}, body);
    const title = h('h2', { id: 'joinfs-pilots-title' }, head), x = h('button', { type: 'button', className: 'close', textContent: '×' }, head);
    el.setAttribute('aria-labelledby', title.id);
    const table = h('table', {}, body), tr = h('tr', {}, h('thead', {}, table));
    const heads = [0, 1, 2].map(() => h('th', { scope: 'col' }, tr)), tbody = h('tbody', {}, table), empty = h('p', {}, body);
    let sig = '', wasOpen = false;
    const label = (b, text) => { b.title = text; b.setAttribute('aria-label', text); };
    const dismissed = () => { if (!wasOpen) return; wasOpen = false; closed(); };
    const list = {
      get open() { return el.hasAttribute('open'); },
      show() { if (list.open) return; wasOpen = true; if (el.showModal && el.isConnected) el.showModal(); else el.setAttribute('open', ''); x.focus(); },
      close() { if (!list.open) return; if (el.close) el.close(); else el.removeAttribute('open'); dismissed(); },
      // rows: [{ key, pilot, callsign, type, traffic, tag }]; starred: the default pilot's name; stars: whether a default can be set
      render({ rows, starred, stars = true, dark = false }) {
        el.classList.toggle('dark', dark);
        title.textContent = t('pick.title'); label(x, t('pick.close'));
        [t('popup.pilot'), t('pick.callsign'), t('pick.type')].forEach((text, i) => { heads[i].textContent = text; });
        const want = (starred || '').toLowerCase();
        const away = stars && want && !rows.some(r => r.traffic === 'pilot' && (r.pilot || '').toLowerCase() === want) ? starred : '';
        const all = away ? [{ key: '', pilot: away, traffic: 'pilot', offline: true }, ...rows] : rows;
        empty.textContent = t('pick.empty'); empty.hidden = rows.length > 0;
        const now = JSON.stringify([title.textContent, stars, all.map(r => [r.key, r.pilot, r.callsign, r.type, r.traffic, r.tag])]);
        if (now !== sig) {      // rebuilding on every message would drop the keyboard focus
          sig = now;
          tbody.replaceChildren(...all.map(r => {
            const row = h('tr', {}), who = h('div', { className: 'who' }, h('td', {}, row));
            const s = h(stars && r.traffic === 'pilot' && r.pilot ? 'button' : 'span', { className: 'star' }, who);
            if (s.tagName === 'BUTTON') {
              s.type = 'button'; s.dataset.name = r.pilot;
              s.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${STAR_PATH}"/></svg>`;
            }
            if (r.offline) {
              h('span', { textContent: r.pilot }, who);
              h('td', { colSpan: 2, className: 'tag', textContent: t('pick.offline') }, row);
              return row;
            }
            const name = h('button', { type: 'button', className: 'name', textContent: r.pilot || '–' }, who);
            name.dataset.key = r.key;
            if (r.tag) h('span', { className: 'tag', textContent: `· ${r.tag}` }, who);
            h('td', { textContent: r.callsign || '–' }, row);
            h('td', { textContent: r.type || '–' }, row);
            return row;
          }));
        }
        for (const s of tbody.querySelectorAll('button.star')) {
          const on = s.dataset.name.toLowerCase() === want;
          s.setAttribute('aria-pressed', String(on));
          label(s, on ? t('default.remove') : t('default.set', { name: s.dataset.name }));
        }
      },
    };
    x.addEventListener('click', () => list.close());
    el.addEventListener('close', dismissed);
    el.addEventListener('pointerdown', e => { if (e.target === el) list.close(); });      // the dimmed backdrop
    el.addEventListener('dblclick', e => e.stopPropagation());
    el.addEventListener('click', e => {
      e.stopPropagation();
      const s = e.target.closest('button.star'), name = e.target.closest('button.name');
      if (s) star(s.getAttribute('aria-pressed') === 'true' ? null : s.dataset.name);
      else if (name) { list.close(); choose(name.dataset.key); }
    });
    return list;
  }

  function keyOf(ac) {
    return ac.guid || `${ac.callsign || ''}|${ac.nickname || ''}`;
  }

  // Callsigns/nicknames are pilot-controlled and end up in innerHTML.
  function esc(v) {
    return String(v ?? '').replace(/[&<>"']/g,
      c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ── CSS injected into shadow root when dark mode is active ────────────────
  const DARK_POPUP_CSS = `
    .leaflet-popup-content-wrapper,
    .leaflet-popup-tip {
      background: #1e2433;
      color: #e2e8f0;
      box-shadow: 0 3px 14px rgba(0,0,0,.7);
    }
    .leaflet-popup-close-button { color: #94a3b8 !important; }
    .leaflet-bar { box-shadow: none !important; }
    .leaflet-bar a {
      background-color: rgba(20,22,28,.85) !important;
      color: #e2e8f0 !important;
      border-color: rgba(255,255,255,.1) !important;
    }
    .leaflet-bar a:hover { background-color: rgba(60,66,80,.95) !important; }
    .leaflet-control-attribution {
      background: rgba(30,36,51,.85) !important;
      color: #64748b !important;
    }
    .leaflet-control-attribution a { color: #60a5fa !important; }`;

  // ── Normalise MSFS locPak key → plain ICAO designator ────────────────────
  // "ATCCOM.AC_MODEL_B738.0.tts" → "B738"   (suffixed)
  // "ATCCOM.AC_MODEL_A350"       → "A350"    (bare)
  // "B738"                       → "B738"    (already plain)
  function normalizeType(icaoType) {
    if (!icaoType) return '';
    return icaoType
      .replace(/^ATCCOM\.AC_MODEL(_| )(.+?)(?:\.\d+\.(?:tts|text))?$/, '$2')
      .toUpperCase().trim();
  }

  // ── Aircraft type classification from ICAO designator ────────────────────
  function classifyType(icaoType) {
    if (!icaoType) return 'generic';
    const t = normalizeType(icaoType);

    const heliExact = ['EC35','EC45','EC55','EC65','EC75','EC25','R22','R44','R66',
      'B06','B07','B206','B407','B412','B429','B505','H125','H130','H135','H145',
      'H155','H160','H175','H215','H225','A109','A119','A139','A169','A189',
      'MD902','MD520','LYNX','PUMA','MERLIN','CHUK','GALE','S76','S92',
      'UH60','UH72','AH64','CH47','CH53','MH60','MH47'];
    if (heliExact.includes(t)) return 'helicopter';
    if (/^(EC[0-9]|R[24][0-9]?|H[0-9]|BO[0-9]|BK[0-9]|AS3[0-9]|AS5[0-9]|SA3[0-9]|AW[0-9]|S7[0-9]|S9[0-9]|UH|AH|CH|MH|HH|OH)/.test(t)) return 'helicopter';

    const gliderExact = ['ASK21','ASK13','ASK18','LS4','LS6','LS8','LS10','DG40','DG60','DG80',
      'ASG29','ASH31','ASW28','ASW27','PIK20','K21','K8','K13','G103','SF25',
      'JS1','EB28','SZD50','SZD55','PW5','PW6','LAK17','NIMB'];
    if (gliderExact.includes(t)) return 'sailplane';
    if (/^(ASK|ASW|ASG|ASH|LS[0-9]|DG[0-9]|K-?[0-9]|LAK|PIK|SZD|NIMB|PW[0-9]|JS[0-9])/.test(t)) return 'sailplane';

    const milExact = ['F16','F15','F18','F35','F22','F14','F5','F4','A10','AV8B',
      'B1','B2','B52','EF2000','EUFI','GROB','GRPEN','MIG29','MIG35',
      'SU27','SU30','SU35','SU57','KC135','KC10','KC767','E3','E8','P3','P8',
      'C130','C17','C5','U2','SR71','T38','T45','L39','MB339','M346'];
    if (milExact.includes(t)) return 'military';
    if (/^(F[0-9]{1,2}[A-Z]?$|AV8|B[12][A-Z]?$|EF[0-9]|MIG|SU[0-9]{2}|YAK[0-9]|KC[0-9]|E-?3[A-Z]|T-?[0-9]{2})/.test(t)) return 'military';

    const tpExact = ['ATR42','ATR72','DH8A','DH8B','DH8C','DH8D','Q300','Q400',
      'SF34','SW4','BE1900','BE99','E120','MA60','MA600','IL18','AN24','AN26',
      'DHC6','DHC7','P180','C208','PC12','JS32','JS41','L410','LET4'];
    if (tpExact.includes(t)) return 'turboprop';
    if (/^(ATR|DH8|DHC|SF3|AT[4-7]|AN[0-9]|IL1[0-9]|LET|L41|SW[0-9]|JS[0-9]|C208|PC1[02])/.test(t)) return 'turboprop';

    const rjExact = ['CRJ2','CRJ7','CRJ9','CRJX','E170','E175','E190','E195',
      'ERJ145','ERJ135','ARJ21','MRJ90','MRJ70','BCS1','BCS3','RJ85','RJ1H',
      'B461','B462','B463','DC91','DC92','DC93','F70','F100','BAE146'];
    if (rjExact.includes(t)) return 'regional-jet';
    if (/^(CRJ|ERJ|E17[05]|E19[05]|BCS|ARJ|MRJ|RJ[0-9]|F7[05]|F10[05]|B46[0-9])/.test(t)) return 'regional-jet';

    // Large jets: classic codes + Boeing MAX (B3[789X]M), 787-10 (B7[0-9]X),
    // Airbus NEO/XLR narrow-body (A[12][0-9][NX]), NEO/K wide-body (A3[0-9][NK])
    if (/^(B7[0-9]{2}|B7[0-9]X|B3[789X]M|A[23][0-9]{2}|A[12][0-9][NX]|A3[0-9][NK]|A38[08]|DC1[08]|MD1[01]|MD8[0-9]|MD9[0-9]|L101|IL6[246]|IL7[46]|IL9[06]|TU[0-9]{3}|AN1[24]|AN1[47]|AN2[24]|C5[AB]?)/.test(t)) return 'large-jet';

    return 'ga';
  }

  // ── SVG cache for lazy-loaded aircraft shapes ─────────────────────────────
  const _svgCache   = new Map(); // filename → svg text
  const _svgLoading = new Map(); // filename → in-flight Promise (dedup concurrent fetches)
  // Shapes the CDN answered 404 for. Not asked for again until the page is reloaded (the
  // category fallback icon is used instead), so a missing type costs one request, not one per update.
  const _svgMissing = new Set();

  function requireSvg(filename) {
    if (_svgCache.has(filename))   return Promise.resolve(_svgCache.get(filename));
    if (_svgMissing.has(filename)) return Promise.resolve(null);
    if (_svgLoading.has(filename)) return _svgLoading.get(filename);
    const url = `https://cdn.jsdelivr.net/gh/joeherwig/AircraftIconsSVG@main/Shapes%20SVG/${encodeURIComponent(filename)}`;
    const p = fetch(url)
      .then(r => { if (r.status === 404) _svgMissing.add(filename); return r.ok ? r.text() : null; })
      .then(text => { if (text) _svgCache.set(filename, text); _svgLoading.delete(filename); return text; })
      .catch(() => { _svgLoading.delete(filename); return null; });
    _svgLoading.set(filename, p);
    return p;
  }

  // Category fallback filenames — one known SVG per category
  const CATEGORY_SVG = {
    'large-jet':    'A20N.svg',
    'regional-jet': 'CRJ9.svg',
    'turboprop':    'DH8D.svg',
    'ga':           'C172.svg',
    'helicopter':   'EC45.svg',
    'sailplane':    'ASK21.svg',
    'military':     'F16.svg',
    'generic':      'Unidentified.svg',
  };

  function getSvgFilename(icaoType) {
    const t = normalizeType(icaoType);
    return t ? t + '.svg' : null;
  }

  function getCategoryFallback(icaoType) {
    return CATEGORY_SVG[classifyType(icaoType)] || null;
  }

  // ── Altitude-based color (ADSBExchange/tar1090 scheme) ───────────────────
  function altColor(altFt) {
    if (altFt == null || altFt === '') return 'hsl(0,0%,75%)';
    const ft = Number(altFt);
    if (ft <= 0) return 'hsl(0,0%,45%)';
    let hue;
    if (ft < 2000)        hue = 20;
    else if (ft < 10000)  hue = 20  + (ft - 2000)  / 8000  * 120;
    else if (ft <= 40000) hue = 140 + (ft - 10000) / 30000 * 160;
    else                  hue = 300;
    return `hsl(${Math.round(hue)},88%,44%)`;
  }

  // ── Trail helpers ─────────────────────────────────────────────────────────

  // ── Ownerless duplicates ──────────────────────────────────────────────────
  // A hub can relay one replayed aircraft twice: once as a proper aircraft of its owner
  // (nickname set) and once as an "ownerless" copy whose owner node it can't resolve
  // (empty nickname, guid ffffffff-…). Both stream in, so the aircraft would be drawn twice.
  // An ownerless aircraft is treated as such a duplicate when an aircraft with the same
  // callsign and type that DOES have an owner is nearby.
  const GHOST_RADIUS_M = 5000;

  function identityOf(ac) {
    const cs = (ac.callsign || '').trim().toLowerCase();
    return cs ? `${cs}|${normalizeType(ac.icaoType)}` : '';
  }

  function distanceM(a, b) {
    const r = Math.PI / 180, dLat = (b.latitude - a.latitude) * r, dLon = (b.longitude - a.longitude) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * r) * Math.cos(b.latitude * r) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
  }

  // The server reports heading as a signed angle (e.g. -90 for due west); store it as a
  // compass heading from 0 up to 360, keeping the tenths of a degree the server sends: the
  // record is shared with the other instruments of a page (the G5's heading tape moves with
  // the tenths), so it must not be rounded here. Missing/non-numeric values are left alone.
  function normalizeHeading(h) {
    const n = Number(h);
    if (h == null || h === '' || !Number.isFinite(n)) return h;
    const m = n % 360;      // a positive heading is left exactly as sent (no +360 -360 round trip that would add float noise)
    return m < 0 ? m + 360 : m;
  }

  function headingDiff(a, b) {
    const d = ((b - a) % 360 + 360) % 360;
    return d > 180 ? d - 360 : d;
  }

  // JoinFS reports this fixed position (0°N 90.000323°E) whenever an aircraft's real
  // position isn't known yet — not just before its first real fix, but any time
  // mid-session too. Treat every occurrence as "no data this tick", never real data,
  // or it draws a spurious line across the globe to/from it.
  function isPlaceholderPosition(ac) {
    return ac.latitude === 0 && Math.abs(ac.longitude - 90.000323) < 1e-6;
  }

  const _LS_PREFIX = 'joinfs-trail-';
  // Shared by _scheduleTrailCleanup (in-session) and _sweepOrphanedTrails (page-load).
  const TRAIL_CLEANUP_GRACE_MS = 15 * 60 * 1000;

  function _lsKey(key)  { return _LS_PREFIX + key; }

  function _loadTrailData(key) {
    try {
      const raw = localStorage.getItem(_lsKey(key));
      if (raw) {
        const d = JSON.parse(raw);
        return {
          show: !!d.show, pts: d.pts || [],
          pilotName: d.pilotName || '', registration: d.registration || '',
          startedAt: d.startedAt || null,
        };
      }
    } catch {}
    return { show: false, pts: [], pilotName: '', registration: '', startedAt: null };
  }

  // meta identifies whose trail this is when inspecting localStorage directly —
  // the storage key itself is just an opaque guid/callsign.
  function _saveTrailData(key, show, pts, meta) {
    try {
      localStorage.setItem(_lsKey(key), JSON.stringify({
        show, pts,
        pilotName: meta.pilotName || '', registration: meta.registration || '',
        startedAt: meta.startedAt || null,
        updatedAt: Date.now(),
      }));
    } catch {}
  }

  // Runs once per page load, before any aircraft_update has arrived, so there's no
  // "still live" set to check against — a trail last written more than the grace
  // period ago is orphaned by definition. Catches trails whose owning aircraft
  // vanished while the page was closed, which _scheduleTrailCleanup's in-session
  // timer can never see.
  function _sweepOrphanedTrails() {
    const cutoff = Date.now() - TRAIL_CLEANUP_GRACE_MS;
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const lsKey = localStorage.key(i);
      if (!lsKey || !lsKey.startsWith(_LS_PREFIX)) continue;
      try {
        const d = JSON.parse(localStorage.getItem(lsKey));
        if (!d.updatedAt || d.updatedAt < cutoff) localStorage.removeItem(lsKey);
      } catch {
        localStorage.removeItem(lsKey);
      }
    }
  }

  // ── Icon helpers ──────────────────────────────────────────────────────────

  // Map icon-size attr (1–10) to pixels: 1→92 px, 5→140 px, 10→200 px
  function iconPx(sizeAttr) { return 40 + sizeAttr * 1; }

  // Layers to colorize (by inkscape:label, lowercased)
  const COLORED_LABELS = new Set(['pfade', 'shape', 'outline', 'path', 'accent']);

  const _INKSCAPE_NS = 'http://www.inkscape.org/namespaces/inkscape';

  // Colouring parses and serialises the whole SVG. That is far too much work for every position update of every aircraft (10 times a second
  // on a busy feed), and the result only depends on the shape, the colours and the stroke width, so it is remembered.
  const _colorCache = new Map();    // svgText → Map(colours and width → coloured SVG)
  function colorSvg(svgText, fillColor, strokeColor, strokeWidth) {
    let variants = _colorCache.get(svgText);
    if (!variants) { if (_colorCache.size > 200) _colorCache.clear(); variants = new Map(); _colorCache.set(svgText, variants); }
    const key = `${fillColor}|${strokeColor}|${strokeWidth}`;
    let out = variants.get(key);
    if (out === undefined) { if (variants.size > 400) variants.clear(); out = colorSvgUncached(svgText, fillColor, strokeColor, strokeWidth); variants.set(key, out); }
    return out;
  }

  function colorSvgUncached(svgText, fillColor, strokeColor, strokeWidth) {
    const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    // strip any embedded <title> - the aircraft-shape SVGs carry a static one (e.g.
    // "A320 neo") that the browser shows as a native tooltip on hover, but it can't
    // reflect per-aircraft data. A dynamic Leaflet tooltip is bound on the marker
    // instead (see _tooltipHtml), which would otherwise show alongside/underneath this.
    for (const titleEl of Array.from(doc.getElementsByTagName('title'))) {
      titleEl.remove();
    }
    for (const g of doc.getElementsByTagName('g')) {
      // inkscape:label is a namespace-prefixed XML attribute — CSS attribute
      // selectors can't match it, so read it directly via getAttribute / getAttributeNS
      const label = (g.getAttributeNS(_INKSCAPE_NS, 'label') ||
                     g.getAttribute('inkscape:label') || '').toLowerCase();
      if (!COLORED_LABELS.has(label)) continue;
      for (const el of g.querySelectorAll('path,circle,ellipse,rect,polygon,polyline')) {
        let s = el.getAttribute('style') || '';
        s = s.replace(/\bfill\s*:[^;]+/, `fill:${fillColor}`);
        s = s.replace(/\bstroke\s*:[^;]+/, `stroke:${strokeColor}`);
        if (strokeWidth != null)
          s = s.replace(/\bstroke-width\s*:[^;]+/, `stroke-width:${strokeWidth}`);
        el.setAttribute('style', s);
      }
    }
    return new XMLSerializer().serializeToString(doc);
  }

  function makeIcon(L, heading, svgText, color, sizeAttr, strokeColor, strokeWidth) {
    const px = iconPx(sizeAttr);
    const colored = colorSvg(svgText, color, strokeColor ?? '#000000', strokeWidth ?? null);
    const html = colored
      .replace(/<svg\b([^>]*)>/,
        (_, attrs) => `<svg${attrs
          .replace(/\swidth="[^"]*"/g, '')
          .replace(/\sheight="[^"]*"/g, '')
        } width="${px}" height="${px}"` +
        ` style="transform:rotate(${heading}deg);transform-origin:center;display:block">`
      );
    return L.divIcon({
      html, className: '',
      iconSize:    [px, px],
      iconAnchor:  [px / 2, px / 2],
      popupAnchor: [0, -Math.ceil(px / 2) - 2],
    });
  }

  function makeDotIcon(L, color, sizeAttr, strokeColor) {
    const px  = iconPx(sizeAttr);
    const r   = Math.max(4, Math.round(px / 8));
    const cx  = px / 2;
    const stroke = strokeColor ? ` stroke="${strokeColor}" stroke-width="2"` : '';
    const html = `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}">` +
                 `<circle cx="${cx}" cy="${cx}" r="${r}" fill="${color}"${stroke} opacity=".75"/></svg>`;
    return L.divIcon({
      html, className: '',
      iconSize:    [px, px],
      iconAnchor:  [cx, cx],
      popupAnchor: [0, -Math.ceil(cx) - 2],
    });
  }

  const HELP_ICON  = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M11 18h2v-2h-2v2zm1-16C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm0-14c-2.21 0-4 1.79-4 4h2c0-1.1.9-2 2-2s2 .9 2 2c0 2-3 1.75-3 5h2c0-2.25 3-2.5 3-5 0-2.21-1.79-4-4-4z"/></svg>';
  const CLOSE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>';

  // ── Shadow DOM template ───────────────────────────────────────────────────
  const template = document.createElement('template');
  template.innerHTML = `
    <style>
      :host {
        display: block;
        width: 100%;
        height: 500px;
        position: relative;
        font-family: sans-serif;
      }
      :host(:fullscreen) { width: 100%; height: 100%; }
      #map { width: 100%; height: 100%; }

      /* Marker icons are rebuilt (innerHTML) on every position update. If the SVG were the
         mouse target, a press on it would be orphaned by the next update before the release
         and the browser would never deliver the click. With the SVG transparent to the
         pointer, the icon's own <div> - which Leaflet keeps across setIcon - is always the
         target, so moving aircraft stay clickable. */
      .leaflet-marker-icon svg { pointer-events: none; }

      /* Drop shadow under aircraft icons. It sits on the marker element, not on the rotated
         SVG, so the shadow keeps a fixed direction instead of turning with the aircraft.
         The bright (OSM) map gets a tight dark halo plus a soft blurred shadow, because
         altitude colours such as yellow/green nearly vanish on it; the trails get a lighter
         version (one filter on the overlay pane's SVG, not one per segment). */
      .leaflet-marker-icon { filter: drop-shadow(0 1px 3px rgba(0,0,0,.55)); }
      #map.light .leaflet-marker-icon {
        filter: drop-shadow(0 0 1.5px rgba(0,0,0,.95)) drop-shadow(0 0 2px rgba(0,0,0,.6))
                drop-shadow(2px 4px 5px rgba(0,0,0,.6));
      }
      #map.light .leaflet-overlay-pane svg {
        filter: drop-shadow(0 0 1px rgba(0,0,0,.5)) drop-shadow(1px 2px 3px rgba(0,0,0,.3));
      }

      /* ── overlays ── */
      #follow-status {
        position: absolute;
        z-index: 1000;
        padding: 4px 10px;
        border-radius: 4px;
        font-size: 12px;
        color: #fff;
        pointer-events: none;
        transition: background .3s;
      }

      /* top-right row: connection status, traffic toggle, layer switch */
      #toolbar {
        position: absolute;
        top: 8px; right: 8px;
        z-index: 1000;
        display: flex;
        align-items: center;
        gap: 8px;
      }
      #ws-status {
        padding: 4px 10px;
        border-radius: 4px;
        font-size: 12px;
        color: #fff;
        pointer-events: none;
        box-sizing: border-box;
        overflow: hidden;
        white-space: nowrap;
        max-width: 480px;
        transition: background .3s, max-width .3s ease, opacity .4s;
      }
      #ws-status.connecting   { background: rgba(150,90,0,.8); }
      #ws-status.connected    { background: rgba(0,110,0,.8); max-width: 46px; }
      #ws-status.disconnected { background: rgba(170,0,0,.8); }

      .ctl-btn {
        width: 34px; height: 34px;
        padding: 0;
        border: none;
        border-radius: 8px;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        background: #fff;
        color: #1e293b;
        box-shadow: 0 1px 5px rgba(0,0,0,.35);
      }
      .ctl-btn { transition: opacity .4s, background .15s; }
      .leaflet-control-zoom { transition: opacity .4s; }
      /* the zoom buttons look like the toolbar's: 34 px, 8 px corners, the same soft shadow */
      .leaflet-bar { border: none !important; border-radius: 8px; overflow: hidden; box-shadow: 0 1px 5px rgba(0,0,0,.35); }
      .leaflet-bar a { width: 34px !important; height: 34px !important; line-height: 34px !important; }

      /* Idle fade (see _wakeControls): zoom + toolbar buttons dim after a while without
         mouse movement. The connection badge only dims once it reads "ws"/"wss" — while
         connecting or disconnected it always stays fully visible. */
      #map.faded .leaflet-control-zoom,
      #toolbar.faded .ctl-btn,
      #toolbar.faded #ws-status.connected { opacity: .25; }

      .ctl-btn:hover { background: #f1f5f9; }
      .ctl-btn svg { width: 20px; height: 20px; }
      .ctl-btn[aria-pressed="true"] { color: #2563eb; }
      #toolbar.dark .ctl-btn { background: rgba(20,22,28,.85); color: #e2e8f0; box-shadow: none; }
      #toolbar.dark .ctl-btn:hover { background: rgba(60,66,80,.95); }
      #toolbar.dark .ctl-btn[aria-pressed="true"] { color: #60a5fa; }

      #follow-status {
        bottom: 28px; left: 8px;
        display: flex;
        align-items: center;
        gap: 6px;
        background: rgba(37,99,235,.85);
        pointer-events: all;
      }
      #follow-status[hidden] { display: none; }
      .follow-icon { display: flex; }
      #follow-label { text-transform: uppercase; }
      #follow-label.waiting { text-transform: none; }
      .joinfs-star { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; margin: -8px 0; vertical-align: middle; cursor: pointer; }
      button.joinfs-star { padding: 0; border: 0; background: none; color: inherit; }
      .joinfs-star svg { width: 18px; height: 18px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linejoin: round; pointer-events: none; }
      button.joinfs-star[aria-pressed="true"] svg { fill: #2563eb; stroke: #2563eb; }
      #follow-status button {
        background: none;
        border: none;
        color: #fff;
        cursor: pointer;
        font-size: 15px;
        line-height: 1;
        padding: 0 2px;
        opacity: .8;
      }
      #follow-status button:hover { opacity: 1; }

      /* room for the MFD's menu button when this map owns the top-left corner of the screen */
      .leaflet-top.leaflet-left { margin-top: var(--joinfs-mfd-inset, 0px); }

      /* controls="auto": too small a box shows no buttons (their tooltips and dialogs would not fit); the badge stays */
      #toolbar.nocontrols .ctl-btn, #map.nocontrols .leaflet-control-zoom { display: none; }

      /* modal help dialog (?) */
      #help {
        position: absolute; z-index: 1100; inset: 0; margin: auto;
        width: min(30rem, calc(100% - 16px)); height: fit-content; max-height: calc(100% - 16px); overflow: auto;
        box-sizing: border-box; padding: 14px 16px; border-radius: 10px;
        background: #fff; color: #1e293b; box-shadow: 0 8px 28px rgba(0,0,0,.55); font-size: 14px;
      }
      #help.dark { background: #14161c; color: #e2e8f0; }
      #help[hidden] { display: none; }
      #help h2 { margin: 0 34px 8px 0; font-size: 16px; }
      #help p { margin: 0 0 8px; }
      #help table { border-collapse: collapse; width: 100%; margin-bottom: 8px; }
      #help th, #help td { text-align: left; padding: 4px 8px; vertical-align: top; }
      #help th[scope="row"] { white-space: nowrap; width: 1%; font-weight: 400; }
      #help kbd { font: 12px ui-monospace, Consolas, monospace; padding: 1px 6px; border-radius: 4px; border: 1px solid currentColor; opacity: .85; }
      #help .ctl-btn { position: absolute; top: 6px; right: 6px; background: transparent; box-shadow: none; color: inherit; }
    </style>
    <div id="map"></div>
    <div id="toolbar">
      <div id="ws-status" class="connecting"></div>
      <button type="button" class="ctl-btn" id="traffic-btn"></button>
      <button type="button" class="ctl-btn" id="layer-btn">${LAYER_STACK_ICON}</button>
      <button type="button" class="ctl-btn" id="help-btn">${HELP_ICON}</button>
    </div>
    <div id="help" role="dialog" aria-modal="true" aria-labelledby="help-title" hidden>
      <h2 id="help-title"></h2>
      <p id="help-intro"></p>
      <table><thead><tr><th scope="col" id="help-th-key"></th><th scope="col" id="help-th-action"></th></tr></thead><tbody id="help-keys"></tbody></table>
      <p id="help-pointer"></p>
      <p id="help-default"></p>
      <button type="button" class="ctl-btn" id="help-close">${CLOSE_ICON}</button>
    </div>
    <div id="follow-status" hidden>
      <span class="follow-icon">${targetIcon(14)}</span>
      <span id="follow-label"></span>
      <button type="button" data-joinfs-unfollow aria-label="">×</button>
    </div>`;

  // ── Custom element ────────────────────────────────────────────────────────
  class JoinFsMap extends HTMLElement {
    static get observedAttributes() { return ['uri', 'stale-timeout', 'theme', 'follow', 'icon-size', 'icon-stroke-width', 'label-css', 'traffic', 'lang', 'dblclick', 'controls', 'suspended', 'default-pilot', 'pilot-dialog']; }

    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      this.shadowRoot.appendChild(template.content.cloneNode(true));
      this._markers        = new Map(); // key → entry, aircraft currently drawn on the map
      // key → { ac, lastSeen }: aircraft whose traffic type is currently filtered out.
      // The server only sends deltas, so they're remembered here to appear instantly
      // when the `traffic` filter is widened, rather than after their next change.
      this._hidden         = new Map();
      this._parked         = new Map();      // key → latest record, collected while `suspended` (nothing is drawn then)
      this._viewBounds     = null;           // what is drawn: the visible map plus a margin; aircraft outside are only remembered
      this._identityIndex  = new Map(); // callsign|type → Set of keys (to find ownerless duplicates)
      this._identityOfKey  = new Map(); // key → its callsign|type
      this._followKey      = null;      // resolved key of the aircraft being followed
      this._pendingFollowKey = null;    // set by a popup click just before it writes the attribute
      this._firstSeen      = new Map(); // key → when the aircraft first appeared
      this._star           = null;      // { name, count }: the default pilot rule, while it applies
      this._asked          = false;     // the pilot list was offered for the current "not exactly one" situation
      this._autoOpen       = false;     // the open list was opened by that rule, and closes by itself
      this._chosenName     = '';        // pilot name of the aircraft an explicit `follow` stands for
      this._gotData        = false;
      this._openedAt       = 0;
      this._starTimer      = null;      // notices a log off, which no message announces
      this._pilotName      = '';        // a followed name that has matched a real pilot: replays never take it over
      this._noDefault      = false;     // unfollowed during this visit: the default pilot is not followed again
      this._pendingCleanup = new Map(); // key → timeout id, aircraft removed but grace period not elapsed
      this._L              = null;
      this._map            = null;
      this._tileLayers     = [];
      this._tileTheme      = 'light';   // effective tile theme: dark | light | satellite
      this._themeStyle     = null;
      this._mq             = null;
      this._mqListener     = null;
      this._isDark         = false;
      this._strokeWidth    = null;
      this._ws             = null;
      this._reconnectTimer = null;
      this._staleTimer     = null;
      this._onKeydown      = this._onKeydown.bind(this);
      this._onFullscreenChange = this._onFullscreenChange.bind(this);
      this._idleTimer      = null;
      this._controlsFaded  = false;
      this._lang           = 'en';      // effective UI language, see _applyLocale()
      this._strings        = {};        // loaded translation (English is built in)

      this._toolbar    = this.shadowRoot.querySelector('#toolbar');
      this._layerBtn   = this.shadowRoot.querySelector('#layer-btn');
      this._trafficBtn = this.shadowRoot.querySelector('#traffic-btn');
      this._layerBtn.addEventListener('click',   () => this.cycleLayer());
      this._trafficBtn.addEventListener('click', () => this.toggleTraffic());
      this._help       = this.shadowRoot.querySelector('#help');
      this.shadowRoot.querySelector('#help-btn').addEventListener('click', () => this._toggleHelp());
      this.shadowRoot.querySelector('#help-close').addEventListener('click', () => this._toggleHelp(false));
      this._list = createPilotList(this.shadowRoot, {
        t: (k, p) => this._t(k, p),
        choose: key => this._setFollow(key),
        star: name => { this._autoOpen = false; writeDefaultPilot(name); },
        closed: () => { this._autoOpen = false; },
      });
      this._pendingIngest = [];         // records fed by ingest() before the map was ready
      this._applyLocale();

      // any pointer activity in the top strip (or keyboard focus on a control) wakes the controls
      this.shadowRoot.addEventListener('pointermove', e => this._onPointerActivity(e));
      this.shadowRoot.addEventListener('pointerdown', e => this._onPointerActivity(e));
      this.shadowRoot.addEventListener('focusin',     () => this._wakeControls());
    }

    connectedCallback() {
      _sweepOrphanedTrails();
      document.addEventListener('keydown', this._onKeydown);
      this._listenDefaultPilot(true);
      clearInterval(this._starTimer);
      this._starTimer = setInterval(() => this._followCheck(), 3000);
      document.addEventListener('fullscreenchange', this._onFullscreenChange);
      this._wakeControls(); // fully visible on load, then fades after the idle timeout
      this._initMap().then(() => {
        this._connect();
        if (this._pendingIngest.length) this.ingest(this._pendingIngest.splice(0));
      });
    }

    disconnectedCallback() {
      document.removeEventListener('keydown', this._onKeydown);
      this._listenDefaultPilot(false);
      clearInterval(this._starTimer);
      this._list.close();
      document.removeEventListener('fullscreenchange', this._onFullscreenChange);
      clearTimeout(this._viewTimer); if (this._motionRaf) { cancelAnimationFrame(this._motionRaf); this._motionRaf = 0; }
      if (this._ro) { this._ro.disconnect(); this._ro = null; }
      clearTimeout(this._idleTimer);
      this._teardown();
    }

    // ── localisation ──────────────────────────────────────────────────────

    _t(key, params) {
      let s = this._strings[key] ?? EN[key] ?? key;
      if (params) for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, v);
      return s;
    }

    // Show English at once, then swap in the translation as soon as it has been fetched.
    _applyLocale() {
      const lang = resolveLang(this.getAttribute('lang'));
      this._lang = lang;
      this._strings = {};
      this._renderLocale();
      loadLocale(lang).then(dict => {
        if (this._lang !== lang) return; // language changed again meanwhile
        this._strings = dict;
        this._renderLocale();
      });
    }

    // Re-render everything that carries text the user can see.
    _renderLocale() {
      this._renderHelp();
      this._updateToolbar();
      this._updateTrafficButton();
      this.shadowRoot.querySelector('#follow-status [data-joinfs-unfollow]')
        .setAttribute('aria-label', this._t('follow.stop'));
      const status = this.shadowRoot.querySelector('#ws-status');
      if (status.classList.contains('connecting') && !this._ws) status.textContent = this._t('status.connecting');
      for (const [, entry] of this._markers) this._refreshPopup(entry, true);
      this._renderList();
    }

    // ── idle fade of the map controls ─────────────────────────────────────
    // Zoom buttons, traffic/layer buttons and (once connected) the connection badge sit
    // at full opacity on load and while the mouse moves in the top strip of the map,
    // and dim to 25% after CONTROLS_IDLE_MS without such movement.

    _onPointerActivity(e) {
      const r = this.getBoundingClientRect();
      // top 20% of the map, but never smaller than the strip the controls occupy
      const zone = Math.max(r.height * CONTROLS_TOP_ZONE, CONTROLS_MIN_ZONE_PX);
      if (e.clientY - r.top > zone) return;
      // pointermove fires constantly; while already awake only re-arm the timer occasionally
      const now = performance.now();
      if (!this._controlsFaded && now - (this._lastWake || 0) < 500) return;
      this._wakeControls();
    }

    _wakeControls() {
      this._lastWake = performance.now();
      this._setControlsFaded(false);
      clearTimeout(this._idleTimer);
      this._idleTimer = setTimeout(() => this._setControlsFaded(true), CONTROLS_IDLE_MS);
    }

    _setControlsFaded(faded) {
      this._controlsFaded = faded;
      this.shadowRoot.querySelector('#map').classList.toggle('faded', faded);
      this._toolbar.classList.toggle('faded', faded);
    }

    // controls: auto shows the buttons only when the box holds them without crowding (about 20 x 14 rem), show / hide force it
    _updateControls() {
      const attr = this.getAttribute('controls'), mode = attr === 'show' || attr === 'hide' || attr === 'fullscreen' ? attr : 'auto';
      const r = this.getBoundingClientRect(), rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const fits = r.width === 0 || r.height === 0 || (r.width >= 20 * rem && r.height >= 14 * rem);
      const shown = mode === 'show' || (mode === 'auto' && fits) || (mode === 'fullscreen' && this.fullscreen);
      this._toolbar.classList.toggle('nocontrols', !shown);
      const mapEl = this.shadowRoot.querySelector('#map');
      mapEl.classList.toggle('nocontrols', !shown);
    }

    _applyDblclick() {
      if (!this._map) return;
      const zoom = this.getAttribute('dblclick') !== 'fullscreen';
      this._map.doubleClickZoom[zoom ? 'enable' : 'disable']();
      this._renderHelp();
    }

    // ── fullscreen (of this element) ──────────────────────────────────────
    get fullscreen() { return document.fullscreenElement === this; }
    toggleFullscreen() {
      if (!this.requestFullscreen) { console.warn('<joinfs-map>: fullscreen is not supported here'); return; }
      const p = this.fullscreen ? document.exitFullscreen() : this.requestFullscreen();
      if (p && p.catch) p.catch(err => console.warn(`<joinfs-map>: fullscreen not possible (${err.message})`));
    }
    _onFullscreenChange() {
      const active = this.fullscreen;
      if (active === !!this._fsLast) return;
      this._fsLast = active;
      if (this._map) this._map.invalidateSize();
      if (this._toolbar) this._updateControls();
      this._dispatch('joinfs-fullscreen', { active });
    }

    attributeChangedCallback(name, _old, newVal) {
      if (name === 'dblclick') this._applyDblclick();
      if (name === 'suspended' && !this.hasAttribute('suspended')) this._resume();
      if (name === 'controls' && this._map) this._updateControls();
      if (name === 'uri' && this._ws) { this._teardown(); this._connect(); }
      if (name === 'theme')           { this._applyTheme(); }
      if (name === 'default-pilot')   { this._onDefaultPilot(true); }
      if (name === 'pilot-dialog' && newVal !== 'manual') this._applyStar();
      if (name === 'follow') {
        if (!newVal && _old) this._noDefault = true;
        this._chosenName = '';
        // a popup click already knows exactly which aircraft it means; anything else
        // (page load, host script) gives a name that still has to be resolved
        this._followKey = newVal ? this._pendingFollowKey : null;
        this._pendingFollowKey = null;
        this._applyFollow();
        // one event for every way the follow target changes: popup, badge, Esc, follow()/unfollow(), host script
        const ac = this._followKey && this._lookup(this._followKey);
        this._dispatch('joinfs-follow', { callsign: (ac && ac.ac.callsign) || null, guid: (ac && ac.ac.guid) || null, follow: newVal || null });
      }
      if (name === 'traffic')         { this._applyTraffic(); }
      if (name === 'lang')            { this._applyLocale(); }
      if (name === 'icon-size')       { this._refreshAllIcons(); }
      if (name === 'icon-stroke-width') {
        this._strokeWidth = newVal || null;
        this._refreshAllIcons();
      }
      if (name === 'label-css')       { this._applyLabelStyle(); }
    }

    // L cycles the map layer, T toggles non-pilot traffic, + / - zoom — all ignored while
    // typing in a field, and with Ctrl/Cmd/Alt held (Ctrl +/- is the browser's own zoom).
    // Shift is allowed: "+" needs it on many keyboard layouts.
    _onKeydown(e) {
      if (e.defaultPrevented) return;            // another component (e.g. a focused joinfs-tcas) already used the key
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (this._list.open) {                     // the modal list owns the keys while it is up
        const k = e.key.toLowerCase();
        if (k === 'escape' || k === 'c') { e.preventDefault(); this._list.close(); }
        return;
      }
      const t = e.composedPath()[0];
      if (t && (/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName || '') || t.isContentEditable)) return;
      const sc = SHORTCUTS.find(x => x.keys.includes(e.key.toLowerCase()));
      if (!sc) return;
      this._wakeControls();
      if (sc.label === 'C') e.preventDefault();      // one list is enough
      sc.run(this);
    }

    // ── help dialog (?) ───────────────────────────────────────────────────

    _toggleHelp(show = this._help.hidden) {
      this._help.hidden = !show;
      this.shadowRoot.querySelector(show ? '#help-close' : '#help-btn').focus();
    }

    _renderHelp() {
      const t = k => this._t(k), $ = id => this.shadowRoot.querySelector(id);
      $('#help-title').textContent = t('help.title');
      $('#help-intro').textContent = t('help.intro');
      $('#help-pointer').textContent = t('help.pointer') + ' ' + t(this.getAttribute('dblclick') === 'fullscreen' ? 'help.dblclickFullscreen' : 'help.dblclickZoom') + ' ' + t('help.controls');
      $('#help-default').textContent = t('help.defaultPilot');
      $('#help-th-key').textContent = t('help.key');
      $('#help-th-action').textContent = t('help.action');
      for (const [id, key] of [['#help-close', 'help.close'], ['#help-btn', 'help.button']]) {
        $(id).title = t(key); $(id).setAttribute('aria-label', t(key));
      }
      this._help.classList.toggle('dark', this._isDark);
      $('#help-keys').replaceChildren(...SHORTCUTS.map(sc => {
        const tr = document.createElement('tr'), th = document.createElement('th'), td = document.createElement('td'), kbd = document.createElement('kbd');
        th.scope = 'row'; kbd.textContent = sc.label; th.appendChild(kbd); td.textContent = t(sc.desc);
        tr.append(th, td); return tr;
      }));
    }

    // ── attribute getters ─────────────────────────────────────────────────

    get _uri() {
      const v = this.getAttribute('uri');
      return v === '' ? '' : (v || 'ws://localhost/ws/');
    }

    get _staleMs() {
      const v = parseInt(this.getAttribute('stale-timeout'), 10);
      return (Number.isFinite(v) && v > 0 ? v : 60) * 1000;
    }

    // The default pilot, unless switched off or unfollowed during this visit.
    get _starName() {
      return this.getAttribute('default-pilot') === 'false' || this._noDefault ? '' : readDefaultPilot();
    }
    // The same, while nothing else is followed.
    get _defaultName() { return this.getAttribute('follow') ? '' : this._starName; }

    get _followName() { return (this.getAttribute('follow') || this._defaultName).trim(); }

    get _follow() {
      return this._followName.toLowerCase();
    }

    // icon-size: 0–10, default 5
    get _iconSize() {
      const v = parseInt(this.getAttribute('icon-size'), 10);
      return Math.min(10, Math.max(1, Number.isFinite(v) ? v : 5));
    }

    // traffic: which traffic types are drawn. Comma list of pilot|recorded|ai, or
    // "all". Default (and anything unparseable) = pilots only.
    get _trafficSet() {
      const raw = (this.getAttribute('traffic') || '').toLowerCase();
      const set = new Set();
      for (const part of raw.split(',').map(s => s.trim())) {
        if (part === 'all') return new Set(TRAFFIC_TYPES);
        if (part === 'replay') set.add('recorded');
        else if (TRAFFIC_TYPES.includes(part)) set.add(part);
      }
      return set.size ? set : new Set(['pilot']);
    }

    // ── init ──────────────────────────────────────────────────────────────

    async _initMap() {
      const { L, css } = await loadLeaflet();
      this._L = L;

      const leafletStyle = document.createElement('style');
      leafletStyle.textContent = css;
      this.shadowRoot.prepend(leafletStyle);

      this._themeStyle = document.createElement('style');
      this._themeStyle.id = 'joinfs-theme';
      this.shadowRoot.appendChild(this._themeStyle);

      const lat  = parseFloat(this.getAttribute('lat'))    || 51.0;
      const lon  = parseFloat(this.getAttribute('lon'))    || 10.0;
      const zoom = parseInt(this.getAttribute('zoom'), 10) || 6;

      const mapEl = this.shadowRoot.querySelector('#map');
      this._map = L.map(mapEl, { zoomControl: true }).setView([lat, lon], zoom);
      // dblclick="fullscreen": a double-click on the empty map toggles fullscreen (like joinfs-tcas) instead of zooming in
      this._map.on('dblclick', () => { if (this.getAttribute('dblclick') === 'fullscreen') this.toggleFullscreen(); });
      this._applyDblclick();
      // moved or zoomed: draw the aircraft that came into view (once the movement has settled), drop those that left
      this._map.on('moveend zoomend resize', () => { clearTimeout(this._viewTimer); this._viewTimer = setTimeout(() => this._syncView(), 150); });
      this._syncView();
      if (typeof ResizeObserver !== 'undefined' && !this._ro) {
        this._ro = new ResizeObserver(() => { if (this._map) this._map.invalidateSize(); this._updateControls(); });
        this._ro.observe(this);
      }
      this._updateControls();

      this._applyTheme();

      // Event delegation: Follow / Unfollow buttons inside Leaflet popups
      mapEl.addEventListener('click', e => {
        const followBtn   = e.target.closest('[data-joinfs-follow]');
        const unfollowBtn = e.target.closest('[data-joinfs-unfollow]');

        if (followBtn) {
          e.preventDefault();
          const key = followBtn.dataset.joinfsFollow;
          if (key === this._followKey) this._clearFollow();
          else                         this._setFollow(key);
          this._map.closePopup();
        }

        if (unfollowBtn) {
          e.preventDefault();
          this._clearFollow();
        }

        const star = e.target.closest('button[data-joinfs-default]');
        if (star) { e.preventDefault(); this._toggleStar(star.dataset.joinfsDefault, star.getAttribute('aria-pressed') === 'true'); }

        const trailBtn      = e.target.closest('[data-joinfs-trail]');
        const trailClearBtn = e.target.closest('[data-joinfs-trail-clear]');

        if (trailBtn) {
          e.preventDefault();
          const key = trailBtn.dataset.joinfsTrail;
          const en  = this._markers.get(key);
          if (en) en.trailShow ? this._hideTrail(key, en) : this._showTrail(key, en);
        }

        if (trailClearBtn) {
          e.preventDefault();
          const key = trailClearBtn.dataset.joinfsTrailClear;
          const en  = this._markers.get(key);
          if (en) this._clearTrail(key, en);
        }

        // Chooser popup (several aircraft under the click): open the picked one
        const pickBtn = e.target.closest('[data-joinfs-pick]');
        if (pickBtn) {
          e.preventDefault();
          const en = this._markers.get(pickBtn.dataset.joinfsPick);
          this._map.closePopup();
          if (en) en.marker.openPopup();
        }
      });

      this.shadowRoot.querySelector('#follow-status [data-joinfs-unfollow]')
        .addEventListener('click', e => {
          e.preventDefault();
          this._clearFollow();
        });

      this._staleTimer = setInterval(() => this._purgeStale(), 15_000);

      if (this._follow) this._applyFollow();
    }

    // ── theme ─────────────────────────────────────────────────────────────

    _applyTheme() {
      const attr = this.getAttribute('theme');
      const isAuto = !attr || attr === 'auto';
      if (isAuto) {
        if (!this._mq) {
          this._mq = window.matchMedia('(prefers-color-scheme: dark)');
          this._mqListener = () => this._applyTheme();
          this._mq.addEventListener('change', this._mqListener);
        }
        this._isDark = this._mq.matches;
      } else {
        if (this._mq) {
          this._mq.removeEventListener('change', this._mqListener);
          this._mq = null; this._mqListener = null;
        }
        this._isDark = attr === 'dark' || attr === 'satellite';
      }
      // satellite imagery is dark-toned, so it shares the dark popup/icon chrome
      this._tileTheme = attr === 'satellite' ? 'satellite' : (this._isDark ? 'dark' : 'light');
      this.shadowRoot.querySelector('#map').classList.toggle('light', !this._isDark);
      this._swapTileLayer();
      this._applyLabelStyle();
      this._refreshAllIcons();
      this._updateToolbar();
    }

    // Cycles dark → light → satellite. Bound to the layer button and the "L" hotkey.
    // Sets an explicit `theme`, which ends `auto` mode.
    cycleLayer() {
      const next = LAYER_ORDER[(LAYER_ORDER.indexOf(this._tileTheme) + 1) % LAYER_ORDER.length];
      this.setAttribute('theme', next);
      this._dispatch('joinfs-layer', { theme: next });
    }

    _updateToolbar() {
      this._toolbar.classList.toggle('dark', this._isDark);
      this._help.classList.toggle('dark', this._isDark);
      const next = LAYER_ORDER[(LAYER_ORDER.indexOf(this._tileTheme) + 1) % LAYER_ORDER.length];
      this._layerBtn.title = this._t('layer.title', {
        current: this._t(`layer.${this._tileTheme}`), next: this._t(`layer.${next}`),
      });
      this._layerBtn.setAttribute('aria-label', this._layerBtn.title);
    }

    // ── traffic filter ────────────────────────────────────────────────────

    _showsNonPilot() {
      return [...this._trafficSet].some(t => t !== 'pilot');
    }

    // pilots only ⇄ all traffic. A custom list ("pilot,ai") counts as "showing more",
    // so the next click narrows it back to pilots only.
    toggleTraffic() {
      const next = this._showsNonPilot() ? 'pilot' : 'all';
      this.setAttribute('traffic', next);
      this._dispatch('joinfs-traffic', { traffic: next });
    }

    _updateTrafficButton() {
      const more = this._showsNonPilot();
      this._trafficBtn.innerHTML = more ? TRAFFIC_ICON_ALL : TRAFFIC_ICON_PILOT;
      this._trafficBtn.setAttribute('aria-pressed', String(more));
      this._trafficBtn.title = more
        ? this._t('traffic.all')
        : this._t('traffic.pilotOnly');
      this._trafficBtn.setAttribute('aria-label', this._trafficBtn.title);
    }

    _applyTraffic() {
      this._updateTrafficButton();
      this._reconcileVisibility();
    }

    // Is this aircraft drawn under the current filter? The followed aircraft always is.
    _isVisible(key, ac) {
      if (key === this._followKey) return true;
      return this._trafficSet.has(trafficTypeOf(ac)) && !this._isOwnerlessDuplicate(key, ac) && this._inView(key, ac);
    }

    // Only aircraft on the visible map (plus a margin) get a marker: hundreds of AI aircraft far away cost DOM, style and paint work for nothing.
    // They are remembered like filtered-out ones and drawn when the map moves to them. An open popup or a shown trail keeps its aircraft.
    _inView(key, ac) {
      const b = this._viewBounds;
      if (!b) return true;
      const e = this._markers.get(key);
      if (e && (e.trailShow || (e.marker && e.marker.isPopupOpen()))) return true;
      return b.contains([ac.latitude, ac.longitude]);
    }

    _syncView() {
      if (!this._map) return;
      const size = this._map.getSize();
      this._viewBounds = size.x && size.y ? this._map.getBounds().pad(0.3) : null;      // a map without size (not shown) draws everything it is given
      this._reconcileVisibility();
    }

    _indexIdentity(key, ac) {
      const id = identityOf(ac), old = this._identityOfKey.get(key);
      if (id === old) return;
      if (old) this._identityIndex.get(old)?.delete(key);
      if (!id) { this._identityOfKey.delete(key); return; }
      if (!this._identityIndex.has(id)) this._identityIndex.set(id, new Set());
      this._identityIndex.get(id).add(key);
      this._identityOfKey.set(key, id);
    }

    _unindexIdentity(key) {
      const id = this._identityOfKey.get(key);
      if (id) this._identityIndex.get(id)?.delete(key);
      this._identityOfKey.delete(key);
    }

    // See "Ownerless duplicates" above.
    _isOwnerlessDuplicate(key, ac) {
      if (ac.nickname) return false;
      for (const other of this._identityIndex.get(identityOf(ac)) || []) {
        if (other === key) continue;
        const o = this._lookup(other);
        if (o && o.ac.nickname && distanceM(ac, o.ac) <= GHOST_RADIUS_M) return true;
      }
      return false;
    }

    // A real aircraft just (re)appeared: hide any ownerless copy of it that is still drawn.
    _hideOwnerlessTwinsOf(key, ac) {
      if (!ac.nickname) return;
      for (const other of this._identityIndex.get(identityOf(ac)) || []) {
        const drawn = other !== key && this._markers.get(other);
        if (drawn && !this._isVisible(other, drawn.ac)) this._hideAircraft(other, drawn);
      }
    }

    // Move aircraft between "drawn" and "remembered only" after the filter or the
    // follow target changed.
    _reconcileVisibility() {
      if (!this._L || !this._map) return;
      for (const [key, entry] of [...this._markers]) {
        if (!this._isVisible(key, entry.ac)) this._hideAircraft(key, entry);
      }
      for (const [key, h] of [...this._hidden]) {
        if (this._isVisible(key, h.ac)) {
          this._hidden.delete(key);
          this._renderAircraft(key, h.ac, h.lastSeen);
        }
      }
    }

    _hideAircraft(key, entry) {
      entry.marker.remove();
      if (entry.trailLayer) entry.trailLayer.remove();
      this._markers.delete(key);
      this._hidden.set(key, { ac: entry.ac, lastSeen: entry.lastSeen });
    }

    // ── label overlay styling ─────────────────────────────────────────────
    // The dark theme's place-name layer is raster tiles, so the labels can't be
    // recoloured as text — but CSS declarations on the layer container restyle the
    // whole overlay cheaply (no tile reload). `label-css` is a raw declaration
    // list applied to that container, e.g.
    //   label-css="filter: sepia(1) saturate(4) hue-rotate(180deg); opacity: 0.33;"
    // Each declaration is forced !important: Leaflet writes an inline
    // style.opacity (=1) on the layer container for its fade animation, which
    // would otherwise clobber a plain `opacity` here. Unset → tiles render as-is.
    // Dark theme only.
    _labelCss() {
      const raw = (this.getAttribute('label-css') || '').trim();
      if (!raw) return '';
      const decls = raw.split(';')
        .map(d => d.trim())
        .filter(Boolean)
        .map(d => /!important$/.test(d) ? d : `${d} !important`)
        .join('; ');
      return `.joinfs-labels { ${decls}; }`;
    }

    _applyLabelStyle() {
      if (!this._themeStyle) return;
      this._themeStyle.textContent = this._isDark ? DARK_POPUP_CSS + '\n' + this._labelCss() : '';
    }

    _swapTileLayer() {
      if (!this._L || !this._map) return;
      const cfgs = TILES[this._tileTheme] || TILES.light;
      for (const layer of this._tileLayers) this._map.removeLayer(layer);
      // Leaflet auto-assigns an increasing z-index per tileLayer as it's added,
      // so a later layer (e.g. the dark labels overlay) sits above earlier ones.
      this._tileLayers = cfgs.map(cfg => this._L.tileLayer(cfg.url, {
        attribution:   cfg.attribution,
        maxZoom:       cfg.maxZoom,
        ...(cfg.maxNativeZoom ? { maxNativeZoom: cfg.maxNativeZoom } : {}),
        ...(cfg.subdomains    ? { subdomains:    cfg.subdomains }    : {}),
        ...(cfg.className     ? { className:     cfg.className }     : {}),
      }).addTo(this._map));
    }

    // ── follow ────────────────────────────────────────────────────────────

    // The `follow` attribute is a callsign, pilot nickname or guid — but several
    // aircraft can share a callsign/nickname (a pilot's own aircraft plus their
    // replayed/AI ones, or the same recording imported twice). So it is resolved once
    // to a single aircraft key (`_followKey`) and only that key is followed.

    _lookup(key) {
      return this._markers.get(key) || this._hidden.get(key) || null;
    }

    *_allAircraft() {
      yield* this._markers;
      yield* this._hidden;
    }

    _matchesTarget(key, ac, t) {
      return key.toLowerCase() === t ||
             (ac.callsign || '').toLowerCase() === t ||
             (ac.nickname || '').toLowerCase() === t;
    }

    // Pick the aircraft the target means: an exact guid wins, then a real pilot over replayed/AI traffic, then the most
    // recently updated. A guid or callsign then stays on that record. A nickname follows the pilot: a newer record of
    // theirs (new aircraft, new callsign) takes over. The default pilot is only ever a real pilot.
    _resolveFollow() {
      const t = this._follow, now = Date.now();
      this._star = null;
      if (!t) { this._followKey = null; return; }
      const name = this._starName;
      if (name && this._starApplies(name, now)) {
        const records = [];
        for (const [key, e] of this._allAircraft()) {
          if (trafficTypeOf(e.ac) !== 'pilot' || (e.ac.nickname || '').toLowerCase() !== name.toLowerCase()) continue;
          records.push({ key, first: this._firstSeen.get(key) ?? e.lastSeen, last: e.lastSeen });
        }
        const choice = starredChoice(records, this._followKey, now);
        this._followKey = choice.key;
        this._star = { name, count: choice.count };
        return;
      }
      const pilotsOnly = this._pilotName === t;
      const rank = (key, ac) => (key.toLowerCase() === t ? 4 : 0) + (trafficTypeOf(ac) === 'pilot' ? 2 : 0) + (ac.nickname ? 1 : 0);

      let best = null, byName = true;
      const pilots = [];
      for (const [key, e] of this._allAircraft()) {
        if (!this._matchesTarget(key, e.ac, t) || (pilotsOnly && trafficTypeOf(e.ac) !== 'pilot')) continue;
        if ((e.ac.nickname || '').toLowerCase() !== t) byName = false;
        else if (trafficTypeOf(e.ac) === 'pilot') pilots.push({ key, ac: e.ac, first: this._firstSeen.get(key) ?? e.lastSeen, last: e.lastSeen });
        const score = rank(key, e.ac);
        if (!best || score > best.score || (score === best.score && e.lastSeen > best.seen)) best = { key, score, seen: e.lastSeen };
      }

      const current = this._followKey && this._lookup(this._followKey);
      if (byName && pilots.length) this._pilotName = t;
      if (byName && severalPilots(pilots, !!current)) {
        // nobody is guessed, and whoever is followed already stays
        if (!current) this._followKey = null;
        return;
      }
      if (current && (!best || !byName ||
          (rank(this._followKey, current.ac) >= best.score && best.seen - current.lastSeen <= FOLLOW_NEWER_MS))) return;
      this._followKey = best && best.key;
    }

    // The rule applies to the default pilot however they are named: by the star, by a `follow` set to that name (a host does
    // that), or by an aircraft of theirs that was chosen and has gone quiet.
    _starApplies(name, now) {
      const sel = (this.getAttribute('follow') || '').trim().toLowerCase(), want = name.toLowerCase();
      if (!sel || sel === want) return true;
      let chosen = null;
      for (const [key, e] of this._allAircraft()) {
        if (key.toLowerCase() === sel || (e.ac.callsign || '').toLowerCase() === sel) { chosen = e; break; }
      }
      if (chosen) this._chosenName = (chosen.ac.nickname || '').toLowerCase();
      return this._chosenName === want && !(chosen && now - chosen.lastSeen < ONLINE_MS);
    }

    // Looks again; redraws only when the followed aircraft or the rule's count changed.
    _followCheck() {
      if (this.hasAttribute('suspended')) return;        // nothing is updated then, so everybody would seem gone
      if (this._follow) {
        const before = this._followKey, sig = this._starSig();
        this._resolveFollow();
        if (this._followKey !== before || this._starSig() !== sig) this._applyFollow();
        else this._applyStar();
      }
      this._renderList();
    }
    _starSig() { return this._star ? `${this._star.count} ${this._star.name}` : ''; }

    // Opens the list once when not exactly one default pilot is online, and closes it again when there is.
    // A host with its own list cancels `joinfs-choose-pilot`.
    _applyStar() {
      const star = this._star;
      if (!star) { if (this._autoOpen) this._list.close(); return; }     // somebody was chosen, or there is no default any more
      if (star.count === 1) {
        if (this._asked) { this._asked = false; this._dispatch('joinfs-pilot-found', { name: star.name }); }
        if (this._autoOpen) this._list.close();
        return;
      }
      const ready = this._gotData || (this._openedAt && Date.now() - this._openedAt > 3000);
      if (this._asked || !ready || this.getAttribute('pilot-dialog') === 'manual') return;
      this._asked = true;
      if (this._askHost({ name: star.name, count: star.count }) && !this._list.open) { this.choosePilot(); this._autoOpen = true; }
    }
    _askHost(detail) {
      return this.dispatchEvent(new CustomEvent('joinfs-choose-pilot', { bubbles: true, composed: true, cancelable: true, detail }));
    }

    // The star in a popup. Taking it away asks who to follow instead, while pilots are online and no `follow` was handed in.
    _toggleStar(name, filled) {
      writeDefaultPilot(filled ? null : name);
      if (!filled || ![...this._allAircraft()].some(([, e]) => trafficTypeOf(e.ac) === 'pilot' && Date.now() - e.lastSeen < ONLINE_MS)) return;
      if (this._askHost({ name, user: true, unstarred: true }) && !this.getAttribute('follow')) this.choosePilot();
    }

    /** Open the pilot list. */
    choosePilot() { this._autoOpen = false; this._renderList(true); this._list.show(); }
    _userChoose() { if (this._askHost({ name: readDefaultPilot(), user: true })) this.choosePilot(); }
    _renderList(opening = false) {
      if (!opening && !this._list.open) return;
      const now = Date.now(), online = [...this._allAircraft()].filter(([, e]) => now - e.lastSeen < ONLINE_MS);      // who went quiet is gone
      const rows = online.map(([key, e]) => {
        const kind = trafficTypeOf(e.ac);
        return { key, pilot: e.ac.nickname, callsign: e.ac.callsign, type: normalizeType(e.ac.icaoType), traffic: kind, tag: kind === 'pilot' ? '' : this._t(`badge.${kind}`) };
      }).sort((a, b) => (a.traffic === 'pilot' ? 0 : 1) - (b.traffic === 'pilot' ? 0 : 1) || String(a.pilot || '').localeCompare(String(b.pilot || ''), this._lang));
      this._list.render({ rows, starred: readDefaultPilot(), stars: this.getAttribute('default-pilot') !== 'false', dark: this._isDark });
    }

    _applyFollow() {
      const statusEl = this.shadowRoot.querySelector('#follow-status');
      const labelEl  = this.shadowRoot.querySelector('#follow-label');
      this._resolveFollow();
      const target   = this._follow;
      // the followed aircraft is drawn even if its traffic type is filtered out
      // (and stops being once no longer followed)
      this._reconcileVisibility();

      if (statusEl) {
        statusEl.hidden = !target;
        if (labelEl) {
          const followed = this._followKey && this._lookup(this._followKey);
          const waiting = !!target && !followed;
          labelEl.classList.toggle('waiting', waiting);   // a sentence, not a callsign: no capitals
          const star = this._star;
          labelEl.textContent = waiting ? this._t(star && star.count > 1 ? 'follow.several' : 'follow.waiting', { name: star ? star.name : this._followName })
            : (followed && followed.ac.callsign) || this._followName;
        }
      }

      const entry = this._followKey && this._markers.get(this._followKey);
      if (this._map && entry) this._panFollowTarget(entry);
      this._applyStar();
    }

    /** Follow an aircraft by guid, callsign or nickname (same as the `follow` attribute). */
    follow(id) { if (id) this.setAttribute('follow', String(id)); else this.unfollow(); }
    /** Stop following. */
    unfollow() { this._clearFollow(); }

    // ── default pilot ─────────────────────────────────────────

    _listenDefaultPilot(on) {
      if (!this._onDefaultBound) this._onDefaultBound = e => { if (e.type !== 'storage' || e.key === DEFAULT_PILOT_KEY) this._onDefaultPilot(); };
      const method = on ? 'addEventListener' : 'removeEventListener';
      window[method](DEFAULT_PILOT_EVENT, this._onDefaultBound);
      window[method]('storage', this._onDefaultBound);
    }

    // attributeOnly: a host switched `default-pilot` off and on again, which is no reason to ask again.
    _onDefaultPilot(attributeOnly = false) {
      this._noDefault = false;
      if (!attributeOnly) this._asked = false;
      if (!this.getAttribute('follow')) this._followKey = null;
      this._applyFollow();
      for (const [, entry] of this._markers) this._refreshPopup(entry, true);
      this._renderList();
    }

    // The star before a pilot's name in an aircraft popup: a click sets the default pilot, a second click removes it.
    _defaultStarHtml(ac) {
      if (this.getAttribute('default-pilot') === 'false' || !ac.nickname || trafficTypeOf(ac) !== 'pilot') return '';
      const on = ac.nickname.toLowerCase() === readDefaultPilot().toLowerCase();
      const text = esc(on ? this._t('default.remove') : this._t('default.set', { name: ac.nickname }));
      return `<button type="button" class="joinfs-star" data-joinfs-default="${esc(ac.nickname)}" aria-pressed="${on}"
                aria-label="${text}" title="${text}"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${STAR_PATH}"/></svg></button>`;
    }

    // Follow via a popup click: a real pilot by nickname (callsigns change between flights),
    // else the callsign when that is unambiguous (readable URLs), otherwise the guid.
    _setFollow(key) {
      const entry = this._lookup(key);
      if (!entry) return;
      const ac = entry.ac;
      const cs = (ac.callsign || '').toLowerCase();
      let sameCallsign = 0;
      for (const [, e] of this._allAircraft()) {
        if ((e.ac.callsign || '').toLowerCase() === cs) sameCallsign++;
      }
      const name = (ac.nickname || '').toLowerCase();
      const namesakes = [...this._allAircraft()].filter(([, e]) => trafficTypeOf(e.ac) === 'pilot' && (e.ac.nickname || '').toLowerCase() === name).length;
      const value = ac.nickname && trafficTypeOf(ac) === 'pilot' && namesakes < 2 ? ac.nickname
        : cs && sameCallsign === 1 ? ac.callsign : key;
      this._pendingFollowKey = key;
      this.setAttribute('follow', value);
    }

    _clearFollow() {
      this._noDefault = true;
      this._followKey = null;
      this._pendingFollowKey = null;
      const had = this.hasAttribute('follow');
      this.removeAttribute('follow');
      if (!had) this._applyFollow(); // no attributeChangedCallback: refresh badge + visibility ourselves
    }

    // Recenter on a followed aircraft, then re-run the popup's own auto-pan if it's
    // open - panTo puts the marker at the viewport's exact midpoint on every update,
    // which can push an already-open (and possibly tall) popup out of view again.
    // Leaflet only auto-pans for a popup when it first opens, not on later map moves
    // triggered independently of that popup, so it has to be re-triggered explicitly.
    // Where the followed aircraft sits on the map: the middle, but with an open popup (it opens above the aircraft) low enough that the whole popup is in view -
    // on a small screen the aircraft is then not centred while the popup is open.
    _followAnchor() {
      const size = this._map.getSize(), e = this._markers.get(this._followKey);
      let y = size.y / 2;
      const el = e && e.marker && e.marker.isPopupOpen() && e.marker.getPopup().getElement();
      if (el) y = Math.min(size.y - 36, Math.max(y, el.offsetHeight + 36 + 56));      // the popup, its tip, and the toolbar's row above it
      return [size.x / 2, y];
    }
    // Make an opening popup fit the map: it scrolls inside when it is taller than the map, and is never wider than the map.
    _fitPopup(popup) {
      const L = this._L, size = this._map.getSize();
      popup.options.maxHeight = Math.max(100, size.y - 150);      // the popup box adds its frame and tip, and the aircraft under it has to stay in view too
      popup.options.maxWidth = Math.max(180, Math.min(300, size.x - 36));
      popup.options.autoPanPaddingTopLeft = L.point(10, 56);
      popup.options.autoPanPaddingBottomRight = L.point(10, 14);
      popup.update();
    }
    _panFollowTarget(entry) {
      const a = this._followAnchor(), c = this._map.latLngToContainerPoint([entry.ac.latitude, entry.ac.longitude]);
      this._map.panBy([c.x - a[0], c.y - a[1]], { animate: true });
      // setContent → Popup.update() re-runs the auto-pan. (Not openPopup(): that tears the
      // popup down and rebuilds it on every update, so its buttons could never be clicked.)
      if (entry.marker) this._refreshPopup(entry);
    }

    // ── open popup upkeep ─────────────────────────────────────────────────
    // A popup's content is rewritten (innerHTML) whenever new data arrives. A click needs
    // its mousedown target to still be in the DOM at mouseup, so for a moving aircraft
    // whose data changes every tick the popup's buttons (Follow, Show/Hide trail, Clear)
    // could never be clicked. So the content is only rewritten when it actually changed,
    // and never while the user is interacting with the popup (pointer over it, or a touch
    // in progress) — it catches up as soon as the pointer leaves.

    _refreshPopup(entry, force = false) {
      if (!entry.marker.isPopupOpen()) return;
      if (entry.popupBusy && !force) return;
      const html = this._popupHtml(entry.ac);
      if (html === entry.popupHtml) return;
      entry.popupHtml = html;
      entry.marker.getPopup().setContent(html);
    }

    _watchPopup(entry, popup) {
      const el = popup.getElement();
      entry.popupBusy = false;
      if (!el) return;
      el.addEventListener('mouseenter', () => { entry.popupBusy = true; });
      el.addEventListener('mouseleave', () => { entry.popupBusy = false; this._refreshPopup(entry); });
      // touch has no hover: hold updates for the duration of the tap
      el.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') entry.popupBusy = true; });
      const release = e => {
        if (e.pointerType === 'mouse') return;
        setTimeout(() => { entry.popupBusy = false; this._refreshPopup(entry); }, 400);
      };
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
    }

    // ── WebSocket ─────────────────────────────────────────────────────────

    _connect() {
      const uri = this._uri;
      this._toolbar.querySelector('#ws-status').hidden = !uri;     // uri="": fed by ingest(), no connection to show
      if (!uri) return;
      this._setStatus('connecting', uri);
      let ws;
      try { ws = new WebSocket(uri); }
      catch { this._scheduleReconnect(); return; }
      this._ws = ws;
      ws.onopen    = () => { this._gotData = false; this._openedAt = Date.now(); this._setStatus('connected', uri.startsWith('wss:') ? 'wss' : 'ws'); };
      ws.onclose   = () => { this._gotData = false; this._openedAt = 0; this._setStatus('disconnected', uri); this._scheduleReconnect(); };
      ws.onerror   = () => { /* onclose always follows */ };
      ws.onmessage = ({ data }) => { try { this._onMessage(JSON.parse(data)); } catch {} };
    }

    _scheduleReconnect() {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = setTimeout(() => this._connect(), 4000);
    }

    _teardown() {
      clearTimeout(this._reconnectTimer);
      clearInterval(this._staleTimer);
      for (const timer of this._pendingCleanup.values()) clearTimeout(timer);
      this._pendingCleanup.clear();
      if (this._mq && this._mqListener) {
        this._mq.removeEventListener('change', this._mqListener);
        this._mq = null; this._mqListener = null;
      }
      if (this._ws) { this._ws.onclose = null; this._ws.close(); this._ws = null; }
    }

    /** Feed aircraft records from outside (the `aircraft` array of a JoinFS `aircraft_update` message). */
    ingest(list) {
      if (!Array.isArray(list)) { console.warn('<joinfs-map>: ingest() expects an array of aircraft records'); return; }
      if (!this._map) { this._pendingIngest.push(...list); return; }     // map still loading: replay once it is ready
      this._onMessage({ type: 'aircraft_update', aircraft: list });
    }

    _setStatus(cls, text) {
      const el = this.shadowRoot.querySelector('#ws-status');
      el.className = cls;
      el.textContent = text;
      // a fresh "ws"/"wss" confirmation should be seen before it dims
      if (cls === 'connected') this._wakeControls();
    }

    _dispatch(name, detail) {
      this.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true, detail }));
    }

    // ── aircraft data ─────────────────────────────────────────────────────

    _onMessage(msg) {
      if (msg.type !== 'aircraft_update') return;
      if (this.hasAttribute('suspended')) { for (const ac of msg.aircraft) this._parked.set(keyOf(ac), ac); return; }
      for (const ac of msg.aircraft) { const key = keyOf(ac); if (!this._firstSeen.has(key)) this._firstSeen.set(key, Date.now()); }
      for (const ac of msg.aircraft) this._updateAircraft(ac);
      this._gotData = true;
      // a name-based `follow` may only now have a match (e.g. its first message just arrived) or a newer one;
      // resolve after the whole batch so a pilot beats a same-named replay
      this._followCheck();
    }

    // Shown again after `suspended`: draw the newest record of every aircraft that arrived meanwhile.
    _resume() {
      if (!this._map) return;
      this._map.invalidateSize();
      this._syncView();
      const records = [...this._parked.values()]; this._parked.clear();
      for (const ac of records) this._updateAircraft(ac);
      this._followCheck();
    }

    _updateAircraft(ac) {
      if (!this._L || !this._map) return;
      ac.heading = normalizeHeading(ac.heading);
      const key = keyOf(ac);

      if (isPlaceholderPosition(ac)) {
        // JoinFS can send this fixed fix mid-session too (e.g. a momentary loss of
        // position), not just before an aircraft's first real fix — ignore it
        // entirely rather than moving the marker or recording a trail point, but
        // keep the aircraft alive so _purgeStale doesn't drop it over one bad tick.
        const existing = this._lookup(key);
        if (existing) existing.lastSeen = Date.now();
        return;
      }

      this._indexIdentity(key, ac);
      if (this._isVisible(key, ac)) {
        this._hidden.delete(key);
        this._renderAircraft(key, ac);
        this._hideOwnerlessTwinsOf(key, ac);
      } else {
        // filtered out: remember it (see _hidden) but draw nothing
        const drawn = this._markers.get(key);
        if (drawn) this._hideAircraft(key, drawn);
        this._hidden.set(key, { ac, lastSeen: Date.now() });
      }
    }

    // Outline/opacity that mark non-pilot traffic apart from real pilots.
    _buildIcon(entry) {
      const ac    = entry.ac;
      const color = altColor(ac.altitude);
      const size  = this._iconSize;
      const type  = trafficTypeOf(ac);
      const stroke = TRAFFIC_STROKE[type] || (this._isDark ? '#ffffff' : '#000000');
      return entry.svgText
        ? makeIcon(this._L, Math.round(ac.heading), entry.svgText, color, size, stroke, this._strokeWidth)
        : makeDotIcon(this._L, color, size, TRAFFIC_STROKE[type]);
    }

    _styleMarker(entry) {
      const pilot = trafficTypeOf(entry.ac) === 'pilot';
      entry.marker.setOpacity(pilot ? 1 : 0.6);
      entry.marker.setZIndexOffset(pilot ? 1000 : 0); // pilots win overlaps
    }

    _renderAircraft(key, ac, lastSeen = Date.now()) {
      const L  = this._L;
      const ll = [ac.latitude, ac.longitude];

      if (this._markers.has(key)) {
        const entry    = this._markers.get(key);
        const gap      = lastSeen - entry.lastSeen;
        entry.ac       = ac;
        entry.lastSeen = lastSeen;
        this._noteFix(entry, ac, gap);
        // Leaflet's setIcon builds the icon's DOM from scratch; most updates (same heading, same colour) leave it unchanged, so only move the marker then
        const icon = this._buildIcon(entry);
        entry.marker.setLatLng(entry.predict ? this._displayPos(entry, performance.now()) : (entry.shown = { lat: ll[0], lon: ll[1] }, ll));
        if (icon.options.html !== entry.iconHtml) { entry.marker.setIcon(icon); entry.iconHtml = icon.options.html; }
        this._styleMarker(entry);
        this._refreshPopup(entry);
        if (entry.marker.isTooltipOpen())
          entry.marker.getTooltip().setContent(this._tooltipHtml(ac));
      } else {
        if (this._pendingCleanup.has(key)) {
          clearTimeout(this._pendingCleanup.get(key));
          this._pendingCleanup.delete(key);
        }
        const stored = _loadTrailData(key);
        const entry = { ac, lastSeen, marker: null, svgText: null, svgFile: undefined,
                        trailShow: stored.show, trail: stored.pts, trailLayer: null, liveLine: null,
                        trailStartedAt: stored.startedAt || null };
        const marker = L.marker(ll, { icon: this._buildIcon(entry) })
          .addTo(this._map)
          .bindPopup(() => (entry.popupHtml = this._popupHtml(entry.ac)), { maxWidth: 300 })
          .bindTooltip(() => this._tooltipHtml(entry.ac), { direction: 'top', offset: [0, -4] })
          .on('click', e => this._onMarkerClick(entry, e))
          .on('popupopen',  e => { this._fitPopup(e.popup); this._watchPopup(entry, e.popup); })
          .on('popupclose', () => { entry.popupBusy = false; });
        entry.marker = marker;
        this._markers.set(key, entry);
        this._styleMarker(entry);
        if (stored.show) this._rebuildTrailLayer(entry);
      }

      if (key === this._followKey) {
        const e = this._markers.get(key);
        if (e.predict) this._refreshPopup(e); else this._panFollowTarget(e);      // a smoothly moving aircraft is followed by the motion loop
      }

      this._appendTrailPoint(key, this._markers.get(key), ac);
      this._updateLiveSegment(this._markers.get(key), ac);

      this._resolveIcon(key, this._markers.get(key));
    }

    // ── smooth movement between sparse updates ──────────────────────────────
    // Real pilots reach the page only about every 1.5 s (AI aircraft 10 times a second), which makes a marker jump. For aircraft that update
    // slowly the marker is moved on every frame along the last heading and speed (dead reckoning). A new fix does not make it jump: the
    // difference to where it was shown fades out over 0.8 s.
    _noteFix(entry, ac, gap) {
      const moving = ac.speed > 3 && !ac.onGround && Number.isFinite(ac.heading);
      const sparse = gap > 350 && gap < 15000;
      entry.predict = moving && (sparse || (entry.predict && gap > 200));            // stays on until updates are clearly frequent again
      const now = performance.now();
      if (entry.predict) {
        const shown = entry.shown || { lat: ac.latitude, lon: ac.longitude };
        entry.corr = { dLat: shown.lat - ac.latitude, dLon: shown.lon - ac.longitude, t0: now };
        this._startMotion();
      } else entry.corr = null;
      entry.fix = { lat: ac.latitude, lon: ac.longitude, t: now };
    }

    _displayPos(entry, now) {
      const f = entry.fix, ac = entry.ac, dt = Math.min((now - f.t) / 1000, 6);        // never run on for more than 6 s without news
      const d = ac.speed * 0.514444 * dt, h = ac.heading * Math.PI / 180;
      let lat = f.lat + Math.cos(h) * d / 111195, lon = f.lon + Math.sin(h) * d / (111195 * Math.max(0.01, Math.cos(f.lat * Math.PI / 180)));
      if (entry.corr) {
        const k = 1 - (now - entry.corr.t0) / 800;
        if (k > 0) { lat += entry.corr.dLat * k; lon += entry.corr.dLon * k; } else entry.corr = null;
      }
      entry.shown = { lat, lon };
      return [lat, lon];
    }

    _startMotion() {
      if (this._motionRaf) return;
      const step = (ts) => {
        this._motionRaf = requestAnimationFrame(step);
        if (ts - (this._motionLast || 0) < 33) return;                                   // 30 frames a second are plenty
        this._motionLast = ts;
        if (!this._motionTick()) { cancelAnimationFrame(this._motionRaf); this._motionRaf = 0; }
      };
      this._motionRaf = requestAnimationFrame(step);
    }

    _motionTick() {
      if (!this._map || this.hasAttribute('suspended')) return false;       // the next fix starts it again
      const now = performance.now();
      let any = false;
      for (const [key, e] of this._markers) {
        if (!e.predict) continue;
        if (now - e.fix.t > 8000) { e.predict = false; continue; }
        any = true;
        const pos = this._displayPos(e, now);
        e.marker.setLatLng(pos);
        if (key === this._followKey) {
          const c = this._map.latLngToContainerPoint(pos), a = this._followAnchor();
          this._map.panBy([c.x - a[0], c.y - a[1]], { animate: false });
        }
      }
      return any;
    }

    // Async SVG upgrade of the dot marker: the exact ICAO shape, else the category fallback.
    // Done once per aircraft and type — not on every position update — so an unavailable
    // shape is not asked for again and again (see _svgMissing), and the icon isn't rebuilt
    // a second time per update.
    _resolveIcon(key, entry) {
      const filename = getSvgFilename(entry.ac.icaoType);
      if (entry.svgFile === filename) return; // resolved, or in flight, for this type
      entry.svgFile = filename;
      if (!filename) return;
      requireSvg(filename)
        .then(svgText => svgText || requireSvg(getCategoryFallback(entry.ac.icaoType)))
        .then(svgText => {
          // ignore if the aircraft was removed or changed type in the meantime
          if (!svgText || this._markers.get(key) !== entry || entry.svgFile !== filename) return;
          entry.svgText = svgText;
          entry.marker.setIcon(this._buildIcon(entry));
        });
    }

    // "Replay" / "AI" label for non-pilot traffic, '' for real pilots.
    _badgeFor(ac) {
      const type = trafficTypeOf(ac);
      return type === 'pilot' ? '' : this._t(`badge.${type}`);
    }

    // Several markers can sit on (or partly under) the same spot — e.g. one recording
    // imported several times — and only the topmost receives the click. When more than one
    // icon covers the click point, replace the topmost's own popup with a chooser listing
    // all of them.
    _onMarkerClick(clicked, ev) {
      // an icon "covers" the point if it is within ~80 % of its half-size (icons are
      // square boxes with a plane silhouette that doesn't fill the corners)
      const half  = iconPx(this._iconSize) / 2 * 0.8;
      const point = ev && ev.containerPoint
        ? ev.containerPoint
        : this._map.latLngToContainerPoint(clicked.marker.getLatLng());
      const under = [];
      for (const [key, e] of this._markers) {
        const p = this._map.latLngToContainerPoint(e.marker.getLatLng());
        if (e === clicked || (Math.abs(p.x - point.x) <= half && Math.abs(p.y - point.y) <= half)) {
          under.push([key, e]);
        }
      }
      if (under.length < 2) return;

      // pilots first, then by callsign, so the list order is stable between clicks
      under.sort(([, a], [, b]) =>
        (trafficTypeOf(a.ac) === 'pilot' ? 0 : 1) - (trafficTypeOf(b.ac) === 'pilot' ? 0 : 1) ||
        (a.ac.callsign || '').localeCompare(b.ac.callsign || ''));

      const dark = this._isDark;
      const rows = under.map(([key, e]) => {
        const badge = this._badgeFor(e.ac);
        return `<a href="#" data-joinfs-pick="${esc(key)}"
                   style="display:block;padding:3px 0;color:${dark ? '#60a5fa' : '#2563eb'};
                          font-size:13px;font-weight:600;text-decoration:none">
                  ${esc(e.ac.callsign || '—')}
                  <span style="font-weight:400;color:${dark ? '#94a3b8' : '#6b7280'}">
                    ${esc([normalizeType(e.ac.icaoType), e.ac.nickname, badge].filter(Boolean).join(' · '))}
                  </span>
                </a>`;
      }).join('');

      clicked.marker.closePopup();
      this._L.popup({ maxWidth: 300 })
        .setLatLng(clicked.marker.getLatLng())
        .setContent(`<div style="font-family:sans-serif;color:${dark ? '#e2e8f0' : '#1a202c'}">
                       <div style="font-size:12px;margin-bottom:4px">${esc(this._t('chooser.title', { n: under.length }))}</div>${rows}</div>`)
        .openOn(this._map);
    }

    _purgeStale() {
      const cutoff = Date.now() - this._staleMs;
      let purged = false;
      for (const [key, entry] of this._markers) {
        if (entry.lastSeen < cutoff) {
          entry.marker.remove();
          if (entry.trailLayer) { entry.trailLayer.remove(); }
          this._markers.delete(key);
          this._unindexIdentity(key);
          this._firstSeen.delete(key);
          this._scheduleTrailCleanup(key);
          if (key === this._followKey) this._followKey = null; // re-resolves on the next update
          purged = true;
        }
      }
      for (const [key, h] of this._hidden) {
        if (h.lastSeen < cutoff) {
          this._hidden.delete(key);
          this._unindexIdentity(key);
          this._firstSeen.delete(key);
          this._scheduleTrailCleanup(key);
          purged = true;
        }
      }
      // an ownerless copy whose real twin just expired is no longer a duplicate
      if (purged) this._reconcileVisibility();
      // the followed one is gone: look again, and say so if nobody else qualifies
      if (purged && this._follow && !(this._followKey && this._lookup(this._followKey))) this._applyFollow();
    }

    // Delete a departed aircraft's stored trail after a grace period, unless it
    // reappears (same guid/callsign) before the timer fires — see _updateAircraft.
    _scheduleTrailCleanup(key) {
      if (this._pendingCleanup.has(key)) clearTimeout(this._pendingCleanup.get(key));
      const timer = setTimeout(() => {
        this._pendingCleanup.delete(key);
        if (this._markers.has(key)) return;
        try { localStorage.removeItem(_lsKey(key)); } catch {}
      }, TRAIL_CLEANUP_GRACE_MS);
      this._pendingCleanup.set(key, timer);
    }

    // Rebuild all marker icons when icon-size attribute changes
    _refreshAllIcons() {
      if (!this._L) return;
      for (const [, entry] of this._markers) entry.marker.setIcon(this._buildIcon(entry));
    }

    // ── trails ────────────────────────────────────────────────────────────

    _shouldSavePoint(trail, ac) {
      if (trail.length === 0) return true;
      const last = trail[trail.length - 1];
      if (Math.abs(headingDiff(last.hdg, ac.heading)) > 5) return true;
      if (altColor(last.alt) !== altColor(ac.altitude)) return true;
      return false;
    }

    // pilotName/registration reflect the current aircraft; startedAt is fixed at
    // the trail's first stored point so it reads as "when this trail began".
    _trailMeta(entry) {
      return {
        pilotName: entry.ac.nickname || '', registration: entry.ac.registration || '',
        startedAt: entry.trailStartedAt || null,
      };
    }

    _appendTrailPoint(key, entry, ac) {
      if (!this._shouldSavePoint(entry.trail, ac)) return;
      if (!entry.trailStartedAt) entry.trailStartedAt = new Date().toISOString();
      const pt = { lat: ac.latitude, lon: ac.longitude, alt: ac.altitude, hdg: ac.heading };
      entry.trail.push(pt);
      if (entry.trail.length > 1000) entry.trail.shift();

      if (entry.trailShow && entry.trail.length >= 2 && entry.trailLayer) {
        const prev = entry.trail[entry.trail.length - 2];
        this._L.polyline(
          [[prev.lat, prev.lon], [pt.lat, pt.lon]],
          { color: altColor(prev.alt), weight: 3, opacity: 0.75, lineJoin: 'round' }
        ).addTo(entry.trailLayer);
      }

      _saveTrailData(key, entry.trailShow, entry.trail, this._trailMeta(entry));
    }

    _updateLiveSegment(entry, ac) {
      if (!entry.trailShow || !entry.trailLayer || entry.trail.length === 0) {
        if (entry.liveLine) { entry.liveLine.remove(); entry.liveLine = null; }
        return;
      }
      const last = entry.trail[entry.trail.length - 1];
      const latlngs = [[last.lat, last.lon], [ac.latitude, ac.longitude]];
      if (entry.liveLine) {
        entry.liveLine.setLatLngs(latlngs).setStyle({ color: altColor(last.alt) });
      } else {
        entry.liveLine = this._L.polyline(latlngs,
          { color: altColor(last.alt), weight: 3, opacity: 0.75, lineJoin: 'round' }
        ).addTo(entry.trailLayer);
      }
    }

    _rebuildTrailLayer(entry) {
      if (entry.trailLayer) { entry.trailLayer.remove(); entry.trailLayer = null; }
      entry.liveLine = null;
      if (!entry.trailShow || !this._L || !this._map) return;
      entry.trailLayer = this._L.layerGroup().addTo(this._map);
      for (let i = 1; i < entry.trail.length; i++) {
        const p0 = entry.trail[i - 1], p1 = entry.trail[i];
        this._L.polyline(
          [[p0.lat, p0.lon], [p1.lat, p1.lon]],
          { color: altColor(p0.alt), weight: 3, opacity: 0.75, lineJoin: 'round' }
        ).addTo(entry.trailLayer);
      }
    }

    _showTrail(key, entry) {
      entry.trailShow = true;
      this._rebuildTrailLayer(entry);
      _saveTrailData(key, true, entry.trail, this._trailMeta(entry));
      this._refreshPopup(entry, true);
    }

    _hideTrail(key, entry) {
      entry.trailShow = false;
      if (entry.trailLayer) { entry.trailLayer.remove(); entry.trailLayer = null; }
      entry.liveLine = null;
      _saveTrailData(key, false, entry.trail, this._trailMeta(entry));
      this._refreshPopup(entry, true);
    }

    _clearTrail(key, entry) {
      entry.trailShow = false;
      entry.trail     = [];
      entry.trailStartedAt = null;
      if (entry.trailLayer) { entry.trailLayer.remove(); entry.trailLayer = null; }
      try { localStorage.removeItem(_lsKey(key)); } catch {}
      this._refreshPopup(entry, true);
    }

    // ── hover tooltip HTML ───────────────────────────────────────────────

    _tooltipHtml(ac) {
      if (!ac) return '';
      const typeCode = normalizeType(ac.icaoType);
      const prefix   = TRAFFIC_PREFIX[trafficTypeOf(ac)] || '';
      return esc(prefix + [ac.callsign, ac.nickname, typeCode].filter(Boolean).join(' • '));
    }

    // ── popup HTML ────────────────────────────────────────────────────────

    _popupHtml(ac) {
      if (!ac) return '';
      const dark    = this._isDark;
      const text    = dark ? '#e2e8f0' : '#1a202c';
      const muted   = dark ? '#94a3b8' : '#6b7280';
      const sub     = dark ? '#64748b' : '#9ca3af';
      const divider = dark ? '#334155' : '#e5e7eb';
      const typeCode   = normalizeType(ac.icaoType);
      const color      = altColor(ac.altitude);
      const key        = keyOf(ac);
      const keyAttr    = esc(key);
      const followed   = key === this._followKey;
      const trailEntry = this._markers.get(key) || null;
      const badge      = this._badgeFor(ac);
      const t          = (k, p) => this._t(k, p);

      const row = (lbl, val) =>
        (val != null && val !== '' && val !== '0' && val !== 0)
          ? `<tr>
               <td style="color:${muted};padding:1px 10px 1px 0;white-space:nowrap">${lbl}</td>
               <td style="font-weight:600;color:${text}">${esc(val)}</td>
             </tr>`
          : '';

      const route   = [ac.from, ac.to].filter(Boolean).join(' → ');
      const lightName = k => (EN[`light.${k}`] ? t(`light.${k}`) : k);
      const lights  = ac.lights  ? Object.entries(ac.lights) .filter(([,v]) => v).map(([k]) => lightName(k)).join(', ') : '';
      const engines = ac.engines ? Object.entries(ac.engines).filter(([,v]) => v).map(([k]) => k.replace('Running','')).join(', ') : '';

      return `
        <div style="font-family:sans-serif;font-size:13px;min-width:190px;color:${text}">
          <div style="font-size:15px;font-weight:700;margin-bottom:6px;
                      border-bottom:2px solid ${color};padding-bottom:4px">
            <span style="color:${color}">✈</span> ${esc(ac.callsign) || '—'}
            ${typeCode ? `<span style="font-weight:400;font-size:12px;color:${muted}"> · ${esc(typeCode)}</span>` : ''}
            ${badge ? `<span style="font-weight:600;font-size:10px;text-transform:uppercase;letter-spacing:.04em;
                                    margin-left:6px;padding:1px 5px;border-radius:3px;vertical-align:middle;
                                    color:#fff;background:${TRAFFIC_STROKE[trafficTypeOf(ac)]}">${badge}</span>` : ''}
          </div>
          <table style="border-collapse:collapse;line-height:1.55">
            ${ac.nickname ? `<tr>
               <td style="color:${muted};padding:1px 10px 1px 0;white-space:nowrap">${t('popup.pilot')}</td>
               <td style="font-weight:600;color:${text}">${this._defaultStarHtml(ac)}${esc(ac.nickname)}</td>
             </tr>` : ''}
            ${row(t('popup.route'),        route)}
            ${row(t('popup.airline'),      ac.icaoAirline)}
            ${row(t('popup.flightNo'),     ac.flightNumber)}
            ${row(t('popup.registration'), ac.registration)}
            ${row(t('popup.rules'),        ac.rules)}
            ${row(t('popup.altitude'),     ac.altitude   ? `${Number(ac.altitude).toLocaleString(this._lang)} ${t('unit.ft')}` : '')}
            ${row(t('popup.speed'),        ac.speed      ? `${Math.round(ac.speed)} ${t('unit.kts')}` : '')}
            ${row(t('popup.heading'),      ac.heading != null ? Math.round(ac.heading) + '°' : '')}
            ${row(t('popup.squawk'),       ac.squawk)}
            ${row(t('popup.com1'),         ac.com1)}
            ${row(t('popup.com2'),         ac.com2)}
            ${row(t('popup.gear'),         ac.gear    ? t('popup.gearDown') : '')}
            ${row(t('popup.flaps'),        ac.flaps   ? Math.round(ac.flaps * 100) + '%' : '')}
            ${row(t('popup.lights'),       lights)}
            ${row(t('popup.engines'),      engines)}
            ${row(t('popup.rotor'),        ac.rotorRpm > 0 ? `${Math.round(ac.rotorRpm)} ${t('unit.rpm')}` : '')}
          </table>
          ${ac.route   ? `<div style="font-size:11px;color:${sub};margin-top:4px">${esc(ac.route)}</div>` : ''}
          ${ac.remarks ? `<div style="font-size:11px;color:${sub}">${esc(ac.remarks)}</div>` : ''}
          ${ac.livery  ? `<div style="font-size:11px;color:${sub}">${esc(t('popup.livery'))}: ${esc(ac.livery)}</div>` : ''}
          <div style="margin-top:8px;padding-top:6px;border-top:1px solid ${divider};display:flex;flex-direction:column;gap:5px">
            <a href="#" data-joinfs-follow="${keyAttr}"
               style="display:inline-flex;align-items:center;gap:5px;
                      color:${followed ? '#ef4444' : color};
                      font-size:12px;font-weight:600;text-decoration:none;">
              ${followed
                ? `${targetIcon(13, true)} ${esc(t('follow.stop'))}`
                : `${targetIcon(13)} ${esc(t('follow.start'))}`}
            </a>
            <div style="display:flex;align-items:center;gap:10px">
              <a href="#" data-joinfs-trail="${keyAttr}"
                 style="display:inline-flex;align-items:center;gap:5px;
                        color:${trailEntry && trailEntry.trailShow ? '#f59e0b' : muted};
                        font-size:12px;font-weight:600;text-decoration:none;">
                ${trailEntry && trailEntry.trailShow
                  ? `<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg> ${esc(t('trail.hide'))}`
                  : `<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg> ${esc(t('trail.show'))}`}
                ${trailEntry && trailEntry.trail.length > 0
                  ? `<span style="font-weight:400;color:${muted}">${esc(t('trail.points', { n: trailEntry.trail.length }))}</span>`
                  : ''}
              </a>
              ${trailEntry && trailEntry.trail.length > 0
                ? `<a href="#" data-joinfs-trail-clear="${keyAttr}"
                      style="display:inline-flex;align-items:center;gap:4px;
                             color:#ef4444;font-size:12px;font-weight:600;text-decoration:none;">
                     <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg> ${esc(t('trail.clear'))}
                   </a>`
                : ''}
            </div>
          </div>
        </div>`;
    }
  }

  customElements.define('joinfs-map', JoinFsMap);
})();
