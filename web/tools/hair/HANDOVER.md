# Hair handover: the bob

State on 2026-12-31. Nothing here is committed. The previous style (brown, low knot) is in git at 41ab182.

## Done

- `build_hair.py`: the knot is gone. Every hair is an evaluation of one function, `path(side, a, layer, short, end height, ...)`:
  parting, over the skull to y 5, then hanging, with the outline set directly in cm. Two sheets a side, 320 locks, 3480 single strands.
- `head.py`: `STYLE['bob']` holds all the numbers. `key` is set to the new light (picture right).
- `shaders.js` `sway()`: hair hangs and swings by height, and is pushed off the skin using a radius map in the blue channel of
  `skin-occlusion.png`. `spring.js` is softer (1.45 Hz, damping .30).
- Near-black colours and cool highlights in `src/hair/index.js`; denser strips in `atlas.js`.
- Grown on the final head of 14:45 UTC (`tools/face/out/head.obj`, `assets/face/skull.json`).
- 119,425 triangles, 3 draws, hair.bin 572,770 bytes. `test/hair.test.js`: 8 of 8.

## Rebuild (from `web/`)

    python3 tools/hair/build_hair.py        # numpy scipy numba pillow; ~17 s; writes assets/hair/
    node --test test/hair.test.js
    bash tools/hair/bob.sh                  # rebuild, stills on the bare bust into work/hair, outline widths
    bash tools/hair/face.sh                 # rebuild, stills on the real face
    node tools/build.mjs && flock /tmp/amanda-gl.lock node test/strict-gpu.mjs --run
    python3 tools/hair/sil.py work/reference/rob-unreal.png 56.6 208 945     # needs the picture, which is not in git

Check the file time of a still before believing it, or a width measured from it: a render that times out leaves the old one.

To go back to the old style on the old head: `git checkout 41ab182 -- web/src/hair web/tools/hair web/assets/hair web/test/hair.test.js`
from the repository root. It must then be regrown for the new head, and its `key` changed.

## Target outline

Measured from Rob's picture. Heights are cm below her pupils (ours: y = 3.5 minus that); widths are cm from the midline,
picture left / picture right. The scale, 56.6 px/cm, assumes pupils 6.22 cm apart. The later camera figures (35.5 cm across the
picture) give about 53 px/cm, which would make every width here 7% larger. **Settle this first**, against the new head's own eyes.

| below pupils | -3 | -1.5 | 0 | 1.5 | 3 | 4.5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| left | 8.0 | 8.3 | 8.6 | 8.6 | 8.8 | 8.7 | 8.2 | 8.0 | 8.0 | 8.4 | 7.7 | 7.4 | 4.8 |
| right | 7.6 | 8.1 | 8.4 | 8.6 | 8.8 | 8.9 | 7.4 | 7.0 | 6.8 | 7.4 | 7.2 | 6.0 | - |

- Inner edge (where the face shows): 5.3 at brow height, 5.9 at the eyes, 6.0 at 2.3 below, 5.5 at 4, 4.7 at 7.3, neck 4.35 from 8 down.
- A shorter outer layer ends about 5.2 below the pupils, a longer one flicks out about 9.4 below; last ends 11 to 12 below.
- Camera: 127 cm away, level with the eyes, aimed 6 cm below them, 85 mm on 23.76 x 13.37 mm; picture 35.5 x 20 cm, eyes a fifth down.
- Lights: `unreal/Amanda/Scripts/build_lookdev_level.py`. Key from picture right; rim a thin cool edge, not a halo.

## Next, in order

1. Outline, from the still of 15:00 (bare bust, reference camera): left / right
   8.1/8.1 at -3, 8.4/8.4 at 0, 9.0/8.9 at 3, 9.2/8.7 at 4.5, 8.2/7.6 at 6, 7.7/7.0 at 8, 7.2/6.8 at 9, 6.5/6.5 at 10, 4.7/- at 11.
   So it is within about 0.5 cm down to 8 below the pupils, then about 1 cm too narrow, and the bulk ends 1 to 2 cm too high.
   Lengthen the long layer and flick it out more.
2. Settle the scale above, then fit `wide_long`, `wide_short`, `front_az` and the end heights in `STYLE['bob']`.
3. Real face at the same camera, beside the reference: `work/hair/bob1.png` (never made). Keep it in `work/`, which git ignores.
4. Motion: turn, nod and tilt 10 degrees; look for hair in cheek, jaw or neck, and stretching where hair is pushed out.
5. `node test/strict-gpu.mjs --run` with the bob (not run).
6. Phone reading at the full strand count: aim to stay at 60 fps.
7. Regrow whenever `head.obj` or `skull.json` changes, then steps 1 and 4 again.
8. Tests still to write: outline widths, and no hair inside the skin with the spring at its limits.

## Known faults and risks

- The bob is a draft: right colour, parting and mass, not yet a match. Seen in the stills of 15:00, on the bare bust only:
  - the two layers read as two steps, with a pinch between them about 5 to 6 cm below the pupils; the reference blends more;
  - too few separate, thin, flicked locks at the bottom; the sheets end like a brush, and some tips break into dots;
  - strands over the crown show corners (12 points is too few there), and the parting is a hard notch in the outline;
  - a sliver of ear or cheek shows between hair and face, picture left, about 4.5 below the pupils.
- The motion and the push-out have never been seen moving. A reversed smoothstep in `sway()` (upside-down swing, undefined on real
  phones) was fixed at the end, by reading.
- 119k triangles is just under the 120k limit, no saving on the old hair. Cut `strands` first if the phone drops frames.
- The signed distance to the head has the wrong side behind an ear rim. `sg = ...` in `build_hair.py` corrects it only for |x| > 7.2;
  a much wider head would need another rule. The sign of trouble is `minCardDepth` well below -0.3 in the printout.
- The gap behind thin, turned ears is where hair is likeliest to cross skin: `minCardDepth` is -0.18 now.
