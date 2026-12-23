import { readdirSync } from "node:fs";
import { join } from "node:path";

function list(folder) {
  try {
    return readdirSync(folder).sort();
  } catch {
    return [];
  }
}

export function toolsOf(pluginDir) {
  const skills = join(pluginDir, "skills");
  return new Map(
    list(skills).flatMap((skill) =>
      list(join(skills, skill, "scripts"))
        .filter(
          (file) =>
            file.endsWith(".py") &&
            !file.startsWith("_") &&
            file !== "run_in_blender.py",
        )
        .map((file) => [
          file.slice(0, -3),
          join(skills, skill, "scripts", file),
        ]),
    ),
  );
}
