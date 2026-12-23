import { test } from "node:test";
import assert from "node:assert/strict";
import { main } from "../bin/blender-run.mjs";
import { killTree, run } from "../lib/spawn.mjs";
import { lines, put, scratch } from "./helpers/scratch.mjs";

const posix = process.platform === "win32" ? "needs a POSIX shell" : false;
const forever = ["-e", "setInterval(() => {}, 1000)"];
const leaver = `
const { spawn } = require("node:child_process");
const script = "setTimeout(() => {}, 8000)";
spawn(process.execPath, ["-e", script], { detached: true, stdio: "inherit" });
setInterval(() => {}, 1000);
`;

test("returns although a child that left the group holds the pipes", async () => {
  const started = Date.now();
  const result = await run(process.execPath, ["-e", leaver], {
    timeoutMs: 1000,
    graceMs: 500,
  });
  assert.equal(result.timedOut, true);
  assert.ok(Date.now() - started < 6000);
});

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  test(`stops the program when the runner gets ${signal}`, async () => {
    const running = run(process.execPath, forever, { timeoutMs: 8000 });
    setTimeout(() => process.emit(signal, signal), 200);
    const result = await running;
    assert.equal(result.signal, signal);
    assert.equal(result.timedOut, false);
    assert.equal(process.listenerCount(signal), 0);
  });
}

test("the runner exits 124 at the time limit", { skip: posix }, async () => {
  const folder = scratch();
  const script = put(folder, "s.py");
  const slow = put(folder, "blender", "#!/bin/sh\nsleep 30\n", 0o755);
  const where = {
    home: folder,
    platform: process.platform,
    env: { PATH: `${folder}:/bin:/usr/bin` },
    configFile: put(
      folder,
      "blender.json",
      JSON.stringify({ blenderPath: slow }),
    ),
    pluginDir: folder,
  };
  const { found, out } = lines();
  const argv = ["--script", script, "--timeout", "1"];
  assert.equal(await main(argv, where, out), 124, found.join("\n"));
  assert.ok(found.includes("Stopped: the time limit was reached."));
});

test("ends the whole process tree on Windows", () => {
  const calls = [];
  const spawn = (program, args) => {
    calls.push([program, args]);
    return { on: () => {} };
  };
  const where = { platform: "win32", env: { SYSTEMROOT: "root" }, spawn };
  killTree({ pid: 42 }, where);
  assert.ok(calls[0][0].endsWith("taskkill.exe"), calls[0][0]);
  assert.deepEqual(calls[0][1], ["/T", "/F", "/PID", "42"]);
});

const parent = `
const { spawn } = require("node:child_process");
const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 8000)"], {
  stdio: "inherit",
});
console.log(child.pid);
child.unref();
`;

test("a program that ended is not reported as timed out", async () => {
  const started = Date.now();
  const result = await run(process.execPath, ["-e", parent], {
    timeoutMs: 6000,
    graceMs: 300,
  });
  assert.deepEqual([result.code, result.timedOut], [0, false]);
  assert.ok(Date.now() - started < 4000);
});
