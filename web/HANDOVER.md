# Handover, 31 December 2026

Where the browser Amanda stands, for whoever picks her up next.

**Goal now:** she must look like Rob's Unreal Amanda (see `tools/face/HANDOVER.md`), then win 15 of 20 blind pairs.
**She does not look like her yet.** Face shape is fitted; skin, brows, lips, irises, make-up, light and sky are still the old ones.

Next, in order:
1. Clean Unreal screenshots, mouth closed: front, side, 45 degrees. Depth and colour cannot be read from a photo of a screen.
2. Skin, make-up, brows, irises, lips; then light and pale blue sky: `tools/face/HANDOVER.md`.
3. The bob's lower width and flicked ends: `tools/hair/HANDOVER.md`. Its outline used 56.6 px/cm; the camera says about 53.
4. Re-check lips on the finished face, then smile, blink and extreme poses by eye.
5. Faster first picture. Rob's phone took 3.88 s to show her; the aim is about 2.4 s. In: the means to show a
   still picture of her in the page's first paint (`tools/still.mjs`; no picture is saved yet, so run
   `node tools/build.mjs --still` once her looks are settled, and again whenever they change) and a load timeline (`src/app/timeline.js`). On the build machine at 20 and 50 Mbps the still shows at about
   0.15-0.2 s and the live picture at 4.2-4.7 s, so the live picture is not yet faster. Do not preload her files:
   see the note in `tools/build.mjs`. With the preloads she never appeared at 20 Mbps; without them, 4 of 4 openings
   worked. Measure with `node test/app-browser.mjs --run opening`.
6. `burst` on p and b: `tools/voice/HANDOVER.md`.

Rules worth keeping: nothing from Epic or Fab ships, only our own sculpting; `test/strict-gpu.mjs` before any phone build
(undefined maths made her skin black on a real phone); pictures of Rob's screen stay out of git.

Not yet checked with this mix of face, hair and voice: the strict graphics test, the browser conversation tests, any phone.
