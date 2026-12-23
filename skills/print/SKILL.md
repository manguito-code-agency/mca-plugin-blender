---
name: print
description: Prepare a part for 3D printing in Blender, with real millimetre sizes, a background mesh check, STL export and what a script cannot prove.
---

# 3D printing

Ask for: size in mm, printer bed, nozzle, material, which parts must fit together. When nothing is given write these down as assumed: 220 x 220 x 250 mm bed, 0.4 mm nozzle, PLA.

1. Model in real units (Blender metres: 40 mm is 0.04) with scale applied. Keep the printable copy apart from the display model, one object per printed part, resting flat on its lowest face.
2. First, if `blender-asset-qa` is installed, run its `qa_check --profile print` with `--tool` of the runner in `blender-session`. Then check walls, gaps, overhangs and the bed, on a copy (this part needs no other skill):

```
node .agents/plugins/blender/bin/blender-run.mjs --blend <copy.blend> --tool print_check -- --bed 220,220,250 --nozzle 0.4 [--objects box lid] [--min-gap 0.3] [--out <absolute>/out/print-report.json]
```

Parts that fit together need two copies of the file:

- **Assembled copy**, parts where they sit when put together: add `--fit-only --min-gap <clearance>` (both are needed). It measures the gaps only.
- **Layout copy**, parts resting flat on the bed and apart: run the check without `--fit-only`, then export from this copy.

A gap marked `"verified": false` was not checked to the end: it is never a pass. `"exact": false` means the number is only an upper bound.

3. Export with this skill (the copied `export_asset` does not write STL): the same command with `--tool print_export` and `-- --out-dir <absolute>/out/stl --name <name> --report <absolute>/out/export-report.json`. STL only, one file per part, written in millimetres; STL stores no unit, so the report states the size.
4. Slice only if the user gives the slicer command. Otherwise write `not sliced`. Never send anything to a printer.

Read `references/limits.md` before reporting. Look at every `small spot` and `tapers to under` warning in the model, and list each one in the report with its area and thickness. A check with warnings is never reported as a plain pass.
