import json
import os
import sys

import bpy
from mathutils.bvhtree import BVHTree

sys.path.insert(
    0, os.path.join(os.path.dirname(__file__), "../../skills/print/scripts")
)

import _blender_mesh
import _gaps

parts = []
for item in _blender_mesh.chosen(["left", "right"]):
    mesh = _blender_mesh.world_mesh(item)
    parts.append({
        "mesh": mesh,
        "tree": BVHTree.FromBMesh(mesh),
        "seeds": [next(iter(mesh.verts)).co.copy()],
    })
found = {
    "stopped": _gaps.gap(*parts, limit=1),
    "cleared": _gaps.gap(*parts, clearance=0.1, limit=1),
}
print("CAPPED " + json.dumps(found))
