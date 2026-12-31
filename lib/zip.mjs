import { inflateRawSync } from "node:zlib";

const END = Buffer.from([0x50, 0x4b, 0x05, 0x06]);

const METHODS = {
  0: (body) => body,
  8: (body, maxOutputLength) => inflateRawSync(body, { maxOutputLength }),
};

export function zipEntry(data, wanted, maxBytes) {
  const end = data.lastIndexOf(END);
  if (end === -1) throw new Error("the package is not a zip file");
  let at = data.readUInt32LE(end + 16);
  for (let left = data.readUInt16LE(end + 10); left > 0; left -= 1) {
    const length = data.readUInt16LE(at + 28);
    if (data.toString("utf8", at + 46, at + 46 + length) === wanted) {
      const local = data.readUInt32LE(at + 42);
      const start =
        local +
        30 +
        data.readUInt16LE(local + 26) +
        data.readUInt16LE(local + 28);
      const body = data.subarray(start, start + data.readUInt32LE(at + 20));
      return METHODS[data.readUInt16LE(at + 10)](body, maxBytes);
    }
    at += 46 + length + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32);
  }
  throw new Error(`the package has no ${wanted}`);
}
