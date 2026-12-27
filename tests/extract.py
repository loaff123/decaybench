"""Optional reconstruction of surrey.wav from the documented angle_0.0.mat."""
import hashlib
from pathlib import Path
import sys

import numpy as np
from scipy.io import loadmat, wavfile

source = Path(sys.argv[1])
if hashlib.sha256(source.read_bytes()).hexdigest() != 'd944089e3c872b27dc9dcbf9112978b7fa170c483c3b240a8a3d62a3293c994a':
    raise ValueError('unexpected input digest')
# Front centre loudspeaker, both ears, one shared gain.
pair = loadmat(source)['brir'][:, :, 2]
assert pair.shape == (65536, 2)
wavfile.write(sys.argv[2], 48000, np.rint(30000 * pair / np.max(np.abs(pair))).astype('<i2'))
