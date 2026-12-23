# Moving and clickable parts

- One object per part, named for what it is (`lid`, `latch`). The page finds it by that name.
- Set the object origin where the part turns or slides, then apply rotation and scale, not location.
- Parent parts to the body so the whole asset moves as one.
- One action per clip, keyed on the parts only, named for the action (`open`).
- A very small clickable part gets a larger invisible helper in the page, not a thicker model.
- After export, check the names and clip lengths in the report: exporters can rename or drop them.
