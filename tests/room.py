"""Optional within-room stress test. All 24 speakers, both ears, head angle 0."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys

import numpy as np
from scipy.io import loadmat

src = Path(sys.argv[1])
if hashlib.sha256(src.read_bytes()).hexdigest() != 'd944089e3c872b27dc9dcbf9112978b7fa170c483c3b240a8a3d62a3293c994a':
    raise ValueError('unexpected input digest')
brir = loadmat(src)['brir']
assert brir.shape == (65536, 2, 24)
# Use the same stereo conversion as for the offline fixture, applied per pair.
pairs = np.moveaxis(brir, [2, 1], [0, 1])
pcm = np.rint(30000 * pairs / np.max(abs(pairs), axis=(1, 2), keepdims=True)).astype('<i2')
bridge = """
import {readFileSync} from 'node:fs'
import {experiment} from './report.mjs'
const bytes=readFileSync(0)
for(let c=0;c<48;c++){
 const x=Float64Array.from({length:65536},(_,i)=>bytes.readInt16LE(2*(65536*c+i))/32768)
 for(const level of [null,55,45,40,35,30]){
  const r=experiment(x,48000,level).summary
  const a=r.fits.T20
  console.log(JSON.stringify({speaker:1+(c>>1),ear:c%2+1,level,raw:r.baseline.T20?.seconds??null,
    sub:r.subtract.T20?.seconds??null,t20:a?.accepted?a.seconds:null,issues:a?.reasons??[...r.issues,'window']}))
 }
}
"""
out = subprocess.run(['node', '--input-type=module', '-e', bridge],
                     input=pcm.tobytes(), cwd=Path(__file__).resolve().parents[1],
                     stdout=subprocess.PIPE, check=True)
rows = [json.loads(line) for line in out.stdout.splitlines()]
assert len(rows) == 48*6
summary = []
for level in [None, 55, 45, 40, 35, 30]:
    group = [r for r in rows if r['level'] == level]
    matches = [(r, b) for r, b in zip(group, rows[::6], strict=True)
               if r['t20'] and b['t20'] and all(r[k] and b[k] for k in ['raw', 'sub'])]
    drifts = {}
    for kind in ['raw', 'sub', 't20']:
        ratios = [abs(r[kind]/b[kind]-1) for r, b in matches]
        drifts[kind] = {'median': float(np.median(ratios)), 'max': max(ratios)} if ratios else None
    summary.append(dict(level=level, passed=sum(r['t20'] is not None for r in group),
                        paired=len(matches), drift=drifts))
assert len(summary) == 6 and rows[4*6+3]['t20'] is not None
print(json.dumps({'credit': 'Adapted from Jon Francombe (2017), IoSR listening room multichannel BRIR dataset, doi:10.15126/surreydata.00813511, https://creativecommons.org/licenses/by/4.0/',
                  'summary': summary, 'cases': rows}, indent=2))
