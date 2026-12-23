import os
import sys

import bmesh
import bpy

mode, path = sys.argv[sys.argv.index("--") + 1:]

if mode == "make":
    bpy.ops.wm.read_homefile(use_empty=True, use_factory_startup=True)
    mesh = bmesh.new()
    bmesh.ops.create_cube(mesh, size=0.02)
    bmesh.ops.translate(mesh, verts=mesh.verts[:], vec=(0, 0, 0.01))
    data = bpy.data.meshes.new("cube")
    mesh.to_mesh(data)
    mesh.free()
    bpy.context.scene.collection.objects.link(bpy.data.objects.new("cube", data))
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(path))
else:
    bpy.ops.export_scene.gltf(
        filepath=os.path.abspath(path),
        export_format="GLB",
        export_meshopt_compression_enable=True,
    )
