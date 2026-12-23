# What the check shows and does not

| The script shows                         | It does not show                                      |
| ---------------------------------------- | ----------------------------------------------------- |
| the mesh is closed and its size is right | that the part is strong enough                        |
| sampled walls are above the minimum      | that no thinner spot lies between samples             |
| where supports will probably be needed   | that supports come off cleanly                        |
| the modelled gap between parts           | that they fit on this printer; only a test print does |

Report the right column as `Not proven`.

- The wall check casts a ray inward from points spread over the surface, one about every 0.25 mm2 (wider on parts above 100,000 mm2; the report gives `sampleAreaMm2`). It needs a closed mesh, and judges walls by area and angle, not by a share of the part, so the size of the part does not change that verdict.
- A wall is a pair of faces within about 25 degrees of parallel. More than 4 mm2 of surface under the minimum wall (both sides of a wall count) fails. Less is a warning with its area and place.
- The area is sampled. Within about 1 mm2 of the 4 mm2 line, the same spot can pass in one position and fail in another.
- Faces that meet at a steeper slant, such as a ridge, a cone or a pyramid tip, are a taper: a warning with its area, thickness and place.
- One case of slanted surface fails: more than half of the part's surface is under the minimum wall and its mean thickness (twice the volume over the surface) is under it too, as in a thin plate with a textured face or a thin rod. A thin textured flange or rod attached to a thick body stays a warning: read its area.
- The gap is the shortest distance between two parts where they sit, from corners to surface and from edge to edge. Parts that cross, touch or sit inside each other report 0. Above three million edge pairs it stops and marks the number `"exact": false`; it then searches again only within `--min-gap`, and if that does not finish either, or no `--min-gap` was given, the gap is `"verified": false`, which is a failure and never a pass. When only the minimum is proven, a warning says the number is an upper bound.
- Text, curve, surface and metaball objects are neither checked nor exported, and instanced copies (collection, vertex or face instances) are not either; the report names the object that carries them.
- An overhang is a face tilted more than 45 degrees (`--overhang`) from vertical and not resting on the bed.
