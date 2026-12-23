import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { main } from "../bin/setup.mjs";
import { lines, put, scratch } from "./helpers/scratch.mjs";

function world({
  server,
  user,
  local,
  project,
  addons = [],
  addonVersion = "2, 7",
} = {}) {
  const home = scratch();
  const workspace = join(home, "ws");
  const configFile = join(home, ".config", "mca", "blender.json");
  if (server) put(home, ".config/mca/blender.json", JSON.stringify({ server }));
  put(
    home,
    ".claude.json",
    JSON.stringify({
      mcpServers: user,
      projects: { [workspace]: { mcpServers: local } },
    }),
  );
  if (project) {
    put(workspace, ".mcp.json", JSON.stringify({ mcpServers: project }));
  }
  for (const path of addons) {
    put(
      home,
      `Library/Application Support/Blender/${path}`,
      path.endsWith(".py")
        ? `"name": "MCP for Blender",\n"version": (${addonVersion}),`
        : 'id = "mcp"\nversion = "1.0.3"\n',
    );
  }
  put(home, "Applications/Blender.app/Contents/MacOS/Blender", "", 0o755);
  put(home, "bin/uvx", "", 0o755);
  return {
    home,
    workspace,
    configFile,
    platform: "darwin",
    env: { PATH: join(home, "bin") },
    appDirs: [join(home, "Applications")],
    slicerDirs: [join(home, "Applications")],
  };
}

const run = async () => ({ code: 0, output: "Blender 5.3.1" });

async function output(where) {
  const { found, out } = lines();
  assert.equal(await main([], where, out, { run }), 0);
  return found.join("\n");
}

const snapshot = (folder) =>
  readdirSync(folder, { recursive: true })
    .sort()
    .map((name) => {
      try {
        return `${name}:${readFileSync(join(folder, name), "utf8")}`;
      } catch {
        return name;
      }
    });

const unsafe = {
  command: "uvx",
  args: ["mcp-for-blender"],
  env: { SKETCHFAB_API_KEY: "sk-hidden-value" },
};
const safe = { ...unsafe, env: { BLENDER_MCP_SAFE_MODE: "1" } };
const unrelated = {
  command: "npx",
  args: ["other-thing", "--token=tk-hidden-value"],
};

const cases = [
  ["no connector", {}, [/connectors: none seen/], [/claude mcp add/]],
  ["no readable choice", {}, [/not chosen or not readable/], []],
  [
    "a choice compiled into the workspace",
    { server: "community", project: { "blender-lab": safe } },
    [/Connection chosen: official/],
    [],
  ],
  [
    "a user entry without safe mode",
    { user: { blender: unsafe } },
    [
      /blender \(user\): community, safe mode off/,
      /claude mcp add --scope user/,
      /BLENDERMCP_NO_UPDATE_CHECK=1/,
    ],
    [],
  ],
  [
    "a user entry with safe mode",
    { user: { blender: safe } },
    [/safe mode on/, /replaced by the plugin's entry/],
    [/claude mcp add/],
  ],
  [
    "a local entry",
    { local: { blender: safe } },
    [/blender \(local\)/, /beats the plugin's entry/],
    [],
  ],
  [
    "the same server under another name",
    { user: { bl: safe } },
    [/bl \(user\).*share one Blender/s],
    [],
  ],
  [
    "the other connection",
    { server: "official", user: { blender: safe } },
    [/Connection chosen: official/, /keep only one add-on/],
    [/claude mcp add/],
  ],
  [
    "both add-ons",
    {
      addons: [
        "5.3/scripts/addons/blender_mcp.py",
        "5.3/extensions/lab/mcp/blender_manifest.toml",
      ],
    },
    [
      /found for Blender 5\.3 \(add-on 2\.7\)/,
      /BOTH Blender add-ons/,
      /turn off "MCP", keep "MCP for Blender"/,
    ],
    [/install-addon/],
  ],
  [
    "an old add-on",
    { addons: ["5.3/scripts/addons/blender_mcp.py"], addonVersion: "2, 1" },
    [/add-on 2\.1/, /Older than the server's 2\.7.*install-addon/s],
    [],
  ],
  [
    "a newer add-on",
    { addons: ["5.3/scripts/addons/blender_mcp.py"], addonVersion: "2, 11" },
    [/add-on 2\.11/],
    [/Older than/],
  ],
];

for (const [name, setup, wanted, unwanted] of cases) {
  test(`setup with ${name}`, async () => {
    const where = world(setup);
    const before = snapshot(where.home);
    const text = await output(where);
    for (const pattern of wanted) assert.match(text, pattern);
    for (const pattern of unwanted) assert.doesNotMatch(text, pattern);
    assert.deepEqual(snapshot(where.home), before);
  });
}

test("setup never prints values or other connectors", async () => {
  const where = world({
    user: { blender: unsafe, tickets: unrelated },
    project: { tickets: unrelated },
  });
  const text = await output(where);
  assert.doesNotMatch(text, /hidden-value|tickets|other-thing|SKETCHFAB/);
});

test("setup prints no connector file to paste over", async () => {
  const text = await output(world({ server: "official" }));
  assert.doesNotMatch(text, /mcpServers|mcp_config/);
});

test("setup says when ~/.claude.json cannot be read", async () => {
  const where = world();
  put(where.home, ".claude.json", "{nope");
  assert.match(await output(where), /could not be read/);
});
