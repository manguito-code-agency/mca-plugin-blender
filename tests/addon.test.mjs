import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  symlinkSync,
} from "node:fs";
import { once } from "node:events";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { main } from "../bin/setup.mjs";
import { userFolder } from "../lib/addon.mjs";
import { AGENT_MARKERS, confirm, terminalAsk } from "../lib/ask.mjs";
import { ADDON_SOURCE, COMMUNITY_VERSION } from "../lib/pins.mjs";
import { lines, put, scratch } from "./helpers/scratch.mjs";
import { zip } from "./helpers/zip.mjs";

const addon = (version, protocol, note = "") =>
  `bl_info = {\n    "name": "MCP for Blender",\n    "version": (${version}),\n}\nADDON_PROTOCOL_VERSION = ${protocol}\n${note}`;

const sha = (data) => createHash("sha256").update(data).digest("hex");
const pinned = addon("2, 7", 21);
const archive = zip({ "other.txt": "x", [ADDON_SOURCE.entry]: pinned });
const pin = { ...ADDON_SOURCE, sha256: sha(archive), fileSha256: sha(pinned) };

function world({
  versions = ["5.3"],
  files = {},
  server = "community",
  installed = true,
  platform = "darwin",
} = {}) {
  const home = realpathSync(scratch());
  const where = {
    home,
    platform,
    env: { PATH: join(home, "bin") },
    workspace: join(home, "ws"),
    configFile: join(home, ".config", "mca", "blender.json"),
    appDirs: installed ? [join(home, "Applications")] : [],
    slicerDirs: [],
  };
  put(home, ".config/mca/blender.json", JSON.stringify({ server }));
  if (installed) {
    put(home, "Applications/Blender.app/Contents/MacOS/Blender", "", 0o755);
  }
  const root = userFolder(where);
  for (const version of versions) {
    mkdirSync(join(root, version), { recursive: true });
  }
  for (const [path, content] of Object.entries(files)) {
    put(root, path, content);
  }
  const addons = join(root, "5.3", "scripts", "addons");
  return { where, root, addons, file: join(addons, "blender_mcp.py") };
}

const runs = (result) => async () => ({
  code: 0,
  output: "Blender 5.3.1",
  ...result,
});
const answers = (data) => async () => new Response(data);

async function setup(
  { where },
  { yes = true, fetch = answers(archive), use = pin, run = runs() } = {},
) {
  const { found, out } = lines();
  const asked = [];
  const enters = [];
  const downloads = [];
  const code = await main([], where, out, {
    run,
    pin: use,
    fetch: (url, options) => {
      downloads.push(url);
      return fetch(url, options);
    },
    ask: async (question, { enter }) => {
      asked.push(question);
      enters.push(enter);
      return yes;
    },
  });
  return { code, asked, enters, downloads, text: found.join("\n") };
}

const tree = (folder) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .map((path) => `${path}:${readFileSync(path, "utf8")}`);

test("the pinned download names the pinned server version", () => {
  assert.ok(ADDON_SOURCE.url.includes(`-${COMMUNITY_VERSION}-`));
  assert.ok(ADDON_SOURCE.from.includes(COMMUNITY_VERSION));
  for (const sum of [ADDON_SOURCE.sha256, ADDON_SOURCE.fileSha256]) {
    assert.match(sum, /^[0-9a-f]{64}$/);
  }
});

test("a yes puts the add-on in and names the one click left", async () => {
  const blender = world();
  const done = await setup(blender);
  assert.equal(done.code, 0);
  assert.equal(readFileSync(blender.file, "utf8"), pinned);
  assert.deepEqual(readdirSync(blender.addons), ["blender_mcp.py"]);
  assert.deepEqual(done.downloads, [pin.url]);
  assert.ok(done.asked[0].includes(blender.file));
  assert.match(done.asked[0], /mcp-for-blender 2\.6\.5.*checksum/s);
  assert.match(done.asked[0], /already ticked.*next start.*\[Y\/n\] $/s);
  assert.deepEqual(done.enters, [true]);
  assert.doesNotMatch(done.text, /Install it yourself/);
  assert.match(done.text, /one step left.*tick "MCP for Blender"/);

  const again = await setup(blender);
  assert.equal(again.code, 0);
  assert.equal(again.asked.length + again.downloads.length, 0);
  assert.match(again.text, /already in Blender 5\.3/);
});

