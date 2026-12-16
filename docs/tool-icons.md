# Home tool pictures (3D)

The home screen tool tiles use rendered 3D pictures, `img/tool-*.webp` (192 × 192, transparent, shown at 64 px; 44 px in "Edit order").
They are made in Blender from a script, so they can be re-rendered or a new one added in the same style.

| File | Tile | Object |
| --- | --- | --- |
| tool-trav | Traverse | total station on a tripod |
| tool-level | Level run | auto level on a tripod |
| tool-sewer | Sewer measure down | cast-iron manhole cover, "SANITARY SEWER" |
| tool-cogo | COGO | protractor, set square and pencil |
| tool-curves | Curves | curving road with lane lines and a flagged stake |
| tool-points | Points | prism pole on a hub |
| tool-notes | Field notes | orange field book and pencil |
| tool-ties | Control ties | brass survey cap in a concrete collar, orange witness post, tape tying them |
| tool-photos | Site photos | camera |
| tool-grade | Grade and cut/fill | grade lath ("C 2.4") with flagging, blue-top hub |
| tool-pipes | Pipe sizes and types | concrete bell pipe and green PVC pipe |

## Re-render

```sh
uv venv bl --python 3.13 && VIRTUAL_ENV=bl uv pip install bpy pillow   # Blender as a Python module
bl/bin/python docs/tool-icons/render.py out/trav.png traverse 512 <path to bpy datafiles/studiolights/world/studio.exr>
# names: traverse level sewer cogo curves points notes ties photos grade pipes
bl/bin/python docs/tool-icons/mkicons.py out img   # crops, squares, writes <name>.webp; rename to tool-<name>.webp
```

Rules that keep them readable at 64 px: brand orange (#ff7a3d) on every object, transparent background (no tile), objects cropped to fill the square, short tripod legs. Any new file in img/ must also go in ASSETS in sw.js.
