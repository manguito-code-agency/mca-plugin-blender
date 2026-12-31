import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { AGENT_MARKERS } from "../lib/ask.mjs";
import { root } from "./helpers/genericity-patterns.mjs";

const beside = ["..", join("..", "..")].map((up) =>
  join(root, up, "manguito-code-agency"),
);
const kit = resolve(
  process.env.MCA_KIT_DIR ?? beside.find(existsSync) ?? beside[0],
);
const library = join(kit, "payload/core/lib/plugins/manifest.mjs");
const skip = existsSync(library) ? false : "set MCA_KIT_DIR to a kit checkout";

test("the kit accepts mca-plugin.json", { skip }, async () => {
  const { parseManifest } = await import(pathToFileURL(library).href);
  const parsed = parseManifest(readFileSync(join(root, "mca-plugin.json")));
  assert.equal(parsed.reason, undefined);
  assert.equal(parsed.ok, true);
});

const sessions = join(kit, "payload/core/lib/agent-session.mjs");
const unmarked = existsSync(sessions)
  ? false
  : "set MCA_KIT_DIR to a kit checkout";

test("the agent markers are the kit's", { skip: unmarked }, async () => {
  const { agentMarkers } = await import(pathToFileURL(sessions).href);
  const everything = new Proxy({}, { get: () => "1" });
  assert.deepEqual(agentMarkers(everything), AGENT_MARKERS);
});

test("package.json and mca-plugin.json carry one version", () => {
  const version = (file) =>
    JSON.parse(readFileSync(join(root, file), "utf8")).version;
  assert.equal(version("mca-plugin.json"), version("package.json"));
});
