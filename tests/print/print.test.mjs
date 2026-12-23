import { before, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runBlender } from "../../lib/blender.mjs";
import { blenderJob, blenderWorld, script } from "../helpers/blender.mjs";
import { scratch } from "../helpers/scratch.mjs";

const folder = scratch();
const world = blenderWorld(folder);
const { skip } = world;
const here = (path) => script(path, import.meta.url);
const scripts = "../../skills/print/scripts";

const job = (name, path, scriptArgs = []) =>
  blenderJob(world, {
    script: here(path),
    blend: name ? join(folder, `${name}.blend`) : undefined,
    scriptArgs,
  });

function printed(result, label) {
  const line = result.output
    .split("\n")
    .find((text) => text.startsWith(`${label} `));
  assert.ok(line, result.output);
  return JSON.parse(line.slice(label.length + 1));
}

const digest = (name) =>
  createHash("sha256")
    .update(readFileSync(join(folder, `${name}.blend`)))
    .digest("hex");

before(async () => {
  if (skip) return;
  const made = await job(null, "./shapes.py", [folder]);
  assert.equal(made.code, 0, made.output);
});

const near = (value, wanted, slack = 0.05) =>
  assert.ok(Math.abs(value - wanted) <= slack, `${value} is not ${wanted}`);

const cases = [
  {
    name: "cube",
    code: 0,
    failed: [],
    check({ parts: [cube] }) {
      cube.sizeMm.forEach((side) => near(side, 20));
      near(cube.volumeMm3, 8000, 1);
      near(cube.walls.thinnestMm, 20);
      near(cube.bedContactMm2, 400, 0.5);
      assert.equal(cube.overhangShare, 0);
      assert.equal(cube.closed, true);
    },
  },
  {
    name: "thin",
    code: 1,
    failed: [/walls under 0.8/],
    check({ parts: [shell] }) {
      near(shell.walls.thinnestMm, 0.4);
      assert.equal(shell.sealedCavities, 1);
    },
  },
  {
    name: "thick",
    code: 0,
    failed: [],
    check({ parts: [shell] }) {
      near(shell.walls.thinnestMm, 2);
      assert.equal(shell.walls.thinAreaMm2, 0);
    },
  },
  {
    name: "open",
    code: 1,
    failed: [/not a closed solid/, /walls were not measured/],
    check({ parts: [box] }) {
      assert.equal(box.openEdges, 4);
    },
  },
  {
    name: "gap",
    args: ["--min-gap", "0.2"],
    code: 0,
    failed: [],
    check({ gaps }) {
      near(gaps[0].mm, 0.3, 0.005);
    },
  },
  {
    name: "gap",
    args: ["--min-gap", "0.5"],
    code: 1,
    failed: [/closer than 0.5/],
  },
  {
    name: "tee",
    code: 0,
    failed: [],
    check({ parts: [tee], warnings }) {
      near(tee.overhangAreaMm2, 320, 0.5);
      assert.match(warnings[0], /supports/);
    },
  },
  {
    name: "huge",
    code: 1,
    failed: [/does not fit the bed/],
  },
  { name: "cone", code: 0, failed: [] },
  { name: "frustum", code: 0, failed: [] },
  {
    name: "crossed",
    args: ["--fit-only", "--min-gap", "0.3"],
    code: 1,
    failed: [/closer than 0.3/],
    check({ gaps }) {
      near(gaps[0].mm, 0.1, 0.005);
      assert.equal(gaps[0].exact, true);
    },
  },
  {
    name: "nested",
    args: ["--fit-only", "--min-gap", "0.3"],
    code: 1,
    failed: [/closer than 0.3/],
    check({ gaps }) {
      assert.equal(gaps[0].mm, 0);
    },
  },
  {
    name: "fit",
    args: ["--fit-only", "--min-gap", "0.2"],
    code: 0,
    failed: [],
    check({ gaps, parts }) {
      near(gaps[0].mm, 0.3, 0.005);
      assert.deepEqual(parts, []);
    },
  },
  {
    name: "cube",
    args: ["--fit-only", "--min-gap", "0.3"],
    code: 1,
    failed: [/at least two parts/],
  },
  {
    name: "units",
    code: 0,
    failed: [],
    check({ parts: [part] }) {
      near(part.sizeMm[0], 16);
      near(part.sizeMm[1], 10);
      near(part.sizeMm[2], 20);
      assert.ok(part.volumeMm3 < 3200);
    },
  },
  {
    name: "edges",
    args: ["--fit-only", "--min-gap", "0.3"],
    code: 1,
    failed: [/closer than 0.3/],
    check({ gaps }) {
      assert.match(gaps[0].why, /touch/);
    },
  },
  {
    name: "words",
    code: 0,
    failed: [],
    check({ warnings }) {
      assert.match(warnings[0], /instances: copies, label/);
    },
  },
];

for (const { name, args = [], code, failed, check } of cases) {
  test(`print check: ${name} ${args.join(" ")}`, { skip }, async () => {
    const before = digest(name);
    const result = await job(name, `${scripts}/print_check.py`, args);
    assert.equal(result.code, code, result.output);
    const report = printed(result, "PRINT_REPORT");
    assert.equal(report.failed.length, failed.length, `${report.failed}`);
    failed.forEach((pattern, index) =>
      assert.match(report.failed[index], pattern),
    );
    assert.ok(report.notProven.length > 0);
    check?.(report);
    assert.equal(digest(name), before);
  });
}

