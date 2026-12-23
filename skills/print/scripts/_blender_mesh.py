import argparse
import json
import os
import sys

import bmesh
import bpy
from mathutils import Matrix

NOT_MESHES = {"CURVE", "FONT", "SURFACE", "META"}


def arguments(parser):
    parser.add_argument("--objects", nargs="+", default=None)
    after = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    return parser.parse_args(after)


def parser_for(name):
    return argparse.ArgumentParser(prog=name, allow_abbrev=False)


def absolute(flag, path):
    if path is not None and (not os.path.isabs(path) or path.startswith("//")):
        raise SystemExit(
            flag + " must be an absolute path, for example "
            + os.path.abspath(path.lstrip("/"))
        )
    return path


def millimetres():
    return bpy.context.scene.unit_settings.scale_length * 1000.0


def left_out():
    return sorted(
        item.name for item in bpy.context.view_layer.objects
        if (item.type in NOT_MESHES or item.instance_type != "NONE")
        and item.visible_get()
    )


def chosen(names):
    visible = [
        item for item in bpy.context.view_layer.objects
        if item.type == "MESH" and item.visible_get()
    ]
    if names is None:
        found = visible
    else:
        by_name = {item.name: item for item in visible}
        missing = [name for name in names if name not in by_name]
        if missing:
            raise SystemExit("No visible mesh object named " + ", ".join(missing))
        found = [by_name[name] for name in names]
    if not found:
        raise SystemExit("No visible mesh object to look at")
    return found


def world_mesh(item):
    evaluated = item.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = evaluated.to_mesh()
    result = bmesh.new()
    result.from_mesh(mesh)
    evaluated.to_mesh_clear()
    matrix = Matrix.Scale(millimetres(), 4) @ item.matrix_world
    result.transform(matrix)
    if matrix.determinant() < 0:
        bmesh.ops.reverse_faces(result, faces=result.faces[:])
    bmesh.ops.triangulate(result, faces=result.faces[:])
    result.normal_update()
    return result


def bounds(points):
    points = list(points)
    low = [min(point[axis] for point in points) for axis in range(3)]
    high = [max(point[axis] for point in points) for axis in range(3)]
    return low, high


def size_of(points):
    low, high = bounds(points)
    return [round(high[axis] - low[axis], 3) for axis in range(3)]


def emit(label, data, out):
    text = json.dumps(data)
    if out:
        os.makedirs(os.path.dirname(out), exist_ok=True)
        with open(out, "x", encoding="utf-8") as handle:
            handle.write(text + "\n")
    print(label + " " + text)
