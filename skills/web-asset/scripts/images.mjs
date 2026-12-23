const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const JPEG_STEPS = 4096;
const KTX2 = Buffer.from([
  0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 13, 10, 26, 10,
]);

function jpeg(data) {
  let at = 2;
  for (let step = 0; step < JPEG_STEPS; step += 1) {
    if (at + 9 >= data.length || data[at] !== 0xff) break;
    const marker = data[at + 1];
    const frame = marker >= 0xc0 && marker <= 0xcf;
    if (frame && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return [data.readUInt16BE(at + 7), data.readUInt16BE(at + 5)];
    }
    at += marker === 0xff ? 1 : 2 + data.readUInt16BE(at + 2);
  }
  return null;
}

const WEBP = {
  "VP8 ": (data) => [
    data.readUInt16LE(26) & 0x3fff,
    data.readUInt16LE(28) & 0x3fff,
  ],
  VP8L: (data) => {
    const bits = data.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
  },
  VP8X: (data) => [data.readUIntLE(24, 3) + 1, data.readUIntLE(27, 3) + 1],
};

const FORMATS = [
  {
    type: "png",
    is: (data) => data.subarray(0, 8).equals(PNG),
    size: (data) => [data.readUInt32BE(16), data.readUInt32BE(20)],
  },
  {
    type: "jpeg",
    is: (data) => data[0] === 0xff && data[1] === 0xd8,
    size: jpeg,
  },
  {
    type: "webp",
    is: (data) => data.toString("latin1", 8, 12) === "WEBP",
    size: (data) => WEBP[data.toString("latin1", 12, 16)]?.(data) ?? null,
  },
  {
    type: "ktx2",
    is: (data) => data.subarray(0, 12).equals(KTX2),
    size: (data) => [data.readUInt32LE(20), data.readUInt32LE(24)],
    bytesPerPixel: 1,
  },
];

export function inspectImage(data) {
  const format = FORMATS.find((entry) => entry.is(data));
  if (!format) return { type: "unknown", width: null, height: null };
  let size = null;
  try {
    size = format.size(data);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
  }
  const [width, height] = size ?? [null, null];
  return {
    type: format.type,
    width,
    height,
    memoryBytes: width
      ? Math.round((width * height * (format.bytesPerPixel ?? 4) * 4) / 3)
      : null,
  };
}
