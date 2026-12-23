import { createHash, randomBytes } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { context } from "../../../lib/kit.mjs";
import { clean, isInside } from "../../../lib/text.mjs";
import { parseGlb, readGlbFile } from "./glb.mjs";
import { cachedThree, projectThree } from "./three-cache.mjs";

const ASSETS = join(dirname(fileURLToPath(import.meta.url)), "..", "assets");
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".glb": "model/gltf-binary",
  ".wasm": "application/wasm",
  ".json": "application/json",
};
const PAGE_FILES = {
  "/": "view.html",
  "/view.js": "view.js",
  "/view.css": "view.css",
  "/boot.js": "boot.js",
};
const SHARED = ["build/", "examples/jsm/"];

export function policy(html) {
  const inline = /<script type="importmap">([\s\S]*?)<\/script>/.exec(html);
  const hash = createHash("sha256")
    .update(inline?.[1] ?? "")
    .digest("base64");
  return [
    "default-src 'none'",
    `script-src 'self' 'sha256-${hash}' 'wasm-unsafe-eval'`,
    "style-src 'self'",
    "img-src 'self' blob: data:",
    "connect-src 'self' blob: data:",
    "worker-src 'self' blob:",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

function threeFile(threeDir, path) {
  const rel = path.slice("/three/".length);
  if (rel.split("/").includes("..")) return null;
  const head = SHARED.find((folder) => rel.startsWith(folder));
  if (!head) return null;
  try {
    const file = realpathSync(join(threeDir, rel));
    const inside = [threeDir, join(threeDir, head)].every((folder) =>
      isInside(file, folder),
    );
    return inside ? file : null;
  } catch {
    return null;
  }
}

function locate(path, { glb, threeDir }) {
  if (Object.hasOwn(PAGE_FILES, path)) return join(ASSETS, PAGE_FILES[path]);
  if (path === "/asset.glb") return glb;
  return path.startsWith("/three/") ? threeFile(threeDir, path) : null;
}

export function createViewer({
  glb,
  threeDir,
  token = randomBytes(16).toString("hex"),
}) {
  const csp = policy(readFileSync(join(ASSETS, "view.html"), "utf8"));
  const base = `/${token}`;
  const server = createServer((request, response) => {
    const send = (status, type, body) => {
      response.writeHead(status, {
        "content-type": type,
        "content-security-policy": csp,
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        "cross-origin-resource-policy": "same-origin",
        "cache-control": "no-store",
      });
      response.end(request.method === "HEAD" ? undefined : body);
    };
    const refuse = (status) => send(status, "text/plain", "refused");
    const { port } = server.address();
    if (request.headers.host !== `127.0.0.1:${port}`) return refuse(403);
    if (!["GET", "HEAD"].includes(request.method)) return refuse(405);
    let path;
    try {
      path = decodeURIComponent(request.url.split("?")[0]);
    } catch {
      return refuse(400);
    }
    if (!path.startsWith(`${base}/`)) return refuse(404);
    const file = locate(path.slice(base.length), { glb, threeDir });
    if (!file) return refuse(404);
    try {
      const body = readFileSync(file);
      return send(
        200,
        TYPES[extname(file)] ?? "application/octet-stream",
        body,
      );
    } catch {
      return refuse(404);
    }
  });
  server.base = base;
  return server;
}

export function listen(server) {
  return new Promise((done, failed) => {
    server.once("error", failed);
    server.listen(0, "127.0.0.1", () =>
      done(`http://127.0.0.1:${server.address().port}${server.base}/`),
    );
  });
}

export async function main(argv, where = context()) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      project: { type: "string" },
      minutes: { type: "string", default: "15" },
    },
  });
  const minutes = Number(values.minutes);
  if (positionals.length !== 1 || !(minutes > 0 && minutes <= 120)) {
    throw new Error(
      "Usage: view.mjs file.glb [--project repo] [--minutes 1-120]",
    );
  }
  const glb = resolve(positionals[0]);
  parseGlb(readGlbFile(glb));
  const threeDir = values.project
    ? projectThree(resolve(values.project))
    : await cachedThree(where);
  const server = createViewer({ glb, threeDir });
  const url = await listen(server);
  console.log(`${url} (stops by itself after ${minutes} minutes)`);
  setTimeout(() => {
    server.closeAllConnections();
    server.close();
  }, minutes * 60000);
  return server;
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? "")).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.log(`Cannot show: ${clean(error.message, 300)}`);
    process.exitCode = 2;
  });
}
