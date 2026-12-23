export function png(width, height) {
  const data = Buffer.alloc(33);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(data);
  data.writeUInt32BE(13, 8);
  data.write("IHDR", 12);
  data.writeUInt32BE(width, 16);
  data.writeUInt32BE(height, 20);
  return data;
}

export function chunk(type, data, fill) {
  const pad = (4 - (data.length % 4)) % 4;
  const body = Buffer.concat([data, Buffer.alloc(pad, fill)]);
  const head = Buffer.alloc(8);
  head.writeUInt32LE(body.length, 0);
  head.writeUInt32LE(type, 4);
  return Buffer.concat([head, body]);
}

export function container(...chunks) {
  const body = Buffer.concat(chunks);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + body.length, 8);
  return Buffer.concat([head, body]);
}

export function glb(json, bin) {
  const chunks = [chunk(0x4e4f534a, Buffer.from(JSON.stringify(json)), 32)];
  if (bin) chunks.push(chunk(0x004e4942, bin, 0));
  return container(...chunks);
}

export function crate({ triangles = 12, edge = 512, extra = {} } = {}) {
  const image = png(edge, edge);
  const json = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      { name: "crate", mesh: 0, children: [1] },
      { name: "lid", mesh: 0, translation: [0, 1, 0] },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [
      { count: 8, min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
      { count: triangles * 3 },
      { count: 2, max: [1.5] },
    ],
    materials: [{}],
    textures: [{ source: 0 }],
    images: [{ name: "wood", bufferView: 0 }],
    bufferViews: [{ buffer: 0, byteLength: image.length }],
    animations: [{ name: "open", samplers: [{ input: 2 }] }],
    ...extra,
  };
  return glb(json, image);
}
