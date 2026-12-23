---
name: web-asset
description: Make a 3D asset for a web page, game or mobile app, from budget through modeling, UV and baking, GLB export, measuring, viewing and handover.
---

# Web and game assets

The tools in the second column run with `--tool` of the runner in `blender-session`, on copies. Without one of them, do the step with your own `bpy` script through the background runner and say so.

Read `references/budgets.md` first, `references/handover.md` before delivering, `references/interaction.md` when parts move or are clicked.

| Step                 | Skill and tool                                                                             | Do                                                                                                  | Check before going on                      |
| -------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| 1. Brief             | none                                                                                       | where it shows, how large on screen, how many copies, which parts move, phone or desktop            | budget row written down                    |
| 2. References        | `blender-references`                                                                       | collect sizes and licences                                                                          | one size with a source                     |
| 3. Blockout          | none                                                                                       | simple shapes in real metres                                                                        | screenshot beside the reference            |
| 4. Model             | `blender-asset-qa`: `qa_check --profile game`                                              | clean shape; each moving or clicked part is its own object, pivot where it turns, stable plain name | no hidden or doubled faces                 |
| 5. UV and bake       | `blender-retopology-uv`: `uv_pack`, `texel_density`; `blender-texture-baking`: `bake_maps` | unwrap; bake detail; bake procedural materials, node trees do not survive export                    | baked look against the original            |
| 6. Materials         | `blender-pbr-materials`: `build_pbr_material`                                              | Principled only: base colour, metal, roughness, normal, occlusion, emissive, alpha                  | list of extensions in the file             |
| 7. LOD and collision | `blender-game-optimization`: `mesh_stats --budget mobile` or `web`, `make_lods`            | levels only for very different distances or many copies; collision separate and named               | triangles per level                        |
| 8. Clips             | `blender-animation`: `bake_action`, `loop_check`                                           | one action per clip, plain names, loops checked                                                     | clip names and lengths                     |
| 9. Export            | `blender-export-pipelines`: `export_asset --preset web`, `check_export`                    | background Blender on a copy: GLB with meshopt and WebP; KTX2 when texture memory is the limit      | export re-imported: size, materials, clips |
| 10. Measure          | `glb-report.mjs`                                                                           | run it with the budget                                                                              | every miss explained                       |
| 11. See it           | `view.mjs`                                                                                 | one picture of the resting state with `mca capture`                                                 | the picture shows the model                |
| 12. Hand over        | none                                                                                       | `out/<name>.glb` and `out/<name>.asset.json`                                                        | the builder needs no Blender               |

Without `blender-export-pipelines`, export with Blender's own exporter (`bpy.ops.export_scene.gltf`, `export_meshopt_compression_enable=True`, `export_image_format="WEBP"`). Do not run `gltf-transform optimize` on it: it can merge or simplify parts and break the names page code uses.

```
node .agents/plugins/blender/skills/web-asset/scripts/glb-report.mjs <absolute>/out/<name>.glb --budget phone [--role hero] [--budget-file <json>] [--handover <absolute>/out/<name>.asset.json --notes <json>]
node .agents/plugins/blender/skills/web-asset/scripts/view.mjs <absolute>/out/<name>.glb [--project <repo with three installed>]
```

`<absolute>` is the full path of `.agents/state/blender/<topic>`. `glb-report` exits 1 over budget and 2 when the file cannot be read; `--handover` needs a new file name, and it lists in `unmatchedNotes` the notes whose node or clip name is not in the file.

`view.mjs` prints one address on `127.0.0.1` with a random part and stops by itself after 15 minutes; start it in the background and stop it when the picture is taken. Without `--project` its first run downloads one pinned `three` package. `--project` runs that repository's `three` unchecked: use it only for repositories you trust.

Take the picture with the printed address and an absolute folder:

```
node .agents/core/bin/mca.mjs capture <address> --sizes 1280 --screen <name> --state rest --phase after --out <workspace>/.agents/state/references/<topic>
```

This shows the resting state only. Console errors and clip states are not proven by it: list them under `Not proven` and ask for a `web-checker` pass in `Next:`, with the address and what to check.
