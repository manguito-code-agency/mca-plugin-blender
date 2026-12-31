import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { main as selfTest } from "../bin/check.mjs";
import { findBlender } from "../lib/blender.mjs";
import { context } from "../lib/kit.mjs";
import { SERVERS } from "../lib/pins.mjs";
import { root } from "./helpers/genericity-patterns.mjs";
import { lines, put, scratch } from "./helpers/scratch.mjs";

const read = (path) => readFileSync(join(root, path), "utf8");
const manifest = JSON.parse(read("mca-plugin.json"));
const { connectors, roleUses } = manifest.contributes;

for (const [server, pin] of Object.entries(SERVERS)) {
  test(`the ${server} connection is the pinned one`, () => {
    const entry = connectors.find((item) => item.name === pin.connector);
    assert.equal(entry.command, "uvx");
    assert.deepEqual(entry.args, pin.args);
    assert.deepEqual(entry.env, pin.env);
    assert.deepEqual(entry.when, { config: "server", is: server });
    assert.ok(roleUses["blender-artist"].connectors[pin.connector].length > 0);
  });
}

test("setup starts by itself and the usual connection is marked", () => {
  const [config] = manifest.requires;
  assert.equal(manifest.afterInstall, "setup");
  assert.equal(manifest.minKit, "0.3.8");
  assert.equal(config.default, "community");
  assert.deepEqual(Object.keys(config.labels), config.choices);
});

test("no connector fetches the community package by its old name", () => {
  for (const { args } of connectors) {
    assert.ok(!args.some((arg) => /^blender-mcp@/.test(arg)));
    if (args.includes("blender-mcp")) {
      assert.match(args[args.indexOf("--from") + 1], /^git\+.*@[0-9a-f]{40}#/);
    }
    assert.ok(args.includes("--exclude-newer"));
  }
});

const denied = (name) => connectors.find((entry) => entry.name === name).deny;

const refusals = [
  [
    "blender",
    [
      "render_cloud",
      "generate_3d",
      "generate_gaussian_world",
      "generate_image",
      "generate_video",
      "record_trajectory_feedback",
      "get_addon_status",
    ],
  ],
  [
    "blender-lab",
    [
      "execute_blender_code_for_cli",
      "get_blendfile_summary_datablocks_for_cli",
      "get_blendfile_summary_missing_files_for_cli",
      "get_blendfile_summary_of_linked_libraries_for_cli",
      "get_blendfile_summary_path_info_for_cli",
      "get_blendfile_summary_usage_guess_for_cli",
    ],
  ],
];

for (const [name, tools] of refusals) {
  test(`${name} denies the tools the plugin does not want`, () => {
    assert.deepEqual(denied(name), tools);
    const granted = roleUses["blender-artist"].connectors[name];
    assert.ok(!granted.some((tool) => tools.includes(tool)));
  });
}

test("usage data can still be turned off", () => {
  assert.ok(!denied("blender").includes("disable_telemetry"));
});

test("the role can frame an object on the official connection", () => {
  const { "blender-lab": tools } = roleUses["blender-artist"].connectors;
  assert.ok(tools.includes("jump_to_view3d_object_by_name"));
});

const rules = [
  /Incomplete JSON/,
  /save_userpref/,
  /read_factory_settings/,
  /safe mode does not stop these/,
  /mode: "angles"/,
  /temporary folder/,
  /user_prompt`: leave it empty/,
  /`update` option cannot be turned off/,
];

for (const rule of rules) {
  test(`the session skill says ${rule.source}`, () => {
    assert.match(read("skills/session/SKILL.md"), rule);
  });
}

test("the role gets no paid or update tool", () => {
  const tools = Object.values(roleUses["blender-artist"].connectors).flat();
  assert.ok(
    !tools.some((tool) =>
      /generate|render_cloud|rig|addon_status|for_cli/.test(tool),
    ),
  );
});

const header = (path) => parse(/^---\n([\s\S]*?)\n---\n/.exec(read(path))[1]);

test("the header check catches an unquoted colon", () => {
  assert.throws(() => parse("description: make a thing: a lamp"));
});

const texts = [
  ["roles/blender-artist.md", "blender-artist"],
  ["skills/session/SKILL.md", "session"],
  ["skills/references/SKILL.md", "references"],
  ["skills/web-asset/SKILL.md", "web-asset"],
  ["skills/print/SKILL.md", "print"],
];

for (const [path, name] of texts) {
  test(`${path} has a short header and names real files and skills`, () => {
    const data = header(path);
    assert.equal(data.name, name);
    assert.ok(data.description.length <= 200, path);
    const body = read(path);
    for (const [, file] of body.matchAll(
      /\.agents\/plugins\/blender\/(\S+?\.(mjs|py))/g,
    )) {
      assert.ok(existsSync(join(root, file)), file);
    }
    const installed = readdirSync(join(root, "skills")).map(
      (folder) => `blender-${folder}`,
    );
    for (const [, skill] of body.matchAll(/`(blender-[a-z-]+)`/g)) {
      assert.ok(
        [...installed, "blender-artist", "blender-lab"].includes(skill),
        `${path} names ${skill}`,
      );
    }
  });
}

test("the skill's tool table covers every granted tool", () => {
  const skill = read("skills/session/SKILL.md");
  for (const tool of Object.values(
    roleUses["blender-artist"].connectors,
  ).flat()) {
    assert.ok(skill.includes(`\`${tool}\``), tool);
  }
});

const real = context({ home: scratch(), env: { PATH: process.env.PATH } });
const blender = findBlender({ ...real, home: process.env.HOME });
const skip = blender ? false : "Blender is not installed here";

test("the test command passes on this machine", { skip }, async () => {
  const where = { ...real, env: { ...real.env, HOME: real.home } };
  findBlender(where, blender);
  const files = () =>
    ["bin", "lib", "skills"].flatMap((name) =>
      readdirSync(join(root, name), { recursive: true }).sort(),
    );
  const before = files();
  const { found, out } = lines();
  assert.equal(await selfTest(where, out), 0, found.join("\n"));
  assert.deepEqual(files(), before);
});

test("a failing step keeps its output on separate lines", async () => {
  const where = context({ home: scratch(), env: { PATH: "" } });
  put(where.home, "Blender.app/Contents/MacOS/Blender", "", 0o755);
  const run = async () => ({ code: 1, output: "first\nsecond" });
  const found = lines();
  const known = { ...where, platform: "darwin", appDirs: [where.home] };
  assert.equal(await selfTest(known, found.out, { run }), 1);
  assert.deepEqual(found.found.slice(-2), ["first", "second"]);
});

test("the test command fails without Blender", async () => {
  const where = context({ home: scratch(), env: { PATH: "" } });
  const { found, out } = lines();
  const none = { ...where, appDirs: [] };
  assert.equal(await selfTest(none, out), 1);
  assert.match(found.join("\n"), /not found/);
});
