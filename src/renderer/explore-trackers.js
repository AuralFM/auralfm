/**
 * Explore, part 14 of 17: Space weather, WSPR, satellites and the ISS — and fitting the globe to its window.
 *
 * Explore is one page split across plain scripts that share a global scope, in
 * the order explore.html loads them. Declarations live here; anything that runs
 * at load — listeners, IPC subscriptions, one-off calls — is in wireTrackers(),
 * which explore.js calls once every part has loaded. That keeps the original
 * single-file behaviour: no handler can fire into a part that has not loaded.
 */

// ── ISS ──────────────────────────────────────────────────────────────────────
/**
 * The station, live, with the track it has just flown.
 *
 * The trail is *recorded*, not predicted — positions we actually observed rather
 * than an orbit we propagated. Less impressive, but it is true, and it needs no
 * SGP4 propagator.
 */
let issTrail = [], issTimer = null, sats = [], satTimer = null;
let wsprData = [], wsprTimer = null, wsprBusy = false;

/**
 * Space weather. Refreshed rarely on purpose — the sun does not change fast, the
 * K-index only meaningfully moves every three hours, and flux is a daily figure.
 */
let spaceWx = null;
async function refreshSpace() {
  try { spaceWx = (await window.auralfm.space()) || spaceWx; } catch { /* keep the last */ }
}

/**
 * Radio propagation — the ionosphere, drawn.
 *
 * Every WSPR report is a statement that a signal left one grid square and
 * arrived in another, right now, on a named band. Drawn as great-circle arcs,
 * that is a live picture of which paths across the planet are open — the thing
 * the whole shortwave feature depends on and the one thing the globe could not
 * previously show.
 *
 * It polls a volunteer-run service, so: nothing fetched unless the layer is on,
 * nothing fetched while the window is hidden, and the module behind it caps the
 * result and backs off.
 */
async function tickWspr() {
  if (!layers.wspr) { wsprData = []; paintOrbits(); return; }
  if (document.hidden || wsprBusy) return;
  wsprBusy = true;
  try {
    wsprData = (await window.auralfm.wspr(null)) || [];
    paintOrbits();
  } catch { /* best-effort, like everything else live here */ }
  finally { wsprBusy = false; }
}

function syncWsprTimer() {
  const wanted = !!layers.wspr;
  const running = !!wsprTimer;
  if (wanted === running) return;
  clearInterval(wsprTimer);
  wsprTimer = null;
  if (wanted) {
    tickWspr();
    // WSPR transmits on a two-minute cycle; nothing new exists faster.
    wsprTimer = setInterval(tickWspr, 3 * 60000);
  } else {
    wsprData = [];
    paintOrbits();
  }
}

/**
 * Orbits, propagated rather than recorded.
 *
 * The ISS trail below is where it has *been*; these are where each spacecraft is
 * *going* — a full revolution of real SGP4 track. Propagated in main, because it
 * is pure maths and the renderer has no node modules.
 */
async function tickSatellites() {
  if (!globe || !layers.iss) return;
  try {
    const list = await window.auralfm.satellites();
    if (Array.isArray(list) && list.length) sats = list;
    paintOrbits();
  } catch { /* keep the last */ }
}

let issAt = null;

/** Degrees between two points on the sphere. */
function angFrom(lat, lng, lat0, lng0) {
  const rad = Math.PI / 180;
  return Math.acos(Math.max(-1, Math.min(1,
    Math.sin(lat * rad) * Math.sin(lat0 * rad) +
    Math.cos(lat * rad) * Math.cos(lat0 * rad) * Math.cos((lng - lng0) * rad)))) / rad;
}

