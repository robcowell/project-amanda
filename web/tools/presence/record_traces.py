#!/usr/bin/env python3
"""Record what the Python presence engine does, for the JavaScript port to repeat.

Runs scripted protocol v1 sessions through amanda.presence.PresenceEngine and writes, for
each, every raw random draw it made and the FaceStates that came out. The port in
web/src/presence replays the same draws and has to produce the same face
(web/test/presence.test.js).

The draws are the raw `random()` and `getrandbits()` results rather than finished
uniforms or log-normals, so the port's own versions of those are under test as well.

    python3 -B web/tools/presence/record_traces.py

Reads the orchestrator's source and changes nothing in it (hence -B). Run it again after
any change to presence, smoothing or the sample session, and commit the result.
"""

from __future__ import annotations

import base64
import gzip
import json
import random
import struct
import sys
from pathlib import Path

sys.dont_write_bytecode = True
WEB = Path(__file__).resolve().parents[2]
ORCHESTRATOR = WEB.parent / "avatar-orchestrator"
sys.path[:0] = [str(ORCHESTRATOR / "src"), str(ORCHESTRATOR / "tools")]

from amanda.avatar import protocol as p  # noqa: E402
from amanda.presence import engine as engine_module  # noqa: E402
from emit_sample_session import SESSION, START  # noqa: E402

TARGET = WEB / "test" / "presence-traces.json.gz"

#: Stored as int32 at this scale: 1e-8 resolution, room for +/-21 degrees.
SCALE = 1e8

NUMERIC = (
    "eye_yaw", "eye_pitch", "head_yaw", "head_pitch", "head_roll", "lid_open",
    "brow_left", "brow_right", "smile_left", "smile_right", "breath",
    "intensity", "eye_contact",
)
#: Stored as (frame, value) at every change, so every frame is covered exactly.
DISCRETE = ("preset", "gaze_target", "speaking", "thinking", "listening", "user_present")
#: `t` is the input. `jaw` is the previsualiser's stand-in, which its own docstring says
#: should not be ported anywhere, and which is not.
OMITTED = {"t", "jaw"}


GENERATOR = random.Random


class Recorder(GENERATOR):
    """A real generator that remembers. Overriding both methods matters: with only
    `random` overridden, Python would switch `choice` to a different algorithm."""

    def __init__(self, seed: int | None = None) -> None:
        self.floats: list[float] = []
        self.bits: list[int] = []
        super().__init__(seed)

    def random(self) -> float:
        value = super().random()
        self.floats.append(value)
        return value

    def getrandbits(self, k: int) -> int:
        value = super().getrandbits(k)
        self.bits.append(value)
        return value


def b64(fmt: str, values: list) -> str:
    return base64.b64encode(struct.pack(f"<{len(values)}{fmt}", *values)).decode()


def record(name: str, seed: int, events: list, steps_ms: list[int], window: int) -> dict:
    """`events` is [(ms, payload)], `steps_ms` the gap before each frame after the first."""
    engine_module.random.Random = Recorder  # the engine builds its own; hand it ours
    try:
        engine = engine_module.PresenceEngine(seed=seed)
    finally:
        engine_module.random.Random = GENERATOR
    rng: Recorder = engine.rng

    pending = sorted(events, key=lambda e: e[0])
    columns: dict[str, list[int]] = {key: [] for key in NUMERIC}
    changes: dict[str, list] = {key: [] for key in DISCRETE}
    sums = dict.fromkeys(NUMERIC, 0.0)
    now_ms, frames = 0, 0

    for step in [0, *steps_ms]:
        now_ms += step
        while pending and pending[0][0] <= now_ms:
            at, payload = pending.pop(0)
            engine.handle(payload, at / 1000)
        state = engine.tick(now_ms / 1000).to_dict()
        assert set(state) == {*NUMERIC, *DISCRETE, *OMITTED}, "FaceState changed shape"

        for key in DISCRETE:
            if not changes[key] or changes[key][-1][1] != state[key]:
                changes[key].append([frames, state[key]])
        frames += 1
        for key in NUMERIC:
            sums[key] += state[key]
            if frames % window == 0:
                # The frame itself, and the mean of the window: the first pins the
                # value, the second means no frame in between goes unchecked.
                columns[key] += [round(state[key] * SCALE), round(sums[key] / window * SCALE)]
                sums[key] = 0.0

    return {
        "name": name,
        "seed": seed,
        "window": window,
        "frames": frames,
        "steps_ms": steps_ms[0] if len(set(steps_ms)) == 1 else b64("H", steps_ms),
        "events": [[at, json.loads(p.encode(e, timestamp=START + at / 1000))] for at, e in events],
        "draws": b64("d", rng.floats),
        "bits": rng.bits,
        "refused": engine.smoother.refused,
        "numeric": {key: b64("i", values) for key, values in columns.items()},
        "discrete": changes,
    }


