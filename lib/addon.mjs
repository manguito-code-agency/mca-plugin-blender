import { createHash } from "node:crypto";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { list } from "./blender.mjs";
import { roamingFolder } from "./kit.mjs";
import { ADDON_SOURCE, INSTALL_ADDON } from "./pins.mjs";
import { clean, realPlace } from "./text.mjs";
import { zipEntry } from "./zip.mjs";

const MAX_FILE = 16 * 1024 * 1024;
const MAX_DOWNLOAD = 4 * 1024 * 1024;
const DOWNLOAD_MS = 60_000;
const DECLARES = /["']name["']\s*:\s*["'](?:MCP for Blender|Blender MCP)["']/;
const VERSION = /"version":\s*\((\d+),\s*(\d+)/;
const PROTOCOL = /ADDON_PROTOCOL_VERSION\s*=\s*(\d+)/;

const digest = (data) => createHash("sha256").update(data).digest("hex");
const lstat = (path) => lstatSync(path, { throwIfNoEntry: false });

function readBytes(path) {
  try {
    const stat = statSync(path);
    return stat.isFile() && stat.size <= MAX_FILE ? readFileSync(path) : null;
  } catch {
    return null;
  }
}

export const readText = (path) => readBytes(path)?.toString("utf8") ?? "";

export function userFolder({ home, env, platform }) {
  if (platform === "darwin") {
    return join(home, "Library", "Application Support", "Blender");
  }
  if (platform === "win32") {
    return join(roamingFolder(env, home), "Blender Foundation", "Blender");
  }
  return join(home, ".config", "blender");
}

export function older(version, wanted) {
  const at = wanted.findIndex((part, index) => version[index] !== part);
  return at !== -1 && (version[at] ?? 0) < wanted[at];
}

function behind(text, pin) {
  const found = VERSION.exec(text)?.slice(1).map(Number);
  if (!found) return false;
  if (older(found, pin.addon)) return true;
  const protocol = Number(PROTOCOL.exec(text)?.[1] ?? 0);
  return !older(pin.addon, found) && protocol < pin.protocol;
}

function copiesIn(folder) {
  return list(folder)
    .map((name) =>
      name.endsWith(".py")
        ? join(folder, name)
        : join(folder, name, "__init__.py"),
    )
    .filter((path) => DECLARES.test(readText(path)));
}

export function planAddon(where, blenderVersion, pin = ADDON_SOURCE) {
  const blender = /^\d+\.\d+/.exec(blenderVersion ?? "")?.[0];
  if (!blender) return { state: "noBlender" };
  const root = userFolder(where);
  const versions = list(root).filter((name) => /^\d+\.\d+$/.test(name));
  if (!versions.includes(blender)) return { state: "neverOpened", blender };
  const addons = join(root, blender, "scripts", "addons");
  const copies = [
    ...copiesIn(addons),
    ...copiesIn(join(root, blender, "extensions", "user_default")),
  ];
  const usual = join(addons, pin.file);
  const matching = copies.find((path) => {
    return digest(readBytes(path) ?? "") === pin.fileSha256;
  });
  const ahead = copies.find((path) => !behind(readText(path), pin));
  const there = lstat(usual);
  const unknown = there ? !copies.includes(usual) : copies.length > 0;
  const path = matching ?? ahead ?? (there ? usual : (copies[0] ?? usual));
  const plan = {
    blender,
    path,
    others: versions.filter((name) => name !== blender),
    copies: copies.filter((copy) => copy !== path),
  };
  if (matching) return { ...plan, state: "current" };
  if (ahead) return { ...plan, state: "kept" };
  if (there && !there.isFile()) return { ...plan, state: "linked" };
  if (unknown) return { ...plan, state: "kept" };
  return { ...plan, state: "offer", replaces: Boolean(there) };
}

async function readBody(body) {
  const pieces = [];
  let size = 0;
  for await (const piece of body ?? []) {
    size += piece.length;
    if (size > MAX_DOWNLOAD) throw new Error("the download is too large");
    pieces.push(piece);
  }
  return Buffer.concat(pieces);
}

async function download(pin, fetch, signal) {
  const answer = await fetch(pin.url, { redirect: "error", signal });
  if (!answer.ok) throw new Error(`the server answered ${answer.status}`);
  const data = await readBody(answer.body);
  if (digest(data) !== pin.sha256) {
    throw new Error("the download does not match its pinned checksum");
  }
  const file = zipEntry(data, pin.entry, MAX_DOWNLOAD);
  if (digest(file) !== pin.fileSha256) {
    throw new Error("the add-on file does not match its pinned checksum");
  }
  return file;
}

function writeNew(path, data, mode) {
  writeFileSync(path, data, { flag: "wx", mode });
  if (mode !== undefined) chmodSync(path, mode);
}

function keepCopy(path, mode) {
  const data = readFileSync(path);
  for (let count = 1; ; count += 1) {
    const copy = `${path}.bak${count === 1 ? "" : count}`;
    try {
      writeNew(copy, data, mode);
      return copy;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      if (readBytes(copy)?.equals(data)) return copy;
    }
  }
}

function replaceFile(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  const there = lstat(path);
  const mode = there ? there.mode & 0o777 : undefined;
  const kept = there ? keepCopy(path, mode) : null;
  const temp = `${path}.${process.pid}.tmp`;
  try {
    writeNew(temp, data, mode);
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
  return kept;
}

const SWITCH_ON =
  'In Blender open Edit > Preferences > Add-ons and tick "MCP for Blender".';

const nextStep = (restart) =>
  `Blender: one step left. ${restart ? "If Blender is open, close it and open it again. " : ""}${SWITCH_ON}`;

const SETTLED = {
  noBlender: () => [
    "Blender: the add-on was not put in, because Blender was not found or did not say its version.",
    "Install Blender, open it once, then run setup again (or add --blender <path>).",
  ],
  neverOpened: ({ blender }) => [
    `Blender: the add-on was not put in, because Blender ${blender} has no settings folder yet.`,
    "Open Blender once, close it, then run setup again.",
  ],
  current: ({ blender, path }) => [
    `The add-on is already in Blender ${blender}: ${clean(path)}`,
    `If it is not switched on yet: ${SWITCH_ON}`,
  ],
  kept: ({ path }) => [
    `An add-on is there, left as it is (another copy, newer, changed, or its version cannot be read): ${clean(path)}`,
    `If it is not switched on yet: ${SWITCH_ON}`,
  ],
  linked: ({ path }) => [
    `Left as it is, because it is a link or not a plain file: ${clean(path)}`,
  ],
};

function notes({ blender, others = [], copies = [] }) {
  return [
    ...(others.length > 0
      ? [
          `Other Blender versions here: ${others.map((name) => clean(name, 16)).join(", ")}. This is for ${blender}; for another one run setup with --blender <path>.`,
        ]
      : []),
    ...copies.map(
      (path) => `! Another copy, switch on only one: ${clean(path)}`,
    ),
  ];
}

const full = (path) => clean(path, Infinity);

function question({ blender, path, replaces }, pin) {
  return [
    "",
    `Blender: the MCP for Blender add-on (GPL-3.0) can go into Blender ${blender} now.`,
    `  downloads: ${pin.from}, about 300 KB, checked against a pinned checksum`,
    `  writes: ${full(realPlace(path))}`,
    ...(replaces
      ? [
          "  This replaces the file there now. It is kept beside it, ending in .bak.",
        ]
      : []),
    "  An add-on that is already ticked in Blender runs at the next start of Blender.",
    replaces ? "Replace it? [y/N] " : "Put it there? [Y/n] ",
  ].join("\n");
}

async function install(plan, { pin, fetch, out }) {
  const stopped = new AbortController();
  const stop = () => stopped.abort();
  process.once("SIGINT", stop);
  try {
    const signal = AbortSignal.any([
      stopped.signal,
      AbortSignal.timeout(DOWNLOAD_MS),
    ]);
    const kept = replaceFile(plan.path, await download(pin, fetch, signal));
    out(`Added to Blender ${plan.blender}: ${full(realPlace(plan.path))}`);
    if (kept) out(`What was there before: ${full(realPlace(kept))}`);
    out(nextStep(true));
    return 0;
  } catch (error) {
    if (stopped.signal.aborted) {
      out("Blender: stopped. No add-on was put in.");
      return 130;
    }
    out(`Blender: the add-on was not put in: ${clean(error.message)}.`);
    out(`You can run this yourself: ${INSTALL_ADDON}`);
    return 1;
  } finally {
    process.off("SIGINT", stop);
  }
}

export async function offerAddon(
  plan,
  { ask, out, fetch = globalThis.fetch, pin = ADDON_SOURCE },
) {
  if (plan.state !== "offer") {
    for (const line of [...SETTLED[plan.state](plan), ...notes(plan)]) {
      out(line);
    }
    return 0;
  }
  notes(plan).forEach((line) => out(line));
  const yes = await ask(question(plan, pin), { enter: !plan.replaces });
  if (yes === null) {
    out("Blender: stopped. No add-on was put in.");
    return 130;
  }
  if (!yes) {
    out(`Blender: nothing was put in. To do it yourself: ${INSTALL_ADDON}`);
    return 0;
  }
  return install(plan, { pin, fetch, out });
}
