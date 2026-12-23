import math
import os
import random
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from mathutils.bvhtree import BVHTree

import _blender_mesh as blender_mesh
import _gaps

EPSILON = 1e-3
TOLERANCE = 5e-3
BED_CONTACT = 0.05
NEAR_PARALLEL = -0.9
SLANTED = -0.1
THIN_AREA = 4.0
SAMPLE_AREA = 0.25
MAX_SAMPLES = 400000
MOSTLY = 0.5
NOT_PROVEN = [
    "that the part is strong enough",
    "that no thinner spot lies between the sampled points",
    "that supports come off cleanly",
    "that parts fit on your printer; only a test print shows it",
    "that it sticks to the bed and prints well",
]


def options():
    parser = blender_mesh.parser_for("print_check.py")
    parser.add_argument("--bed", default="220,220,250")
    parser.add_argument("--nozzle", type=float, default=0.4)
    parser.add_argument("--min-wall", type=float)
    parser.add_argument("--overhang", type=float, default=45.0)
    parser.add_argument("--min-gap", type=float)
    parser.add_argument("--fit-only", action="store_true")
    parser.add_argument("--out")
    found = blender_mesh.arguments(parser)
    blender_mesh.absolute("--out", found.out)
    if found.fit_only and found.min_gap is None:
        parser.error("--fit-only needs --min-gap, the clearance in mm")
    found.bed = [float(value) for value in found.bed.split(",")]
    if len(found.bed) != 3 or min(found.bed) <= 0:
        parser.error("--bed is three sizes in mm, like 220,220,250")
    if found.min_wall is None:
        found.min_wall = 2 * found.nozzle
    return found


def shells(mesh):
    seen = set()
    for start in mesh.verts:
        if start in seen:
            continue
        faces = set()
        stack = [start]
        seen.add(start)
        while stack:
            vertex = stack.pop()
            faces.update(vertex.link_faces)
            for edge in vertex.link_edges:
                other = edge.other_vert(vertex)
                if other not in seen:
                    seen.add(other)
                    stack.append(other)
        yield faces


def signed_volume(faces):
    total = 0.0
    for face in faces:
        first, second, third = (loop.vert.co for loop in face.loops)
        total += first.dot(second.cross(third))
    return total / 6


def solidity(mesh):
    open_edges = sum(1 for edge in mesh.edges if len(edge.link_faces) != 2)
    flipped = sum(
        1 for edge in mesh.edges
        if len(edge.link_faces) == 2 and not edge.is_contiguous
    )
    volume = mesh.calc_volume(signed=True)
    return {
        "openEdges": open_edges,
        "flippedEdges": flipped,
        "volumeMm3": round(volume, 2),
        "closed": open_edges == 0 and flipped == 0 and volume > 0,
    }


def samples(mesh, spacing):
    for face in mesh.faces:
        first, second, third = (loop.vert.co for loop in face.loops)
        area = face.calc_area()
        steps = max(1, math.ceil(math.sqrt(area / spacing)))
        along, across = (second - first) / steps, (third - first) / steps
        for row in range(steps):
            for column in range(steps - row):
                shifts = [1 / 3, 2 / 3] if column < steps - row - 1 else [1 / 3]
                for shift in shifts:
                    point = first + along * (row + shift) + across * (column + shift)
                    yield face, point, area / steps ** 2
        for corner in (first, second, third):
            yield face, corner.lerp(face.calc_center_median(), 0.02), 0.0


def walls(mesh, tree, minimum, volume):
    area = sum(face.calc_area() for face in mesh.faces)
    spacing = max(SAMPLE_AREA, area / MAX_SAMPLES)
    wall = taper = None
    thin_area = slanted_area = 0.0
    measured = False
    for face, point, weight in samples(mesh, spacing):
        direction = -face.normal
        hit = tree.ray_cast(point + direction * EPSILON, direction)
        if hit[0] is None:
            continue
        measured = True
        facing = hit[1].dot(face.normal)
        if facing > SLANTED:
            continue
        found = (hit[3] + EPSILON, point)
        thin = found[0] < minimum - TOLERANCE
        if facing <= NEAR_PARALLEL:
            thin_area += weight if thin else 0.0
            if wall is None or found[0] < wall[0]:
                wall = found
        elif thin:
            slanted_area += weight
            if taper is None or found[0] < taper[0]:
                taper = found
    if not measured:
        return {"measured": False}
    return {
        "measured": True,
        **spot("thinnest", wall),
        **spot("taper", taper),
        "thinAreaMm2": round(thin_area, 2),
        "taperAreaMm2": round(slanted_area, 2),
        "thinShare": round((thin_area + slanted_area) / area, 3),
        "meanThicknessMm": round(2 * volume / area, 3),
        "sampleAreaMm2": round(spacing, 3),
    }


def spot(name, found):
    if found is None:
        return {name + "Mm": None, name + "AtMm": None}
    return {
        name + "Mm": round(found[0], 3),
        name + "AtMm": [round(value, 2) for value in found[1]],
    }


def resting(face, floor):
    return all(vertex.co.z <= floor + BED_CONTACT for vertex in face.verts)


def overhang(mesh, threshold):
    floor = min(vertex.co.z for vertex in mesh.verts)
    total = steep = contact = 0.0
    for face in mesh.faces:
        area = face.calc_area()
        total += area
        down = -face.normal.z
        if resting(face, floor):
            if down > 0.99:
                contact += area
            continue
        if down > 0 and math.degrees(math.asin(min(down, 1.0))) > threshold + 0.01:
            steep += area
    return {
        "overhangShare": round(steep / total, 4),
        "overhangAreaMm2": round(steep, 2),
        "bedContactMm2": round(contact, 2),
    }


