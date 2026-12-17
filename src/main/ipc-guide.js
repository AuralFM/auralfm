/**
 * IPC: The radio guide. Explore asks a question; main runs the guide program
 * (aural-guide, built in ../auralfm-agent) and carries its tool calls to src/guide.js.
 *
 * The guide is a separate program that speaks JSON, one object per line, on its
 * stdin and stdout. It holds the conversation and calls Claude with the key in
 * ~/.auralfm-agent/keys.env; this process never sees the key. It is started on
 * the first question and lives until the app quits.
 *
 * Where it may run: a development or beta build that can find the program. The
 * path is fixed here and never comes from a renderer. A release does not show
 * the guide, and neither does the web build, which has no main process.
 */

const { app, ipcMain } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");
const guide = require("../guide");

/**
 * The program, if this app has it. An installed beta or staging build carries
 * it inside (scripts/after-pack.cjs); a development run takes it from the agent
 * checkout beside this one, a release build before a debug one. AURALFM_GUIDE
 * overrides both.
 */
function findProgram() {
  const beside = path.resolve(__dirname, "..", "..", "..", "auralfm-agent", "target");
  const candidates = [
    process.env.AURALFM_GUIDE,
    ...(app.isPackaged
      ? [path.join(process.resourcesPath, "guide", "aural-guide")]
      : [path.join(beside, "release", "aural-guide"), path.join(beside, "debug", "aural-guide")]),
  ].filter(Boolean);
  return candidates.find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || null;
}

/** A development build, or one stamped with a channel (npm run dist:beta). */
function testBuild() {
  if (!app.isPackaged) return true;
  try { return !!require(path.join(app.getAppPath(), "package.json")).buildChannel; } catch { return false; }
}

module.exports = function register(ctx) {
  let child = null;          // the running guide, once asked
  let session = null;        // its conversation, so a restart goes on with it
  let busy = false;          // an answer is under way
  const tell = (msg) => ctx.explore?.webContents.send("guide:event", msg);
  const send = (msg) => { try { child?.stdin.write(`${JSON.stringify(msg)}\n`); } catch {} };

  /** Explore carries out a play or a move and says when it is done. */
  const waiting = new Map();
  let nextAct = 1;
  function act(kind, payload) {
    const win = ctx.explore;
    if (!win) return Promise.reject(new Error("the Explore window is closed"));
    const id = nextAct++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { waiting.delete(id); reject(new Error("the app did not respond")); }, 15000);
      waiting.set(id, (err) => { clearTimeout(timer); waiting.delete(id); err ? reject(new Error(err)) : resolve(); });
      win.webContents.send("guide:act", { id, kind, payload });
    });
  }
  ipcMain.on("guide:acted", (_e, id, err) => waiting.get(id)?.(err ? String(err) : null));

  function start() {
    const program = findProgram();
    if (!program) return false;
    const me = spawn(program, [], { stdio: ["pipe", "pipe", "pipe"] });
    child = me;
    const lines = readline.createInterface({ input: me.stdout });
    lines.on("line", (line) => {
      let msg;
      try { msg = JSON.parse(line); } catch { return; }
      if (msg.type === "ready") session = msg.session;
      else if (msg.type === "call") {
        guide.answer(msg.tool, msg.args, act)
          .then((value) => send({ type: "result", id: msg.id, value }))
          .catch((e) => send({ type: "result", id: msg.id, error: e.message }));
        tell({ type: "call", tool: msg.tool });
      } else if (msg.type === "text") tell({ type: "text", text: String(msg.text || "") });
      else if (msg.type === "done") { busy = false; tell({ type: "done" }); }
      else if (msg.type === "error") { busy = false; tell({ type: "error", message: String(msg.message || "") }); }
    });
    // The guide's own log, for a developer running the app from a terminal.
    me.stderr.on("data", (d) => { if (!app.isPackaged) process.stderr.write(`guide: ${d}`); });
    // Only this program's own end clears it: one stopped by "new conversation"
    // can exit after its replacement has started.
    me.on("exit", () => {
      if (child !== me) return;
      child = null;
      if (busy) { busy = false; tell({ type: "error", message: "The guide stopped." }); }
    });
    me.on("error", () => {
      if (child !== me) return;
      child = null; busy = false; tell({ type: "error", message: "The guide could not start." });
    });
    send({ type: "hello", tools: guide.TOOLS, ...(session ? { session } : {}) });
    return true;
  }

  ipcMain.handle("guide:available", () => testBuild() && !!findProgram());
  ipcMain.handle("guide:ask", (_e, text) => {
    const q = String(text || "").trim().slice(0, 2000);
    if (!q || busy || !testBuild()) return false;
    if (!child && !start()) return false;
    busy = true;
    send({ type: "ask", text: q });
    return true;
  });
  ipcMain.on("guide:cancel", () => send({ type: "cancel" }));
  ipcMain.on("guide:new", () => {
    // A new conversation: the old one stays saved, this one starts empty.
    session = null;
    if (child) { child.kill(); child = null; }
    busy = false;
  });
  app.on("before-quit", () => child?.kill());
};
