import { createReadStream, existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { once } from "node:events";
import { createHeatlensDataClient } from "../heatwave-data.js";
import { buildHeatlensAssets } from "./build-heatlens-assets.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".geojson": "application/geo+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
  ".pdf": "application/pdf"
};

function serve(request, response, root, products) {
  const requestPath = decodeURIComponent((request.url || "/").split("?")[0]);
  const relativePath = requestPath === "/" ? "index.html" : requestPath.replace(/^\/+/, "");
  let filePath = normalize(join(root, relativePath));
  const live = join(root, "assets/live/");
  if (filePath === join(live, "manifest.json") || filePath.startsWith(join(live, "snapshots/"))) {
    filePath = join(products, filePath.slice(live.length));
  }

  if (!filePath.startsWith(root) || /\.doc[xm]?$/i.test(filePath) || !existsSync(filePath)) {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
    return;
  }

  response.writeHead(200, {
    "Content-Type": mimeTypes[extname(filePath)] || "application/octet-stream",
    "Cache-Control": "no-store"
  });
  createReadStream(filePath).on("error", () => response.destroy()).pipe(response);
}

async function preparePreview(root, warn) {
  const live = join(root, "assets/live");
  const manifestPath = join(live, "manifest.json");
  let outputDirectory = live;
  if (existsSync(manifestPath)) {
    // Use the browser's own checks so a stale model, mixed files or a missing
    // state is detected before the user opens a particular region.
    const client = createHeatlensDataClient({ manifestUrl: pathToFileURL(manifestPath).href, retries: 0,
      fetchImpl: async url => new Response(await readFile(fileURLToPath(url))) });
    try {
      const { manifest } = await client.loadOverview();
      const states = Object.keys(manifest.states);
      if (states.length !== 16) throw new Error("Expected all 16 German states");
      for (const id of states) await client.loadState(id, manifest);
      return live;
    } catch (error) {
      if (error.code && error.code !== "ENOENT") throw error;
      const previous = await readFile(manifestPath, "utf8");
      let generatedAt;
      try { generatedAt = JSON.parse(previous)?.generatedAt; } catch { /* Preserve an unreadable pointer. */ }
      const forecast = JSON.parse(await readFile(join(live, "forecast.json"), "utf8"));
      if (!(Date.parse(forecast.generatedAt) >= Date.parse(generatedAt))) {
        outputDirectory = join(root, ".cache/heatlens-preview");
        warn(`Preserved preview (${generatedAt || "unknown date"}). Serving a separate build from ${forecast.generatedAt}. Restore the matching forecast.json to preview that release.`);
      } else {
        warn(`Rebuilding HeatLens preview from ${forecast.generatedAt}. ${error.message}`);
      }
    }
  }
  await buildHeatlensAssets({ root, outputDirectory });
  return outputDirectory;
}

export async function startPreview(port, { root = ROOT, warn = console.warn } = {}) {
  root = resolve(root) + sep;
  const products = await preparePreview(root, warn);
  const server = createServer((request, response) => serve(request, response, root, products)).listen(port, "127.0.0.1");
  await once(server, "listening");
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const server = await startPreview(Number(process.env.PORT || 4173));
  console.log(`HeatLens preview: http://127.0.0.1:${server.address().port}/`);
}
