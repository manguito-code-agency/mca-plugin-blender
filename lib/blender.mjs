import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, isAbsolute, join, resolve } from "node:path";
import { readSettings, writeSetting } from "./kit.mjs";
import { run as runProgram } from "./spawn.mjs";
import { isInside } from "./text.mjs";

const KEPT_ENV = ["HOME", "USERPROFILE", "SYSTEMROOT", "LANG", "LC_ALL"];

export class BlenderError extends Error {}

export class Stopped extends BlenderError {
  constructor() {
    super("Blender: stopped. No add-on was put in.");
  }
}

function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

export function list(folder) {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
}

function usable(path, { workspace }) {
  return (
    isAbsolute(path) &&
    isFile(path) &&
    !(workspace && isInside(path, workspace))
  );
}

export function findProgram(name, where) {
  const { env, platform } = where;
  const names = platform === "win32" ? [`${name}.exe`] : [name];
  return (env.PATH ?? "")
    .split(delimiter)
    .filter(isAbsolute)
    .flatMap((folder) => names.map((file) => join(folder, file)))
    .find((path) => usable(path, where));
}

const newestFirst = (a, b) => b.localeCompare(a, "en", { numeric: true });

function inApplications(folder) {
  const apps = list(folder)
    .sort(newestFirst)
    .filter((name) => /^blender/i.test(name));
  return apps.flatMap((name) => {
    const inner = name.endsWith(".app")
      ? [join(folder, name)]
      : list(join(folder, name))
          .filter((child) => child.endsWith(".app"))
          .map((child) => join(folder, name, child));
    return inner.map((app) => join(app, "Contents", "MacOS", "Blender"));
  });
}

const CANDIDATES = {
  darwin: ({ home, appDirs }) =>
    (appDirs ?? ["/Applications", join(home, "Applications")]).flatMap(
      inApplications,
    ),
  linux: ({ appDirs }) =>
    (appDirs ?? ["/usr/bin", "/usr/local/bin", "/snap/bin"]).map((folder) =>
      join(folder, "blender"),
    ),
  win32: ({ env, appDirs }) => {
    const programs = env.ProgramFiles
      ? [join(env.ProgramFiles, "Blender Foundation")]
      : [];
    return (appDirs ?? programs).flatMap((folder) =>
      list(folder)
        .sort(newestFirst)
        .map((name) => join(folder, name, "blender.exe")),
    );
  },
};

export function findBlender(where, explicit) {
  if (explicit !== undefined) {
    const path = resolve(explicit);
    if (!usable(path, where)) {
      throw new BlenderError(
        `--blender must be a program outside the workspace: ${path}`,
      );
    }
    return path;
  }
  const saved = readSettings(where).blenderPath;
  if (typeof saved === "string" && usable(saved, where)) return saved;
  const candidates = CANDIDATES[where.platform]?.(where) ?? [];
  return (
    findProgram("blender", where) ??
    candidates.find((path) => usable(path, where))
  );
}

export async function rememberBlender(where, explicit, run = runProgram) {
  const path = findBlender(where, explicit);
  const scratch = mkdtempSync(join(tmpdir(), "mca-blender-"));
  try {
    const result = await run(path, ["--version"], {
      cwd: scratch,
      env: blenderEnv(where, scratch),
      timeoutMs: 30000,
      platform: where.platform,
    });
    if (result.signal) throw new Stopped();
    if (result.code !== 0 || !/^Blender \d/m.test(result.output)) {
      throw new BlenderError(`${path} does not answer like Blender`);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  writeSetting(where, "blenderPath", path);
  return path;
}

export function blenderEnv(where, scratch) {
  const kept = Object.fromEntries(
    KEPT_ENV.filter((key) => where.env[key] !== undefined).map((key) => [
      key,
      where.env[key],
    ]),
  );
  return {
    ...kept,
    PATH: (where.env.PATH ?? "")
      .split(delimiter)
      .filter(
        (folder) =>
          isAbsolute(folder) &&
          !(where.workspace && isInside(folder, where.workspace)),
      )
      .join(delimiter),
    TMPDIR: scratch,
    TEMP: scratch,
    TMP: scratch,
    BLENDER_USER_RESOURCES: join(scratch, "blender-user"),
  };
}

export function blenderArgs({ blend, script, scriptArgs = [] }) {
  return [
    "--background",
    "--factory-startup",
    "--disable-autoexec",
    "--offline-mode",
    "--python-exit-code",
    "3",
    ...(blend ? [resolve(blend)] : []),
    "--python-expr",
    "import sys; sys.dont_write_bytecode = True",
    "--python",
    resolve(script),
    "--",
    ...scriptArgs,
  ];
}

export async function runBlender(where, job, { run = runProgram } = {}) {
  const program =
    job.blender === undefined
      ? findBlender(where)
      : await rememberBlender(where, job.blender, run);
  if (!program) {
    throw new BlenderError("Blender not found. Pass --blender <path> once.");
  }
  for (const file of [job.script, job.blend].filter(Boolean)) {
    if (!isFile(file)) throw new BlenderError(`No such file: ${file}`);
  }
  const scratch = mkdtempSync(join(tmpdir(), "mca-blender-"));
  try {
    return await run(program, blenderArgs(job), {
      cwd: scratch,
      env: blenderEnv(where, scratch),
      timeoutMs: (job.timeoutSeconds ?? 300) * 1000,
      platform: where.platform,
    });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