/** How the rings look. Set once: paintRings() only changes which rings exist. */
function styleRings() {
  globe
    .ringLat("lat").ringLng("lng")
    // Listeners pulse wider and slower than the ISS — it is overhead and moving,
    // they are a place on the ground where somebody is sitting.
    // A show's ring was 5 degrees across, about 550 km: louder than the town it
    // marks. 3, spreading at the same pace.
    .ringMaxRadius((d) => (d.kind === "live" ? 3 : d.kind === "peer" ? 3.6 : 2.4))
    .ringPropagationSpeed((d) => (d.kind === "live" ? 0.72 : d.kind === "peer" ? 0.8 : 1.6))
    .ringRepeatPeriod((d) => (d.kind === "live" ? 900 : d.kind === "peer" ? 2600 : 1400))
    .ringAltitude(0.055)
    .ringColor((d) => {
      if (d.kind === "live") {
        const err = css("--err") || "#E5484D";
        return (t) => hexA(err, 0.85 * (1 - t));
      }
      return d.kind === "peer"
        ? (t) => hexA(palette?.star || "#F5F0E4", 0.5 * (1 - t))
        : (t) => `rgba(255,255,255,${0.55 * (1 - t)})`;
    });
}

/**
 * With reduced motion on, a ring is held still and drawn on the particles layer.
 *
 * The rings layer has no still mode. In three-globe 2.45.2 a speed of 0 adds a
 * line of radius 0 every period and never removes one, and a period of 0 fires
 * a single ring that spreads and is gone. Particles are one Points object for
 * each kind, so the 200 towns are one draw call and nothing runs between paints.
 */
const stillMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const STILL_LOOK = {
  peer: { size: 9, colour: () => palette?.star || "#F5F0E4" },
  live: { size: 14, colour: () => css("--err") || "#E5484D", centre: true },
  iss: { size: 11, colour: () => "#FFFFFF" },
};
const stillSets = Object.fromEntries(Object.entries(STILL_LOOK).map(([kind, look]) => [kind, Object.assign([], { size: look.size })]));
let vibeMarks = null;

/**
 * A ring on a dark edge, so it holds on cloud and desert as well as on the sea.
 * The particles layer takes its colour from the picture and cuts it at half
 * alpha, and globe.gl does not expose three.js: see dotTexture().
 */
function stillTexture(kind) {
  const set = stillSets[kind], look = STILL_LOOK[kind], colour = look.colour();
  if (set.tex && set.colour === colour) return set.tex;
  const Tex = globe.globeMaterial?.().map?.constructor;
  if (!Tex) return null;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const ring = (stroke, width) => {
    g.strokeStyle = stroke; g.lineWidth = width;
    g.beginPath(); g.arc(32, 32, 24, 0, Math.PI * 2); g.stroke();
  };
  ring("#05070A", 16);
  ring(colour, 9);
  if (look.centre) { g.fillStyle = colour; g.beginPath(); g.arc(32, 32, 9, 0, Math.PI * 2); g.fill(); }
  set.tex?.dispose?.();
  set.tex = new Tex(c);
  set.tex.needsUpdate = true;
  set.colour = colour;
  return set.tex;
}

/** The particles layer's two tenants, the vibes and the still rings. Each set says how it looks. */
function paintMarks() {
  if (!globe) return;
  const sets = Object.values(stillSets).filter((set) => set.length && set.tex);
  if (vibeMarks) sets.push(vibeMarks);
  // Accessors before the data: set after it, they are not applied.
  globe.particleLat("lat").particleLng("lng")
    .particleAltitude((p) => (p.kind === "iss" ? 0.055 : 0.014))
    .particlesSize((set) => set.size).particlesSizeAttenuation(false)
    .particlesTexture((set) => set.tex)
    .particlesData(sets);
}

/** The same places in the same sets: a flush moves points and builds nothing. */
function holdRings(list) {
  for (const set of Object.values(stillSets)) set.length = 0;
  for (const r of list) stillSets[r.kind].push(r);
  for (const kind in stillSets) if (stillSets[kind].length) stillTexture(kind);
  paintMarks();
}

/**
 * Listener rings on the globe at once. Each one is about two lines being
 * animated and rebuilt on the main thread, and the relays report the whole
 * world, so the towns nearest the camera get them.
 */
const RING_BUDGET = 200;
let rings = new Map(), ringsCut = false, ringsDrawn = "";

