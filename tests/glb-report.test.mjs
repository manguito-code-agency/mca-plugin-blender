import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { main, report } from "../skills/web-asset/scripts/glb-report.mjs";
import { parseGlb } from "../skills/web-asset/scripts/glb.mjs";
import { chunk, container, crate, glb, png } from "./helpers/glb.mjs";
import { lines, put, scratch } from "./helpers/scratch.mjs";

const folder = scratch();
const file = (name, data) => put(folder, name, data);

test("measures a small asset", () => {
  const found = report(file("crate.glb", crate()));
  assert.equal(found.triangles, 24);
  assert.equal(found.drawCalls, 2);
  assert.equal(found.materials, 1);
  assert.deepEqual(found.sizeMetres, [1, 2, 1]);
  assert.deepEqual(found.clips, [{ name: "open", seconds: 1.5 }]);
  assert.deepEqual(found.nodes.map((node) => node.name).sort(), [
    "crate",
    "lid",
  ]);
  assert.deepEqual(
    found.nodes.find((node) => node.name === "lid").pivot,
    [0, 1, 0],
  );
  const [wood] = found.textures;
  assert.deepEqual([wood.type, wood.width, wood.height], ["png", 512, 512]);
  assert.equal(found.textureMemoryBytes, Math.round((512 * 512 * 16) / 3));
});

test("counts instances and names the loaders a page needs", () => {
  const extra = {
    nodes: [
      {
        mesh: 0,
        extensions: {
          EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: 2 } },
        },
      },
    ],
    extensionsUsed: [
      "EXT_meshopt_compression",
      "KHR_texture_basisu",
      "KHR_draco_mesh_compression",
    ],
  };
  const found = report(file("many.glb", crate({ extra })));
  assert.equal(found.triangles, 24);
  assert.equal(found.drawCalls, 1);
  assert.deepEqual(found.loaders, ["meshopt", "ktx2", "draco"]);
});

const budgets = [
  ["inside the phone budget", {}, "phone", "prop", 0, []],
  [
    "too many triangles",
    { triangles: 2000 },
    "phone",
    "prop",
    1,
    ["triangles"],
  ],
  ["a hero may hold more", { triangles: 2000 }, "phone", "hero", 0, []],
  ["desktop holds more", { triangles: 2000 }, "desktop", "prop", 0, []],
  [
    "a large texture",
    { edge: 4096 },
    "phone",
    "prop",
    1,
    ["textureEdge", "textureMemoryBytes"],
  ],
  [
    "a texture outside the file",
    { extra: { images: [{ uri: "../../secret.png" }] } },
    "phone",
    "prop",
    1,
    ["textureEdge"],
  ],
];

for (const [name, shape, budget, role, code, misses] of budgets) {
  test(`budget: ${name}`, () => {
    const { found, out } = lines();
    const path = file("budget.glb", crate(shape));
    assert.equal(main([path, "--budget", budget, "--role", role], out), code);
    const failed = JSON.parse(found[0]).checks.filter((check) => !check.ok);
    assert.deepEqual(
      failed.map((check) => check.name),
      misses,
    );
  });
}

test("the project's own budget wins", () => {
  const path = file("own.glb", crate());
  const own = file("budget.json", JSON.stringify({ propTriangles: 10 }));
  const args = [path, "--budget", "phone", "--budget-file", own];
  assert.equal(main(args, lines().out), 1);
});

test("writes the handover file with the notes", () => {
  const path = file("hand.glb", crate());
  const notes = file(
    "notes.json",
    JSON.stringify({
      nodes: [{ name: "lid", purpose: "opens" }],
      clips: [{ name: "open", loop: false }],
      alt: "A small wooden crate",
    }),
  );
  const out = join(folder, "hand.asset.json");
  main([path, "--handover", out, "--notes", notes], lines().out);
  const asset = JSON.parse(readFileSync(out, "utf8"));
  assert.equal(asset.file, "hand.glb");
  assert.equal(
    asset.nodes.find((node) => node.name === "lid").purpose,
    "opens",
  );
  assert.equal(asset.clips[0].loop, false);
  assert.equal(asset.alt, "A small wooden crate");
  assert.deepEqual(asset.sources, []);
});

