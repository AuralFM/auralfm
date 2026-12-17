const { contextBridge, ipcRenderer } = require("electron");

// Deliberately narrow. contextIsolation is on, so this is the entire surface a
// renderer can reach — no filesystem, no network, no node. Both the popover and
// the Explore window load this same bridge.
contextBridge.exposeInMainWorld("auralfm", {
  /**
   * Great-circle distance between two places, already formatted.
   *
   * Over IPC rather than by requiring src/geo.js here. A preload that requires
   * a local module fails *silently* in this configuration -- the module does
   * not load, no error is logged anywhere, and `window.auralfm` simply never
   * appears, taking all 76 of these with it. Found by checking the bridge at
   * runtime rather than by trusting that the app still started.
   *
   * `units` is the preference, not the answer. "system" is resolved in main
   * against the real locale rather than guessed from a country.
   */
  distance: (aLat, aLon, bLat, bLon, units) =>
    ipcRenderer.invoke("geo:distance", aLat, aLon, bLat, bLon, units),
  // "km" or "mi": the same answer, for a distance the page already has in hand.
  unit: (units) => ipcRenderer.invoke("geo:unit", units),

  // persistence
  getState: () => ipcRenderer.invoke("state:get"),
  /**
   * Send only the keys you changed. Sending a whole object sends whatever this
   * window last read, which is how one renderer's stale copy silently deleted
   * favorites the other had just saved.
   */
  setState: (patch) => ipcRenderer.invoke("state:set", patch),
  onStateChanged: (fn) => ipcRenderer.on("state:changed", (_e, s) => fn(s)),
  favSync: (op, arg) => ipcRenderer.invoke("favsync", op, arg),
  onFavSync: (fn) => ipcRenderer.on("favsync:status", (_e, s) => fn(s)),

  // catalog
  search: (q, limit, filter) => ipcRenderer.invoke("catalog:search", q, limit, filter),
  places: (q, limit, opts) => ipcRenderer.invoke("catalog:places", q, limit, opts),
  placeChannels: (i, filter) => ipcRenderer.invoke("catalog:placeChannels", i, filter),
  placeFacets: (i) => ipcRenderer.invoke("catalog:placeFacets", i),
  randomStation: () => ipcRenderer.invoke("catalog:random"),
  stationById: (id) => ipcRenderer.invoke("catalog:byId", id),
  profile: (id) => ipcRenderer.invoke("catalog:profile", id),
  globePoints: () => ipcRenderer.invoke("catalog:globePoints"),
  vibes: () => ipcRenderer.invoke("catalog:vibes"),
  vibePlaces: (id) => ipcRenderer.invoke("catalog:vibePlaces", id),
  clouds: () => ipcRenderer.invoke("clouds:get"),
  iss: () => ipcRenderer.invoke("iss:get"),
  satellites: () => ipcRenderer.invoke("sats:get"),
  sky: () => ipcRenderer.invoke("sky:get"),
  layers: () => ipcRenderer.invoke("globe:layers"),
  onLayers: (fn) => ipcRenderer.on("globe:layers", (_e, l) => fn(l)),
  setLayers: (patch) => ipcRenderer.send("globe:setLayers", patch),
  weather: (i, lat, lon) => ipcRenderer.invoke("weather:get", i, lat, lon),
  news: (country) => ipcRenderer.invoke("news:get", country),
  readArticle: (url) => ipcRenderer.invoke("news:read", url),
  markets: () => ipcRenderer.invoke("markets:get"),
  marketLookup: (symbol) => ipcRenderer.invoke("markets:lookup", symbol),

  // preferences
  getPrefs: () => ipcRenderer.invoke("prefs:get"),
  setPrefs: (patch) => ipcRenderer.invoke("prefs:set", patch),
  onPrefs: (fn) => ipcRenderer.on("prefs:changed", (_e, p) => fn(p)),
  openSettings: () => ipcRenderer.send("settings:open"),
  strings: () => ipcRenderer.invoke("i18n:strings"),
  languages: () => ipcRenderer.invoke("i18n:languages"),
  palettes: () => ipcRenderer.invoke("palettes:list"),
  palette: () => ipcRenderer.invoke("palettes:get"),

  // stations you added yourself
  mineList: () => ipcRenderer.invoke("mine:list"),
  // Fire-and-forget on purpose: the reporter must not be able to reject and
  // create the very unhandled rejection it exists to catch.
  reportError: (r) => ipcRenderer.send("app:error", r),
  errorLogPath: () => ipcRenderer.invoke("app:errorLogPath"),
  errorLogRead: () => ipcRenderer.invoke("app:errorLogRead"),
  // Rule-based tips, on TipKit's model: donate what happened, ask what to show.
  tipDonate: (id) => ipcRenderer.send("tips:donate", id),
  tipNext: (uptime) => ipcRenderer.invoke("tips:next", uptime),
  tipRetire: (id, reason) => ipcRenderer.send("tips:retire", id, reason),
  docsList: () => ipcRenderer.invoke("docs:list"),
  docsRead: (id) => ipcRenderer.invoke("docs:read", id),
  mineAdd: (input) => ipcRenderer.invoke("mine:add", input),
  mineRemove: (id) => ipcRenderer.invoke("mine:remove", id),
  onMineChanged: (fn) => ipcRenderer.on("mine:changed", () => fn()),
  version: () => ipcRenderer.invoke("app:version"),
  // Your show: the microphone as the system sees it, and its settings page.
  micAccess: () => ipcRenderer.invoke("mic:access"),
  micSettings: () => ipcRenderer.send("mic:settings"),
  studioOpenTrack: (url) => ipcRenderer.invoke("studio:openTrack", url),
  studioHost: (lat, lon, live, title) => ipcRenderer.send("studio:host", lat, lon, live, title),
  studioNowPlaying: (text) => ipcRenderer.send("studio:nowPlaying", text),
  studioCleared: (words) => ipcRenderer.invoke("studio:cleared", words),
  showsWatch: (on) => ipcRenderer.send("shows:watch", on === true),
  /** Keys of the hosts AuralFM no longer lists, fresh from listen.auralfm.xyz. */
  hiddenShows: () => ipcRenderer.invoke("shows:hidden"),
  rtcSignal: (to, payload) => ipcRenderer.invoke("rtc:signal", to, payload),
  onRtcSignal: (fn) => ipcRenderer.on("rtc:signal", (_e, from, payload, at) => fn(from, payload, at)),

  // shortwave receivers
  sdrPoints: () => ipcRenderer.invoke("sdr:points"),
  sdrGet: (i) => ipcRenderer.invoke("sdr:get", i),
  sdrStats: () => ipcRenderer.invoke("sdr:stats"),
  sdrNearest: (lat, lng, n) => ipcRenderer.invoke("sdr:nearest", lat, lng, n),
  sdrOnAir: (opts) => ipcRenderer.invoke("sdr:onair", opts),
  sdrSchedule: () => ipcRenderer.invoke("sdr:schedule"),
  wspr: (band) => ipcRenderer.invoke("wspr:get", band),
  space: () => ipcRenderer.invoke("space:get"),
  presenceStats: () => ipcRenderer.invoke("presence:stats"),
  // Read a cell while browsing. Never announces; see the handler in main.
  presenceView: (lat, lon) => ipcRenderer.send("presence:view", lat, lon),

  onPeers: (fn) => ipcRenderer.on("presence:peers", (_e, list) => fn(list)),
  // Muting. The renderer passes the full pubkey it received with the message;
  // main validates it and owns the list.
  // Panic wipe. Invoked so the caller knows it finished, and broadcast so every
  // window drops what it is holding.
  panicWipe: () => ipcRenderer.invoke("panic:wipe"),
  onPanicWiped: (fn) => ipcRenderer.on("panic:wiped", () => fn()),
  muteList: () => ipcRenderer.invoke("mute:list"),
  muteAdd: (pubkey) => ipcRenderer.invoke("mute:add", pubkey),
  muteRemove: (pubkey) => ipcRenderer.invoke("mute:remove", pubkey),
  chatHistory: () => ipcRenderer.invoke("presence:history"),
  chatSay: (text, nick) => ipcRenderer.invoke("presence:say", text, nick),
  onChat: (fn) => ipcRenderer.on("presence:messages", (_e, list) => fn(list)),

  /**
   * Location notes. Text in, nothing else — the cell and the expiry are main's to
   * decide, because a renderer choosing either could pin a note to a place the
   * app is not in or to a day that never ends.
   */
  notesHistory: () => ipcRenderer.invoke("notes:history"),
  noteDrop: (text) => ipcRenderer.invoke("notes:drop", text),
  onNotes: (fn) => ipcRenderer.on("presence:notes", (_e, list) => fn(list)),

  /**
   * Private messages.
   *
   * Note what is absent: there is no way to ask for a key, sign anything, or
   * encrypt anything. The renderer names a recipient and supplies words. Every
   * private key stays on the other side of this bridge, which is the only reason
   * a compromised renderer cannot impersonate anybody.
   */
  dmHistory: () => ipcRenderer.invoke("dm:history"),
  dmThread: (pubkey) => ipcRenderer.invoke("dm:thread", pubkey),
  dmSend: (pubkey, text) => ipcRenderer.invoke("dm:send", pubkey, text),
  /**
   * Hubs. The password crosses once, going in, and never comes back — `hubState`
   * answers with the room's name and public tag, never the key.
   */
  hubJoin: (name, password) => ipcRenderer.invoke("hub:join", name, password),
  hubLeave: () => ipcRenderer.invoke("hub:leave"),
  hubState: () => ipcRenderer.invoke("hub:state"),
  hubSay: (text) => ipcRenderer.invoke("hub:say", text),
  hubHistory: () => ipcRenderer.invoke("hub:history"),
  /** One person, when asked. Never a list — the list would be your room. */
  profileGet: (pubkey) => ipcRenderer.invoke("profile:get", pubkey),
  profilesKnown: () => ipcRenderer.invoke("profile:known"),
  /**
   * A card of what is playing, onto the clipboard. The renderer draws it; main
   * only pastes it. Nothing here uploads anything.
   */
  cardCopy: (dataUrl) => ipcRenderer.invoke("card:copy", dataUrl),
  cardLink: (title, id) => ipcRenderer.invoke("card:link", title, id),
  cardSave: (dataUrl) => ipcRenderer.invoke("card:save", dataUrl),
  /** Explore asks for it; the popover is the window that can hear. */
  cardLevels: () => ipcRenderer.invoke("card:levels"),
  onLevelsWanted: (fn) => ipcRenderer.on("card:levelsWanted", () => fn()),
  levelsAre: (levels) => ipcRenderer.send("card:levelsAre", levels),
  onHubMessages: (fn) => ipcRenderer.on("hub:messages", (_e, list) => fn(list)),
  dmRead: (pubkey) => ipcRenderer.invoke("dm:read", pubkey),
  onDms: (fn) => ipcRenderer.on("presence:dms", (_e, list) => fn(list)),
  onUnread: (fn) => ipcRenderer.on("presence:unread", (_e, n) => fn(n)),

  /**
   * The word filter, and reporting.
   *
   * `chatReport` opens an email draft and mutes the sender. It sends nothing —
   * the person reads the draft and presses send, or does not.
   */
  filterList: () => ipcRenderer.invoke("filter:list"),
  filterAdd: (term) => ipcRenderer.invoke("filter:add", term),
  filterRemove: (term) => ipcRenderer.invoke("filter:remove", term),
  filterReset: () => ipcRenderer.invoke("filter:reset"),
  chatReport: (msg) => ipcRenderer.invoke("chat:report", msg),

  /** Contacts: favorite, verified, and a label only you ever see. */
  socialList: () => ipcRenderer.invoke("social:list"),
  socialGet: (pubkey) => ipcRenderer.invoke("social:get", pubkey),
  socialFavorite: (pubkey, on) => ipcRenderer.invoke("social:favorite", pubkey, on),
  socialVerify: (pubkey, on) => ipcRenderer.invoke("social:verify", pubkey, on),
  socialLabel: (pubkey, label) => ipcRenderer.invoke("social:label", pubkey, label),
  socialFingerprint: (pubkey) => ipcRenderer.invoke("social:fingerprint", pubkey),
  onSocial: (fn) => ipcRenderer.on("social:changed", (_e, list) => fn(list)),
  tuneSdr: (rx) => ipcRenderer.send("sdr:tune", rx),
  onTuneSdr: (fn) => ipcRenderer.on("sdr:tune", (_e, rx) => fn(rx)),
  openMail: () => ipcRenderer.send("mail:open"),
  openLink: (url) => ipcRenderer.send("open:external", url),
  stats: () => ipcRenderer.invoke("catalog:stats"),
  resolve: (channel) => ipcRenderer.invoke("stream:resolve", channel),
  /** The song the station's own server says is playing (src/songtitle.js). */
  songTitle: (url, station) => ipcRenderer.invoke("stream:song", url, station),

  // playback — Explore requests, the popover performs, everyone observes
  tune: (channel) => ipcRenderer.send("player:tune", channel),
  /** The listening room (src/main/ipc-room.js): open it, leave it, and its space bar. */
  roomOpen: () => ipcRenderer.send("room:open"),
  roomClose: () => ipcRenderer.send("room:close"),
  roomPlayPause: () => ipcRenderer.send("room:playpause"),
  // The room and Explore's room panel, through main: commands one way, status the other.
  roomCommand: (cmd, arg) => ipcRenderer.send("room:command", cmd, arg),
  onRoomCommand: (fn) => ipcRenderer.on("room:command", (_e, c) => fn(c)),
  roomStatus: (s) => ipcRenderer.send("room:status", s),
  onRoomStatus: (fn) => ipcRenderer.on("room:status", (_e, s) => fn(s)),
  roomIsOpen: () => ipcRenderer.invoke("room:isOpen"),
  reportFailed: (id) => ipcRenderer.send("player:failed", id),
  mediaKeys: (on) => ipcRenderer.send("player:mediakeys", on),
  onMediaKey: (fn) => ipcRenderer.on("player:mediakey", (_e, a) => fn(a)),
  transport: (msg) => ipcRenderer.send("player:transport", msg),
  onTransport: (fn) => ipcRenderer.on("player:transport", (_e, m) => fn(m)),
  reportOk: (id) => ipcRenderer.send("player:ok", id),
  nextStation: (ch, tried) => ipcRenderer.invoke("player:next", ch, tried),
  // Told once, when the globe has actually painted. Reveals the window.
  exploreReady: () => ipcRenderer.send("explore:ready"),
  publishState: (state) => ipcRenderer.send("player:state", state),
  onTune: (fn) => ipcRenderer.on("player:tune", (_e, ch) => fn(ch)),
  onPlayerState: (fn) => ipcRenderer.on("player:state", (_e, s) => fn(s)),
  playerNow: () => ipcRenderer.invoke("player:now"),

  // the radio guide (src/main/ipc-guide.js): a development or beta build only
  guideAvailable: () => ipcRenderer.invoke("guide:available"),
  guideAsk: (text) => ipcRenderer.invoke("guide:ask", text),
  guideCancel: () => ipcRenderer.send("guide:cancel"),
  guideNew: () => ipcRenderer.send("guide:new"),
  onGuideEvent: (fn) => ipcRenderer.on("guide:event", (_e, m) => fn(m)),
  onGuideAct: (fn) => ipcRenderer.on("guide:act", (_e, m) => fn(m)),
  guideActed: (id, err) => ipcRenderer.send("guide:acted", id, err || null),

  // windows
  openExplore: () => ipcRenderer.send("explore:open"),
  hide: () => ipcRenderer.send("popover:hide"),
  onShown: (fn) => ipcRenderer.on("popover:shown", () => fn()),
  setHeight: (h) => ipcRenderer.send("popover:height", h),
});
