"""python gen.py SEED READER_THOUSANDS FINDER_BATCHES: writes cSEED.npz and dSEED.npy."""

import multiprocessing as mp
import pickle
import sys

import numpy as np

from synth import load, many

load()
s0 = int(sys.argv[1])
nc, nd = int(sys.argv[2]), int(sys.argv[3])
with mp.Pool(2) as p:
    if nc:
        R = p.map(many, [("c", s0 + i, 1000) for i in range(nc)], chunksize=4)
        np.savez(f"c{s0}.npz", X=np.concatenate([a for a, _ in R]), Y=np.concatenate([b for _, b in R]))
        print("cls", flush=True)
    if nd:
        X = np.lib.format.open_memmap(f"d{s0}.npy", "w+", np.uint8, (nd * 250, 192, 192, 3))
        B = []
        for i, (a, b) in enumerate(p.imap(many, [("d", s0 + 5000 + i, 250) for i in range(nd)])):
            X[i * 250 : i * 250 + 250] = a
            B += b
        X.flush()
        pickle.dump(B, open(f"d{s0}.pkl", "wb"))
        print("det", flush=True)
