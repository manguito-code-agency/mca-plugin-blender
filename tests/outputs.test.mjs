import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { main, parseJob } from "../bin/blender-run.mjs";
import { checkOutputs } from "../lib/outputs.mjs";
import { lines, put, scratch } from "./helpers/scratch.mjs";

const folder = scratch();
const taken = put(folder, "taken.json", "mine");
const link = join(folder, "link.stl");
symlinkSync(taken, link);
const fresh = join(folder, "new.glb");

const refused = [
  [["--out-dir", "out"], /absolute path, for example .*out$/],
  [["--out", "report.json"], /absolute path, for example .*report\.json$/],
  [["--out=report.json"], /absolute path/],
  [["--report", "r.json"], /absolute path/],
  [["--save", "//copy.blend"], /absolute path/],
  [["--out", taken], /already exists/],
  [["--save", link], /already exists/],
];

for (const [args, message] of refused) {
  test(`refuses the output ${args[0]} ${args.length}`, () => {
    assert.throws(() => checkOutputs(args, { cwd: folder }), message);
  });
}

const filled = join(folder, "filled");
put(filled, "mine.png");
const empty = join(folder, "empty");
mkdirSync(empty);
const model = join(empty, "model");

const copied = [
  ["export_asset", [], /needs --out/],
  ["bake_maps", ["--low", "a"], /needs --out/],
  ["export_asset", ["--out", model], /ends in \.glb$/],
  ["export_asset", ["--preset=unity", "--out", `${model}.glb`], /in \.fbx$/],
  ["export_asset", ["--out", filled], /new or empty folder/],
  ["bake_maps", ["--out", filled], /new or empty folder/],
  [
    "export_asset",
    ["--batch", "--out", join(filled, "a.glb")],
    /new or empty folder/,
  ],
];

const usd = join(folder, "usd");
put(usd, "textures/mine.png");

copied.push(
  ["review_shots", [], /needs --out/],
  ["review_shots", ["--out", join(filled, "s.png")], /new or empty folder/],
  [
    "export_asset",
    ["--out", `${model}.glb`, "--set", "export_format=GLTF_SEPARATE"],
    /where files are written/,
  ],
  [
    "export_asset",
    ["--out", `${model}.fbx`, "--preset", "unity", "--set=path_mode=COPY"],
    /where files are written/,
  ],
  [
    "export_asset",
    ["--preset", "usd", "--out", join(usd, "a.usdz")],
    /new or empty folder/,
  ],
);

for (const [tool, args, message] of copied) {
  test(`refuses for ${tool} ${args.length} ${message}`, () => {
    assert.throws(() => checkOutputs(args, { copied: tool }), message);
  });
}

const allowed = [
  ["review_shots", ["--out", join(empty, "s.png")]],
  ["export_asset", ["--out", `${model}.glb`]],
  ["export_asset", ["--preset", "usd", "--out", `${model}.usdz`]],
  ["bake_maps", ["--out", empty]],
  ["bake_maps", ["--out", join(folder, "textures")]],
  ["qa_check", ["--objects", "a"]],
];

for (const [tool, args] of allowed) {
  test(`allows for ${tool} ${args.join(" ")}`, () => {
    checkOutputs(args, { copied: tool });
  });
}

test("accepts new files, folders and other options", () => {
  checkOutputs(["--out", fresh, "--out-dir", folder, "--objects", "a"]);
});

test("the runner says which absolute path to use", async () => {
  const { found, out } = lines();
  const argv = ["--script", "a.py", "--", "--out-dir", "out"];
  assert.equal(await main(argv, { pluginDir: folder }, out), 2);
  assert.ok(found[0].includes(join(process.cwd(), "out")), found[0]);
});

test("a copied script given by path is held to the same rules", () => {
  const tools = new Map([["export_asset", join(folder, "export_asset.py")]]);
  const argv = ["--script", join(folder, "export_asset.py")];
  assert.throws(() => parseJob(argv, tools), /needs --out/);
});
