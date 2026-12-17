"use strict";
/**
 * After electron-builder has put the app together, take two things back out.
 *
 * Both were left out by the builder itself until 26.17, and came back with it
 * (found 8 Oct 2026: the catalogue had just been packed to save 28 MB, and the
 * app came out the same size).
 *
 *   LICENSES.chromium.html, 19 MB. The app ships Chromium's own notice and
 *   says where the full set is (scripts/notices.mjs, THIRD-PARTY-NOTICES.md).
 *
 *   Chromium's gendered language folders (en_FEMININE.lproj and the like): 24
 *   of them beside the eight languages in build.mac.electronLanguages, 7 MB.
 *   Chromium falls back to the plain language, which is what shipped before.
 *
 * And one thing put in: in a beta or staging build only, the radio guide's
 * program (aural-guide, built in ../auralfm-agent) at
 * Contents/Resources/guide/aural-guide, where src/main/ipc-guide.js looks for
 * it. A release has no channel and never carries it.
 *
 * Runs before signing, so a signed build signs what is left.
 */
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

/** Remove both from one .app, and say what went. Exported for the audit. */
function trim(appPath) {
  const gone = [];
  const licences = path.join(appPath, "Contents", "Resources", "LICENSES.chromium.html");
  if (fs.existsSync(licences)) { fs.rmSync(licences); gone.push("LICENSES.chromium.html"); }
  const res = path.join(appPath, "Contents", "Frameworks", "Electron Framework.framework", "Versions", "A", "Resources");
  if (fs.existsSync(res)) {
    for (const name of fs.readdirSync(res)) {
      if (/_(FEMININE|MASCULINE|NEUTER)\.lproj$/.test(name)) { fs.rmSync(path.join(res, name), { recursive: true }); gone.push(name); }
    }
  }
  return gone;
}

/** The CPU names a Mach-O file is built for, as lipo says them (x86_64, arm64). */
function archsOf(file) {
  try { return execFileSync("lipo", ["-archs", file], { encoding: "utf8" }).trim().split(/\s+/); } catch { return []; }
}

/**
 * Where the guide program for this build comes from, or null. Only a build
 * with a channel takes one, and only a program built for the app's own CPU.
 * Exported, with the lookups passed in, for the audit.
 */
function guideSource(channel, arch, { agent = path.resolve(__dirname, "..", "..", "auralfm-agent", "target"), archs = archsOf } = {}) {
  if (!channel) return null;
  const cpu = { x64: "x86_64", arm64: "arm64" }[arch];
  if (!cpu) return null;
  const triple = { x86_64: "x86_64-apple-darwin", arm64: "aarch64-apple-darwin" }[cpu];
  const candidates = [path.join(agent, triple, "release", "aural-guide"), path.join(agent, "release", "aural-guide")];
  return candidates.find((p) => fs.existsSync(p) && archs(p).includes(cpu)) || null;
}

/** Put the guide in one .app, or say why not. Returns the path it went to. */
function packGuide(appPath, channel, arch, opts) {
  if (!channel) return null;
  const from = guideSource(channel, arch, opts);
  if (!from) { console.warn(`  • after-pack      no aural-guide built for ${arch}: this ${channel} build has no radio guide`); return null; }
  const to = path.join(appPath, "Contents", "Resources", "guide", "aural-guide");
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  fs.chmodSync(to, 0o755);
  console.log(`  • after-pack      packed the radio guide (${arch}) for this ${channel} build`);
  return to;
}

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== "darwin") return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  const gone = trim(app);
  if (gone.length) console.log(`  • after-pack      removed ${gone.length} item(s) the app does not need (${gone[0]}${gone.length > 1 ? ", …" : ""})`);
  const channel = context.packager.config.extraMetadata?.buildChannel || "";
  const arch = { 1: "x64", 3: "arm64" }[context.arch] || String(context.arch);
  packGuide(app, channel, arch);
};
module.exports.trim = trim;
module.exports.guideSource = guideSource;
module.exports.packGuide = packGuide;
