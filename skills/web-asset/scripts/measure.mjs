import { clean } from "../../../lib/text.mjs";
import { need } from "./glb.mjs";
import { inspectImage } from "./images.mjs";

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const NORMAL = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
const LOADERS = {
  EXT_meshopt_compression: "meshopt",
  KHR_meshopt_compression: "meshopt",
  KHR_texture_basisu: "ktx2",
  KHR_draco_mesh_compression: "draco",
};
const MAX_LISTED = 500;
export const MAX_DRAW_CALLS = 100000;
export const MAX_IMAGES = 1024;
const LIMITS = {
  nodes: 100000,
  textures: 4096,
  clips: 1024,
  samplers: 100000,
  extensions: 256,
};

const array = (value) => (Array.isArray(value) ? value : []);

function listed(value, kind) {
  const found = array(value);
  need(found.length <= LIMITS[kind], `more than ${LIMITS[kind]} ${kind}`);
  return found;
}
const count = (value) => Number.isSafeInteger(value) && value >= 0;

function item(json, key, index) {
  const value = count(index) ? array(json[key])[index] : undefined;
  need(value !== null && typeof value === "object", `${key} index is broken`);
  return value;
}

function accessor(json, index) {
  const value = item(json, "accessors", index);
  need(count(value.count), "an accessor count is broken");
  return value;
}

const TRIANGLES = {
  4: (vertices) => Math.floor(vertices / 3),
  5: (vertices) => Math.max(vertices - 2, 0),
  6: (vertices) => Math.max(vertices - 2, 0),
};

function trianglesOf(json, primitive) {
  const source = primitive.indices ?? primitive.attributes?.POSITION;
  return TRIANGLES[primitive.mode ?? 4]?.(accessor(json, source).count) ?? 0;
}

function multiply(a, b) {
  return IDENTITY.map((_, index) => {
    const column = Math.floor(index / 4);
    const row = index % 4;
    return [0, 1, 2, 3].reduce(
      (sum, k) => sum + a[k * 4 + row] * b[column * 4 + k],
      0,
    );
  });
}

function numbers(value, length, fallback) {
  if (value === undefined) return fallback;
  need(
    Array.isArray(value) &&
      value.length === length &&
      value.every(Number.isFinite),
    "a node transform is broken",
  );
  return value;
}

function localMatrix(node) {
  if (node.matrix !== undefined) return numbers(node.matrix, 16);
  const [x, y, z, w] = numbers(node.rotation, 4, [0, 0, 0, 1]);
  const [sx, sy, sz] = numbers(node.scale, 3, [1, 1, 1]);
  const [tx, ty, tz] = numbers(node.translation, 3, [0, 0, 0]);
  return [
    (1 - 2 * (y * y + z * z)) * sx,
    2 * (x * y + z * w) * sx,
    2 * (x * z - y * w) * sx,
    0,
    2 * (x * y - z * w) * sy,
    (1 - 2 * (x * x + z * z)) * sy,
    2 * (y * z + x * w) * sy,
    0,
    2 * (x * z + y * w) * sz,
    2 * (y * z - x * w) * sz,
    (1 - 2 * (x * x + y * y)) * sz,
    0,
    tx,
    ty,
    tz,
    1,
  ];
}

function roots(json) {
  const nodes = listed(json.nodes, "nodes");
  if (array(json.scenes).length > 0) {
    return listed(item(json, "scenes", json.scene ?? 0).nodes, "nodes");
  }
  const children = new Set(
    nodes.flatMap((node) => listed(node?.children, "nodes")),
  );
  return nodes.map((_, index) => index).filter((i) => !children.has(i));
}

function sceneNodes(json) {
  const seen = new Set();
  const found = [];
  const queue = roots(json).map((index) => ({ index, parent: IDENTITY }));
  while (queue.length > 0) {
    const { index, parent } = queue.pop();
    const node = item(json, "nodes", index);
    need(!seen.has(index), "the node hierarchy is not a tree");
    seen.add(index);
    const world = multiply(parent, localMatrix(node));
    found.push({ node, world });
    for (const child of listed(node.children, "nodes")) {
      queue.push({ index: child, parent: world });
    }
  }
  return found;
}

function instancesOf(json, node) {
  const attributes = node.extensions?.EXT_mesh_gpu_instancing?.attributes;
  const first = Object.values(attributes ?? {})[0];
  return first === undefined ? 1 : accessor(json, first).count;
}

