"""Width of the hair in cm from the midline at a set of heights below the pupils: python3 sil.py picture.png [px-per-cm eye-y mid-x]"""
import sys, numpy as np; from PIL import Image
a = np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(float); L = a@[.2126, .7152, .0722]; H, W = L.shape
s, ey, mx = (map(float, sys.argv[2:5]) if len(sys.argv) > 4 else (H/17.7, H*.208, W/2)); out = []
for y in (3, 1.5, 0, -1.5, -3, -4.5, -6, -7, -8, -9, -10, -11, -12):
    r = L[int(ey-y*s)-2:int(ey-y*s)+3].mean(0) if ey-y*s < H-3 else None
    if r is None: continue
    bg = np.median(np.r_[r[int(W*.05):int(W*.12)], r[int(W*.88):int(W*.95)]]); d = np.nonzero(r < bg*.60)[0]; d = d[(np.abs(d-mx) < 11*s) & (np.abs(d-mx) > 3.5*s)]
    l, q = d[d < mx], d[d > mx]; out.append('%+5.1f  %s  %s' % (y, '%.1f' % ((mx-l.min())/s) if len(l) else '-', '%.1f' % ((q.max()-mx)/s) if len(q) else '-'))
print('below eyes / left / right\n'+'\n'.join(out))