/**
 * One rings layer, two tenants, so the ISS and the listeners share it and
 * branch on `kind` rather than fighting over which one drew last.
 *
 * A ring keeps its object from one paint to the next. three-globe keys rings
 * by object: a new one fires a ring at once and a dropped one stays in the
 * scene for 30 s, so fresh objects on every flush held the scene above 90,000
 * objects with about 1,200 listeners on live relays. Keeping them, about 500.
 * Listeners are keyed by town,
 * since everyone in a cell is drawn at one point and N rings there look like one.
 */
function paintRings() {
  if (!globe) return;
  const next = new Map();
  const put = (key, kind, lat, lng) => {
    if (next.has(key)) return;
    next.set(key, Object.assign(rings.get(key) || { kind }, { lat, lng }));
  };
  if (layers.iss && issAt) put("iss", "iss", issAt.lat, issAt.lng);
  // Gated like every other thing drawn on this globe. It was not, so somebody
  // who turned all the layers off still had rings pulsing at them with nothing
  // in the panel to explain what they were.
  // A show on air is its own layer (On Air), drawn by explore-shows.js as a
  // beacon with a ring under it. With that layer off, its host is one more
  // listener in that town.
  const shows = !!layers.onAir && !!window.AuralShows?.on;
  const towns = new Map();
  for (const p of peers) {
    if (p.live && shows) put(`live ${p.pubkey}`, "live", p.lat, p.lon);
    else if (layers.listeners) {
      const town = p.geohash.slice(0, 4);
      if (!towns.has(town)) towns.set(town, p);
    }
  }
  let near = [...towns];
  ringsCut = near.length > RING_BUDGET;
  if (ringsCut) {
    const pov = globe.pointOfView();
    near = near.map(([town, p]) => ({ town, p, d: angFrom(p.lat, p.lon, pov.lat, pov.lng) }))
      .sort((a, b) => a.d - b.d).slice(0, RING_BUDGET).map(({ town, p }) => [town, p]);
  }
  for (const [town, p] of near) put(`peer ${town}`, "peer", p.lat, p.lon);
  // Your show, live (explore-studio.js): your town, in the accent, and always —
  // it is you, not a layer.
  const live = window.AuralStudio?.live;
  if (live) put("mine", "live", live.lat, live.lon);

  rings = next;
  const list = [...next.values()], still = stillMotion();
  globe.ringsData(still ? [] : list);
  holdRings(still ? list : []);
  // Listeners are flushed several times a second, mostly with nobody new. Only
  // a different set of rings is a different picture.
  const drawn = `${still}|` + [...next].map(([key, r]) => `${key}@${r.lat},${r.lng}`).join("|");
  if (drawn !== ringsDrawn) { ringsDrawn = drawn; wakeGlobe(); }
}

let orbitsOf = null, orbitPaths = [], wsprOf = null, prop = [];