const good = crate();
const json = (value) => glb({ asset: { version: "2.0" }, ...value });
const edit = (change) => {
  const copy = Buffer.from(good);
  change(copy);
  return copy;
};

const hostile = [
  ["an empty file", Buffer.alloc(0)],
  ["not a GLB", Buffer.alloc(40, 1)],
  ["cut off", good.subarray(0, good.length - 8)],
  ["a wrong version", edit((copy) => copy.writeUInt32LE(1, 4))],
  ["a chunk longer than the file", edit((copy) => copy.writeUInt32LE(1e9, 12))],
  ["binary first", container(chunk(0x004e4942, Buffer.alloc(8), 0))],
  ["bad JSON", container(chunk(0x4e4f534a, Buffer.from("{nope"), 32))],
  [
    "deeply nested JSON",
    container(chunk(0x4e4f534a, Buffer.from("[".repeat(500000)), 32)),
  ],
  [
    "a node loop",
    json({ scenes: [{ nodes: [0] }], nodes: [{ children: [0] }] }),
  ],
  ["a missing node", json({ scenes: [{ nodes: [7] }] })],
  ["a named index", json({ scenes: [{ nodes: ["__proto__"] }], nodes: [] })],
  [
    "a negative count",
    crate({
      extra: { accessors: [{ count: 8 }, { count: -3 }, { count: 1 }] },
    }),
  ],
  [
    "an image outside the file",
    crate({ extra: { bufferViews: [{ buffer: 0, byteLength: 1e9 }] } }),
  ],
  ["a broken transform", json({ nodes: [{ scale: ["a", 1, 1] }] })],
];

hostile.push(
  [
    "too many draw calls",
    json({
      scenes: [{ nodes: [...Array(400).keys()] }],
      nodes: Array(400).fill({ mesh: 0 }),
      meshes: [
        { primitives: Array(300).fill({ attributes: { POSITION: 0 } }) },
      ],
      accessors: [{ count: 3 }],
    }),
  ],
  [
    "too many images",
    json({
      textures: [...Array(1100).keys()].map((source) => ({ source })),
      images: Array(1100).fill({ uri: "a.png" }),
    }),
  ],
);

const many = (length, value = {}) => Array(length).fill(value);

const crowded = [
  ["nodes", json({ nodes: many(100001) })],
  ["children", json({ nodes: [{ children: many(100001, 0) }] })],
  ["scene entries", json({ scenes: [{ nodes: many(100001, 0) }] })],
  ["clips", json({ animations: many(1025) })],
  ["samplers", json({ animations: [{ samplers: many(100001) }] })],
  ["extensions", json({ extensionsUsed: many(257, "x") })],
  ["textures", json({ textures: many(4097) })],
];

for (const [name, data] of crowded) {
  test(`refuses a file with too many ${name}`, () => {
    const { found, out } = lines();
    assert.equal(main([file("big.glb", data)], out), 2);
    assert.match(found[0], /^Cannot report: more than \d+ /);
  });
}

for (const [name, data] of hostile) {
  test(`refuses ${name}`, () => {
    const { found, out } = lines();
    assert.equal(main([file("bad.glb", data)], out), 2);
    assert.match(found[0], /^Cannot report: /);
  });
}

test("cleans text from the file", () => {
  const extra = { nodes: [{ name: "a\u001b[31m\u202eb", mesh: 0 }] };
  const found = report(file("name.glb", crate({ extra })));
  assert.equal(found.nodes[0].name, "a[31mb");
});

