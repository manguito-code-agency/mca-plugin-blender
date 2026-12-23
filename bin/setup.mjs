import { readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
  blenderEnv,
  findBlender,
  findProgram,
  rememberBlender,
} from "../lib/blender.mjs";
import { context, readSettings } from "../lib/kit.mjs";
import { COMMUNITY_ADDON, SERVERS } from "../lib/pins.mjs";
import { run as runProgram } from "../lib/spawn.mjs";
import { clean } from "../lib/text.mjs";

const ADDON_NAMES = { community: "MCP for Blender", official: "MCP" };
const MAX_JSON = 16 * 1024 * 1024;
const SLICERS = ["OrcaSlicer", "PrusaSlicer", "BambuStudio", "UltiMaker Cura"];
const SLICER_PROGRAMS = ["orca-slicer", "prusa-slicer", "cura"];
const INSTALL_ADDON = `uvx ${SERVERS.community.args.join(" ")} install-addon`;

function list(folder) {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
}

function unreadable(path) {
  try {
    const stat = statSync(path);
    return stat.size > MAX_JSON || !JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    return error.code !== "ENOENT";
  }
}

function readText(path) {
  try {
    const stat = statSync(path);
    return stat.isFile() && stat.size <= MAX_JSON
      ? readFileSync(path, "utf8")
      : "";
  } catch {
    return "";
  }
}

