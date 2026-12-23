import { realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

const HIDDEN = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu;

export function clean(value, max = 200) {
  return String(value).replace(HIDDEN, "").slice(0, max);
}

function real(path) {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

export function isInside(path, folder) {
  const rel = relative(real(folder), real(path));
  return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`);
}
