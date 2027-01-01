# `<joinfs-map>` — Live Aircraft Map Web Component

A self-contained, zero-dependency web component that displays live aircraft positions on an interactive [Leaflet](https://leafletjs.com) map, fed by a [JoinFS](https://www.fs-hub.com/joinfs) WebSocket server.

![image](example/example.jpg)

**Features**

- Drop-in single-file component — no npm, no bundler, no configuration
- Connects to a JoinFS WebSocket server and renders aircraft in real time
- Aircraft icons loaded from [joeherwig/AircraftIconsSVG](https://github.com/joeherwig/AircraftIconsSVG) — real silhouettes per aircraft type
- Colors reflect altitude (ADSBExchange style: orange → green → blue → magenta)
- Dark / light / auto theming with live tile-layer switching (OpenStreetMap light, Esri Dark Gray Canvas dark — both keyless)
- Satellite imagery layer (Esri World Imagery, keyless) and an on-map layer button (or press `L`) cycling dark → light → satellite
- Localised UI in 9 languages (the ones JoinFS ships, with Ukrainian in place of Russian) — see [Localisation](#localisation)
- Hotkeys for layer, traffic and zoom — see [Hotkeys](#hotkeys)
- Readable on the bright map: aircraft icons and trails get a dark halo and a soft blurred drop shadow in the light theme
- Real pilots only by default; replayed (recorded) and AI traffic can be shown via the `traffic` attribute or the plane button on the map (or press `T`), and is visually distinct
- Map controls (zoom, traffic, layer buttons and the connection badge) are fully visible on load and while the mouse moves in the top strip of the map (top 20 %, at least 64 px), and dim to 25 % after 15 s without movement. The connection badge only dims once it reads `ws`/`wss` — while connecting or disconnected it stays at 100 %.
- Follow an aircraft by callsign, pilot name or guid — via attribute or URL query string; aircraft sharing a callsign are told apart
- Popup with full flight-plan data (type, route, altitude, speed, COM, squawk, lights, engines…)
- Auto-reconnects on WebSocket disconnect; stale aircraft purged automatically

---

## Download

Grab the single component file and include it in your page (English is built in; for other languages also grab the small `joinfs-map-<lang>.json` files next to it — see [Localisation](#localisation)):

```
https://raw.githubusercontent.com/joeherwig/joinfs-map-websocket-webcomponent/main/joinfs-map.js
```

Or clone the repo:

```bash
git clone https://github.com/joeherwig/joinfs-map-websocket-webcomponent.git
```

---

## Quick start

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>JoinFS Map</title>
</head>
<body style="margin:0">

  <joinfs-map
    uri="ws://localhost:8765/ws/"
    lat="51.0"
    lon="10.0"
    zoom="6"
    style="width:100vw;height:100vh;display:block"
    label-css="filter: sepia(1) saturate(4) hue-rotate(0deg) brightness(.7); opacity: .5;">
  </joinfs-map>

  <script src="https://raw.githubusercontent.com/joeherwig/joinfs-map-websocket-webcomponent/main/joinfs-map.js"></script>
</body>
</html>
```

Open the page while JoinFS is running with WebSocket support enabled (`Settings → Network → Enable WebSocket server`). Aircraft appear as coloured silhouettes as soon as position data arrives.

---

## Fullscreen example

A ready-to-use fullscreen demo with dark/light toggle and URL-based follow support lives in [`example/index.html`](example/index.html).

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>JoinFS Live Map</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { height: 100%; background: #0f172a; }
    joinfs-map  { width: 100%; height: 100vh; display: block; }
  </style>
</head>
<body>

  <joinfs-map
    id="map"
    uri="ws://localhost:8765/ws/"
    stale-timeout="60"
    lat="51.0"
    lon="10.0"
    zoom="6"
    theme="auto"
    icon-size="5">
  </joinfs-map>

  <script src="https://raw.githubusercontent.com/joeherwig/joinfs-map-websocket-webcomponent/main/joinfs-map.js"></script>
  <script>
    const mapEl = document.getElementById('map');
    const params = new URLSearchParams(location.search);

    // ?callsign=DLH123  or  ?pilot=Joe  — follow an aircraft on load
    const follow = params.get('callsign') || params.get('pilot');
    if (follow) mapEl.setAttribute('follow', follow);

    // ?iconsize=3  — override icon size (0–10)
    const sz = params.get('iconsize') ?? params.get('icon-size');
    if (sz !== null) mapEl.setAttribute('icon-size', sz);

    // ?label-css=...  — restyle the dark-theme place-name overlay (URL-encoded CSS)
    const labelCss = params.get('label-css') ?? params.get('labelcss');
    if (labelCss !== null) mapEl.setAttribute('label-css', labelCss);

    // ?traffic=all  (or pilot | pilot,recorded,ai)  — also show replayed / AI traffic
    const traffic = params.get('traffic');
    if (traffic !== null) mapEl.setAttribute('traffic', traffic);

    // Mirror follow / traffic changes back to the URL, keeping every other parameter
    function setParam(name, value) {
      const url = new URL(location.href);
      if (value == null) url.searchParams.delete(name); else url.searchParams.set(name, value);
      history.replaceState(null, '', url.toString());
    }
    // `follow` is the pilot name, else the callsign when unambiguous, otherwise the aircraft's guid
    mapEl.addEventListener('joinfs-follow',  e => { setParam('pilot', null); setParam('callsign', e.detail?.follow ?? null); });
    mapEl.addEventListener('joinfs-traffic', e => setParam('traffic', e.detail?.traffic ?? null));
  </script>
</body>
</html>
```

---

## Attributes

| Attribute | Type | Default | Description |
|---|---|---|---|
| `uri` | string | `ws://localhost/ws/` | Full WebSocket URI including protocol, host, port and path. Supports optional query parameters. |
| `lat` | number | `51.0` | Initial map centre latitude. |
| `lon` | number | `10.0` | Initial map centre longitude. |
| `zoom` | integer | `6` | Initial Leaflet zoom level (0 – 19). |
| `theme` | `auto` \| `light` \| `dark` \| `satellite` | `auto` | Map and UI colour scheme. `auto` follows the browser's `prefers-color-scheme` setting and updates live when the OS switches. `satellite` shows Esri World Imagery with the dark popup style. The layer button on the map (or the `L` key) cycles dark → light → satellite and sets this attribute explicitly, which ends `auto`. |
| `lang` | `de` \| `es` \| `fr` \| `it` \| `ko` \| `nl` \| `pt` \| `uk` \| `en` | browser language, else `en` | UI language of the buttons, tooltips and popups. Regional tags such as `de-AT` or `pt-BR` are reduced to their language. An unsupported value falls back to the browser's language, then English. Can also be set via the `?lang=` URL parameter in the example page. See [Localisation](#localisation). |
| `traffic` | `all` \| comma list of `pilot`, `recorded`, `ai` | `pilot` | Which traffic is drawn. By default only real pilots. `all` (or e.g. `pilot,recorded`) also shows replayed / AI aircraft, drawn dimmed with a coloured outline (cyan = replayed, grey = AI), a `(R)` / `(A)` tooltip prefix and a badge in the popup. Aircraft the server doesn't tag count as pilots. The plane button on the map (or the `T` key) toggles between `pilot` and `all`. Can also be set via the `?traffic=` URL query parameter. |
| `icon-size` | integer 0–10 | `5` | Aircraft icon size. 0 = smallest, 5 = medium (default), 10 = largest. Can also be set via the `?iconsize=` URL query parameter. |
| `stale-timeout` | integer | `60` | Seconds after which an aircraft that has stopped sending updates is removed from the map. |
| `label-css` | string | — | Dark theme only. A raw CSS declaration list applied to the place-name (city/country label) overlay, e.g. `filter: sepia(1) saturate(4) hue-rotate(180deg); opacity: 0.33;` to tint the labels and dim them. Unset = the overlay renders as-is. The overlay is raster tiles, so labels are recoloured via image filtering (`filter`), not as text. Can also be set via the `?label-css=` URL query parameter (URL-encoded). |
| `dblclick` | `zoom` \| `fullscreen` | `zoom` | What a double-click on the empty map does: zoom in (Leaflet's default), or `fullscreen` to toggle fullscreen of the map like `joinfs-tcas` (no zoom on double-click then; scroll, pinch and the zoom buttons still work). |
| `controls` | `auto` \| `fullscreen` \| `show` \| `hide` | `auto` | `auto` shows the toolbar and the zoom buttons only when the map is at least about 20 × 14 rem; `fullscreen` only while the map is fullscreen (for small tiles: double-click, set what you need, leave); `show` / `hide` force it. The connection badge, the `?` help and the keyboard shortcuts stay. |
| `suspended` | boolean | — | The map is not shown (a host parks it): the newest record of each aircraft is kept, nothing is drawn; removing the attribute draws everything that arrived meanwhile. |
| `uri` (empty) | string | — | `uri=""` opens no socket; feed the map with `ingest()` instead (see [Methods](#methods)). |
| `default-pilot` | `"false"` | — | Ignore the [default pilot](#default-pilot) and offer no star in the popups (for a host that handles following itself). |
| `follow` | string | — | Callsign, pilot nickname or aircraft guid to keep centred on the map. Case-insensitive. Can also be set via `?callsign=` or `?pilot=` URL query parameters. If several aircraft match (see [Aircraft identity](#aircraft-identity)) a real pilot is preferred over replayed/AI traffic, then the most recently updated one. A callsign or guid then sticks to that aircraft; a pilot name follows the pilot to a newer aircraft or callsign. The followed aircraft is always drawn, even if its type is filtered out by `traffic`. |

---

## Default pilot

The star before a pilot's name (popup, pilot list) makes them your **default pilot** (only one; a click on the filled star
removes it). Without a `follow` attribute the map follows that pilot. With exactly one real pilot of that name online, that pilot is taken without asking. With none or several, also after a log off
(45 s without data), the pilot list opens; it closes by itself once exactly one is online. A list you closed stays closed
until that has happened once. Removing the star in a popup opens the
list too, while pilots are online. The same rule applies when `follow` is set to the default pilot's name.

The **pilot list** (`C`, or `choosePilot()`) shows pilot, callsign and type; `Esc`, `×` or a click beside it closes it.

- A host with its own list calls `preventDefault()` on `joinfs-choose-pilot` (`{ name, count, user, unstarred }`);
  `joinfs-pilot-found` says that exactly one is online again.
- `pilot-dialog="manual"` stops the list from opening by itself.

Unfollowing or choosing another aircraft wins until the page is reloaded and leaves the default as it is. The name is stored in
`localStorage` (`joinfs.defaultPilot`), shared with the other JoinFS components of the same origin; changes are announced as a
`joinfs-default-pilot` event on `window`. Following the default pilot does not write the `follow` attribute and fires no
`joinfs-follow` event.

## Performance

- **Only aircraft on the visible map are drawn** (plus a 30 % margin). The others are remembered like aircraft filtered out by `traffic` and drawn when the map moves to them. An open popup, a shown trail or the followed aircraft are always kept. Hundreds of AI aircraft far away no longer cost DOM, style and paint work.
- **Icons are not rebuilt on every update**: the coloured aircraft SVG is remembered per shape and colour, and a marker's icon is only replaced when its heading or colour changed.
- **Smooth movement between sparse updates:** real pilots reach the page only every 1 to 2 s (AI aircraft 10 times a second). For aircraft that update slowly the marker is moved on every frame along its last heading and speed (dead reckoning, at most 6 s without news); a new fix does not make it jump, the difference fades out over 0.8 s. The followed aircraft is panned the same way.

## Methods

| Method | Description |
|---|---|
| `ingest(list)` | Feed the `aircraft` array of a JoinFS `aircraft_update` message, e.g. from a socket shared by several components. Records fed before the map has loaded are replayed once it is ready. Warns and ignores anything but an array. |
| `follow(id)` / `unfollow()` | Follow an aircraft by guid, callsign or nickname (same as the `follow` attribute) / stop following. |
| `toggleFullscreen()` | Enter or leave fullscreen of the map element (property `fullscreen` tells which). |
| `cycleLayer()`, `toggleTraffic()` | Same as the toolbar buttons. |

---

## Hotkeys

| Key | Action |
|---|---|
| `L` | Cycle the map layer: dark → light → satellite |
| `T` | Toggle traffic: pilots only ⇄ all (incl. replayed / AI) |
| `+` or `=` | Zoom in (`=` because `+` needs Shift on many keyboard layouts) |
| `-` | Zoom out |
| `Esc` | Close the help dialog, otherwise stop following |
| `C` | Open or close the pilot list |
| `?` | Show or hide the help dialog (also the `?` button in the toolbar) |

The `?` dialog is built from the same list as the key handler. A key already used by another component on the page (`event.defaultPrevented`, e.g. a focused `joinfs-tcas`) is ignored. The hotkeys are ignored while you type in an input, select, textarea or editable element, and when Ctrl, Cmd or Alt is held — so the browser's own Ctrl `+` / `-` page zoom keeps working. Each key does the same as the matching on-map button, and wakes the dimmed controls.

---

## Localisation

The UI — button tooltips, status text, popup labels and units — comes in:

`en` English (built in) · `de` Deutsch · `es` Español · `fr` Français · `it` Italiano · `ko` 한국어 · `nl` Nederlands · `pt` Português · `uk` Українська

These are the languages JoinFS itself ships.

**Choosing the language:** the element's `lang` attribute (`<joinfs-map lang="de">`, changeable at any time), otherwise the browser's language, otherwise English. Regional tags such as `de-AT` or `pt-BR` map to their language. The example page maps `?lang=de` onto the attribute.

**Hosting:** English is inside `joinfs-map.js`. Every other language is a file `joinfs-map-<lang>.json` (e.g. [`joinfs-map-fr.json`](joinfs-map-fr.json)) that must sit **in the same folder as the script** — it is fetched the first time that language is used. A CDN serving this repository (e.g. jsDelivr) does that automatically. If a file can't be loaded (missing, or the page is opened from `file://`, where browsers block the fetch) the UI stays in English and the browser console names the URL that failed. The `joinfs-map-` prefix keeps these files apart from the locale files of other components in the same folder.

**Adding or fixing a translation:** copy a `joinfs-map-<code>.json` to `joinfs-map-<newcode>.json`, translate the values (keep the `{placeholders}`), and add the code to the `LOCALES` list in `joinfs-map.js`. The keys are those of the `EN` object at the top of the script; a missing key falls back to English. Placeholders are inserted as-is and can't be declined or pluralised, so word the sentence around a plain noun or number (e.g. "Aircraft here: {n}").

---

## Events

The component fires these custom events on the host element (all bubble and are `composed`, so they cross the shadow boundary):

| Event | `detail` | Description |
|---|---|---|
| `joinfs-follow` | `{ callsign, guid, follow }` — each `string \| null` | Fired whenever the `follow` attribute changes, whatever the cause: popup click, follow badge, `Esc`, `follow()` / `unfollow()` or host script. All three are `null` when following is cleared; `callsign` and `guid` are `null` while a name has no match yet. `follow` is the value written to the `follow` attribute: the pilot name for a real pilot, else the callsign if it is unique among the known aircraft, otherwise the guid — use it to mirror the state to the URL. |
| `joinfs-fullscreen` | `{ active }` | Fired when the map enters or leaves fullscreen. |
| `joinfs-layer` | `{ theme: 'dark' \| 'light' \| 'satellite' }` | Fired when the user switches the map layer (button or `L` key). |
| `joinfs-traffic` | `{ traffic: 'pilot' \| 'all' }` | Fired when the user toggles the traffic button (or `T` key). |

```js
document.querySelector('joinfs-map').addEventListener('joinfs-follow', e => {
  console.log('Now following:', e.detail.follow);
});
```

---

## URL query parameters

| Parameter | Example | Effect |
|---|---|---|
| `?callsign=` | `?callsign=DLH123` | Start following this callsign (or an aircraft guid) |
| `?pilot=` | `?pilot=Joe` | Start following this pilot name |
| `?traffic=` | `?traffic=all` | Also show replayed / AI traffic (`pilot` = default, or a list such as `pilot,recorded`) |
| `?showtraffic=` | `?showtraffic=1` | Shorthand for `?traffic=all` |
| `?theme=` | `?theme=satellite` | Force `dark`, `light` or `satellite` |
| `?lang=` | `?lang=de` | Force the UI language (`de`, `es`, `fr`, `it`, `ko`, `nl`, `pt`, `uk`, `en`) |
| `?iconsize=` | `?iconsize=3` | Set icon size (0–10) if you prefer smaller or larger icons|
| `?icon-size=` | `?icon-size=8` | Alias for `?iconsize=` |
| `?label-css=` | `?label-css=filter%3A%20hue-rotate(180deg)%3B%20opacity%3A%200.33%3B` | Restyle the dark-theme place-name overlay. Value is a **URL-encoded** CSS declaration list (`encodeURIComponent("filter: …; opacity: …;")`). Only visible with `?theme=dark`. |
| `?labelcss=` | — | Alias for `?label-css=` |

---

## minimal example

using the default values except of the wss url
```
<joinfs-map uri="wss://yourjoinfsserver/ws/"></joinfs-map>
<script src="joinfs-map.js"></script>
```

## How it works

JoinFS broadcasts delta JSON messages over WebSocket:

```json
{
  "type": "aircraft_update",
  "aircraft": [{
    "guid": "0b7c2d9e-…",
    "trafficType": "pilot",
    "callsign": "DLH123",
    "icaoType": "B738",
    "latitude": 48.1234,
    "longitude": 11.5678,
    "altitude": 35000,
    "heading": 270,
    "speed": 440
  }]
}
```

The component:

1. Connects to the WebSocket URI and listens for `aircraft_update` messages.
2. For each aircraft, a dot marker is placed immediately. Then the matching SVG silhouette is fetched and the icon upgrades asynchronously. SVGs are cached in memory after the first fetch.
3. Icon fill colour is determined by altitude using the ADSBExchange scheme: orange at low altitude, green at cruise, magenta above FL400.
4. Aircraft not updated via websocket within `stale-timeout` seconds are removed, to ensure disconnected pilots are removed from the map.
5. On disconnect the component retries automatically every 4 seconds.

### Aircraft identity

Callsign and pilot nickname are **not** unique: a pilot's own aircraft and their replayed / AI aircraft share a nickname, and importing the same recording twice yields aircraft with identical callsigns. The component therefore identifies every aircraft by the `guid` the JoinFS server sends (unique per aircraft) — markers, trails, popups and "follow" all work on that key, so each aircraft can be followed and inspected independently. Where several markers sit on, or partly under, the same spot (e.g. one recording imported several times, which yields aircraft on identical tracks), clicking them opens a small chooser listing all of them.

A hub can also relay one replayed aircraft twice: once as a normal aircraft of its owner and once as an *ownerless* copy (empty `nickname`, guid `ffffffff-…`). The map hides such a copy while an aircraft with the same callsign and type, **with** a nickname, is within 5 km, and shows it again if that owned aircraft expires.

While the pointer is over an open popup its content is not refreshed, and it is only rewritten when the data actually changed; it catches up when the pointer leaves. Otherwise a moving aircraft would rewrite the popup on every position update and the Follow / trail buttons could never be clicked.

`trafficType` (`pilot` \| `recorded` \| `ai`) tells real pilots from replayed / AI traffic; see the `traffic` attribute. Both fields require a JoinFS build that sends them. Without `guid` the component falls back to callsign + nickname (twins can't then be told apart); without `trafficType` everything counts as a pilot.

Note that the server only sends *changes*, so a stationary aircraft is not re-sent. Traffic hidden by the `traffic` filter is still remembered by the component, so switching the filter shows it immediately.

---

## JoinFS server setup

Enable the WebSocket server in JoinFS under **Settings → Network**:

- ☑ Enable WebSocket server
- Port: `8765` (default)

For remote access (not just localhost), run JoinFS as Administrator or add a URL ACL once:

```
netsh http add urlacl url=http://+:8765/ws/ user=Everyone
```

If you run your joinfs-console server available in the public internet as hub and want to access the websocket server you might need to ensure that the map and the websocket server both use secure connections. A ws (not TLS encrypted) websockket connection will be blocked by browsers if embedded in a website delivered via HTTPS (secured). That's a security feature that needs to be respected during setup.

---

## Browser support

Any modern browser with Custom Elements v1, Shadow DOM, and dynamic `import()`. Chrome 67+, Firefox 63+, Safari 14+, Edge 79+.

---

## Contributing

Bug fixes, new aircraft icon mappings, and feature suggestions are welcome.

1. Fork the repo: [joeherwig/joinfs-map-websocket-webcomponent](https://github.com/joeherwig/joinfs-map-websocket-webcomponent)
2. Create a branch off `main` named for what it does:
   ```bash
   git checkout -b fix/trail-live-segment
   ```
3. Make your changes. This project is a single-file, zero-dependency web component — keep it that way; avoid introducing a build step or external runtime dependencies.
4. Test your changes by opening [`example/index.html`](example/index.html) in a browser against a running JoinFS WebSocket server (or a mock one).
5. Commit with a clear message describing *why*, not just *what*, and push your branch to your fork.
6. Open a Pull Request against `main` on the upstream repo. Describe what changed, why, and how you tested it.

For larger changes, consider opening an issue first to discuss the approach before investing time in a PR.

---

## License

This project is licensed under [CC BY-NC-SA 4.0](LICENSE) (Attribution-NonCommercial-ShareAlike). You're free to use, modify, and share it — including adaptations — for non-commercial purposes, as long as you give credit and share any adaptations under the same license. See the [LICENSE](LICENSE) file for the full legal text.

