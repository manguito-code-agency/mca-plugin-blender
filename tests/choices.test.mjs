import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readSettings, writeSetting } from "../lib/kit.mjs";
import { put, scratch } from "./helpers/scratch.mjs";

const chose = (server) => JSON.stringify({ server });

function saved(choices) {
  const home = scratch();
  put(home, "blender.json", JSON.stringify({ server: "community" }));
  return {
    env: choices === undefined ? {} : { MCA_PLUGIN_CHOICES: choices },
    configFile: join(home, "blender.json"),
  };
}

const rows = [
  ["the workspace chose", chose("official"), "official"],
  ["no variable", undefined, "community"],
  ["an unreadable variable", "{", "community"],
  ["a variable that is no object", "null", "community"],
  ["a value that is not allowed", chose("other"), "community"],
  ["no choice of this key", "{}", "community"],
];

for (const [name, choices, server] of rows) {
  test(`server with ${name}`, () => {
    assert.equal(readSettings(saved(choices)).server, server);
  });
}

test("writing a setting never writes the workspace's choice", () => {
  const where = saved(chose("official"));
  writeSetting(where, "blenderPath", "/opt/blender");
  assert.deepEqual(JSON.parse(readFileSync(where.configFile, "utf8")), {
    server: "community",
    blenderPath: "/opt/blender",
  });
});
