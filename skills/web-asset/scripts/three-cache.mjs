import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";

export const THREE = {
  version: "0.187.0",
  url: "https://registry.npmjs.org/three/-/three-0.187.0.tgz",
  integrity:
    "sha512-Qiu7R+Cmh8CstZsY1uJOSWnVlfo7ZtNLV7mF8Jltk3LB3AtDu9cRZlcnRKkAk8Y4z6KKw35z7Y7Urd7jWY8etA==",
};

const MAX_DOWNLOAD = 64 * 1024 * 1024;
const WANTED = /^package\/(build\/|examples\/jsm\/|package\.json$|LICENSE$)/;

export function cacheRoot({ env, home, platform }) {
  return platform === "win32"
    ? join(env.LOCALAPPDATA || join(home, "AppData", "Local"), "mca-blender")
    : join(home, ".cache", "mca-blender");
}

export function tarFiles(data) {
  const files = [];
  const text = (at, length) =>
    data
      .toString("utf8", at, at + length)
      .split("\0")[0]
      .trim();
  for (let at = 0; at + 512 <= data.length && data[at] !== 0;) {
    const size = Number.parseInt(text(at + 124, 12) || "0", 8);
    const prefix = text(at + 345, 155);
    const name = [prefix, text(at, 100)].filter(Boolean).join("/");
    const regular = data[at + 156] === 0 || data[at + 156] === 48;
    if (!(size >= 0) || at + 512 + size > data.length) {
      throw new Error("the package archive is broken");
    }
    const inside = !name.split("/").includes("..") && !name.includes("\\");
    if (regular && inside && WANTED.test(name)) {
      files.push({
        path: name.slice("package/".length),
        data: data.subarray(at + 512, at + 512 + size),
      });
    }
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

async function download(pin, fetch) {
  const answer = await fetch(pin.url, {
    redirect: "error",
    signal: AbortSignal.timeout(120000),
  });
  if (!answer.ok) throw new Error(`download failed: ${answer.status}`);
  const data = Buffer.from(await answer.arrayBuffer());
  if (data.length > MAX_DOWNLOAD) throw new Error("the download is too large");
  const found = `sha512-${createHash("sha512").update(data).digest("base64")}`;
  if (found !== pin.integrity) {
    throw new Error("the downloaded three package does not match its hash");
  }
  return data;
}

export async function cachedThree(
  where,
  { fetch = globalThis.fetch, pin = THREE } = {},
) {
  const root = cacheRoot(where);
  const target = join(root, `three-${pin.version}`);
  if (existsSync(join(target, "package.json"))) return target;
  const data = await download(pin, fetch);
  mkdirSync(root, { recursive: true });
  const staging = mkdtempSync(join(root, "staging-"));
  try {
    for (const file of tarFiles(gunzipSync(data))) {
      const path = join(staging, file.path);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, file.data);
    }
    rmSync(target, { recursive: true, force: true });
    renameSync(staging, target);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  return target;
}

export function projectThree(project) {
  const folder = realpathSync(join(project, "node_modules", "three"));
  const meta = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  if (meta.name !== "three") throw new Error("that folder is not three");
  return folder;
}
