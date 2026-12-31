# Third-party material

| What | Where from | Licence | Used in |
|---|---|---|---|
| ws 8.23 | npm `ws` | MIT | server |
| Anthropic SDK 1.25 (with standardwebhooks, json-schema-to-ts and their dependencies: MIT, Apache-2.0, Unlicense) | npm `@anthropic-ai/sdk` | Apache-2.0 | server |
| CMU Pronouncing Dictionary (`cmudict.dict`) | github.com/cmusphinx/cmudict | BSD 2-clause style, (C) 1993-2015 Carnegie Mellon University | `src/mouth/g2p-data.js`: pronunciations of common words, and the training data of the letter-to-sound network |
| Britfone 3.0.1 | github.com/JoseLlarena/Britfone | MIT (as its README states) | build time only: which words take the British LOT, BATH and SQUARE vowels in the training data for `src/mouth/g2p-data.js` |
| SUBTLEX word frequencies (npm `subtlex-word-frequencies` 2.0.0; Brysbaert & New, Ghent University) | github.com/words/subtlex-word-frequencies | package ISC; terms of the underlying list are the authors' own | build and measurement only, not shipped: deciding which words are common enough to put right by hand |
| ICT-FaceKit light meshes | github.com/ICT-VGL/ICT-FaceKit | MIT, (C) 2020 USC ICT | `src/mouth/lips.js` (measured lip openings) and `test/mouth-lips-*.json.gz` (lips and incisors only, tests) |
| ICT-FaceKit light: head, identity modes, expression shapes, teeth, lash strips | github.com/ICT-VGL/ICT-FaceKit | MIT, (C) 2020 USC ICT | `assets/face/face.bin.gz`, `assets/face/skull.json`: the head, warped to our own identity |
| three.js 0.188 | github.com/mrdoob/three.js | MIT | renderer |
| (none) skin, lips, brows, lashes, irises | painted by `tools/face/paint.py`, `tools/face/strands.py` and shaders | ours | `assets/face/*.webp`. MakeHuman's skins were looked at and not used |
| ICT-FaceKit light (landmark movements derived from it) | github.com/USC-ICT/ICT-FaceKit | MIT | `test/perform-landmarks.json` |
| KittenTTS nano v0.8 weights, voice "Rosie" (re-quantised to 8 bits; graph gained inputs `dur_min`, `dur_max`) | github.com/KittenML/KittenTTS | Apache-2.0 in the archive; model card still to be checked by Rob | `assets/voice/` |
| ONNX Runtime Web 1.18.0 | npm `onnxruntime-web` | MIT | `assets/voice/amanda-runtime.bin`, `voice-worker.js` |
| Kokoro-82M, voice `bf_emma` (one comparison clip; its pronunciation was made with espeak in the lab, which is not shipped) | github.com/hexgrad/kokoro | Apache-2.0 | `assets/voice/compare/kokoro-emma.mp3`, trial page only |
