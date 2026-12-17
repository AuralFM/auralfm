/**
 * Explore: the radio guide's panel.
 *
 * A question goes to main (src/main/ipc-guide.js), which runs the guide
 * program; the answer streams back here as text. When the guide plays a
 * station or moves to a place, main asks this page to do it, through the same
 * goToPlace() and tune() a click uses, so the guide can do nothing a listener
 * could not.
 *
 * Shown only where main says the guide can run: a development or beta build
 * that has the program. The web build has no bridge for it and never shows the
 * button. Self-contained, like the studio: nothing runs until the button does.
 */
{
  const $g = (id) => document.getElementById(id);
  const btn = $g("guideBtn"), panel = $g("guidepanel"), log = $g("guidelog");
  const form = $g("guideask"), input = $g("guideinput"), status = $g("guidestatus");
  const go = $g("guidego"), stop = $g("guidestop");
  const tt = (k, f) => (typeof t === "function" ? t(k, f) : f);
  const api = window.auralfm;

  let busy = false;
  let answer = null;          // the paragraph the current answer streams into

  const add = (cls, text) => {
    const p = document.createElement("p");
    p.className = cls;
    p.textContent = text;
    log.appendChild(p);
    log.scrollTop = log.scrollHeight;
    return p;
  };

  function setBusy(on, words = "") {
    busy = on;
    go.disabled = on;
    stop.hidden = !on;
    status.textContent = words;
    if (!on) answer = null;
  }

  function setOpen(on) {
    panel.hidden = !on;
    btn.setAttribute("aria-pressed", String(on));
    document.body.classList.toggle("guide-open", on);
    if (on) {
      // One panel on that side at a time: the headlines and the studio share it.
      if (typeof newsOpen !== "undefined" && newsOpen) $g("newsClose")?.click();
      if ($g("studiopanel") && !$g("studiopanel").hidden) $g("studioClose")?.click();
      input.focus();
    }
    if (typeof sizeGlobe === "function") sizeGlobe();
  }

  async function ask(text) {
    const q = text.trim();
    if (!q || busy) return;
    $g("guidehint")?.remove();
    add("guideq", q);
    input.value = "";
    setBusy(true, tt("guide.thinking", "Looking…"));
    const ok = await Promise.resolve(api.guideAsk(q)).catch(() => false);
    if (!ok) {
      add("guideerr", tt("guide.failed", "The guide could not answer."));
      setBusy(false);
    }
  }

  // What the guide is doing, in words, while it does it.
  const STEP = {
    search_stations: ["guide.searching", "Searching the catalog…"],
    search_places: ["guide.searching", "Searching the catalog…"],
    play_station: ["guide.playing", "Tuning in…"],
    go_to_place: ["guide.going", "Going there…"],
  };

  function onEvent(m) {
    if (!m || typeof m !== "object") return;
    if (m.type === "text") {
      answer ||= add("guidea", "");
      answer.textContent += m.text;
      log.scrollTop = log.scrollHeight;
    } else if (m.type === "call") {
      const [k, f] = STEP[m.tool] || ["guide.thinking", "Looking…"];
      status.textContent = tt(k, f);
      answer = null;            // words after a tool call are a new paragraph
    } else if (m.type === "done") {
      setBusy(false);
    } else if (m.type === "error") {
      add("guideerr", m.message || tt("guide.failed", "The guide could not answer."));
      setBusy(false);
    }
  }

  /** Main asks for a move or a station; the same paths a click takes. */
  async function onAct(m) {
    let err = null;
    try {
      if (m.kind === "play") {
        const ch = m.payload;
        if (typeof locked !== "undefined" && locked) throw new Error("the player is locked to the station playing now");
        await goToPlace(ch.pi, { fly: true });
        api.tune(ch);
      } else if (m.kind === "place") {
        await goToPlace(m.payload.i, { fly: true });
      } else {
        throw new Error(`cannot ${m.kind}`);
      }
    } catch (e) { err = e?.message || "it did not work"; }
    api.guideActed(m.id, err);
  }

  function startOver() {
    api.guideNew();
    setBusy(false);
    log.textContent = "";
    add("guidehint", tt("guide.hint", "Ask for a place, a sound or a mood, and the guide finds a station and plays it.")).id = "guidehint";
    input.focus();
  }

  if (btn && panel && api?.guideAvailable) {
    Promise.resolve(api.guideAvailable()).catch(() => false).then((ok) => {
      if (!ok) return;
      btn.hidden = false;
      Icons.set(btn, "guide");
      btn.onclick = () => setOpen(panel.hidden);
      $g("guideClose").onclick = () => { setOpen(false); btn.focus(); };
      $g("guideNew").onclick = startOver;
      // Opening the headlines or the studio closes the guide: one panel a side.
      for (const id of ["newsBtn", "studioBtn"]) {
        $g(id)?.addEventListener("click", () => { if (!panel.hidden) setOpen(false); }, true);
      }
      form.addEventListener("submit", (e) => { e.preventDefault(); ask(input.value); });
      // Return asks; Shift-Return is a new line.
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(input.value); }
      });
      stop.onclick = () => { api.guideCancel(); status.textContent = ""; };
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !panel.hidden && !e.target.closest?.("input, textarea, select")) setOpen(false);
      });
      api.onGuideEvent(onEvent);
      api.onGuideAct(onAct);
    });
  }
}
