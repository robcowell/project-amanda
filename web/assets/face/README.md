# Amanda's head: what hair (and anyone else) needs

The head shape is final (31 Dec, 13:28). Against the 13:00 version only the jaw and chin are finer; hairline, skull and neck are the same. Hair was regrown on
this head (`python3 tools/hair/build_hair.py`). After any change to the shape or curves: `rig.py`, `hairdata.py`, `transfer.py -f`, `pack.py`, `paint.py 2048`,
then `tools/mouth/extract_lips.py` and `tools/mouth/calibrate.mjs`, then the hair.

Units are centimetres, y up, +z towards the viewer, +x = HER left.

| file | what |
|---|---|
| `skull.json` | ships; small. Skull centre, radius map, hairline, ears, landmarks, eye positions |
| `../../tools/face/out/head.obj` | dev only (not shipped, about 11k verts): the exact rest-pose skin of face, head and neck, for growing and collision |

`skull.json`
- `centre` (0, 5, -0.5) and `radius.r[i*np+j]`: distance from the centre to the skin; `theta = pi*i/(nt-1)` from +y,
  `phi = 2*pi*j/np` from +z towards +x. Where the ears are, the radius includes the ear: use `hairline`/`scalp` there.
- `scalp.sd` on the same grid: signed cm to the hairline, positive inside the hair. Density: `smoothstep(-0.2, 0.9, sd)`.
- `hairline.points`: the +x half, from the front centre (0, 9.75, 9.26) over the temple, down in front of the ear, over it, behind
  it, to the nape (0, -2.6, -5.2). Mirror x for the other side.
- Crown (0, 14.07, -0.5). Forehead height from brow to hairline is 3.6 cm. Ears: x 7.15..8.43, y -1.35..4.57, z -2.5..2.4.
- Chin (0, -7.2, 10.1), nose tip (0.1, 0.25, 12.4), eyes at (±3.0, 3.5, 8.2) radius 1.67, brows y 5.9..6.3.
- The neck is 4.8 cm in half width at y -6.5, narrowing to 4.55 at -9..-10; shoulders start at y -13.

## Mounting

`face.mountHair(hair)` adds `hair.object3D` to `face.headBone`. That object is rigid and its children are in **rest-head
coordinates**, the same numbers as above. It turns about `pivot` (0, -2.5, -1). Hair that reaches the shoulders should
bend by itself in `hair.update(now, headQuaternion)`; the neck skin blends the turn out between y -6 and y -15.

## Light and picture

The light is fixed in the world, not on the head. Import it, do not copy numbers:

    import { LIGHT_GLSL, lightUniforms } from '../face/light.js'
    new THREE.ShaderMaterial({ uniforms: { ...lightUniforms, ... }, fragmentShader: LIGHT_GLSL + `...` })

    vec3 amDiffuse(vec3 nWorld)                    // irradiance / pi from the whole studio, unshadowed; multiply by albedo
    vec3 amSpecDir(vec3 dirWorld, float rough)     // light arriving around a direction, blurred by roughness (use for highlights)
    uniform vec3 uKeyDir, uKeyCol;                 // the big soft key, upper left of the picture
    vec4 amFinish(vec3 linearHDR, float alpha)     // exposure, film curve, sRGB. Every material's last line. Do not tone-map twice

- Work in linear light, albedo in linear too. `amFinish` returns non-premultiplied colour, so use normal alpha blending.
- three's own lights are not used; `renderer.toneMapping` is off; the target is a multisampled (4x) RGBA8 buffer, so
  `alphaToCoverage: true` works.
- Render order: background -10, skin 0, eyes 1, eye wetness 2, brows and lashes 5. Use 3 for opaque hair and 6 and up for blended hair.
- Skin stays skin until about 0.6 cm inside the hairline and is hair-dark (linear about 0.03, 0.018, 0.012) from about 1.7 cm in; and a soft shadow of hair is already baked onto the forehead,
  temples and ears, and `hair.skinOcclusion`, if the mounted hair has one, is sampled by the skin for the loose front strands. Hair colour is yours; tell the face its mean linear albedo with
  `face.setHairColour([r, g, b])` and the scalp and brows follow.

## Options and extra curves

- `createFace(canvas, { quality, textures })`: `quality` is 'auto' (default), 'high' or 'low'. Auto uses the lighter mesh unless a centimetre of her is over 62 pixels;
  `face.setQuality()` changes it live. `textures` is 'auto' (half size where the browser reports 3 GB of memory or less), 'half' or 'full'.
- `tongueUp` (0..1, L T D N) and `tongueOut` (0..1, TH) move the tongue. Nothing sends them yet.
- `face.viewer` is where the camera is, in cm from between her eyes: aim there for eye contact.