function paintOrbits() {
  if (!globe) return;
  wakeGlobe();
  const issPaths = issTrail.length > 1 ? splitTrail(issTrail).map((seg) => ({ pts: seg })) : [];

  /**
   * Propagation arcs. globe.gl interpolates a path along the great circle
   * between its points, so two endpoints are enough to get the curve that
   * actually crosses the planet — which is the shape the signal took.
   *
   * Split at the antimeridian, because a path from Rome to New Zealand crosses
   * it and would otherwise draw straight back across the map.
   */
  if (wsprOf !== wsprData) {
    wsprOf = wsprData;
    prop = [];
    for (const w of wsprData) {
      let lon2 = w.rxLon;
      if (Math.abs(lon2 - w.txLon) > 180) lon2 += lon2 < w.txLon ? 360 : -360;
      prop.push({ pts: [[w.txLat, w.txLon], [w.rxLat, lon2]], wspr: true, spot: w });
    }
  }
  // The ISS moves every 4 s and these every 30: its tick keeps their objects,
  // so the layer does not reallocate every satellite's line to move one trail.
  const fresh = orbitsOf !== sats;
  if (fresh) {
    orbitsOf = sats;
    orbitPaths = sats.flatMap((s) => s.path.map((seg) => ({ pts: seg, orbit: true })));
  }

  globe
    .pathsData([...prop, ...orbitPaths, ...issPaths])
    .pathPoints((d) => d.pts)
    .pathPointLat((p) => p[0]).pathPointLng((p) => p[1])
    // Propagation arcs bow well off the surface — a shortwave signal really does
    // go up to the ionosphere and come back down, and drawing it flat against
    // the ground would be both uglier and less true.
    .pathPointAlt((d) => (d.wspr ? 0.16 : 0.052))
    .pathColor((d) => {
      if (d.wspr) {
        // Strength by signal-to-noise. WSPR runs from roughly -30dB, which is
        // below the noise floor and still decodable, up to about 0 — so a strong
        // path reads bright and a marginal one is a whisper, which is honest.
        const a = Math.max(0.12, Math.min(0.8, (d.spot.snr + 32) / 34));
        const c = palette?.rx || "#C9A227";
        return [`${hexA(c, 0)}`, `${hexA(c, a)}`, `${hexA(c, 0)}`];
      }
      return d.orbit
        ? ["rgba(120,180,255,0.05)", "rgba(120,180,255,0.4)"]
        : ["rgba(255,255,255,0)", "rgba(255,255,255,0.55)"];
    })
    .pathStroke((d) => (d.wspr ? 0.45 : d.orbit ? 0.7 : 1.1))
    .pathDashLength(1).pathDashGap(0)
    .pathLabel((d) => d.wspr
      ? `${d.spot.tx} → ${d.spot.rx} · ${d.spot.bandName} · ${fmtKm(d.spot.km)} · SNR ${d.spot.snr}`
      : "")
    .pathTransitionDuration(0);

  if (!fresh) return;
  globe
    .labelsData(sats.map((s) => ({ lat: s.lat, lng: s.lng, name: s.name })))
    .labelLat("lat").labelLng("lng").labelText("name")
    .labelSize(0.9).labelDotRadius(0.28)
    .labelColor(() => "rgba(190,215,255,0.85)")
    .labelAltitude(0.055)
    .labelResolution(2);
}

/** Break a lat/lng run wherever it crosses the antimeridian. */
function splitTrail(trail) {
  const segs = []; let run = [];
  for (const [la, ln] of trail) {
    if (run.length && Math.abs(ln - run[run.length - 1][1]) > 180) {
      if (run.length > 1) segs.push(run);
      run = [];
    }
    run.push([la, ln]);
  }
  if (run.length > 1) segs.push(run);
  return segs;
}

async function tickISS() {
  if (!globe || !layers.iss) return;
  let p = null;
  try { p = await window.auralfm.iss(); } catch { /* keep the last */ }
  if (!p) return;

  issTrail.push([p.lat, p.lng]);
  if (issTrail.length > 90) issTrail.shift();          // ~6 min of track

  issAt = { lat: p.lat, lng: p.lng };
  paintRings();
  paintOrbits();

  const el = $("issreadout");
  if (el) {
    el.innerHTML = `⌖ ISS <b>${Math.abs(p.lat).toFixed(1)}°${p.lat >= 0 ? "N" : "S"} `
      + `${Math.abs(p.lng).toFixed(1)}°${p.lng >= 0 ? "E" : "W"}</b> · ${fmtKm(p.altKm)}`
      + (p.sunlit === null ? "" : p.sunlit ? " · sunlit" : " · in shadow");
  }
}

/**
 * Pixel budget per frame.
 *
 * The cost here is pure fill rate — the day/night shader across every pixel.
 * Measured on a 4K display: disabling the atmosphere gained 1fps and removing
 * all 12,296 points gained 2, while halving the buffer took it from 5fps to 56.
 * Geometry is not the problem; resolution is.
 *
 * There is a hard cliff around 4 Mpx where the frame misses vsync and drops
 * straight to half rate: 6.0 Mpx -> 31fps, 4.5 -> 31, 3.4 -> 56. Sitting just
 * under it is worth a little softness on very large windows.
 */
const TARGET_PIXELS = 3.5e6;

/**
 * The most device pixels per CSS pixel the web player draws.
 *
 * A phone reports 3 and a laptop 2. At 2 the web player's canvas measured
 * 2048x1368 and 14.9 ms a draw on a 2019 Intel laptop; a phone at 3 fills
 * nine pixels where 1.5 fills a little over two. The Mac app keeps the
 * screen's own ratio, under the budget above.
 */
