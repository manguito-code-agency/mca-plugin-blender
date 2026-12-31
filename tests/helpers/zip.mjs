import { deflateRawSync } from "node:zlib";

const record = (size, fields) => {
  const bytes = Buffer.alloc(size);
  for (const [at, value, width] of fields) bytes.writeUIntLE(value, at, width);
  return bytes;
};

export function zip(files) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [path, content] of Object.entries(files)) {
    const name = Buffer.from(path);
    const body = deflateRawSync(content);
    const local = record(30, [
      [0, 0x04034b50, 4],
      [8, 8, 2],
      [18, body.length, 4],
      [26, name.length, 2],
    ]);
    central.push(
      record(46, [
        [0, 0x02014b50, 4],
        [10, 8, 2],
        [20, body.length, 4],
        [28, name.length, 2],
        [42, offset, 4],
      ]),
      name,
    );
    locals.push(local, name, body);
    offset += local.length + name.length + body.length;
  }
  const directory = Buffer.concat(central);
  const end = record(22, [
    [0, 0x06054b50, 4],
    [10, Object.keys(files).length, 2],
    [12, directory.length, 4],
    [16, offset, 4],
  ]);
  return Buffer.concat([...locals, directory, end]);
}
