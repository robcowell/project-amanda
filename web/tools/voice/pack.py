#!/usr/bin/env python3
"""KittenTTS nano v0.8 (fp32 ONNX) -> the small files the page downloads.

Weights travel as 8-bit numbers with one scale per channel and are expanded to fp32 on the phone before the session is
made: a quarter of the download, and the arithmetic stays float, which is about three times faster than the published int8
model here (dynamic quantisation). One graph edit: two extra inputs, dur_min and dur_max, clamp each symbol's length, so
silence at the ends is neither waited for nor synthesised.

  python3 pack.py MODEL.onnx voices.bin OUTDIR --voice Rosie
"""
import argparse, glob, gzip, hashlib, json, os
import numpy as np, onnx
from onnx import helper, numpy_helper as nh, TensorProto

VOICES = ['Jasper', 'Bella', 'Bruno', 'Luna', 'Hugo', 'Rosie', 'Leo', 'Kiki']
PART = 7_000_000

def edit(m):
    g = m.graph
    clip = next(n for n in g.node if n.op_type == 'Clip' and any('duration' in c.output for c in g.node if n.output[0] in c.input))
    cast = next(n for n in g.node if 'duration' in n.output)
    i = list(g.node).index(cast)
    g.node.insert(i, helper.make_node('Min', ['amanda_floor', 'dur_max'], ['amanda_dur'], name='amanda_min'))
    g.node.insert(i, helper.make_node('Max', [clip.output[0], 'dur_min'], ['amanda_floor'], name='amanda_max'))
    cast.input[0] = 'amanda_dur'
    for n in ('dur_min', 'dur_max'):
        g.input.append(helper.make_tensor_value_info(n, TensorProto.FLOAT, ['sequence_length']))
    del m.metadata_props[:]

def quant(a, bits=8):
    """Symmetric, one scale per slice of whichever axis loses least."""
    q = 2 ** (bits - 1) - 1; best = None
    for ax in range(a.ndim):
        b = np.moveaxis(a, ax, 0).reshape(a.shape[ax], -1)
        s = np.abs(b).max(1) / q; s[s == 0] = 1
        i = np.clip(np.rint(b / s[:, None]), -q, q)
        cost = float(((i * s[:, None] - b) ** 2).sum())
        if a.shape[ax] * 4 > a.size * .1: continue
        if best is None or cost < best[0]: best = (cost, ax, s.astype(np.float32), np.moveaxis(i.reshape((a.shape[ax],) + tuple(np.delete(a.shape, ax))), 0, ax).astype(np.int8))
    return best

def main():
    p = argparse.ArgumentParser(); p.add_argument('model'); p.add_argument('voices'); p.add_argument('out'); p.add_argument('--voice', default='Rosie'); p.add_argument('--fp32'); p.add_argument('--roundtrip')
    a = p.parse_args(); os.makedirs(a.out, exist_ok=True)
    m = onnx.load(a.model); edit(m); onnx.checker.check_model(m)
    big = []
    for t in m.graph.initializer:
        x = nh.to_array(t)
        if x.dtype == np.float32 and x.size >= 2048 and x.ndim >= 2:
            t.CopyFrom(nh.from_array(x, t.name)); big.append((t.raw_data, x))
    raw = m.SerializeToString()
    if a.fp32: open(a.fp32, 'wb').write(raw)
    parts, tensors, skel, at, back = [], [], [], 0, bytearray(raw)
    for bytes_, x in big:                       # serialised in order, so each is found after the last
        o = raw.index(bytes_, at); skel.append(raw[at:o]); at = o + len(bytes_)
        r = quant(x)
        if r is None: raise SystemExit('no axis for ' + str(x.shape))
        _, ax, s, i = r; pre = int(np.prod(x.shape[:ax])); post = int(np.prod(x.shape[ax + 1:]))
        tensors.append([o, pre, x.shape[ax], post]); parts += [s.tobytes(), i.tobytes()]
        shape = [1] * x.ndim; shape[ax] = -1
        back[o:at] = (i.astype(np.float32) * s.reshape(shape)).astype(np.float32).tobytes()
    skel.append(raw[at:]); sk = b''.join(skel)
    v = np.fromfile(a.voices, np.float32).reshape(8, -1, 256)[VOICES.index(a.voice)]
    vs = np.abs(v).max(1) / 127; vq = np.rint(v / vs[:, None]).astype(np.int8)
    if a.roundtrip: open(a.roundtrip, 'wb').write(bytes(back)); np.save(a.roundtrip + '.style.npy', (vq * vs[:, None]).astype(np.float32))
    head = json.dumps(dict(v=1, total=len(raw), skeleton=len(sk), tensors=tensors, style=[len(v), 256], voice=a.voice, sampleRate=24000, frame=600), separators=(',', ':')).encode()
    head += b' ' * (-(len(head) + 8) % 4)
    body = b'AMV1' + len(head).to_bytes(4, 'little') + head + sk + b''.join(parts) + vs.astype(np.float32).tobytes() + vq.tobytes()
    z = gzip.compress(body, 9, mtime=0); files = []; tag = next(h for h in (hashlib.sha256(z).hexdigest()[k:k + 8] for k in range(56)) if any(c.isdigit() for c in h))
    for f in glob.glob(os.path.join(a.out, 'amanda-voice.*bin')): os.remove(f)  # the name changes with the voice, so no cache can mix two
    for k in range(0, len(z), PART):
        f = f'amanda-voice.{tag}.{len(files)}.bin'; open(os.path.join(a.out, f), 'wb').write(z[k:k + PART]); files.append([f, len(z[k:k + PART])])
    print('body', len(body), 'gz', len(z), files); json.dump(dict(model=files, voice=a.voice), open(os.path.join(a.out, 'voice.json'), 'w'))

if __name__ == '__main__': main()