test("exports one STL per part in millimetres", { skip }, async () => {
  const out = join(folder, "out");
  const result = await job("gap", `${scripts}/print_export.py`, [
    "--out-dir",
    out,
    "--name",
    "../pair",
  ]);
  assert.equal(result.code, 0, result.output);
  const { files } = printed(result, "PRINT_EXPORT");
  assert.deepEqual(readdirSync(out).sort(), [
    "pair-left.stl",
    "pair-right.stl",
  ]);
  for (const file of files) {
    file.sizeMm.forEach((side) => near(side, 10, 0.1));
    assert.equal(file.matches, true);
  }
});

const refusals = [
  ["print_check", ["--out", "report.json"], /--out must be an absolute path/],
  ["print_export", ["--out-dir", "out"], /--out-dir must be an absolute path/],
  ["print_export", ["--out-dir", folder], /Already there/],
  ["print_check", ["--fit-only"], /--fit-only needs --min-gap/],
];

for (const [tool, args, message] of refusals) {
  test(`${tool} refuses ${args.join(" ")}`, { skip }, async () => {
    await job("words", `${scripts}/print_export.py`, ["--out-dir", folder]);
    const result = await job("words", `${scripts}/${tool}.py`, args);
    assert.notEqual(result.code, 0, result.output);
    assert.match(result.output, message);
  });
}

test("exports a part that cannot be selected", { skip }, async () => {
  const out = join(folder, "locked");
  const args = ["--out-dir", out];
  const result = await job("words", `${scripts}/print_export.py`, args);
  assert.equal(result.code, 0, result.output);
  const report = printed(result, "PRINT_EXPORT");
  assert.deepEqual(report.notExported, ["copies", "label"]);
  assert.deepEqual(readdirSync(out), ["part-cube.stl"]);
});

const verdicts = {
  clean: ["solid box", "shell 2", "tube 2", "chamfer"],
  fail: [
    "shell 0.4",
    "shell 0.7",
    "plate 0.4",
    "tube 0.4",
    "sphere 0.4",
    "fin",
    "skin small",
    "skin large",
    "rod 4",
    "rod 6",
    "rod 8",
  ],
  "most of its surface": ["textured plate", "rod 3", "rod 5"],
  "small spot": ["stub", "needle small", "needle large"],
  "tapers to under": [
    "cone small",
    "cone large",
    "pyramid small",
    "pyramid large",
    "ridge 45 small",
    "ridge 45 large",
    "ridge 53 small",
    "ridge 53 large",
    "ridge 60 small",
    "ridge 60 large",
    "tetrahedron",
    "knurled block",
  ],
};

let walled;

async function wallsReport() {
  if (walled) return walled;
  const out = join(folder, "walls.json");
  await job("walls", `${scripts}/print_check.py`, ["--out", out]);
  walled = JSON.parse(readFileSync(out, "utf8"));
  return walled;
}

for (const [verdict, names] of Object.entries(verdicts)) {
  for (const name of names) {
    test(`walls of ${name}: ${verdict}`, { skip }, async () => {
      const { failed, warnings, parts } = await wallsReport();
      assert.ok(parts.find((part) => part.name === name).walls.measured);
      const own = failed.filter((text) => text.startsWith(`${name} `));
      const thin = own.some((text) =>
        /walls under 0\.8 mm, [\d.]+ mm2/.test(text),
      );
      const mostly = own.some((text) => text.includes("most of its surface"));
      if (verdict === "most of its surface") {
        assert.ok(mostly, `${failed}`);
        return;
      }
      assert.equal(thin, verdict === "fail", `${failed}`);
      if (verdict !== "fail") assert.equal(mostly, false, `${failed}`);
      const said = warnings.filter(
        (text) =>
          text.startsWith(`${name} `) && /small spot|tapers to/.test(text),
      );
      for (const text of said) assert.match(text, /[\d.]+ mm2 of/);
      if (verdict === "clean") assert.deepEqual(said, []);
      else if (verdict !== "fail") {
        assert.ok(
          said.some((text) => text.includes(verdict)),
          `${said}`,
        );
      }
    });
  }
}

test("an unfinished search fails the verdict", { skip }, async () => {
  const result = await job("gap", "./capped_check.py");
  assert.equal(result.code, 1, result.output);
  const { failed, gaps } = printed(result, "PRINT_REPORT");
  assert.match(failed.join(), /could not be verified/);
  assert.equal(gaps[0].verified, false);
});

test("a proven minimum says its number is a bound", { skip }, async () => {
  const args = ["--min-gap", "0.1"];
  const result = await job("gap", "./capped_check.py", args);
  assert.equal(result.code, 0, result.output);
  const { warnings } = printed(result, "PRINT_REPORT");
  assert.match(warnings.join(), /only an upper bound/);
});

test(
  "writes the report into a folder that is not there yet",
  { skip },
  async () => {
    const out = join(folder, "new", "out", "report.json");
    const result = await job("cube", `${scripts}/print_check.py`, [
      "--out",
      out,
    ]);
    assert.equal(result.code, 0, result.output);
    assert.deepEqual(JSON.parse(readFileSync(out, "utf8")).failed, []);
  },
);

test("an unfinished gap search is never a pass", { skip }, async () => {
  const result = await job("gap", "./capped.py");
  const { stopped, cleared } = printed(result, "CAPPED");
  assert.deepEqual([stopped.exact, stopped.verified], [false, false]);
  assert.deepEqual([cleared.exact, cleared.verified], [false, true]);
});

test("a script that never ends is stopped", { skip }, async () => {
  const result = await runBlender(world.where, {
    script: here("./forever.py"),
    blender: world.installed,
    timeoutSeconds: 6,
  });
  assert.equal(result.timedOut, true);
});
