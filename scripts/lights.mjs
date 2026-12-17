#!/usr/bin/env node
/**
 * Fetch NASA's Black Marble and build the city-lights texture.
 *
 *   npm run lights
 *
 * The globe already showed city lights — three-globe vendors NASA's own night
 * imagery, so this was never a missing layer. What it was, was small: 4096x2048
 * for the whole Earth, which is about 10 km a pixel at the equator. Zoomed to a
 * country it is a smear, and northern Italy resolves as one blob rather than the
 * Po valley.
 *
 * The source here is the same mission at its published resolution — 13500x6750,
 * roughly 3 km a pixel. It was downsampled to 8192x4096, on the belief that the
 * integrated GPUs this app targets could take it. Measured on a cold launch
 * (26 Sept) they could not: handing 8192x4096 and its mipmaps to the graphics
 * chip was one 6.5-second freeze in the first frame, the single heaviest thing
 * in the launch, and 128 MB of graphics memory an iPhone does not have spare.
 * At 4096x2048 it is about 1.5 to 2 seconds. So 4096: the same resolution as
 * the night texture, but a clean greyscale mask from the newer imagery, tinted
 * in the shader.
 *
 * Grayscale on purpose. It is a *mask* of where light is, tinted in the shader,
 * rather than a picture with a colour decision baked into it. That also makes it
 * compress far better than the colour version.
 *
 * Public domain: NASA Earth Observatory imagery carries no copyright.
 * <https://earthobservatory.nasa.gov/features/BlackMarble>
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resize } from "./lib/resize.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT, "src", "renderer", "vendor");
const OUT = path.join(OUT_DIR, "earth-lights.jpg");
const TMP = path.join(ROOT, "node_modules", ".cache", "blackmarble.tif");

const SRC = "https://eoimages.gsfc.nasa.gov/images/imagerecords/144000/144897/" +
            "BlackMarble_2016_3km_gray_geo.tif";
const UA = "AuralFM/0.1 (+https://auralfm.xyz; hello@auralfm.xyz)";

const WIDTH = 4096;

if (fs.existsSync(OUT)) {
  console.log(`lights: earth-lights.jpg already built (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);
  process.exit(0);
}

// Cached across builds: it is 6.8 MB and it changes never.
if (!fs.existsSync(TMP)) {
  fs.mkdirSync(path.dirname(TMP), { recursive: true });
  console.log("lights: fetching Black Marble (6.8 MB)…");
  // Not fatal, whether NASA answers with an error or not at all (a connection
  // that times out threw here and failed the build). The globe falls back to
  // the vendored night texture, which is the same imagery and merely smaller.
  const res = await fetch(SRC, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(60_000) })
    .catch((e) => ({ ok: false, status: e?.cause?.code || e?.name || "no answer" }));
  if (!res.ok) {
    console.warn(`lights: ${res.status} — skipping, globe will use earth-night.jpg`);
    process.exit(0);
  }
  fs.writeFileSync(TMP, Buffer.from(await res.arrayBuffer()));
}

fs.mkdirSync(OUT_DIR, { recursive: true });
// sips on macOS, ImageMagick on the CI runner (scripts/lib/resize.mjs).
resize(TMP, OUT, WIDTH, { quality: 72 });

console.log(`lights: ${WIDTH} across, ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB -> src/renderer/vendor/earth-lights.jpg`);
