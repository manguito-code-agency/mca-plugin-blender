import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

OUT = sys.argv[sys.argv.index("--") + 1]


def add(name, mesh):
    data = bpy.data.meshes.new(name)
    mesh.to_mesh(data)
    mesh.free()
    item = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(item)
    return item


def box(name, size, centre=(0, 0, 0), drop_top=False):
    mesh = bmesh.new()
    bmesh.ops.create_cube(mesh, size=1)
    mesh.transform(Matrix.Diagonal((*[v / 1000 for v in size], 1)))
    mesh.transform(Matrix.Translation(Vector(centre) / 1000))
    if drop_top:
        mesh.normal_update()
        top = [face for face in mesh.faces if face.normal.z > 0.9]
        bmesh.ops.delete(mesh, geom=top, context="FACES_ONLY")
    return add(name, mesh)


def shell(name, outer, wall):
    mesh = bmesh.new()
    for size, flip in ((outer, False), (outer - 2 * wall, True)):
        part = bmesh.ops.create_cube(mesh, size=size / 1000)
        if flip:
            faces = {face for vert in part["verts"] for face in vert.link_faces}
            bmesh.ops.reverse_faces(mesh, faces=list(faces))
    return add(name, mesh)


def profile(name, points, depth):
    mesh = bmesh.new()
    verts = [mesh.verts.new((x / 1000, 0, z / 1000)) for x, z in points]
    face = mesh.faces.new(verts)
    moved = bmesh.ops.extrude_face_region(mesh, geom=[face])
    new = [item for item in moved["geom"] if isinstance(item, bmesh.types.BMVert)]
    bmesh.ops.translate(mesh, verts=new, vec=(0, depth / 1000, 0))
    bmesh.ops.recalc_face_normals(mesh, faces=mesh.faces[:])
    return add(name, mesh)


def cone(name, top):
    mesh = bmesh.new()
    bmesh.ops.create_cone(
        mesh, cap_ends=True, segments=32,
        radius1=0.01, radius2=top / 1000, depth=0.02,
    )
    mesh.transform(Matrix.Translation((0, 0, 0.01)))
    bmesh.ops.remove_doubles(mesh, verts=mesh.verts[:], dist=1e-7)
    return add(name, mesh)


def in_millimetres():
    bpy.context.scene.unit_settings.scale_length = 0.001
    parent = bpy.data.objects.new("turned", None)
    bpy.context.scene.collection.objects.link(parent)
    parent.rotation_euler = (0, 0, 1.5707963)
    item = box("parented", (10000, 16000, 20000), (0, 0, 10000))
    item.parent = parent
    item.modifiers.new("soft", "BEVEL").width = 1


def words():
    box("cube", (20, 20, 20), (0, 0, 10)).hide_select = True
    copies()
    curve = bpy.data.curves.new("label", "FONT")
    bpy.context.scene.collection.objects.link(
        bpy.data.objects.new("label", curve)
    )


CUP = [(0, 0), (14.6, 0), (14.6, 12), (12.6, 12), (12.6, 2), (2, 2), (2, 12), (0, 12)]
def fin(height):
    top = 20 + height
    return [
        (0, 0), (40, 0), (40, 20), (20.4, 20), (20.4, top),
        (20, top), (20, 20), (0, 20),
    ]


def point(name, radius, height, segments=32):
    mesh = bmesh.new()
    bmesh.ops.create_cone(
        mesh, cap_ends=True, segments=segments,
        radius1=radius / 1000, radius2=0, depth=height / 1000,
    )
    mesh.transform(Matrix.Translation((0, 0, height / 2000)))
    bmesh.ops.remove_doubles(mesh, verts=mesh.verts[:], dist=1e-7)
    return add(name, mesh)


def ridge(name, angle, height):
    half = height * math.tan(math.radians(angle / 2))
    return profile(name, [(0, 0), (2 * half, 0), (half, height)], 20)


def ring(name, radius, wall, depth, segments=48):
    mesh = bmesh.new()
    loops = []
    for size, z in ((radius, 0), (radius, depth), (radius - wall, depth), (radius - wall, 0)):
        loops.append([
            mesh.verts.new((
                size / 1000 * math.cos(2 * math.pi * step / segments),
                size / 1000 * math.sin(2 * math.pi * step / segments),
                z / 1000,
            ))
            for step in range(segments)
        ])
    for index, first in enumerate(loops):
        second = loops[(index + 1) % len(loops)]
        for step in range(segments):
            after = (step + 1) % segments
            mesh.faces.new((first[step], first[after], second[after], second[step]))
    bmesh.ops.recalc_face_normals(mesh, faces=mesh.faces[:])
    return add(name, mesh)


def ball(name, radius, wall):
    mesh = bmesh.new()
    for size, flip in ((radius, False), (radius - wall, True)):
        part = bmesh.ops.create_icosphere(mesh, subdivisions=3, radius=size / 1000)
        if flip:
            faces = {face for vert in part["verts"] for face in vert.link_faces}
            bmesh.ops.reverse_faces(mesh, faces=list(faces))
    return add(name, mesh)


def skinned(name, side, skin):
    mesh = bmesh.new()
    pocket = Vector((0, 0, side - skin - 2.5))
    for size, centre, flip in (
        ((side, side, side), Vector((0, 0, side / 2)), False),
        ((10, 10, 5), pocket, True),
    ):
        part = bmesh.ops.create_cube(mesh, size=1)
        verts = part["verts"]
        for vert in verts:
            vert.co = Vector(
                (vert.co[i] * size[i] + centre[i]) / 1000 for i in range(3)
            )
        if flip:
            faces = {face for vert in verts for face in vert.link_faces}
            bmesh.ops.reverse_faces(mesh, faces=list(faces))
    return add(name, mesh)


