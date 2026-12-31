# Amanda in a browser: how the parts fit

Goal: tap a link on an ordinary phone, a lifelike woman looks up, says hello and talks with you.
Under 5 MB over the wire before her first word, first word within 3 s of the tap, 60 fps for ten minutes
on a mid-range phone, one line of code to embed. No Unreal, no graphics-card server.

"First word within 3 s" is two numbers, because browsers refuse sound until a tap inside the page:
page open -> she is on screen and looking up; tap -> first audible word. Report both.

## Ground rules
- Plain ES modules, no TypeScript, no framework. `three` for WebGL2, bundled with esbuild. Runs with no network after load.
- Units and axes are ICT-FaceKit's: about 1 cm, y up, +z towards the viewer, +x = HER left (`_L` curves are +x).
- Curves are ARKit names, 0..1 (`jawOpen`, `mouthClose`, `eyeBlink_L`...). `src/perform/curves.js` holds the list.
- Protocol v1 is unchanged. Sound never travels on it. A browser is just another v1 client.
- Head and face only. AI disclosure always on screen. API keys never reach the browser.
- Until Rob picks her blind over the Unreal version she is called a stand-in.
- Phones first: pixel ratio capped, resolution adapts to hold frame rate, everything stops when the page is hidden.
- Shipped material: MIT / Apache / BSD / CC0 / CC-BY only. No GPL/AGPL (espeak, piper), nothing non-commercial, nothing of
  Epic's, no real person's likeness. Every third-party thing goes in `LICENCES.md` with source and licence.

## Interfaces

### face  (`src/face/index.js`)
    const face = await createFace(canvas, { assetBase, look: 'real'|'engraved', maxPixelRatio, onProgress })
    face.render({ now, curves, head:{yaw,pitch,roll}, eyes:{yaw,pitch} })   // seconds, 0..1, degrees
    face.resize(); face.dispose(); face.stats -> { fps, scale, triangles, bytes }
    face.lipGap(curves) -> cm between inner lips at the mouth centre, for the closure test
Head +yaw = towards her left, +pitch = up, +roll = her left ear to shoulder. Eyes are relative to the head.

### hair  (`src/hair/index.js`)
    const hair = await createHair({ assetBase, skull })
    hair.object3D            // child of the head bone, so it turns with her
    hair.update(now, headQuaternion)   // light secondary motion, optional

### presence  (`src/presence/index.js`) port of amanda.presence + performance.smoothing
    const p = new PresenceEngine({ seed }); p.handle(envelope, now); const state = p.tick(now)

### perform  (`src/perform/index.js`)
    composeFrame(state, mouthCurves) -> { curves, head, eyes }
All 12 presets must be visible on the face, within the 0.45 intensity ceiling. Rob's tuned values carry over:
head motion x2.5, blink owned by presence alone, eyes and head measured as in CLAUDE.md.

### mouth  (`src/mouth/index.js`)
    phonesFor(text) -> [{ p:'HH', stress:0|1|2, word:3 }]          // ARPAbet, own G2P, no espeak
    timePhones(phones, { durationMs?, rate? }) -> [{ p, t0, t1 }]  // ms
    buildTrack(timedPhones) -> { durationMs, sample(ms) -> curves }

### voice  (`src/voice/index.js`)
    const v = await createVoice({ prefer:['device','claude','browser','silent'], assetBase, onProgress })
    v.kind; v.exact            // exact = real samples and real phone timings
    const u = v.say({ id, text, preset })                 // queued; phrases play back to back
    v.on('start'|'end', ({id, text, track, durationMs}) => ...)   // start = first sound is audible
    v.position() -> { id, ms } | null                      // what is being HEARD now
    await v.stop({ fadeMs:80 }) -> { heardText }           // only words really heard
Everything visual follows `position()`, never a wall clock started at the call.

### brain  (`src/brain/index.js`)
    const c = createConversation({ think, voice, emit, classify })
    c.userSaid(text); c.interrupt(); c.history
    think({ messages, signal, onText }) -> Promise<text>
`emit(event, payload)` sends protocol v1 envelopes to presence. Adapters in `src/brain/`: `claudePage.js`
(claude.ai page: `sample`, `dictation`, `tts`), `server.js` (our session server), `scripted.js` (tests).
On interruption the face is told first, then the sound fades, and history keeps only what was heard.

### app  (`src/app/`)
`main.js` wires it together for the trial page; `embed.js` is the one-line script for any site.

## Size budget over the wire, before the first word
code 300 KB, mesh + morphs 900 KB, textures 1.6 MB, hair 700 KB, greeting 80 KB. Total target 3.6 MB, limit 5 MB.
The on-device voice model streams in after the greeting has started.

## Working together
Each part is owned by one agent, who writes only in its own folders and `test/<part>*`. Nobody commits; the lead does.
Software WebGL renders are slow and there are 4 cores: run any headless render as `flock /tmp/amanda-gl.lock node ...`.
Tests: `node --test test/` must run in under a minute.
