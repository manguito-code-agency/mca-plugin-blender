import {
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SERVERS } from "./pins.mjs";

export const PLUGIN_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
);
const MAX_BYTES = 65536;

export function context({
  env = process.env,
  home = homedir(),
  platform = process.platform,
  pluginDir = env.MCA_PLUGIN_DIR || PLUGIN_DIR,
} = {}) {
  const parent = dirname(pluginDir);
  const installed =
    basename(parent) === "plugins" && basename(dirname(parent)) === ".agents";
  return {
    env,
    home,
    platform,
    pluginDir,
    workspace:
      env.MCA_WORKSPACE || (installed ? dirname(dirname(parent)) : null),
    configFile: env.MCA_PLUGIN_CONFIG || defaultConfig(env, home, platform),
  };
}

function defaultConfig(env, home, platform) {
  if (platform !== "win32") {
    return join(home, ".config", "mca", "blender.json");
  }
  return join(roamingFolder(env, home), "mca", "blender.json");
}

export function roamingFolder(env, home) {
  return isAbsolute(env.APPDATA ?? "")
    ? env.APPDATA
    : join(home, "AppData", "Roaming");
}

const lstat = (path) => lstatSync(path, { throwIfNoEntry: false });

function workspaceServer({ env }) {
  try {
    const { server } = JSON.parse(env.MCA_PLUGIN_CHOICES);
    return Object.keys(SERVERS).includes(server) ? server : undefined;
  } catch {
    return undefined;
  }
}

export function readSettings(where) {
  const saved = savedSettings(where);
  const server = workspaceServer(where);
  return server ? { ...saved, server } : saved;
}

function savedSettings({ configFile }) {
  const stat = lstat(configFile);
  if (!stat?.isFile() || stat.size > MAX_BYTES) return {};
  try {
    const value = JSON.parse(readFileSync(configFile, "utf8"));
    const plain = value && typeof value === "object" && !Array.isArray(value);
    return plain ? value : {};
  } catch {
    return {};
  }
}

export function writeSetting(where, key, value) {
  const { configFile } = where;
  const stat = lstat(configFile);
  const folder = lstat(dirname(configFile));
  if (
    (stat && !stat.isFile()) ||
    (folder && !folder.isDirectory()) ||
    stat?.size > MAX_BYTES
  ) {
    throw new Error(`Will not write ${configFile}: it is not a plain file`);
  }
  mkdirSync(dirname(configFile), { recursive: true, mode: 0o700 });
  const temp = `${configFile}.${process.pid}.tmp`;
  const merged = { ...savedSettings(where), [key]: value };
  rmSync(temp, { force: true });
  writeFileSync(temp, `${JSON.stringify(merged, null, 2)}\n`, {
    flag: "wx",
    mode: 0o600,
  });
  renameSync(temp, configFile);
}
