import { readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { clean } from "../../../lib/text.mjs";
import { budgetFor, judge } from "./budgets.mjs";
import { parseGlb, readGlbFile } from "./glb.mjs";
import { measure } from "./measure.mjs";

const USAGE =
  "Usage: glb-report.mjs file.glb [--budget phone|desktop] [--role prop|hero] [--budget-file b.json] [--handover out.asset.json] [--notes notes.json]";

export function report(path) {
  const buffer = readGlbFile(path);
  const { json, bin } = parseGlb(buffer);
  return {
    file: basename(path),
    bytes: buffer.length,
    ...measure(json, bin),
  };
}

const list = (value) => (Array.isArray(value) ? value : []);

function annotate(measured, notes, key) {
  const extra = new Map(list(notes[key]).map((entry) => [entry?.name, entry]));
  return measured.map((entry) => ({ ...extra.get(entry.name), ...entry }));
}

export function handover(measured, notes = {}) {
  return {
    ...measured,
    nodes: annotate(measured.nodes, notes, "nodes"),
    clips: annotate(measured.clips, notes, "clips"),
    lods: list(notes.lods),
    collision: list(notes.collision),
    sources: list(notes.sources),
    alt: typeof notes.alt === "string" ? notes.alt : "",
  };
}

export function unmatched(measured, notes) {
  return ["nodes", "clips"].flatMap((key) => {
    const names = new Set(measured[key].map((entry) => entry.name));
    return list(notes[key])
      .filter((entry) => !names.has(entry?.name))
      .map((entry) => `${key}: ${clean(entry?.name, 80)}`);
  });
}

const readJson = (path) => (path ? JSON.parse(readFileSync(path, "utf8")) : {});

export function main(argv, out = console.log) {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        budget: { type: "string" },
        role: { type: "string", default: "prop" },
        "budget-file": { type: "string" },
        handover: { type: "string" },
        notes: { type: "string" },
      },
    });
    if (positionals.length !== 1) throw new Error(USAGE);
    if (!["prop", "hero"].includes(values.role)) {
      throw new Error("--role is prop or hero");
    }
    const measured = report(positionals[0]);
    const checks = values.budget
      ? judge(
          measured,
          budgetFor(values.budget, readJson(values["budget-file"])),
          values.role,
        )
      : [];
    let unmatchedNotes;
    if (values.handover) {
      const notes = readJson(values.notes);
      unmatchedNotes = unmatched(measured, notes);
      const full = handover(measured, notes);
      writeFileSync(values.handover, `${JSON.stringify(full, null, 2)}\n`, {
        flag: "wx",
      });
    }
    out(JSON.stringify({ ...measured, checks, unmatchedNotes }, null, 2));
    return checks.every((check) => check.ok) ? 0 : 1;
  } catch (error) {
    out(`Cannot report: ${clean(error.message, 300)}`);
    return 2;
  }
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? "")).href) {
  process.exitCode = main(process.argv.slice(2));
}
