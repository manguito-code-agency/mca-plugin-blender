import os
import sys

import bpy

mode, blend, folder = sys.argv[sys.argv.index("--") + 1:]
text_mark = os.path.join(folder, "text-ran")
driver_mark = os.path.join(folder, "driver-ran")

if mode == "make":
    bpy.ops.wm.read_homefile(use_factory_startup=True)
    cube = bpy.data.objects["Cube"]
    cube.name = "crate"
    text = bpy.data.texts.new("on_load.py")
    text.write("open(" + repr(text_mark) + ", 'w').close()\n")
    text.use_module = True
    driver = cube.driver_add("location", 0).driver
    driver.type = "SCRIPTED"
    driver.expression = "open(" + repr(driver_mark) + ", 'w').close() or 0.0"
    bpy.ops.wm.save_as_mainfile(filepath=blend)
else:
    bpy.ops.wm.open_mainfile(filepath=blend, use_scripts=True)
    bpy.context.scene.frame_set(2)