def chamfered(name):
    mesh = bmesh.new()
    bmesh.ops.create_cube(mesh, size=0.02)
    bmesh.ops.bevel(
        mesh, geom=mesh.edges[:], offset=0.003, segments=1, affect="EDGES"
    )
    return add(name, mesh)


def tetrahedron(name, side):
    mesh = bmesh.new()
    corners = [(1, 1, 1), (-1, -1, 1), (-1, 1, -1), (1, -1, -1)]
    verts = [mesh.verts.new(Vector(c) * side / 2000) for c in corners]
    for first, second, third in ((0, 1, 2), (0, 3, 1), (0, 2, 3), (1, 3, 2)):
        mesh.faces.new((verts[first], verts[second], verts[third]))
    bmesh.ops.recalc_face_normals(mesh, faces=mesh.faces[:])
    return add(name, mesh)


def rod(sides):
    radius = 0.35
    mesh = bmesh.new()
    bmesh.ops.create_cone(
        mesh, cap_ends=True, segments=sides,
        radius1=radius / 1000, radius2=radius / 1000, depth=0.03,
    )
    mesh.transform(Matrix.Translation((0, 0, 0.015)))
    return add(f"rod {sides}", mesh)


def textured(name, angle, rise=0.2, base=0.2, width=40):
    half = rise * math.tan(math.radians(angle / 2))
    count = int(width / (2 * half))
    top = []
    for index in range(count):
        start = index * 2 * half
        top += [(start, base), (start + half, base + rise)]
    end = count * 2 * half
    top.append((end, base))
    high = max(2, base + 1.8)
    rim = [(end + 2, 0), (end + 2, high), (end, high)]
    points = [(-2, 0), *rim, *reversed(top), (0, high), (-2, high)]
    return profile(name, points, width)


def walls():
    box("solid box", (20, 20, 20), (0, 0, 10))
    shell("shell 2", 30, 2)
    ring("tube 2", 10, 2, 20)
    chamfered("chamfer")
    shell("shell 0.4", 30, 0.4)
    shell("shell 0.7", 30, 0.7)
    box("plate 0.4", (20, 20, 0.4), (0, 0, 0.2))
    ring("tube 0.4", 10, 0.4, 20)
    ball("sphere 0.4", 15, 0.4)
    profile("fin", fin(5), 20)
    skinned("skin small", 20, 0.15)
    skinned("skin large", 100, 0.15)
    profile("stub", fin(0.5), 3)
    point("needle small", 2, 10)
    point("needle large", 4, 20)
    point("cone small", 3, 8)
    point("cone large", 10, 20)
    point("pyramid small", 7.07, 10, 4)
    point("pyramid large", 14.14, 20, 4)
    for angle in (45, 53, 60):
        ridge(f"ridge {angle} small", angle, 6)
        ridge(f"ridge {angle} large", angle, 30)
    tetrahedron("tetrahedron", 20)
    textured("textured plate", 30)
    textured("knurled block", 30, rise=1, base=5)
    for sides in (3, 4, 5, 6, 8):
        rod(sides)


def copies():
    group = bpy.data.collections.new("group")
    member = bpy.data.meshes.new("member")
    group.objects.link(bpy.data.objects.new("member", member))
    carrier = bpy.data.objects.new("copies", None)
    carrier.instance_type = "COLLECTION"
    carrier.instance_collection = group
    bpy.context.scene.collection.objects.link(carrier)


TEE = [(8, 0), (12, 0), (12, 16), (20, 16), (20, 20), (0, 20), (0, 16), (8, 16)]

SHAPES = {
    "cube": lambda: box("cube", (20, 20, 20), (0, 0, 10)),
    "thin": lambda: shell("thin", 30, 0.4),
    "thick": lambda: shell("thick", 30, 2),
    "open": lambda: box("open", (20, 20, 20), (0, 0, 10), drop_top=True),
    "gap": lambda: (
        box("left", (10, 10, 10), (0, 0, 5)),
        box("right", (10, 10, 10), (10.3, 0, 5)),
    ),
    "tee": lambda: profile("tee", TEE, 20),
    "huge": lambda: box("huge", (300, 40, 40), (0, 0, 20)),
    "cone": lambda: cone("cone", 0),
    "frustum": lambda: cone("frustum", 5),
    "walls": walls,
    "edges": lambda: (
        box("low", (10, 10, 10), (0, 0, 5)),
        box("high", (10, 10, 10), (10, 0, 15)),
    ),
    "crossed": lambda: (
        box("along x", (40, 2, 2), (0, 5, 1)),
        box("along y", (2, 40, 2), (7, 0, 3.1)),
    ),
    "nested": lambda: (
        box("outer", (30, 30, 30), (0, 0, 15)),
        box("inner", (5, 5, 5), (0, 0, 15)),
    ),
    "fit": lambda: (
        profile("cup", CUP, 10),
        box("plug", (10, 10, 9.7), (7.3, 5, 7.15)),
    ),
    "units": in_millimetres,
    "words": words,
}

for name, build in SHAPES.items():
    bpy.ops.wm.read_homefile(use_empty=True, use_factory_startup=True)
    build()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, name + ".blend"))