const older = addon("2, 1", 3, "mine");

test("an older add-on is replaced and kept beside the new one", async () => {
  const path = "5.3/scripts/addons/blender_mcp.py";
  const blender = world({
    files: { [path]: older, [`${path}.bak`]: "first" },
  });
  const done = await setup(blender);
  assert.match(done.asked[0], /replaces the file there now.*kept beside it/);
  assert.match(done.asked[0], /already ticked.*next start.*\[y\/N\] $/s);
  assert.deepEqual(done.enters, [false]);
  assert.equal(readFileSync(blender.file, "utf8"), pinned);
  assert.equal(readFileSync(`${blender.file}.bak`, "utf8"), "first");
  assert.equal(readFileSync(`${blender.file}.bak2`, "utf8"), older);
});

const untouched = [
  ["a no", {}, { yes: false }, 0, /nothing was put in.*install-addon/s],
  ["Ctrl-C or no more input", {}, { yes: null }, 130, /No add-on was put in/],
  [
    "a package with another checksum",
    {},
    { fetch: answers("other") },
    1,
    /pinned checksum.*install-addon/s,
  ],
  [
    "an add-on file with another checksum",
    {},
    { use: { ...pin, fileSha256: "0".repeat(64) } },
    1,
    /add-on file does not match/,
  ],
  [
    "no network",
    {},
    { fetch: async () => Promise.reject(new Error("offline")) },
    1,
    /not put in: offline/,
  ],
  [
    "Ctrl-C while Blender is asked for its version",
    {},
    { run: runs({ code: null, signal: "SIGINT" }) },
    130,
    /stopped\. No add-on was put in/,
  ],
  [
    "a refused download",
    {},
    { fetch: async () => new Response("", { status: 404 }) },
    1,
    /answered 404/,
  ],
];

for (const [name, setting, options, code, wanted] of untouched) {
  test(`nothing changes after ${name}`, async () => {
    const blender = world(setting);
    const before = tree(blender.where.home);
    const done = await setup(blender, options);
    assert.equal(done.code, code);
    assert.match(done.text, wanted);
    assert.deepEqual(tree(blender.where.home), before);
  });
}

const usual = "5.3/scripts/addons/blender_mcp.py";
const elsewhere = "5.3/scripts/addons/scene_tools/__init__.py";
const left = /left as it is/;

const settled = [
  ["no Blender", { installed: false }, /Blender was not found/],
  [
    "a Blender that was never opened",
    { versions: [] },
    /Open Blender once, close it/,
  ],
  ["a newer add-on", { files: { [usual]: addon("2, 11", 30) } }, left],
  [
    "a changed add-on of the same release",
    { files: { [usual]: addon("2, 7", 21, "x") } },
    left,
  ],
  [
    "an older copy under another name",
    { files: { "5.3/extensions/user_default/mine/__init__.py": older } },
    left,
  ],
  [
    "a changed copy in a folder of its own",
    { files: { [elsewhere]: addon("2, 6", 3, "changed") } },
    left,
  ],
  [
    "another add-on that only names it",
    {
      files: {
        [elsewhere]: `bl_info = {"name": "Scene Tools", "version": (1, 0)}\nKNOWN = [{"name": "Blender MCP"}]`,
      },
    },
    left,
  ],
  [
    "a version written another way",
    {
      files: {
        [usual]: "bl_info = {'name': 'MCP for Blender', 'version': (3, 0)}",
      },
    },
    left,
  ],
  [
    "a version that is no number",
    { files: { [usual]: `"name": "MCP for Blender", "version": VERSION` } },
    left,
  ],
  [
    "someone else's file under its name",
    { files: { [usual]: "print('mine')" } },
    left,
  ],
];

