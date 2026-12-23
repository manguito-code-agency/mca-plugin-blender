import { lstatSync, readFileSync } from "node:fs";

export const MAX_FILE = 256 * 1024 * 1024;
const MAX_JSON = 32 * 1024 * 1024;

export class GlbError extends Error {}

export function need(condition, why) {
  if (!condition) throw new GlbError(why);
}

export function parseGlb(buffer) {
  need(buffer.length >= 20, "the file is too short to be a GLB");
  need(buffer.readUInt32LE(0) === 0x46546c67, "not a GLB file");
  need(buffer.readUInt32LE(4) === 2, "only glTF 2 is read");
  need(
    buffer.readUInt32LE(8) === buffer.length,
    "the declared length is wrong",
  );
  const chunks = [];
  let at = 12;
  while (at < buffer.length && chunks.length < 2) {
    need(at + 8 <= buffer.length, "a chunk header is cut off");
    const length = buffer.readUInt32LE(at);
    need(at + 8 + length <= buffer.length, "a chunk is cut off");
    chunks.push({
      type: buffer.readUInt32LE(at + 4),
      data: buffer.subarray(at + 8, at + 8 + length),
    });
    at += 8 + length;
  }
  need(chunks[0]?.type === 0x4e4f534a, "the first chunk must be JSON");
  need(chunks[0].data.length <= MAX_JSON, "the JSON chunk is too large");
  let json;
  try {
    json = JSON.parse(chunks[0].data.toString("utf8"));
  } catch {
    throw new GlbError("the JSON chunk cannot be read");
  }
  need(
    json !== null && typeof json === "object" && json.asset,
    "the JSON chunk is not a glTF asset",
  );
  const bin = chunks.find((chunk) => chunk.type === 0x004e4942)?.data;
  return { json, bin: bin ?? Buffer.alloc(0) };
}

export function readGlbFile(path) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  need(stat?.isFile(), `not a plain file: ${path}`);
  need(stat.size <= MAX_FILE, "the file is larger than 256 MB");
  return readFileSync(path);
}
