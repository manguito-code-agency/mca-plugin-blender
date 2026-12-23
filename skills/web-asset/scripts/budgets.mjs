const MIB = 1024 * 1024;

export const BUDGETS = {
  phone: {
    propTriangles: 3000,
    heroTriangles: 15000,
    drawCalls: 100,
    materials: 2,
    textureEdge: 1024,
    textureMemoryBytes: 64 * MIB,
    bytes: MIB,
  },
  desktop: {
    propTriangles: 10000,
    heroTriangles: 30000,
    drawCalls: 300,
    materials: 2,
    textureEdge: 2048,
    textureMemoryBytes: 256 * MIB,
    bytes: 3 * MIB,
  },
};

export function budgetFor(name, overrides = {}) {
  if (!Object.hasOwn(BUDGETS, name)) {
    throw new Error("--budget is phone or desktop");
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (!Object.hasOwn(BUDGETS[name], key) || !(value > 0)) {
      throw new Error(`the budget file has an unknown or bad key: ${key}`);
    }
  }
  return { ...BUDGETS[name], ...overrides };
}

export function judge(report, budget, role = "prop") {
  const edges = report.textures.map((texture) =>
    texture.width ? Math.max(texture.width, texture.height) : Infinity,
  );
  const limit = role === "hero" ? budget.heroTriangles : budget.propTriangles;
  return [
    ["triangles", report.triangles, limit],
    ["drawCalls", report.drawCalls, budget.drawCalls],
    ["materials", report.materials, budget.materials],
    ["textureEdge", Math.max(0, ...edges), budget.textureEdge],
    [
      "textureMemoryBytes",
      report.textureMemoryBytes,
      budget.textureMemoryBytes,
    ],
    ["bytes", report.bytes, budget.bytes],
  ].map(([name, value, max]) => ({
    name,
    value: Number.isFinite(value) ? value : "cannot be measured",
    max,
    ok: value <= max,
  }));
}