def fits(size, bed):
    flat = sorted(size[:2])
    room = sorted(bed[:2])
    return (
        flat[0] <= room[0] + TOLERANCE
        and flat[1] <= room[1] + TOLERANCE
        and size[2] <= bed[2] + TOLERANCE
    )


def inspect(part, settings):
    mesh = part["mesh"]
    size = blender_mesh.size_of(vertex.co for vertex in mesh.verts)
    facts = {"name": part["name"], "sizeMm": size, "fitsBed": fits(size, settings.bed)}
    facts.update(solidity(mesh))
    volumes = [signed_volume(faces) for faces in shells(mesh)]
    facts["loosePieces"] = sum(1 for volume in volumes if volume >= 0)
    facts["sealedCavities"] = sum(1 for volume in volumes if volume < 0)
    facts["walls"] = (
        walls(mesh, part["tree"], settings.min_wall, facts["volumeMm3"])
        if facts["closed"]
        else {"measured": False}
    )
    facts.update(overhang(mesh, settings.overhang))
    return facts


def mostly_thin(wall, minimum):
    return (
        wall["measured"]
        and wall["thinAreaMm2"] <= THIN_AREA
        and wall["thinShare"] > MOSTLY
        and wall["meanThicknessMm"] < minimum - TOLERANCE
    )


def problems(facts, settings):
    name = facts["name"]
    wall = facts["walls"]
    minimum = str(settings.min_wall) + " mm"
    rules = [
        (not facts["fitsBed"], "does not fit the bed"),
        (not facts["closed"], "is not a closed solid"),
        (facts["loosePieces"] > 1, "has loose pieces"),
        (not wall["measured"], "walls were not measured"),
        (
            wall["measured"] and wall["thinAreaMm2"] > THIN_AREA,
            "has walls under " + minimum + ", "
            + str(wall.get("thinAreaMm2")) + " mm2 of surface",
        ),
        (
            mostly_thin(wall, settings.min_wall),
            "is thin over most of its surface, "
            + str(round(100 * wall.get("thinShare", 0))) + "% under " + minimum,
        ),
        (facts["bedContactMm2"] <= 0, "has no flat contact with the bed"),
    ]
    return [name + " " + why for broken, why in rules if broken]


def wall_warnings(name, wall, minimum):
    if not wall["measured"]:
        return []
    found = []
    thinnest = wall["thinnestMm"]
    small = wall["thinAreaMm2"] <= THIN_AREA
    if small and thinnest is not None and thinnest < minimum - TOLERANCE:
        found.append(
            name + " has a small spot " + str(thinnest) + " mm thick, "
            + str(wall["thinAreaMm2"]) + " mm2 of surface, at "
            + str(wall["thinnestAtMm"])
        )
    if wall["taperMm"] is not None:
        found.append(
            name + " tapers to under " + str(minimum) + " mm: "
            + str(wall["taperAreaMm2"]) + " mm2 of slanted surface, down to "
            + str(wall["taperMm"]) + " mm at " + str(wall["taperAtMm"])
        )
    return found


def warnings(facts, settings):
    name = facts["name"]
    found = wall_warnings(name, facts["walls"], settings.min_wall)
    if facts["overhangShare"] > 0:
        found.append(name + " will probably need supports")
    if facts["sealedCavities"] > 0:
        found.append(name + " has a sealed hollow inside")
    return found


def seeds(mesh):
    return [next(iter(faces)).verts[0].co.copy() for faces in shells(mesh) if faces]


def gap_problem(names, result, minimum):
    pair = names[0] + " and " + names[1]
    if minimum is not None and result["mm"] < minimum - TOLERANCE:
        return [pair + " are closer than " + str(minimum) + " mm"]
    if not result["verified"]:
        return [pair + ": the gap could not be verified, too many edges"]
    return []


def gap_warning(names, result, minimum):
    if result["exact"] or not result["verified"] or minimum is None:
        return []
    return [
        names[0] + " and " + names[1] + ": at least " + str(minimum)
        + " mm apart; the measured " + str(round(result["mm"], 3))
        + " is only an upper bound"
    ]


def main():
    settings = options()
    parts = []
    for item in blender_mesh.chosen(settings.objects):
        mesh = blender_mesh.world_mesh(item)
        parts.append({
            "name": item.name,
            "mesh": mesh,
            "tree": BVHTree.FromBMesh(mesh),
            "seeds": seeds(mesh),
        })
    skipped = blender_mesh.left_out()
    facts = [] if settings.fit_only else [inspect(part, settings) for part in parts]
    failed = [text for entry in facts for text in problems(entry, settings)]
    warned = [text for entry in facts for text in warnings(entry, settings)]
    if skipped:
        warned.append("not checked, not meshes or instances: " + ", ".join(skipped))
    gaps = []
    for index, first in enumerate(parts):
        for second in parts[index + 1:]:
            names = [first["name"], second["name"]]
            result = _gaps.gap(first, second, settings.min_gap)
            failed += gap_problem(names, result, settings.min_gap)
            warned += gap_warning(names, result, settings.min_gap)
            gaps.append({**result, "between": names, "mm": round(result["mm"], 3)})
    if settings.fit_only and not gaps:
        failed.append("a fit check needs at least two parts")
    blender_mesh.emit("PRINT_REPORT", {
        "settings": {
            "bedMm": settings.bed,
            "nozzleMm": settings.nozzle,
            "minWallMm": settings.min_wall,
            "overhangDegrees": settings.overhang,
            "minGapMm": settings.min_gap,
        },
        "parts": facts,
        "gaps": gaps,
        "failed": failed,
        "warnings": warned,
        "notProven": NOT_PROVEN,
    }, settings.out)
    if failed:
        sys.exit(1)


main()
