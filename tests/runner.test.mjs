import { test } from "node:test";
import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { dirname, join } from "node:path";
import { main, parseJob } from "../bin/blender-run.mjs";
import {
  blenderArgs,
  blenderEnv,
  findBlender,
  rememberBlender,
  runBlender,
} from "../lib/blender.mjs";
import { context, readSettings } from "../lib/kit.mjs";
import { run } from "../lib/spawn.mjs";
import { lines, put, scratch } from "./helpers/scratch.mjs";

const folder = scratch();

function fake(name, extra = {}) {
  const home = join(folder, name);
  return {
    home,
    platform: "darwin",
    env: { PATH: "" },
    workspace: join(home, "ws"),
    configFile: join(home, ".config", "mca", "blender.json"),
    pluginDir: home,
    appDirs: [join(home, "Applications")],
    ...extra,
  };
}

const app = (where, name) =>
  put(where.home, `Applications/${name}/Contents/MacOS/Blender`, "", 0o755);

test("finds the newest Blender of the system", () => {
  const where = fake("find");
  app(where, "Blender 5.2.app");
  const newest = app(where, "Blender 5.3.app");
  assert.equal(findBlender(where), newest);
});

const systems = [
  ["linux", "apps/blender", ["apps"]],
  ["win32", "Foundation/Blender 5.3/blender.exe", ["Foundation"]],
];

for (const [platform, path, dirs] of systems) {
  test(`finds Blender on ${platform}`, () => {
    const home = join(folder, platform);
    const where = fake(platform, {
      platform,
      appDirs: dirs.map((dir) => join(home, dir)),
    });
    const program = put(home, path);
    assert.equal(findBlender(where), program);
  });
}

const answers = (output) => async () => ({ code: 0, output });

test("remembers --blender only after it answers as Blender", async () => {
  const where = fake("remember");
  const program = put(where.home, "tools/blender", "", 0o755);
  assert.equal(findBlender(where, program), program);
  await assert.rejects(
    rememberBlender(where, program, answers("GNU bash 5")),
    /does not answer like Blender/,
  );
  assert.equal(readSettings(where).blenderPath, undefined);
  await rememberBlender(where, program, answers("Blender 5.3.1"));
  assert.equal(readSettings(where).blenderPath, program);
  assert.equal(statSync(where.configFile).mode & 0o077, 0);
  assert.equal(findBlender(where), program);
});

test("never takes a program inside the workspace", () => {
  const where = fake("inside");
  const program = put(where.workspace, "blender", "", 0o755);
  assert.throws(() => findBlender(where, program), /outside the workspace/);
  assert.equal(
    findBlender({ ...where, env: { PATH: where.workspace } }),
    undefined,
  );
});

test("starts Blender in the background with factory settings", () => {
  const args = blenderArgs({
    blend: "a.blend",
    script: "s.py",
    scriptArgs: ["--x", "$(no)"],
  });
  for (const flag of [
    "--background",
    "--factory-startup",
    "--disable-autoexec",
    "--offline-mode",
  ]) {
    assert.ok(args.indexOf(flag) < args.indexOf("--python"), flag);
  }
  const noCache = args.indexOf("--python-expr");
  assert.match(args[noCache + 1], /dont_write_bytecode = True/);
  assert.ok(noCache < args.indexOf("--python"));
  assert.deepEqual(args.slice(-3), ["--", "--x", "$(no)"]);
});

test("passes a trimmed environment", () => {
  const where = fake("env", {
    env: {
      PATH: "/usr/bin:relative",
      HOME: "/h",
      API_TOKEN: "x",
      PYTHONPATH: "/p",
    },
  });
  const env = blenderEnv(where, "/s");
  assert.equal(env.PATH, "/usr/bin");
  assert.equal(env.API_TOKEN, undefined);
  assert.equal(env.PYTHONPATH, undefined);
  assert.equal(dirname(env.BLENDER_USER_RESOURCES), "/s");
});

test("stops a program that runs too long", async () => {
  const result = await run(
    process.execPath,
    ["-e", "setInterval(() => {}, 1000)"],
    { timeoutMs: 300 },
  );
  assert.equal(result.timedOut, true);
});

test("keeps only the end of a long output", async () => {
  const result = await run(
    process.execPath,
    ["-e", "process.stdout.write('a'.repeat(9000) + 'end')"],
    { maxBytes: 100 },
  );
  assert.equal(result.output.length, 100);
  assert.ok(result.output.endsWith("end"));
});

const jobs = [
  ["no script", []],
  ["a zero time limit", ["--script", "a.py", "--timeout", "0"]],
  ["an unknown option", ["--script", "a.py", "--python-expr", "x"]],
];

for (const [name, argv] of jobs) {
  test(`refuses ${name}`, () => {
    assert.throws(() => parseJob(argv));
  });
}

test("says when Blender or a file is missing", async () => {
  const where = fake("missing");
  await assert.rejects(runBlender(where, { script: "x.py" }), /not found/);
  app(where, "Blender.app");
  await assert.rejects(runBlender(where, { script: "x.py" }), /No such file/);
});

test("reports a time limit", async () => {
  const where = fake("slow");
  app(where, "Blender.app");
  const script = put(where.home, "s.py");
  const slow = async () => ({ code: null, timedOut: true, output: "work" });
  const result = await runBlender(where, { script }, { run: slow });
  assert.equal(result.timedOut, true);
  const { found, out } = lines();
  assert.equal(await main(["--script", "nope.py"], where, out), 2);
  assert.match(found[0], /No such file/);
});

test("the workspace comes from the installed folder", () => {
  const where = context({
    env: {},
    home: folder,
    pluginDir: join(folder, "w", ".agents", "plugins", "blender"),
  });
  assert.equal(where.workspace, join(folder, "w"));
});