function corners(json, primitive) {
  const index = primitive.attributes?.POSITION;
  if (index === undefined) return [];
  const { min, max, normalized, componentType } = accessor(json, index);
  if (!Array.isArray(min) || !Array.isArray(max)) return [];
  const scale = normalized ? 1 / (NORMAL[componentType] ?? 1) : 1;
  const low = numbers(min, 3).map((v) => v * scale);
  const high = numbers(max, 3).map((v) => v * scale);
  return [0, 1, 2, 3, 4, 5, 6, 7].map((bits) =>
    [0, 1, 2].map((axis) => (bits & (1 << axis) ? high : low)[axis]),
  );
}

const apply = (m, [x, y, z]) =>
  [0, 1, 2].map((r) => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]);

const round = (value) => Math.round(value * 10000) / 10000;

function imageBytes(json, bin, image) {
  if (image.bufferView !== undefined) {
    const view = item(json, "bufferViews", image.bufferView);
    const start = view.byteOffset ?? 0;
    need(
      count(start) && count(view.byteLength),
      "a buffer view of an image is broken",
    );
    need(
      view.buffer === 0 && start + view.byteLength <= bin.length,
      "an image lies outside the file",
    );
    return bin.subarray(start, start + view.byteLength);
  }
  const data = /^data:[^,]*;base64,/.exec(String(image.uri));
  return data
    ? Buffer.from(String(image.uri).slice(data[0].length), "base64")
    : null;
}

function imageOf(texture) {
  const extensions = texture?.extensions;
  return (
    extensions?.KHR_texture_basisu?.source ??
    extensions?.EXT_texture_webp?.source ??
    texture?.source
  );
}

function texturesOf(json, bin) {
  const used = new Set(
    listed(json.textures, "textures")
      .map(imageOf)
      .filter((index) => index !== undefined),
  );
  need(used.size <= MAX_IMAGES, `more than ${MAX_IMAGES} images`);
  const seen = new Map();
  const inspect = (image) => {
    const key = image.bufferView ?? image;
    if (!seen.has(key)) {
      const bytes = imageBytes(json, bin, image);
      seen.set(key, bytes && { bytes: bytes.length, ...inspectImage(bytes) });
    }
    return seen.get(key);
  };
  return [...used].map((index) => {
    const image = item(json, "images", index);
    const name = clean(image.name ?? `image ${index}`, 80);
    const found = inspect(image);
    return found
      ? { name, ...found }
      : { name, type: "external", width: null, height: null };
  });
}

function clipsOf(json) {
  let samplers = 0;
  return listed(json.animations, "clips").map((animation, index) => {
    const own = listed(animation?.samplers, "samplers");
    samplers += own.length;
    need(samplers <= LIMITS.samplers, `more than ${LIMITS.samplers} samplers`);
    const ends = own.map(
      (sampler) => accessor(json, sampler?.input).max?.[0] ?? 0,
    );
    return {
      name: clean(animation?.name ?? `clip ${index}`, 80),
      seconds: round(ends.reduce((most, end) => Math.max(most, end), 0)),
    };
  });
}

export function measure(json, bin) {
  let triangles = 0;
  let drawCalls = 0;
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  const placed = sceneNodes(json);
  for (const { node, world } of placed) {
    if (node.mesh === undefined) continue;
    const times = instancesOf(json, node);
    for (const primitive of array(item(json, "meshes", node.mesh).primitives)) {
      need(primitive && typeof primitive === "object", "a primitive is broken");
      triangles += trianglesOf(json, primitive) * times;
      drawCalls += 1;
      need(
        drawCalls <= MAX_DRAW_CALLS,
        `more than ${MAX_DRAW_CALLS} draw calls`,
      );
      const placedBy = node.skin === undefined ? world : IDENTITY;
      for (const corner of corners(json, primitive)) {
        apply(placedBy, corner).forEach((value, axis) => {
          low[axis] = Math.min(low[axis], value);
          high[axis] = Math.max(high[axis], value);
        });
      }
    }
  }
  const textures = texturesOf(json, bin);
  const extensions = listed(json.extensionsUsed, "extensions").map((name) =>
    clean(name, 80),
  );
  return {
    triangles,
    drawCalls,
    materials: array(json.materials).length,
    textures,
    textureMemoryBytes: textures.reduce(
      (sum, texture) => sum + (texture.memoryBytes ?? 0),
      0,
    ),
    sizeMetres: low.every(Number.isFinite)
      ? high.map((value, axis) => round(value - low[axis]))
      : null,
    nodes: placed
      .filter(({ node }) => node.name)
      .slice(0, MAX_LISTED)
      .map(({ node, world }) => ({
        name: clean(node.name, 80),
        pivot: [world[12], world[13], world[14]].map(round),
      })),
    clips: clipsOf(json),
    extensions,
    loaders: [
      ...new Set(
        extensions
          .filter((name) => Object.hasOwn(LOADERS, name))
          .map((name) => LOADERS[name]),
      ),
    ],
  };
}
