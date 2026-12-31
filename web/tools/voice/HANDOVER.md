# Amanda's voice: handover, 31 December 2026

She speaks as Rosie from KittenTTS nano v0.8, on the phone, in British sounds of our own making. `voice.json`,
`voice-worker.js`, the model files, the greetings and the timing table were all made together and agree. Nothing here is
committed.

## The source model (not in the repo)

    https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kitten-nano-en-v0_8-fp32.tar.bz2

Archive sha256 `16092117bfe591ddcd58d078e1454603b8e1caea46f85653b2c2efae76bd883e`. Apache-2.0; its LICENSE is copied to `assets/voice/LICENSE-KittenTTS.txt`. Unpack it into an empty folder. Only two files are used:

| file | sha256 |
|---|---|
| `model.fp32.onnx` | `2174dbf67b58b7b50d7b65294f89c2c53c172834533519b853c579879a04cc22` |
| `voices.bin` | `d520519c4a3519d44fcfcd943ed0b1e3c5da5cee0eea501d922fac1a93cd24dc` |

The archive also holds espeak-ng data (GPL). We do not use it, and it must not be shipped.
The runtime, onnxruntime-web 1.18.0 (MIT), is already in `assets/voice/amanda-runtime.bin`, so it is not needed again.

## Rebuilding

Needs `ffmpeg` and python3 with `onnx` 1.24, `onnxruntime` 1.29 and `numpy`. From `web/`, with M the unpacked folder and W a
scratch folder. The order matters, since each step feeds the next.

    python3 tools/voice/pack.py $M/model.fp32.onnx $M/voices.bin assets/voice --fp32 $W/edit.onnx
    node tools/voice/train-align.mjs $W/edit.onnx $M/voices.bin $W/train     # only if voice, pace or level changed
    node tools/voice/greetings.mjs   $W/edit.onnx $M/voices.bin $W/greet     # also if src/mouth's pronunciation changed
    node tools/voice/build-worker.mjs                                        # always last; completes voice.json
    node --test test/voice.test.mjs
    node test/voice-browser.mjs                                              # needs Chromium, about a minute

pack.py writes voice.json without the runtime, so she has no voice until build-worker.mjs has run. The model has noise
in it: greetings differ slightly each time. The model files carry a hash in their name, so no cache can mix two voices.

## Pace, measured on seven texts (ten sentences or so), pauses included

| voice | model speed | words a minute |
|---|---|---|
| Bella, as first heard ("slow") | .88 | 123 |
| Bella, Normal before | 1.14 | 149 |
| Bella, Faster: what Rob chose | 1.345 | 176 |
| Rosie, Slower | .78 | 144 |
| **Rosie, Normal: PRIOR .95** | .95 | 177 |
| Rosie, Faster | 1.12 | 194 |

## Other numbers

- Loudness: -17.0 LUFS over 24 lines, greetings about -17. Gain is 1.75 where Bella needed 1.35.
- A recogniser misheard 7 of 127 words at Normal, 6 at Faster, 4 at Slower.
- Timing table refitted: quietest moment inside its stop 32 of 36; hiss starts 15 ms early (median). The four misses are all
  a t between vowels, which she taps lightly; no p or b missed.
- First piece of a reply: 1943 ms of sound to make, against 2145 for Bella at Faster. By his phone's 0.34 that is an
  estimated 0.07 s sooner, not measured there.
- Model 13,275,196 bytes (Bella 13,268,191).

## Next

1. `src/app/main.js`, both the getItem and the setItem of `'amanda.pace'`: use `'amanda.pace.rosie'`. Until then the
   Faster saved on Rob's phone stacks on the new Normal. It must ship with `src/app/trial.json`, which now says Normal is the pace he chose.
2. `LICENCES.md`, the KittenTTS row: voice "Bella" is now "Rosie".
3. Rebuild `dist`; drop the old `amanda-voice.0.bin` and `amanda-voice.1.bin` from it and from anything published.
4. Not started: give each p and b a `burst`. `src/mouth/track.js` reads it: 0 to 1, how far through the phone the lips part.
   In `align.js` it is `(start of state 'P>' or 'B>' - t0) / (t1 - t0)`. `shape.js` shortens the last sound of a phrase, so scale
   it there. `greetings.json` needs a place for it too. The mouth agent expects the worst late opening to fall from about +30 to +12 ms.
5. `test/mouth-spoken.json.gz` belongs to the mouth work and was saved before Rosie went in; its times are probably Bella's.

## Known faults

- Nobody has listened to this build, and how natural she sounds was not measured.
- The recogniser often mistakes her long "ah" and "aw": heart/hot, last/lost, garden/"God in", short/shot. Making them longer did not
  help. Worth an ear.
- On the self-hosted server one visit soon after an update can mix old and new greetings or worker, whose names do not change.
- On a busy laptop up to 0.2 s of silence can fall after a short opener such as "Honestly,".
- The test "levelling is loud and never clips" failed only while the gain was being changed. It passes: 23 of 23 in
  `test/voice.test.mjs`. In `npm test`, 162 of 164 pass; "indices and strips are in range" and "the baked key shadow still
  matches the studio light" fail, and both are in `test/hair.test.js`, not the voice.
