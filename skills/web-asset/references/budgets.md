# Starting budgets

The project's own budget always wins (`--budget-file`). These are starting points, not measurements on your device. When the brief does not say, use phone.

| Limit                        | Phone   | Desktop |
| ---------------------------- | ------- | ------- |
| Triangles, one prop          | 3,000   | 10,000  |
| Triangles, one hero          | 15,000  | 30,000  |
| Draw calls                   | 100     | 300     |
| Materials per asset          | 2       | 2       |
| Texture edge                 | 1024    | 2048    |
| Texture memory               | 64 MB   | 256 MB  |
| One file                     | 1 MB    | 3 MB    |
| All 3D on first load         | 3 MB    | 10 MB   |
| Triangles visible in a scene | 150,000 | 750,000 |

The last two rows are for the whole page; `glb-report` checks one file. A 2048 texture with mipmaps takes about 21 MB of graphics memory whatever its file size, unless it is KTX2.

Keys for a budget file: `propTriangles`, `heroTriangles`, `drawCalls`, `materials`, `textureEdge`, `textureMemoryBytes`, `bytes`.