for (const [name, setting, wanted] of settled) {
  test(`with ${name} it says so and asks nothing`, async () => {
    const blender = world(setting);
    const before = tree(blender.where.home);
    const done = await setup(blender);
    assert.equal(done.code, 0);
    assert.equal(done.asked.length + done.downloads.length, 0);
    assert.match(done.text, wanted);
    assert.deepEqual(tree(blender.where.home), before);
  });
}

test(
  "a linked add-on is left alone",
  { skip: process.platform === "win32" },
  async () => {
    const blender = world();
    const own = put(scratch(), "addon.py", older);
    mkdirSync(blender.addons, { recursive: true });
    symlinkSync(own, blender.file);
    const done = await setup(blender);
    assert.equal(done.asked.length, 0);
    assert.match(done.text, /it is a link/);
    assert.equal(readFileSync(own, "utf8"), older);
  },
);

test(
  "the question shows where a linked folder really leads",
  { skip: process.platform === "win32" },
  async () => {
    const blender = world();
    const other = realpathSync(scratch());
    mkdirSync(join(blender.addons, ".."), { recursive: true });
    symlinkSync(other, blender.addons);
    const done = await setup(blender);
    const real = join(other, "blender_mcp.py");
    assert.ok(done.asked[0].includes(`writes: ${real}\n`));
    assert.equal(readFileSync(real, "utf8"), pinned);
  },
);

test("a long path is not cut in the question", async () => {
  const blender = world();
  const long = join(blender.where.home, "a".repeat(120), "b".repeat(120));
  blender.where.platform = "win32";
  blender.where.env.APPDATA = long;
  mkdirSync(join(userFolder(blender.where), "5.3"), { recursive: true });
  put(blender.where.home, "bin/blender.exe", "", 0o755);
  const done = await setup(blender, { yes: false });
  assert.ok(done.asked[0].includes(`${join("addons", "blender_mcp.py")}\n`));
  assert.ok(done.asked[0].includes("b".repeat(120)));
});

test(
  "a replaced file and its copy keep the file's mode",
  { skip: process.platform === "win32" },
  async () => {
    const blender = world({ files: { [usual]: older } });
    chmodSync(blender.file, 0o600);
    await setup(blender);
    for (const path of [blender.file, `${blender.file}.bak`]) {
      assert.equal(statSync(path).mode & 0o777, 0o600, path);
    }
  },
);

test("an endless download is stopped past the limit", async () => {
  let sent = 0;
  const endless = new globalThis.ReadableStream({
    pull(controller) {
      sent += 1;
      if (sent > 64) controller.close();
      else controller.enqueue(new Uint8Array(1024 * 1024));
    },
  });
  const done = await setup(world(), { fetch: answers(endless) });
  assert.equal(done.code, 1);
  assert.match(done.text, /download is too large/);
  assert.ok(sent < 8, `${sent} MB read`);
});

test("the Blender version is not the first number printed", async () => {
  const blender = world({ versions: ["4.5", "5.3"] });
  const output = "libGL 4.5 fallback in use\nBlender 5.3.1";
  await setup(blender, { run: runs({ output }) });
  assert.ok(existsSync(blender.file));
});

test("several versions: one is chosen and the others are named", async () => {
  const blender = world({ versions: ["4.5", "5.3"] });
  const done = await setup(blender);
  assert.match(done.text, /Other Blender versions here: 4\.5\..*--blender/);
  assert.ok(existsSync(blender.file));
  assert.equal(existsSync(join(blender.root, "4.5", "scripts")), false);
});

test("the official connection is never offered the community add-on", async () => {
  const done = await setup(world({ server: "official" }));
  assert.equal(done.asked.length + done.downloads.length, 0);
});

test("without a terminal nothing is asked or downloaded", async () => {
  const blender = world();
  const { found, out } = lines();
  const before = tree(blender.where.home);
  assert.equal(await main([], blender.where, out, { run: runs() }), 0);
  assert.match(found.join("\n"), /Install it yourself: uvx/);
  assert.deepEqual(tree(blender.where.home), before);
});

