"""python train.py c|d SECONDS SEED [resume]: trains the reader (c) or the finder (d)."""

import os
import sys
import time

os.environ["TF_CPP_MIN_LOG_LEVEL"] = "3"
import pickle

import numpy as np
import tensorflow as tf

K = tf.keras
L = K.layers


def cb(x, c, k=3, s=1, g=False):
    if g:
        x = L.ReLU()(L.BatchNormalization()(L.DepthwiseConv2D(k, s, "same", use_bias=False)(x)))
        k = 1
        s = 1
    return L.ReLU()(L.BatchNormalization()(L.Conv2D(c, k, s, "same", use_bias=False)(x)))


def detnet(size=None):
    i = L.Input((size, size, 3))
    x = cb(i, 16, 3, 2)
    x = cb(x, 24, 3, 2)
    x = cb(x, 32)
    a = cb(x, 32)
    x = cb(a, 64, 3, 2)
    x = cb(x, 64, g=True)
    b = cb(x, 64, g=True)
    x = cb(b, 96, 3, 2, True)
    x = cb(x, 96, g=True)
    x = cb(x, 96, 5, g=True)
    x = cb(x, 96, 5, g=True)
    x = L.UpSampling2D(2)(cb(x, 64, 1))
    x = cb(L.Concatenate()([x, b]), 64, g=True)
    x = L.UpSampling2D(2)(cb(x, 32, 1))
    x = cb(L.Concatenate()([x, a]), 48)
    h = L.Conv2D(1, 1, bias_initializer=K.initializers.Constant(-4.0))(cb(x, 32))
    s = L.Conv2D(4, 1)(cb(x, 32))
    return K.Model(i, L.Concatenate()([h, s]))


def clsnet(n):
    i = L.Input((48, 48, 3))
    x = cb(i, 32)
    x = cb(x, 32)
    x = L.MaxPool2D()(x)
    x = cb(x, 64)
    x = cb(x, 64)
    x = L.MaxPool2D()(x)
    x = cb(x, 96)
    x = cb(x, 96)
    x = L.MaxPool2D()(x)
    x = cb(x, 128)
    x = L.Flatten()(cb(x, 32, 1))
    x = L.Dropout(0.3)(x)
    x = L.Dense(128, "relu")(x)
    return K.Model(i, L.Dense(n)(x))


def targets(B, N=192):
    g = N // 4
    H = np.zeros((len(B), g, g, 1), np.float32)
    S = np.zeros((len(B), g, g, 4), np.float32)
    M = np.zeros((len(B), g, g, 1), np.float32)
    yy, xx = np.mgrid[:g, :g]
    for k, b in enumerate(B):
        for x0, y0, x1, y1 in b:
            cx, cy, w, h = (x0 + x1) / 8, (y0 + y1) / 8, (x1 - x0) / 4, (y1 - y0) / 4
            i, j = min(g - 1, max(0, int(cx))), min(g - 1, max(0, int(cy)))
            sg = max(0.6, min(w, h) * 0.13)
            H[k, ..., 0] = np.maximum(H[k, ..., 0], np.exp(-((xx - i) ** 2 + (yy - j) ** 2) / (2 * sg * sg)))
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    u, v = i + dx, j + dy
                    if (
                        0 <= u < g
                        and 0 <= v < g
                        and (abs(dx) + abs(dy) == 0 or max(abs(dx) / w, abs(dy) / h) < 0.25)
                    ):
                        S[k, v, u] = [cx - u, cy - v, np.log(w), np.log(h)]
                        M[k, v, u] = 1
    return H, S, M


norm = lambda x: tf.cast(x, tf.float32) / 127.5 - 1


def fit(m, loss, data, lr, tl, mode, ck):
    n = len(data[0])
    bs = 64 if mode == "c" else 16
    o = K.optimizers.AdamW(lr, weight_decay=1e-4)

    @tf.function
    def step(x, *y):
        with tf.GradientTape() as t:
            l = loss(m(norm(x), training=True), *y)
        v = m.trainable_variables
        o.apply_gradients(zip(t.gradient(l, v), v))
        return l

    r = np.random.default_rng(0)
    t0 = time.time()
    it = 0
    av = 0
    last = t0
    while (f := (time.time() - t0) / tl) < 1:
        o.learning_rate.assign(lr * min(1, (it + 1) / 200) * (0.5 * (1 + np.cos(np.pi * f)) + 0.01))
        ix = np.sort(r.integers(0, n, bs))
        l = float(step(data[0][ix], *[d[ix] for d in data[1:]]))
        av = l if it == 0 else 0.98 * av + 0.02 * l
        it += 1
        if time.time() - last > 60:
            last = time.time()
            print(mode, it, "%.4f" % av, "epoch %.2f" % (it * bs / n), flush=True)
            m.save(ck)
    m.save(ck)


if __name__ == "__main__":
    mode, tl = sys.argv[1], float(sys.argv[2])
    seeds = sys.argv[3].split(",")
    ck = f"{mode}.keras"
    if mode == "c":
        Z = [np.load(f"c{s}.npz") for s in seeds]
        X = np.concatenate([z["X"] for z in Z])
        Y = np.concatenate([z["Y"] for z in Z])
        m = K.models.load_model(ck) if len(sys.argv) > 4 else clsnet(72)
        print(m.count_params(), X.shape)
        ce = K.losses.CategoricalCrossentropy(from_logits=True, label_smoothing=0.05)
        fit(
            m, lambda p, y: ce(tf.one_hot(y, 72), p), [X, Y], 1e-3 if len(sys.argv) > 4 else 2e-3, tl, "c", ck
        )
    else:
        X = np.load(f"d{seeds[0]}.npy", mmap_mode="r")
        B = sum([pickle.load(open(f"d{s}.pkl", "rb")) for s in seeds], [])
        H, S, M = targets(B)
        m = K.models.load_model(ck) if len(sys.argv) > 4 else detnet()
        print(m.count_params(), X.shape)

        def loss(p, H, S, M):
            q = tf.clip_by_value(tf.sigmoid(p[..., :1]), 1e-5, 1 - 1e-5)
            pos = tf.cast(H > 0.999, tf.float32)
            n = tf.reduce_sum(pos) + 1
            f = -pos * (1 - q) ** 2 * tf.math.log(q) - (1 - pos) * (1 - H) ** 4 * q**2 * tf.math.log(1 - q)
            return tf.reduce_sum(f) / n + tf.reduce_sum(tf.abs(p[..., 1:] - S) * M) / (tf.reduce_sum(M) + 1)

        fit(m, loss, [X, H, S, M], 1.5e-3 if len(sys.argv) > 4 else 3e-3, tl, "d", ck)
