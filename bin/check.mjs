import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { report } from "../skills/web-asset/scripts/glb-report.mjs";
import { runBlender } from "../lib/blender.mjs";
import { context } from "../lib/kit.mjs";
import { clean } from "../lib/text.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const digest = (path) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");

export async function selfCheck(where, folder, out, deps) {
  const source = join(folder, "source.blend");
  const copy = join(folder, "copy.blend");
  const model = join(folder, "cube.glb");
  const step = async (name, job) => {
    const result = await runBlender(where, job, deps);
    const ok = !result.timedOut && result.code === 0;
    out(`${ok ? "pass" : "fail"}  ${name}`);
    if (!ok) throw new Error(result.output.slice(-600));
    return result;
  };
  const selfcheck = here("./selfcheck.py");
  const prints = "../skills/print/scripts";
  await step("background start and save", {
    script: selfcheck,
    scriptArgs: ["make", source],
  });
  const before = digest(source);
  copyFileSync(source, copy);
  await step("GLB export from a copy", {
    script: selfcheck,
    blend: copy,
    scriptArgs: ["export", model],
  });
  const found = report(model);
  const right =
    found.triangles === 12 && Math.abs(found.sizeMetres[0] - 0.02) < 0.001;
  out(`${right ? "pass" : "fail"}  report agrees with the model`);
  if (!right) throw new Error("the report does not match the exported cube");
  await step("print check", {
    script: here(`${prints}/print_check.py`),
    blend: copy,
  });
  await step("STL export", {
    script: here(`${prints}/print_export.py`),
    blend: copy,
    scriptArgs: ["--out-dir", folder],
  });
  if (digest(source) !== before) throw new Error("the source file changed");
  out("pass  the source file is unchanged");
}

export async function main(where = context(), out = console.log, deps) {
  const folder = mkdtempSync(join(tmpdir(), "mca-blender-check-"));
  try {
    await selfCheck(where, folder, out, deps);
    return 0;
  } catch (error) {
    for (const line of String(error.message).split("\n")) {
      out(clean(line, 600));
    }
    return 1;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? "")).href) {
  process.exitCode = await main();
}
