import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after } from "node:test";

export function scratch() {
  const folder = mkdtempSync(join(tmpdir(), "mca-blender-test-"));
  after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

export function put(folder, path, content = "", mode = 0o644) {
  const full = join(folder, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, { mode });
  return full;
}

export function lines() {
  const found = [];
  return { found, out: (line) => found.push(String(line)) };
}
