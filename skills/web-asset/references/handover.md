# Handover: `<name>.asset.json`

`glb-report --handover` writes what it measured: `file`, `bytes`, `triangles`, `drawCalls`, `materials`, `textures`, `textureMemoryBytes`, `extensions`, `loaders`, `nodes` (name, pivot), `clips` (name, seconds), `sizeMetres`.

You give the rest in the notes file:

```json
{
  "nodes": [{ "name": "lid", "purpose": "opens on click" }],
  "clips": [{ "name": "open", "loop": false }],
  "lods": [],
  "collision": [],
  "sources": [{ "title": "", "author": "", "licence": "", "attribution": "" }],
  "alt": "One sentence for screen readers"
}
```

The page still needs: a loading and an error state, a still picture where 3D is unavailable, respect for Reduce Motion, clean-up on leave and one frame loop.