test("a cut-off picture has no size", () => {
  const extra = {
    images: [
      { uri: `data:image/png;base64,${png(8, 8).toString("base64", 0, 12)}` },
    ],
  };
  const found = report(file("short.glb", crate({ extra })));
  assert.equal(found.textures[0].width, null);
});

function jpeg(width, height) {
  const data = Buffer.alloc(24);
  data.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08]);
  data.writeUInt16BE(height, 7);
  data.writeUInt16BE(width, 9);
  return data;
}

function webp(width, height) {
  const data = Buffer.alloc(30);
  data.write("RIFF", 0);
  data.write("WEBPVP8X", 8);
  data.writeUIntLE(width - 1, 24, 3);
  data.writeUIntLE(height - 1, 27, 3);
  return data;
}

function ktx2(width, height) {
  const data = Buffer.alloc(48);
  data.set([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 13, 10, 26, 10]);
  data.writeUInt32LE(width, 20);
  data.writeUInt32LE(height, 24);
  return data;
}

const uri = (type, data) =>
  `data:image/${type};base64,${data.toString("base64")}`;

const readers = [
  ["jpeg", jpeg(300, 200)],
  ["webp", webp(300, 200)],
  ["ktx2", ktx2(300, 200)],
];

for (const [type, data] of readers) {
  test(`reads the size of a ${type} picture`, () => {
    const extra = { images: [{ uri: uri(type, data) }] };
    const [found] = report(file(`${type}.glb`, crate({ extra }))).textures;
    assert.deepEqual([found.type, found.width, found.height], [type, 300, 200]);
  });
}

const fallbacks = [
  ["KHR_texture_basisu", "ktx2", ktx2(512, 512)],
  ["EXT_texture_webp", "webp", webp(512, 512)],
];

for (const [extension, type, data] of fallbacks) {
  test(`counts one image when ${extension} has a fallback`, () => {
    const extra = {
      textures: [{ source: 1, extensions: { [extension]: { source: 0 } } }],
      images: [{ uri: uri(type, data) }, { uri: uri("png", png(512, 512)) }],
    };
    const found = report(file("two.glb", crate({ extra })));
    assert.deepEqual(
      found.textures.map((texture) => texture.type),
      [type],
    );
  });
}

test("ignores the node transform of a skinned mesh", () => {
  const extra = {
    nodes: [{ name: "body", mesh: 0, skin: 0, scale: [5, 5, 5] }],
  };
  const found = report(file("skin.glb", crate({ extra })));
  assert.deepEqual(found.sizeMetres, [1, 1, 1]);
});

test("an extension named like a built-in adds no loader", () => {
  const extra = { extensionsUsed: ["constructor", "toString"] };
  assert.deepEqual(report(file("x.glb", crate({ extra }))).loaders, []);
});

test("stops reading after the two chunks", () => {
  const trailing = Buffer.alloc(8);
  trailing.writeUInt32LE(1e9, 0);
  const data = container(
    chunk(0x4e4f534a, Buffer.from('{"asset":{"version":"2.0"}}'), 32),
    chunk(0x004e4942, Buffer.alloc(4), 0),
    trailing,
  );
  assert.equal(parseGlb(data).bin.length, 4);
});

test("names the notes that match nothing", () => {
  const path = file("notes.glb", crate());
  const notes = file(
    "typo.json",
    JSON.stringify({ nodes: [{ name: "lidd" }], clips: [{ name: "open" }] }),
  );
  const { found, out } = lines();
  const to = join(folder, "typo.asset.json");
  main([path, "--handover", to, "--notes", notes], out);
  assert.deepEqual(JSON.parse(found[0]).unmatchedNotes, ["nodes: lidd"]);
});

test("never writes the handover over a file", () => {
  const path = file("keep.glb", crate());
  const kept = file("keep.asset.json", "mine");
  assert.equal(main([path, "--handover", kept], lines().out), 2);
  assert.equal(readFileSync(kept, "utf8"), "mine");
});
