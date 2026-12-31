# Hair

A near-black layered bob from a soft centre parting: over the ears, ragged ends between jaw and mid neck. Unfinished: see `tools/hair/HANDOVER.md`.

    const hair = await createHair({ assetBase, quality: 1, coverage: 'msaa' | 'hash', colour: { root, tip } })
    face.mountHair(hair); face.setHairColour(hair.meanColour)
    hair.setQuality(.5)      // any time: draws half the single strands

Three draws: scalp tint (order 2.9, blended), locks (3, alpha-to-coverage, writes depth), single strands (6, blended).

- Light comes from `../face/light.js`. The key's shadow through the hair is **baked** for `LIGHTS[0].dir`; if that
  direction moves by more than about 20 degrees, change `key` in `tools/hair/head.py` and rebuild.
- `coverage: 'msaa'` needs a multisampled target. Without one use `'hash'`, which dithers and looks grainier.
- `skinOcclusion` (texture, centre, GLSL) is by direction from the skull centre. Red: ambient light the hair leaves on the skin.
  Green: key light it leaves. Blue: how far out the skin is, (cm - 4) / 14; `sway()` in `shaders.js` reads it to keep moving hair off
  the skin. (Blue used to be "scalp under hair".) The face samples red and green.
- Hanging hair swings by height, from `uHang.y` (still) down to `uHang.x` (full), driven by `spring.js`.
- The strand atlas is drawn in JavaScript at start-up (`atlas.js`), so it costs no download.

## Rebuilding

    python3 tools/hair/build_hair.py            # needs numpy, scipy, numba, pillow; about 12 s
    bash tools/hair/face.sh                     # the same, then stills on a plain bust and on the real face, into work/hair

It reads `tools/face/out/head.obj` and `assets/face/skull.json`, so a new head only needs a rebuild, and any change of hairline there is followed here. The style lives in
`STYLE` in `tools/hair/head.py`: parting, outline widths by height, end heights, sections, flick, and how many of each kind of lock and strand.

`hair.bin`: "AHR1", header length, JSON header, then quantised arrays. Locks are a centreline plus a half-width vector,
the under-layer a grid, single strands a centreline; `decode.js` rebuilds the triangles.