const roaming = "AppData/Roaming/Blender Foundation/Blender";
const places = [
  ["linux", {}, ".config/blender"],
  ["win32", {}, roaming],
  ["win32", { APPDATA: "relative" }, roaming],
];

for (const [platform, env, folder] of places) {
  test(`the user folder on ${platform} with ${JSON.stringify(env)}`, () => {
    assert.equal(
      userFolder({ home: "home", env, platform }),
      join("home", folder),
    );
  });
}

function terminal() {
  const input = new PassThrough();
  const output = Object.assign(new PassThrough(), { isTTY: true });
  return { input, output };
}

async function asked(keys, { ahead, enter } = {}) {
  const { input, output } = terminal();
  if (ahead) input.write(ahead);
  const shown = once(output, "data");
  const pending = confirm("Put it there? ", { enter, input, output });
  await shown;
  if (keys === null) input.end();
  else input.write(keys);
  const answer = await pending;
  input.destroy();
  return answer;
}

const typed = [
  ["enter", "\n", true],
  ["enter where it means no", "\n", false, { enter: false }],
  ["y", "y\n", true, { enter: false }],
  ["no", "n\n", false],
  ["anything else", "later\n", false],
  ["the end of input", null, null],
  ["Ctrl-C", "\x03", null],
  ["no after an early enter", "n\n", false, { ahead: "\n" }],
  ["yes after an early no", "y\n", true, { ahead: "n\n" }],
];

for (const [name, keys, answer, options] of typed) {
  test(`the question answered with ${name}`, async () => {
    assert.equal(await asked(keys, options), answer);
  });
}

test("a letter typed early without enter is dropped in single-key mode", async () => {
  const { input, output } = terminal();
  const modes = [];
  input.setRawMode = (on) => modes.push(on);
  const shown = once(output, "data");
  const pending = confirm("Replace it? ", { enter: false, input, output });
  assert.deepEqual(modes, [true]);
  input.write("y");
  await shown;
  assert.deepEqual(modes.slice(0, 2), [true, false]);
  input.write("\n");
  assert.equal(await pending, false);
});

test("Ctrl-C just before the question stops without asking", async () => {
  const { input, output } = terminal();
  input.write("\x03");
  assert.equal(await confirm("Replace it? ", { input, output }), null);
  assert.equal(output.read(), null);
});

test("the first line prints before the checks, and a redirect is refused", async () => {
  const { where } = world();
  const { found, out } = lines();
  const before = [];
  const options = [];
  await main([], where, out, {
    pin,
    ask: async () => true,
    run: async () => {
      before.push(found[0]);
      return runs()();
    },
    fetch: async (url, given) => {
      options.push(given.redirect);
      return new Response(archive);
    },
  });
  assert.equal(before[0], "Blender setup");
  assert.deepEqual(options, ["error"]);
});

const renamed = [
  ["another file name", "MCP for Blender"],
  ["the add-on's old name", "Blender MCP"],
];

for (const [name, title] of renamed) {
  test(`an old copy under ${name} still names the update command`, async () => {
    const copy = addon("2, 1", 3).replace("MCP for Blender", title);
    const blender = world({ files: { "5.3/scripts/addons/addon.py": copy } });
    const done = await setup(blender);
    assert.equal(done.asked.length, 0);
    assert.match(done.text, /found for Blender 5\.3/);
    assert.match(done.text, /Older than.*Update it yourself: uvx/);
  });
}

const people = [
  ["a person's terminal", {}, {}, confirm],
  ["no keyboard", { input: false }, {}, undefined],
  ["no screen", { output: false }, {}, undefined],
  ...AGENT_MARKERS.map((name) => [name, {}, { [name]: "1" }, undefined]),
];

for (const [name, streams, env, expected] of people) {
  test(`who is asked: ${name}`, () => {
    const stream = (isTTY = true) => ({ isTTY });
    const ask = terminalAsk({
      env,
      input: stream(streams.input),
      output: stream(streams.output),
    });
    assert.equal(ask, expected);
  });
}
