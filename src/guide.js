/**
 * The guide's tools: what the radio guide (../auralfm-agent, aural-guide) may
 * do in this app, and the answers to the ones that only read.
 *
 * The guide is a separate program that decides what to look up; the tools are
 * this app's own catalogue search and its own way of going to a place, so the
 * guide sees the catalogue exactly as a listener does, held-back stations
 * included. Nothing here ranks or promotes a station: search results come in
 * the catalogue's own order.
 *
 * Reading tools are answered here. Tools that change what is on screen or what
 * is playing are passed to `act`, which Explore carries out (explore-guide.js).
 */
const catalog = require("./catalog");

const TOOLS = [
  {
    name: "search_stations",
    description: "Search the catalogue's stations by words: a genre, a town, a country, a name, a frequency. Every word must match. Results are in the catalogue's own order. A station marked held cannot play where the listener is.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Words to match, such as \"jazz new orleans\" or \"104.6 berlin\"." },
        limit: { type: "integer", minimum: 1, maximum: 20 },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "search_places",
    description: "Search the towns and countries on the globe by name. Returns each place's id, its country and how many stations it has.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 10 },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "play_station",
    description: "Move the globe to a station's town and play it. Use an id from search_stations.",
    input_schema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "go_to_place",
    description: "Move the globe to a place and show its stations, without playing anything. Use a place id from search_places.",
    input_schema: {
      type: "object",
      properties: { place: { type: "integer", minimum: 0 } },
      required: ["place"],
      additionalProperties: false,
    },
  },
];

/** What the guide reads about a station: enough to choose, nothing it cannot use. */
function slim(ch) {
  return {
    id: ch.id,
    title: ch.title,
    town: ch.placeName,
    country: ch.country,
    tags: (ch.tags || []).slice(0, 6),
    ...(ch.freq != null ? { frequency: `${ch.freq} ${String(ch.band || "").toUpperCase()}`.trim() } : {}),
    ...(ch.ok === false ? { last_check: "did not answer" } : {}),
    ...(ch.held ? { held: true } : {}),
  };
}

const clamp = (n, lo, hi, dflt) => (Number.isInteger(n) ? Math.min(hi, Math.max(lo, n)) : dflt);

/**
 * Answer one tool call. Resolves to the value the guide reads, or throws with a
 * reason it can act on. `act(kind, payload)` carries out what changes the
 * screen; it resolves when Explore has done it.
 */
async function answer(tool, args, act) {
  const a = args && typeof args === "object" ? args : {};
  switch (tool) {
    case "search_stations": {
      const q = String(a.query || "").trim();
      if (!q) throw new Error("give some words to search for");
      const hits = catalog.search(q, clamp(a.limit, 1, 20, 8));
      return { stations: hits.map(slim) };
    }
    case "search_places": {
      const q = String(a.query || "").trim();
      if (!q) throw new Error("give a place name to search for");
      const r = catalog.placeSearch(q, clamp(a.limit, 1, 10, 5));
      return { places: r.places.map((p) => ({ id: p.i, name: p.name, country: p.country, stations: p.count })) };
    }
    case "play_station": {
      const ch = catalog.byId(String(a.id || ""));
      if (!ch) throw new Error("no station with that id; search first");
      // Held back where the listener is (src/region.js): the player would refuse
      // it, and the guide should hear why rather than leave a silent player.
      if (ch.held) throw new Error("that station is held back where the listener is; choose another");
      await act("play", ch);
      return { playing: ch.title, town: ch.placeName, country: ch.country };
    }
    case "go_to_place": {
      const place = catalog.placeById(Number(a.place));
      if (!place) throw new Error("no place with that id; search_places first");
      await act("place", { i: Number(a.place) });
      return { showing: place.name || place.title, country: place.country };
    }
    default:
      throw new Error(`no tool called ${tool}`);
  }
}

module.exports = { TOOLS, answer, slim };
