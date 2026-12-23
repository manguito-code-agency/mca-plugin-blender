import { before, test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { main, parseJob } from "../../bin/blender-run.mjs";
import { toolsOf } from "../../lib/tools.mjs";
import { report } from "../../skills/web-asset/scripts/glb-report.mjs";
import { blenderJob, blenderWorld, script } from "../helpers/blender.mjs";
import { root } from "../helpers/genericity-patterns.mjs";
import { lines, scratch } from "../helpers/scratch.mjs";

const folder = scratch();
const plugin = join(folder, ".agents", "plugins", "blender");
const blend = join(folder, "trap.blend");
const marks = ["text-ran", "driver-ran"].map((name) => join(folder, name));
const world = blenderWorld(folder);
const { skip } = world;

const stage = () =>
  cpSync(join(root, "skills"), join(plugin, "skills"), { recursive: true });
const files = () => readdirSync(plugin, { recursive: true }).sort();
const fired = () => marks.filter((path) => existsSync(path));
const trap = (mode) =>
  blenderJob(world, {
    script: script("./trap.py", import.meta.url),
    scriptArgs: [mode, blend, folder],
  });

async function execute(name, args) {
  const before = files();
  const job = parseJob(
    ["--tool", name, "--blend", blend, "--", ...args],
    toolsOf(plugin),
  );
  const result = await blenderJob(world, job);
  assert.deepEqual(files(), before, `${name} added files to the plugin`);
  return result;
}

async function tool(name, ...args) {
  const result = await execute(name, args);
  const line = result.output
    .split("\n")
    .find((text) => text.startsWith("@@JSON@@"));
  assert.ok(line, result.output);
  return JSON.parse(line.slice("@@JSON@@".length));
}

before(async () => {
  stage();
  if (skip) return;
  await trap("make");
  marks.forEach((path) => rmSync(path, { force: true }));
});

test("lists every tool with its skill and no helper", async () => {
  const { found, out } = lines();
  const where = { ...world.where, pluginDir: plugin };
  assert.equal(await main(["--list"], where, out), 0);
  for (const wanted of [
    "env_report  blender-core",
    "qa_check  blender-asset-qa",
    "export_asset  blender-export-pipelines",
    "print_check  blender-print",
  ]) {
    assert.ok(found.includes(wanted), wanted);
  }
  assert.ok(!found.some((line) => /^_|run_in_blender/.test(line)));
});

test("an unknown tool is refused", () => {
  assert.throws(
    () => parseJob(["--tool", "nope"], toolsOf(plugin)),
    /Unknown tool/,
  );
});

test("the trap file does run when scripts are allowed", { skip }, async () => {
  await trap("open");
  assert.deepEqual(fired(), marks);
  marks.forEach((path) => rmSync(path));
});

test("a check on the trap file runs none of it", { skip }, async () => {
  const args = ["--objects", "crate", "--profile", "game"];
  const result = await tool("qa_check", ...args);
  assert.equal(result.ok, true);
  assert.deepEqual(fired(), []);
});

test("an export of the trap file runs none of it", { skip }, async () => {
  const out = join(folder, "crate.glb");
  const args = ["--preset", "gltf", "--objects", "crate", "--out", out];
  const result = await tool("export_asset", ...args);
  assert.equal(result.ok, true);
  assert.equal(report(out).triangles, 12);
  assert.deepEqual(fired(), []);
});

test("a print check leaves no file in the plugin", { skip }, async () => {
  const result = await execute("print_check", ["--objects", "crate"]);
  assert.match(result.output, /^PRINT_REPORT /m);
});

const unchanged = async (run) => {
  const before = files();
  const result = await run();
  assert.deepEqual(files(), before, "files were added to the plugin");
  return result;
};

test("a print export leaves no file in the plugin", { skip }, async () => {
  const out = join(folder, "stl");
  const result = await execute("print_export", ["--out-dir", out]);
  assert.match(result.output, /^PRINT_EXPORT /m);
});

test("a plugin script run by path adds no file", { skip }, async () => {
  const path = join(plugin, "skills", "print", "scripts", "print_check.py");
  const result = await unchanged(() =>
    blenderJob(world, { script: path, blend }),
  );
  assert.match(result.output, /^PRINT_REPORT /m);
});
