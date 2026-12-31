#!/usr/bin/env python3
"""Speaks prepared inputs with the fp32 model that pack.py --fp32 writes.  render.py MODEL voices.bin IN.json OUTDIR [--voice Rosie]
IN.json: [{ids,min,max,speed,chars}]; OUTDIR gets N.f32 (24 kHz mono float) and N.json (frames per symbol)."""
import json, os, sys
import numpy as np, onnxruntime as ort
VOICES = ['Jasper', 'Bella', 'Bruno', 'Luna', 'Hugo', 'Rosie', 'Leo', 'Kiki']
model, voices, src, out = sys.argv[1:5]; voice = sys.argv[6] if len(sys.argv) > 6 else 'Rosie'
s = ort.InferenceSession(model, providers=['CPUExecutionProvider']); v = np.fromfile(voices, np.float32).reshape(8, -1, 256)[VOICES.index(voice)]
os.makedirs(out, exist_ok=True)
for n, x in enumerate(json.load(open(src))):
    f = lambda a: np.array(a, np.float32)
    w, d = s.run(['waveform', 'duration'], dict(input_ids=np.array([x['ids']], np.int64), style=v[min(x['chars'], len(v) - 1)][None], speed=f([x['speed']]), dur_min=f(x['min']), dur_max=f(x['max'])))
    w.ravel().astype(np.float32).tofile(f'{out}/{n}.f32'); json.dump(d.ravel().tolist(), open(f'{out}/{n}.json', 'w'))
