from mathutils import Vector

PAIR_LIMIT = 3_000_000
DIRECTIONS = (
    Vector((0.5773, 0.5774, 0.5775)),
    Vector((-0.8018, 0.2673, 0.5345)),
    Vector((0.1826, -0.3651, 0.9129)),
)
STEP = 1e-4


def crossings(tree, point, direction):
    total = 0
    origin = point
    while total < 10000:
        hit = tree.ray_cast(origin, direction)
        if hit[0] is None:
            return total
        total += 1
        origin = hit[0] + direction * STEP
    return total


def inside(tree, point):
    votes = sum(crossings(tree, point, way) % 2 for way in DIRECTIONS)
    return votes >= 2


def segment_distance(first, second):
    start_a, end_a = first
    start_b, end_b = second
    along_a = end_a - start_a
    along_b = end_b - start_b
    between = start_a - start_b
    a = along_a.dot(along_a)
    e = along_b.dot(along_b)
    b = along_a.dot(along_b)
    c = along_a.dot(between)
    f = along_b.dot(between)
    determinant = a * e - b * b
    s = 0.0
    if determinant > 1e-12:
        s = min(max((b * f - c * e) / determinant, 0.0), 1.0)
    t = (b * s + f) / e if e > 1e-12 else 0.0
    if t < 0.0 or t > 1.0:
        t = min(max(t, 0.0), 1.0)
        s = min(max((b * t - c) / a, 0.0), 1.0) if a > 1e-12 else 0.0
    return (start_a + along_a * s - (start_b + along_b * t)).length


def boxes(mesh):
    found = []
    for edge in mesh.edges:
        first, second = (vert.co for vert in edge.verts)
        low = tuple(min(first[i], second[i]) for i in range(3))
        high = tuple(max(first[i], second[i]) for i in range(3))
        found.append((low, high, (first, second)))
    return sorted(found, key=lambda item: item[0][0])


def near_edges(first, second, reach):
    others = boxes(second)
    start = 0
    widest = max((high[0] - low[0] for low, high, _ in others), default=0)
    for low, high, edge in boxes(first):
        while start < len(others) and others[start][0][0] < low[0] - reach - widest:
            start += 1
        index = start
        while index < len(others) and others[index][0][0] <= high[0] + reach:
            other_low, other_high, other = others[index]
            index += 1
            if all(
                other_low[i] <= high[i] + reach and other_high[i] >= low[i] - reach
                for i in range(3)
            ):
                yield edge, other


def vertex_distance(first, second):
    return min(
        other["tree"].find_nearest(vert.co)[3]
        for own, other in ((first, second), (second, first))
        for vert in own["mesh"].verts
    )


def closest(first, second, best, reach, limit):
    pairs = near_edges(first["mesh"], second["mesh"], reach)
    for count, (edge, other) in enumerate(pairs):
        if count >= limit:
            return best, False
        best = min(best, segment_distance(edge, other))
    return best, True


def touching(why):
    return {"mm": 0.0, "exact": True, "verified": True, "why": why}


def gap(first, second, clearance=None, limit=None):
    limit = PAIR_LIMIT if limit is None else limit
    if first["tree"].overlap(second["tree"]):
        return touching("the surfaces cross or touch")
    start = vertex_distance(first, second)
    if start <= STEP:
        return touching("the surfaces touch")
    for own, other in ((first, second), (second, first)):
        if any(inside(other["tree"], point) for point in own["seeds"]):
            return touching("one is inside the other")
    best, exact = closest(first, second, start, start, limit)
    verified = exact
    if not exact and clearance is not None and clearance < start:
        best, verified = closest(first, second, best, clearance, limit)
    return {"mm": best, "exact": exact, "verified": verified}