const WEB_MAX_RATIO = 1.5;

/**
 * Draw the globe when the picture can have changed, not sixty times a second.
 *
 * globe.gl draws on every animation frame for as long as the page is open.
 * With nothing moving that was 60 identical draws a second (measured on the
 * web player, drift off, no rings). Its loop is left running, since it also
 * moves the camera and the rings; only the draw is held back:
 *
 *   awake     every frame: a hand on the globe, a flight, a resize, new dots
 *   steady    every other frame: the idle drift, rings spreading
 *   at rest   IDLE_MS apart, so a change nobody announced (a texture arriving,
 *             the sun's minute) is still on screen within a fifth of a second
 */
const AWAKE_MS = 500, STEADY_MS = 25, IDLE_MS = 200, RING_TAIL_MS = 30000;
let awakeUntil = 0;

/** Draw every frame for a while. Called by whatever has changed the picture. */
function wakeGlobe(ms = AWAKE_MS) {
  awakeUntil = Math.max(awakeUntil, Date.now() + ms);
}

/** Whether a frame is drawn. No state of its own, so the audit can run it. */
function drawDue(now, last, awake, steady) {
  if (now < awake) return true;
  return now - last >= (steady ? STEADY_MS : IDLE_MS);
}

function governDraws() {
  // globe.gl draws through a composer, whose one pass clears the canvas and
  // then draws the scene. Holding back the draw alone left the clear: a black
  // globe on every frame that was skipped. So the pass is held back whole.
  // With no composer there is no one place to hold, and every frame is drawn.
  const stage = globe.postProcessingComposer?.();
  if (!stage) return;
  const draw = stage.render.bind(stage);
  let last = -Infinity, ringsUntil = 0;
  stage.render = (...args) => {
    const now = Date.now();
    // A dropped ring goes on spreading until its tween ends.
    if (globe.ringsData().length) ringsUntil = now + RING_TAIL_MS;
    const steady = globe.controls().autoRotate || now < ringsUntil;
    if (!drawDue(now, last, awakeUntil, steady)) return;
    last = now;
    return draw(...args);
  };
  // The drift moves the camera on every frame and is paced as steady; any
  // other move of the camera is a hand, a flight or the coast after one.
  globe.controls().addEventListener("change", () => { if (!globe.controls().autoRotate) wakeGlobe(); });
  for (const ev of ["pointerdown", "pointermove", "wheel"]) {
    $("globe").addEventListener(ev, () => { if (ev !== "pointermove" || handOn) wakeGlobe(); }, { passive: true });
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) wakeGlobe(); });
  wakeGlobe(3000);                       // the launch: textures and dots are still arriving
}

/**
 * How much shorter than its canvas the pane may get before the canvas is
 * rebuilt to match.
 *
 * The play bar comes in under the globe the first time a station is pressed,
 * and the pane loses the bar's 44px. Rebuilding the drawing buffer for that
 * was one task of 1,402 ms, measured on an Intel MacBook on 10 Oct 2026: the
 * window froze for over a second after every first press, and nothing else in
 * the press cost a tenth of it.
 *
 * So a strip lost from the bottom is not a new size. The canvas keeps its
 * height, #globe clips what hangs below the pane, and centreGlobe() centres
 * the planet in the pane, as it already does for a panel lying across the
 * bottom. Wide enough for the bar and for a phone browser's own bar sliding
 * up; anything more, or any change in width, is a real resize.
 */
const SPARE_HEIGHT = 96;
let globeSized = false;

