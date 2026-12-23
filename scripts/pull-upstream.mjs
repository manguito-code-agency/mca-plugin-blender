import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OWN = ["session", "references", "web-asset", "print"];
const COMMIT = /^[0-9a-f]{40}$/;
const SEGMENT = /^[A-Za-z0-9_@+-][A-Za-z0-9_@+.-]*$/;
const FOLDER = /^[a-z][a-z0-9-]*$/;
const MAX_FILE = 1024 * 1024;

const safe = (path) => path.split("/").every((part) => SEGMENT.test(part));

export const sha256 = (data) => createHash("sha256").update(data).digest("hex");

export function ignoreList({ skills }) {
  const copied = skills.map(({ folder }) => `skills/${folder}/`).sort();
  return `${["pnpm-lock.yaml", ...copied].join("\n")}\n`;
}

async function get(fetch, url) {
  const answer = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!answer.ok) throw new Error(`${url} answered ${answer.status}`);
  const data = Buffer.from(await answer.arrayBuffer());
  if (data.length > MAX_FILE) throw new Error(`${url} is too large`);
  return data;
}

function wantedFiles(tree, { folder, from }) {
  if (!FOLDER.test(folder) || OWN.includes(folder)) {
    throw new Error(`${folder} is not a free skill folder name`);
  }
  const under = tree.filter(
    (entry) => entry.type !== "tree" && entry.path.startsWith(`${from}/`),
  );
  const found = under.map((entry) => {
    const rest = entry.path.slice(from.length + 1);
    if (!["100644", "100755"].includes(entry.mode) || !safe(rest)) {
      throw new Error(`${entry.path} is not a plain file`);
    }
    return { source: entry.path, target: `skills/${folder}/${rest}` };
  });
  if (!found.some((file) => file.target === `skills/${folder}/SKILL.md`)) {
    throw new Error(`${from} has no SKILL.md`);
  }
  return found;
}

export async function pull(
  commit,
  { root = ROOT, fetch = globalThis.fetch } = {},
) {
  const manifest = join(root, "upstream.json");
  const upstream = JSON.parse(readFileSync(manifest, "utf8"));
  if (!COMMIT.test(commit)) throw new Error("give a full 40-character commit");
  const { repository, skills } = upstream;
  const raw = `https://raw.githubusercontent.com/${repository}/${commit}`;
  const writes = [];
  if (skills.length > 0) {
    const listing = JSON.parse(
      await get(
        fetch,
        `https://api.github.com/repos/${repository}/git/trees/${commit}?recursive=1`,
      ),
    );
    if (listing.truncated) throw new Error("the file list is cut off");
    const licence = await get(fetch, `${raw}/LICENSE`);
    for (const skill of skills) {
      for (const { source, target } of wantedFiles(listing.tree, skill)) {
        writes.push([target, await get(fetch, `${raw}/${source}`)]);
      }
      writes.push([`skills/${skill.folder}/LICENSE`, licence]);
    }
  }
  const owned = new Set(
    Object.keys(upstream.files).map((path) => path.split("/")[1]),
  );
  for (const folder of owned) {
    if (FOLDER.test(folder) && !OWN.includes(folder)) {
      rmSync(join(root, "skills", folder), { recursive: true, force: true });
    }
  }
  const files = {};
  for (const [target, data] of writes) {
    mkdirSync(dirname(join(root, target)), { recursive: true });
    writeFileSync(join(root, target), data, { mode: 0o644 });
    files[target] = sha256(data);
  }
  const next = { ...upstream, commit, files };
  writeFileSync(manifest, `${JSON.stringify(next, null, 2)}\n`);
  writeFileSync(join(root, ".prettierignore"), ignoreList(next));
  return Object.keys(files);
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? "")).href) {
  const files = await pull(process.argv[2] ?? "");
  console.log(`${files.length} files written; read them all before shipping`);
}
