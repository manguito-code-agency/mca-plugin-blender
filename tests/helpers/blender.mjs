import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { findBlender, runBlender } from "../../lib/blender.mjs";
import { context } from "../../lib/kit.mjs";

export function blenderWorld(folder) {
  const found = context({ home: folder, env: { PATH: process.env.PATH } });
  const installed = findBlender({ ...found, home: process.env.HOME ?? folder });
  const where = { ...found, env: { ...found.env, HOME: folder } };
  return {
    where,
    installed,
    skip: installed ? false : "Blender is not installed here",
  };
}

export const script = (path, base) => fileURLToPath(new URL(path, base));

export async function blenderJob(world, job) {
  const result = await runBlender(world.where, {
    blender: world.installed,
    timeoutSeconds: 180,
    ...job,
  });
  assert.equal(result.timedOut, false, result.output);
  return result;
}