function sizeGlobe() {
  if (!globe) return;
  const w = $("globewrap");
  if (!w.clientWidth || !w.clientHeight) return;
  const spare = globe.height() - w.clientHeight;
  if (!(globeSized && globe.width() === w.clientWidth && spare > 0 && spare <= SPARE_HEIGHT)) {
    globe.width(w.clientWidth).height(w.clientHeight);
    globeSized = true;
  }
  centreGlobe(w);

  /**
   * Scale the drawing buffer to fit the pixel budget rather than blindly
   * honouring devicePixelRatio. A 3840px window at ratio 2 asks for a 7680x4320
   * buffer — 24 megapixels a frame, which is what the stutter was.
   *
   * Going below 1.0 on a huge window is the right trade: the globe is a smooth
   * sphere, so slight softness is nearly invisible, while 5fps is not.
   */
  const r = globe.renderer();
  if (!r) return;
  // From the canvas, not the pane: on a large window the bar's strip alone
  // moved this by more than its tolerance, which rebuilt the canvas after all.
  const css = globe.width() * globe.height();
  // web/bridge.js sets AuralLite, true or false, and nothing on the Mac does.
  const most = "AuralLite" in window ? WEB_MAX_RATIO : Infinity;
  const ratio = Math.max(0.75, Math.min(window.devicePixelRatio || 1, most,
                                        Math.sqrt(TARGET_PIXELS / Math.max(css, 1))));
  if (Math.abs(r.getPixelRatio() - ratio) > 0.02) r.setPixelRatio(ratio);
  // A resized canvas is cleared, and a cleared canvas left undrawn is a blank globe.
  wakeGlobe();
}

/**
 * Centre the planet in the space the rail leaves, not in the window.
 *
 * The globe fills the whole window and the station rail floats over its right
 * side, so a planet centred in the canvas sits half under the rail. Shifting
 * the camera's view window by half the covered width moves the picture without
 * shrinking the canvas — space still runs behind the rail — and three's
 * raycaster reads the same projection, so clicks still land where they look.
 *
 * Measured rather than read from --rail: on a phone the rail sits below the
 * globe, covers none of it, and the offset has to fall to zero on its own.
 * Headlines float on the left the same way, so they push the other way.
 */
function centreGlobe(w) {
  const cam = globe.camera && globe.camera();
  if (!cam || !cam.setViewOffset) return;
  const g = w.getBoundingClientRect();
  const box = (el) => {
    const r = el && el.offsetParent && !el.hidden ? el.getBoundingClientRect() : null;
    return r && r.top < g.bottom && r.bottom > g.top && r.left < g.right && r.right > g.left ? r : null;
  };
  const acrossG = (r) => Math.max(0, Math.min(g.right, r.right) - Math.max(g.left, r.left));
  /**
   * A panel beside the globe takes width; a panel under it takes height.
   *
   * This only measured width, which is right for the rail in a Mac window and
   * wrong for the same rail as a phone sheet: the sheet spans the screen, so
   * "covered" was the whole canvas and the planet was pushed half a screen off
   * to the left. Anything as wide as the globe is below it, not beside it, and
   * what it costs is the bottom of the view rather than one side.
   */
  const side = (el) => {
    const r = box(el);
    if (!r) return 0;
    const wide = acrossG(r);
    return wide > g.width * 0.9 ? 0 : wide;
  };
  const below = (el) => {
    const r = box(el);
    if (!r || acrossG(r) <= g.width * 0.9) return 0;
    return Math.max(0, g.bottom - Math.max(r.top, g.top));
  };
  const panels = [document.querySelector(".railcol"), document.getElementById("newspanel"), document.getElementById("guidepanel"), document.getElementById("studiopanel")];
  // The rail covers the right; headlines, or the studio, the left (one at a
  // time). Centre between them: with the studio open and wide, that is the
  // planet moving right to stay in view.
  const shiftX = Math.round((side(panels[0]) - Math.max(side(panels[1]), side(panels[3]), side(panels[2]))) / 2);
  /**
   * The planet holds still while panels come and go.
   *
   * Measuring whatever happens to be on screen meant the globe re-centred
   * every time a panel opened or the sheet stood down — tapping through the
   * tabs slid the Earth around behind them. On a phone the sheet's resting
   * height is the one number that does not change with what is open, so the
   * view is centred above that and stays there. --peek is published by
   * web/rail-sheet.js; without it (the desktop) we measure as before.
   */
  // Null when unpublished (the desktop), which is not the same as 0: a phone
  // with the sheet tucked down publishes how little it covers, and a falsy 0
  // used to fall through to measuring whatever sheet happened to be up.
  const rawPeek = getComputedStyle(document.documentElement).getPropertyValue("--peek").trim();
  const peek = rawPeek ? parseFloat(rawPeek) || 0 : null;
  /**
   * The search field drops in over the top of the globe, and used to cost the
   * planet nothing: centred for the sheet alone, the Earth sat high in what
   * was left once the field covered the sky above it.
   *
   * box() above cannot see it — the field is `position: fixed`, and
   * offsetParent is null for fixed elements — so it is measured here instead.
   * What it takes off the top is worth exactly what the sheet takes off the
   * bottom, with the opposite sign.
   */
  const overTop = (el) => {
    if (!el || el.hidden) return 0;
    const r = el.getBoundingClientRect();
    // Only something lying across the top of the globe, not beside or below it.
    if (!r.height || r.left > g.right || r.right < g.left) return 0;
    if (r.top > g.top + g.height / 2) return 0;
    return Math.max(0, Math.min(r.bottom, g.bottom) - Math.max(r.top, g.top));
  };
  const covered = overTop(document.querySelector(".searchbar"));
  const shiftY = peek !== null
    ? Math.round((peek - covered) / 2)
    : Math.round((Math.max(0, ...panels.map(below)) - covered) / 2);
  // The canvas can be left taller than the pane (sizeGlobe). What hangs below
  // is covered just as a panel under the globe covers it, so it lifts the
  // planet by half its height, and the offset is measured on the canvas.
  const full = { w: globe.width(), h: globe.height() };
  const lift = shiftY + Math.round(Math.max(0, full.h - g.height) / 2);
  if (shiftX || lift) cam.setViewOffset(full.w, full.h, shiftX, lift, full.w, full.h);
  else cam.clearViewOffset();
  cam.updateProjectionMatrix();
}

