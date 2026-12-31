#!/usr/bin/env python3
"""How far each curve moves the 68 face landmarks, off the ICT FaceKit mesh (MIT).

    python3 tools/presence/measure_landmarks.py /path/to/ict-facekit/FaceXModel

Writes test/perform-landmarks.json, which the tests use to ask questions of a face without
loading one: do the lips shut, does the lid follow the iris, are two presets the same
picture.
"""

import json
import sys
from pathlib import Path

WEB = Path(__file__).resolve().parents[2]
MODEL = Path(sys.argv[1])


def vertices(name, wanted):
    points = [line.split()[1:4] for line in (MODEL / f"{name}.obj").open() if line.startswith("v ")]
    return [[float(v) for v in points[i]] for i in wanted]


index = json.loads((MODEL / "vertex_indices.json").read_text())["idx_to_landmark_verts"]
rest = vertices("generic_neutral_mesh", index)

curves = {}
for path in sorted(MODEL.glob("*.obj")):
    name = path.stem
    if name.startswith(("identity", "generic", "Pupil", "cheekRaiser")):
        continue
    moved = vertices(name, index)
    curves[name] = [
        [i, *[round(a - b, 3) for a, b in zip(moved[i], rest[i], strict=True)]]
        for i in range(len(index))
        if max(abs(a - b) for a, b in zip(moved[i], rest[i], strict=True)) >= 5e-4
    ]

out = {"rest": [[round(v, 3) for v in p] for p in rest], "curves": curves}
(WEB / "test" / "perform-landmarks.json").write_text(json.dumps(out, separators=(",", ":")) + "\n")
