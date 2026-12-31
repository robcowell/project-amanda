# The face: where it stands

Goal: our browser head becomes Rob's Amanda, the woman in his Unreal project. Done means: our render beside his
picture, and a stranger says "same woman". It is sculpted by us. No Epic or Fab mesh, texture or file goes in.

## State

**Her shape is in. Her skin, make-up, brows and iris colour are not.** Until `paint.py` is changed and rerun the app shows
the new head wearing the old woman's skin (freckles, bare lips, thick brown brows, grey-green eyes).

Done
- `shape.py` + `her.npz`: ICT-FaceKit identity (50 weights) and small smooth corrections, fitted to about 110 marks read by
  eye off Rob's picture (`fit/marks.py`). The old invented head is still computed there (`ruler()`): the masks in `rig.py`
  are written in its centimetres and carried over vertex by vertex. Do not delete it.
- `rig.py`: all curves refitted to her; lips seal; teeth and gums hang from her lip line (`TD`, sent as `teethDY`).
- Ears flat (about 7.5 cm from the midline, asked for by the hair), sides of the skull drawn in, neck narrowed.
- Light (`src/face/light.js`) from the positions in `unreal/Amanda/Scripts/build_lookdev_level.py`: key on picture RIGHT.
  The strengths are first guesses and have not been compared with the picture. Pale sky background, likewise a first guess.
- Camera (`frame()` in `src/face/index.js`): 127 cm, level with her eyes. Wide screens 24 cm tall, eyes a fifth down.
  Phones as wide as the hair. `face.viewer` is now [0, 0, 118]. Not checked against the caption or the AI label.
- `src/mouth/lips.js` and `test/mouth-lips-amanda.json.gz` come from the calibrator, for this head.

From round three, kept: smiles that stay closed when silent and reach the eyes (`curvemap.js`), one row of upper teeth
fading into the corners, lit tongue, eye whites, softer lips. `round3-sources.tar.gz` holds the sources (not the baked
assets) of the last state with the OLD woman, in case something there is wanted back.

## Rebuild

Needs ICT-FaceKit light (`ICT=/path/to/ict-facekit`, the folder that holds `FaceXModel`), and Python with numpy, scipy,
Pillow, trimesh, embreex, matplotlib. `FACE_CACHE` is where `rig.npz` and friends go; without it that is `web/work/face-cache`, which git
ignores (set it all the same for the lines below). Do not run bakes in parallel.

    cd web/tools/face
    export ICT=... FACE_CACHE=... PYTHONDONTWRITEBYTECODE=1
    python3 rig.py            # neutral and 57 curves
    python3 hairdata.py       # assets/face/skull.json, tools/face/out/head.obj (the hair is grown on these)
    python3 transfer.py -f    # light, minutes
    python3 pack.py           # assets/face/face.bin.gz
    python3 paint.py 2048     # skin.webp, relief.webp, skin2.webp, minutes
    cd ../..
    python3 tools/mouth/extract_lips.py rig $FACE_CACHE/rig.npz test/mouth-lips-amanda.json.gz
    node tools/mouth/calibrate.mjs      # writes src/mouth/lips.js; topRest must not be null
    python3 tools/hair/build_hair.py    # belongs to the hair work, needs the new skull.json and head.obj

Any change to `shape.py` or `rig.py` needs everything from the top. A change to `paint.py` needs only that line. Shaders need none.

Refit from the marks (needs `web/work/reference/`, which git ignores and which must stay out of the repository):

    python3 fit/fit.py        # about a minute; writes her.npz and prints the residuals
    python3 fit/match.py > shots.json && HAIR=1 node tools/face/shot.cjs shots.json     # second command from web/: our head through his camera

