import os
import re
import struct
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy

import _blender_mesh as blender_mesh


def options():
    parser = blender_mesh.parser_for("print_export.py")
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--name", default="part")
    parser.add_argument("--report")
    found = blender_mesh.arguments(parser)
    blender_mesh.absolute("--out-dir", found.out_dir)
    blender_mesh.absolute("--report", found.report)
    return found


def stem(text):
    return re.sub(r"[^A-Za-z0-9_-]+", "-", text).strip("-") or "part"


def stl_size(path):
    with open(path, "rb") as handle:
        data = handle.read()
    count = struct.unpack_from("<I", data, 80)[0]
    if len(data) != 84 + count * 50:
        raise SystemExit("The exported STL is not the binary form expected")
    points = [
        struct.unpack_from("<3f", data, 84 + index * 50 + 12 + corner * 12)
        for index in range(count)
        for corner in range(3)
    ]
    return blender_mesh.size_of(points)


def export(item, path):
    if os.path.lexists(path):
        raise SystemExit("Already there, pick another name or folder: " + path)
    item.hide_select = False
    for other in bpy.context.view_layer.objects:
        other.select_set(other == item)
    bpy.context.view_layer.objects.active = item
    bpy.ops.wm.stl_export(
        filepath=path,
        export_selected_objects=True,
        apply_modifiers=True,
        global_scale=blender_mesh.millimetres(),
        use_scene_unit=False,
    )


def main():
    settings = options()
    os.makedirs(settings.out_dir, exist_ok=True)
    files = []
    used = set()
    for item in blender_mesh.chosen(settings.objects):
        base = stem(settings.name) + "-" + stem(item.name)
        name = base
        number = 2
        while name.lower() in used:
            name = base + "-" + str(number)
            number += 1
        used.add(name.lower())
        path = os.path.join(os.path.abspath(settings.out_dir), name + ".stl")
        export(item, path)
        mesh = blender_mesh.world_mesh(item)
        expected = blender_mesh.size_of(vertex.co for vertex in mesh.verts)
        written = stl_size(path)
        files.append({
            "file": name + ".stl",
            "object": item.name,
            "sizeMm": written,
            "matches": all(abs(a - b) <= 0.1 for a, b in zip(written, expected)),
        })
    blender_mesh.emit("PRINT_EXPORT", {
        "units": "millimetres (STL stores no unit)",
        "notExported": blender_mesh.left_out(),
        "files": files,
    }, settings.report)
    if not all(entry["matches"] for entry in files):
        sys.exit(1)


main()