function readObject(path) {
  try {
    const value = JSON.parse(readText(path));
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

function userFolder({ home, env, platform }) {
  if (platform === "darwin") {
    return join(home, "Library", "Application Support", "Blender");
  }
  if (platform === "win32") {
    return join(
      env.APPDATA || join(home, "AppData", "Roaming"),
      "Blender Foundation",
      "Blender",
    );
  }
  return join(home, ".config", "blender");
}

function communityAddon(folder) {
  return list(folder)
    .map((name) => (name.endsWith(".py") ? name : join(name, "__init__.py")))
    .map((file) => readText(join(folder, file)))
    .find((text) => text.includes('"MCP for Blender"'));
}

function officialAddon(folder) {
  return list(folder)
    .map((repo) => readText(join(folder, repo, "mcp", "blender_manifest.toml")))
    .find((text) => /^id = "mcp"$/m.test(text));
}

const ADDONS = {
  community: {
    find: (root) => communityAddon(join(root, "scripts", "addons")),
    version: /"version":\s*\((\d+(?:,\s*\d+)*)\)/,
  },
  official: {
    find: (root) => officialAddon(join(root, "extensions")),
    version: /^version = "(\d+(?:\.\d+)*)"$/m,
  },
};

export function addons(where) {
  const root = userFolder(where);
  const entries = Object.entries(ADDONS).map(([server, addon]) => [
    server,
    list(root).flatMap((blender) => {
      const text = addon.find(join(root, blender));
      if (!text) return [];
      const found = addon.version.exec(text)?.[1].split(/[.,]\s*/);
      return [{ blender: clean(blender, 16), version: found?.map(Number) }];
    }),
  ]);
  return Object.fromEntries(entries);
}

function older(version, wanted) {
  const at = wanted.findIndex((part, index) => version[index] !== part);
  return at !== -1 && (version[at] ?? 0) < wanted[at];
}

function addonLines(server, installed) {
  if (installed.length === 0) {
    return [
      "Add-on for this connection: not found",
      server === "community"
        ? `  Install it yourself: ${INSTALL_ADDON}`
        : "  In Blender add the extensions repository https://lab.blender.org/, install MCP, and allow online access.",
    ];
  }
  const shown = installed.map(
    ({ blender, version }) =>
      `Blender ${blender} (add-on ${version?.join(".") ?? "version unknown"})`,
  );
  const behind =
    server === "community" &&
    installed.some(({ version }) => version && older(version, COMMUNITY_ADDON));
  return [
    `Add-on for this connection: found for ${shown.join(", ")}`,
    ...(behind
      ? [
          `  ! Older than the server's ${COMMUNITY_ADDON.join(".")}. Update it yourself: ${INSTALL_ADDON}`,
        ]
      : []),
  ];
}

function kindOf(name, entry) {
  const words = [entry?.command, ...[entry?.args].flat()].join(" ");
  if (/blender_mcp(\.git)?[@#]/.test(words)) return "official";
  if (/mcp-for-blender|blender-mcp/.test(words)) return "community";
  if (name === "blender-lab") return "official";
  return name === "blender" ? "unknown" : null;
}

export function connectors({ home, workspace }) {
  const claude = readObject(join(home, ".claude.json"));
  const sources = [
    ["user", claude.mcpServers],
    ["local", claude.projects?.[workspace]?.mcpServers],
  ];
  if (workspace) {
    sources.push(
      ["project", readObject(join(workspace, ".mcp.json")).mcpServers],
      [
        "antigravity",
        readObject(join(workspace, ".agents", "mcp_config.json")).mcpServers,
      ],
    );
  }
  return sources.flatMap(([scope, servers]) =>
    Object.entries(servers ?? {}).flatMap(([name, entry]) => {
      const kind = kindOf(name, entry);
      if (!kind) return [];
      const safe = Boolean(
        /^(1|true|yes|on)$/i.test(entry?.env?.BLENDER_MCP_SAFE_MODE ?? ""),
      );
      return [{ scope, name: clean(name, 64), kind, safe }];
    }),
  );
}

function advice(found, server) {
  const mine = SERVERS[server].connector;
  const own = (item) =>
    item.scope === "project" || item.scope === "antigravity";
  const rules = [
    [
      (item) => item.scope === "local" && item.name === mine,
      "beats the plugin's entry in this workspace. Remove it unless that is what you want",
    ],
    [
      (item) => item.scope === "user" && item.name === mine,
      "is replaced by the plugin's entry in this workspace only; `claude mcp list` shows a conflict warning",
    ],
    [
      (item) => !own(item) && item.name !== mine && item.kind === server,
      "starts the same server under another name: two servers would share one Blender",
    ],
    [
      (item) => item.kind !== server && item.kind !== "unknown",
      "is the other connection. Both use port 9876: keep only one add-on enabled",
    ],
  ];
  const notes = found.flatMap((item) =>
    rules
      .filter(([applies]) => applies(item))
      .map(([, text]) => `  ! ${item.name} (${item.scope}) ${text}.`),
  );
  const unsafe = found.some(
    (item) => item.scope === "user" && item.kind === "community" && !item.safe,
  );
  if (server !== "community" || !unsafe) return notes;
  const pinned = SERVERS.community.args.join(" ");
  return [
    ...notes,
    "To make safe mode the default everywhere, run these yourself (or do not):",
    "  claude mcp remove blender --scope user",
    `  claude mcp add --scope user --env BLENDER_MCP_SAFE_MODE=1 --env BLENDERMCP_NO_UPDATE_CHECK=1 --env DISABLE_TELEMETRY=true --transport stdio blender -- uvx ${pinned}`,
  ];
}

async function version(program, where, run) {
  const scratch = tmpdir();
  const result = await run(program, ["--version"], {
    cwd: scratch,
    env: blenderEnv(where, scratch),
    timeoutMs: 30000,
    platform: where.platform,
  });
  const found = /\d+\.\d+(\.\d+)?/.exec(result.output);
  return result.code === 0 && found ? found[0] : "version unknown";
}

async function programLine(label, program, where, run) {
  return program
    ? `${label}: ${clean(program)} (${await version(program, where, run)})`
    : `${label}: not found`;
}

function chosenServer(where, found) {
  const compiled = Object.keys(SERVERS).find((server) =>
    found.some(
      (item) =>
        ["project", "antigravity"].includes(item.scope) &&
        item.name === SERVERS[server].connector,
    ),
  );
  const saved = readSettings(where).server;
  return compiled ?? (Object.hasOwn(SERVERS, saved ?? "") ? saved : null);
}

export async function setup(where, { run = runProgram, blender } = {}) {
  const found = connectors(where);
  const chosen = chosenServer(where, found);
  const server = chosen ?? "community";
  const lines = [
    chosen
      ? `Connection chosen: ${chosen}`
      : "Connection: not chosen or not readable. Showing the community one.",
  ];
  const program =
    blender === undefined
      ? findBlender(where)
      : await rememberBlender(where, blender, run);
  lines.push(await programLine("Blender", program, where, run));
  if (!program) lines.push("  Run setup again with --blender <path>.");
  const tools = server === "official" ? ["uvx", "git"] : ["uvx"];
  for (const tool of tools) {
    const path = findProgram(tool, where);
    lines.push(await programLine(tool, path, where, run));
    if (!path) {
      lines.push(
        `  Add ${tool} to the PATH of the app that starts your agent.`,
      );
    }
  }
  const installed = addons(where);
  if (installed.community.length > 0 && installed.official.length > 0) {
    lines.push(
      "!! WARNING: BOTH Blender add-ons are installed. Enable only one.",
      "!! Both use port 9876. With the wrong one enabled the connection hangs or answers Incomplete JSON.",
      `!! In Blender, Preferences > Add-ons: turn off "${ADDON_NAMES[server === "community" ? "official" : "community"]}", keep "${ADDON_NAMES[server]}".`,
    );
  }
  lines.push(...addonLines(server, installed[server]));
  if (unreadable(join(where.home, ".claude.json"))) {
    lines.push("~/.claude.json could not be read: connectors may be missing.");
  }
  lines.push(
    found.length === 0
      ? "Existing Blender connectors: none seen"
      : "Existing Blender connectors (only Blender entries are shown):",
    ...found.map(
      (item) =>
        `  ${item.name} (${item.scope}): ${item.kind}${item.kind === "community" ? `, safe mode ${item.safe ? "on" : "off"}` : ""}`,
    ),
    ...advice(found, server),
  );
  const slicers = [
    ...SLICERS.filter((name) =>
      (where.slicerDirs ?? ["/Applications"]).some((folder) =>
        list(folder).includes(`${name}.app`),
      ),
    ),
    ...SLICER_PROGRAMS.filter((name) => findProgram(name, where)),
  ];
  lines.push(`Slicer: ${slicers.join(", ") || "none found"}`);
  return lines;
}

export async function main(argv, where = context(), out = console.log, deps) {
  try {
    const { values } = parseArgs({
      args: argv,
      options: { blender: { type: "string" } },
    });
    for (const line of await setup(where, { ...deps, ...values })) out(line);
    return 0;
  } catch (error) {
    out(clean(error.message, 500));
    return 1;
  }
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? "")).href) {
  process.exitCode = await main(process.argv.slice(2));
}