Checks, from `web/`:

    node tools/build.mjs && node test/strict-gpu.mjs --run        # any magenta is undefined GLSL: black skin on real phones
    node --test $(ls test/*.test.mjs test/*.test.js)
    node tools/face/check.cjs
    node tools/face/poses.mjs warm:.3 enthusiastic:.45 warm:.3@hello-0:1167 > shots.json      # what the app really sends

## Measurements of her

From `rob-unreal-face.png` (1060 x 1000, a crop of `rob-unreal.png` starting at x = 437), 52.8 px per cm at the face.
Solved head pose in it: chin down 6 degrees, yaw and roll under half a degree. All in cm on our head unless noted.

- True camera: 127 cm, 85 mm. The script's .1416 uses the sensor's width as its height, so the frame is about 20 cm tall, not
  36, and the eyes sit a fifth of the way down.
- Pupils 6.46 apart. Eye openings run from about 1.8 to 4.7 from the midline. Iris radius about .60.
- Visible face half width: 6.5 at the widest, at the cheekbones. Neck half width about 4.75 in the picture plane.
- Nose wings 3.3 apart; the tip hangs below the nostrils, so they show only as two arches.
- Mouth 4.65 wide. The upper lip has two clear peaks, the lower lip is fuller.
- Pupils to the bottom of the chin 10.8 in the picture plane.
- Brows, picture pixels: her right from (200,125) over (300,94) to (430,132), her left from (590,133) over (710,89) to
  (803,123). Our brow vertices sit about 4 mm off these: place the strands (`strands.py`, `browpath`) from the marks.
- Upper lid: low fold, close to the lashes. Marks for the fold are in `fit/marks.py` (`creaseR`, `creaseL`), not used by the fit.

Mean distance from the marks after fitting, in mm: eyes .23, mouth .18, nose .31, cheeks .21, jaw .44, eye and mouth
corners .23. The ten marks held out of the fit: .54 mean, 2.2 worst. Measured on the fitted shape, before the ears, neck,
small asymmetry and lip seal were added.

What one frontal photo of a screen cannot give: depth (bridge, nose, lips, chin) and colour. `head-three-quarter.png` looks
consistent with the fit by eye; that was not measured, and it is not confirmed to be her. Rob has been asked for a
straight screenshot, front and profile.

## Next, in order

1. The first comparison exists: `web/work/face/same1-sheet.png` (ignored by git; picture, our head, our light alone).
   **She is not recognisable yet.** The outline of the lower face is right: the rendered edge is within 6 pixels, about 1 mm,
   of the marks at four heights. What gives it away is the rest: old skin and brows, bare lips, pale irises, light far too
   flat (no nose shadow, no dark cheek on picture left), a grey background instead of pale blue, and more white below the
   iris than she has. So paint and light come before more shape. Judge eyes, nose, mouth and outline separately, at the
   same scale. Depth waits for the screenshots.
2. An explicit lip mask before any make-up. `materials.js` finds the lips from how red the albedo is (`lipm`), and coral
   shadow, blush and berry lips will all fool it.
3. `paint.py`: pale, cool, even skin, no freckles or moles, rose blush on the outer cheeks; fine black winged liner; coral-pink
   shadow on the outer upper lid; berry-rose satin lips. Sparse thin dark brows. Near-black irises (`eyeMaterial`).
   Look-dev target for the skin: red/blue about 1.08, hue 337.
4. Light, grade and background against the picture. The grade in `lens.js` is still the old warm one.
5. Framing in the app: caption and AI label clear of the mouth and chin.
6. Expressions on her: blink fully closed under the low fold, squint, wide. Liner and shadow must travel with the lid.
7. Round three's leftover: the corners of the open mouth go dead black. They want a deep warm red
   (lower gum and lower side teeth in `insideMaterial`).
8. Update `DESIGN.md`, `assets/face/README.md` and the tests where they describe the old woman.

## Last checks (31 December 2026, this state)

All 164 tests pass. Strict GPU test: 0 magenta, idle and talking. 153 p, b and m closures: none open. 3.0 MB gzip before her
first word. Face 88,494 triangles. NOT run on this head: `check.cjs`, the strict test in extreme poses, blink and smiles by eye.

## Known faults

- The crease and crow's-feet lines in `materials.js` are placed for the old head; hers differs by 2 to 5 mm. Not checked.
- The hair in the tree is the hair agent's work and may not be grown on this head yet.
- No frame rate has been measured by this work on a real phone.