/**
 * Watch the pane, not the window.
 *
 * A window resize listener misses every case where the pane changes size without
 * the window doing so — and the rail is fluid, so that is most of them. On a 4K
 * display the canvas was sitting at 600x544 inside a 3200x2064 pane: 19% of the
 * width, which is exactly the "globe doesn't fill the space" complaint.
 */
function watchGlobeSize() {
  const w = $("globewrap");
  if (!w || typeof ResizeObserver === "undefined") return;
  new ResizeObserver(() => sizeGlobe()).observe(w);
}

let flying = false;
function flyTo(lat, lng, altitude = 0.62) {
  if (!globe) return;
  globe.controls().autoRotate = false;   // don't drift away from what you picked
  pauseDrift(9000);
  // Suppress follow-the-centre for the duration: the fly emits change events the
  // whole way, and following mid-flight snaps the selection to whatever city the
  // camera happens to pass over. That is how picking Los Angeles landed on
  // Brownsville TX. A jump keeps the guard too: the damping still settles after it.
  flying = true;
  globe.pointOfView({ lat, lng, altitude }, stillMotion() ? 0 : 800);
  clearTimeout(flyDone);
  flyDone = setTimeout(() => { flying = false; applyLod(); }, 1100);
}
let flyDone = null;

/** Merged geometry means selection changes need the layer rebuilt, not just recoloured. */
function refreshGlobeSelection() {
  if (globe && globePts) applyLod(true);
}

function wireTrackers() {
  /**
   * A hidden window must not poll, but it must also not stay empty once it comes
   * back — so returning to the front asks immediately rather than waiting out the
   * remaining interval.
   */
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    if (layers.wspr) tickWspr();
  });

  window.addEventListener("resize", () => { sizeGlobe(); fitMarkets(); });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (globe) refreshGlobeSelection();
  });
  matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", (e) => {
    if (!globe) return;
    // A dropped ring stays in the scene, spreading, until its tween ends.
    if (e.matches) globe.scene().traverse((o) => { if (o.__globeObjType === "ring") o.visible = false; });
    paintRings();
    if (e.matches) driftChosen = false;
    globe.controls().autoRotate = mayDrift() && !flying;
  });
}
