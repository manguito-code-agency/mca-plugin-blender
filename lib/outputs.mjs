import { lstatSync, readdirSync } from "node:fs";
import { dirname, extname, isAbsolute, join, resolve } from "node:path";

const OUTPUTS = new Set([
  "--save",
  "--save-as",
  "--save-to",
  "--out",
  "--out-dir",
  "--output",
  "--output-dir",
  "--output-path",
  "--report",
  "--export-heightmap",
  "--export-splat",
  "--export-points",
]);

const USD = [".usd", ".usda", ".usdc", ".usdz"];
const PRESET_ENDINGS = [
  [/^(roblox|unity|unreal)(_skeletal)?$/, [".fbx"]],
  [/^(gltf|godot|web|roblox_gltf)$/, [".glb"]],
  [/^usd$/, USD],
];
const NEEDS_OUT = new Set(["export_asset", "bake_maps", "review_shots"]);
const MOVES_FILES = /^(--set=)?(export_format|path_mode)=/;

function check(flag, value, cwd) {
  if (!isAbsolute(value) || value.startsWith("//")) {
    const wanted = resolve(cwd, value.replace(/^\/+/, ""));
    throw new Error(`${flag} must be an absolute path, for example ${wanted}`);
  }
  const stat = lstatSync(value, { throwIfNoEntry: false });
  if (stat && !stat.isDirectory()) {
    throw new Error(`${flag} already exists, pick a new name: ${value}`);
  }
}

function refuseFilled(folder) {
  const stat = lstatSync(folder, { throwIfNoEntry: false });
  if (stat?.isDirectory() && readdirSync(folder).length > 0) {
    throw new Error(`Pick a new or empty folder: ${folder}`);
  }
}

function valuesOf(args, flags) {
  return args.flatMap((arg, index) => {
    const [flag, ...rest] = arg.split("=");
    if (!flags.has(flag)) return [];
    const value = rest.length > 0 ? rest.join("=") : args[index + 1];
    return value === undefined ? [] : [{ flag, value }];
  });
}

function checkExport(args, out) {
  const preset = valuesOf(args, new Set(["--preset"])).at(-1)?.value ?? "gltf";
  const endings = PRESET_ENDINGS.find(([name]) => name.test(preset))?.[1] ?? [];
  const moved = args.find((arg) => MOVES_FILES.test(arg));
  if (moved) {
    throw new Error(`--set may not change where files are written: ${moved}`);
  }
  if (!endings.includes(extname(out))) {
    throw new Error(
      `--out for the preset ${preset} ends in ${endings.join(" or ")}`,
    );
  }
  if (args.includes("--batch")) refuseFilled(dirname(out));
  if (endings === USD) refuseFilled(join(dirname(out), "textures"));
}

export function checkOutputs(args, { cwd = process.cwd(), copied } = {}) {
  const found = valuesOf(args, OUTPUTS);
  found.forEach(({ flag, value }) => check(flag, value, cwd));
  if (!copied) return;
  found.forEach(({ value }) => refuseFilled(value));
  const out = found.filter(({ flag }) => flag === "--out").at(-1)?.value;
  if (NEEDS_OUT.has(copied) && !out) throw new Error(`${copied} needs --out`);
  if (copied === "export_asset") checkExport(args, out);
  if (copied === "review_shots") refuseFilled(dirname(out));
}
