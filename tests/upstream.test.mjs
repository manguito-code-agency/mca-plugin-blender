import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ignoreList, pull, sha256 } from "../scripts/pull-upstream.mjs";
import { root } from "./helpers/genericity-patterns.mjs";
import { put, scratch } from "./helpers/scratch.mjs";

const read = (base) =>
  JSON.parse(readFileSync(join(base, "upstream.json"), "utf8"));

function filesIn(base, folder) {
  return readdirSync(join(base, folder), {
    recursive: true,
    withFileTypes: true,
  })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => join(entry.parentPath, entry.name).slice(base.length + 1))
    .sort();
}

test("copied skills match their recorded hashes", () => {
  const { files } = read(root);
  for (const [path, hash] of Object.entries(files)) {
    assert.equal(sha256(readFileSync(join(root, path))), hash, path);
  }
  const folders = new Set(
    Object.keys(files).map((path) => path.split("/").slice(0, 2).join("/")),
  );
  const present = [...folders].flatMap((folder) => filesIn(root, folder));
  assert.deepEqual(present.sort(), Object.keys(files).sort());
});

test("the eight listed skills are the ones left out of formatting", () => {
  const upstream = read(root);
  assert.equal(upstream.skills.length, 8);
  assert.equal(
    readFileSync(join(root, ".prettierignore"), "utf8"),
    ignoreList(upstream),
  );
  for (const { folder } of upstream.skills) {
    assert.ok(upstream.files[`skills/${folder}/SKILL.md`], folder);
    assert.ok(upstream.files[`skills/${folder}/LICENSE`], folder);
  }
});

const commit = "a".repeat(40);

function upstream(skills) {
  const base = scratch();
  put(
    base,
    "upstream.json",
    JSON.stringify({ repository: "o/r", commit, skills, files: {} }),
  );
  return base;
}

function server(tree) {
  return async (url) => {
    if (url.includes("/git/trees/")) {
      return new Response(JSON.stringify({ tree }));
    }
    return new Response(url.endsWith("LICENSE") ? "MIT" : "# skill");
  };
}

const blob = (path, mode = "100644") => ({ path, mode, type: "blob" });

test("an empty list asks nothing and writes nothing", async () => {
  const base = upstream([]);
  const offline = () => assert.fail("used the network");
  assert.deepEqual(await pull(commit, { root: base, fetch: offline }), []);
  assert.deepEqual(read(base).files, {});
});

test("copies a skill with its licence and hashes", async () => {
  const base = upstream([{ folder: "core", from: "skills/blender-core" }]);
  const tree = [blob("skills/blender-core/SKILL.md", "100755")];
  await pull(commit, { root: base, fetch: server(tree) });
  const { files } = read(base);
  assert.deepEqual(Object.keys(files).sort(), [
    "skills/core/LICENSE",
    "skills/core/SKILL.md",
  ]);
  assert.equal(files["skills/core/SKILL.md"], sha256("# skill"));
});

const refused = [
  ["a link", "core", blob("s/SKILL.md", "120000")],
  ["a path escape", "core", blob("s/../x")],
  ["a hidden file", "core", blob("s/.env")],
  ["our own folder", "session", blob("s/SKILL.md")],
  ["a folder outside skills", "../x", blob("s/SKILL.md")],
  ["no skill file", "core", blob("s/other.md")],
];

for (const [name, folder, entry] of refused) {
  test(`refuses ${name}`, async () => {
    const base = upstream([{ folder, from: "s" }]);
    await assert.rejects(pull(commit, { root: base, fetch: server([entry]) }));
    assert.ok(!existsSync(join(base, "skills")));
  });
}

test("refuses a short commit", async () => {
  await assert.rejects(pull("abc", { root: upstream([]) }), /40-character/);
});