def sample_session() -> list:
    return [(round(offset * 1000), payload) for offset, payload in SESSION]


def every_preset() -> list:
    """All twelve, at several intensities, with overrides, refusals and strong signals."""
    events: list = [(0, p.GazeSetTarget(target=p.GazeTarget.OBJECT_OF_INTEREST, hold_ms=1500))]
    at = 500
    for i, preset in enumerate(p.Preset):
        events.append((at, p.PerformanceUpdate(
            preset=preset, intensity=(0.45, 0.30, 0.15, 1.0)[i % 4],
            transition_ms=(450, 0, 1200)[i % 3],
            eye_contact=0.9 if i % 5 == 0 else None, head_motion=0.3 if i % 5 == 1 else None,
            brow_activity=0.5 if i % 5 == 2 else None, smile=0.4 if i % 5 == 3 else None,
        )))
        # Too soon and too weak: refused. Then too soon but strong: accepted.
        other = list(p.Preset)[(i + 5) % 12]
        events.append((at + 300, p.PerformanceUpdate(preset=other, intensity=0.1)))
        if i % 3 == 0:
            events.append((at + 600, p.PerformanceUpdate(preset=other, intensity=0.95)))
        events.append((at + 1500, p.GazeSetTarget(target=list(p.GazeTarget)[i % 6], hold_ms=400 * (i % 2))))
        at += 4000
    return events


def storm(rng: random.Random, seconds: int) -> list:
    """Every event in the protocol, in no sensible order."""
    makers = [
        lambda: p.SessionStarted(session_id="s"), lambda: p.SessionEnded(session_id="s"),
        lambda: p.UserDetected(present=rng.random() < 0.5),
        p.UserSpeechStarted, lambda: p.UserSpeechEnded(duration_ms=rng.randrange(9000)),
        p.AssistantThinkingStarted, p.AssistantThinkingEnded,
        lambda: p.SpeechPrepare(utterance_id="u", preset=rng.choice(list(p.Preset))),
        lambda: p.SpeechStarted(utterance_id="u"), lambda: p.SpeechCompleted(utterance_id="u"),
        lambda: p.SpeechCancelled(utterance_id="u", reason=rng.choice(list(p.CancelReason))),
        lambda: p.GestureTrigger(gesture="small_nod"), p.AvatarReset,
        *[lambda: p.PerformanceUpdate(
            preset=rng.choice(list(p.Preset)), intensity=round(rng.random(), 3),
            transition_ms=rng.randrange(1500))] * 5,
        *[lambda: p.GazeSetTarget(
            target=rng.choice(list(p.GazeTarget)), hold_ms=rng.randrange(0, 2500, 500))] * 4,
    ]
    at, events = 0, []
    while at < seconds * 1000:
        at += rng.randrange(20, 1400)
        events.append((at, rng.choice(makers)()))
    return events


def main() -> int:
    script = random.Random(20261231)
    sixty = [17, 17, 16] * 20
    # A phone: uneven frames, two in the same millisecond, and the page hidden for a while.
    uneven = [script.choice((5, 8, 11, 16, 17, 33, 48, 90, 0)) for _ in range(5200)]
    uneven[2000] = 21_000

    sessions = [
        record("sample session", 1, sample_session(), sixty * 48, 8),
        record("every preset", 2, every_preset(), sixty * 52, 8),
        record("storm on a phone", 3, storm(script, 150), uneven, 12),
        record("twelve minutes idle", 4, [], [33] * (12 * 60 * 1000 // 33), 90),
    ]
    text = json.dumps({"scale": SCALE, "sessions": sessions}, separators=(",", ":"))
    TARGET.write_bytes(gzip.compress(text.encode(), 9, mtime=0))
    for s in sessions:
        print(f"{s['name']}: {s['frames']} frames, {len(s['events'])} events, "
              f"{len(base64.b64decode(s['draws'])) // 8} draws, {s['refused']} refused")
    print(f"wrote {TARGET.relative_to(WEB.parent)}, {TARGET.stat().st_size // 1024} KB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
