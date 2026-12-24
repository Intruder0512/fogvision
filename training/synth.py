"""Makes training pictures: varied signs on road scenes, with weather, camera faults and the site's own filter."""

import glob
import os
import pickle

import cv2
import numpy as np

from templates import *

cv2.setNumThreads(1)


def load():
    if os.path.exists("pool.pkl"):
        return pickle.load(open("pool.pkl", "rb"))
    from artwork import P, ras

    B = build()
    T = [[r for r in t] for _, _, _, t in B]
    used = "stop yield no-entry no-parking no-stopping no-u-turn no-left no-right no-overtaking no-horn no-heavy no-pedes no-bicycles height-limit maximum-speed keep-left turn-left turn-right go-straight roundabout horn".split()
    O = []
    for f in sorted(
        glob.glob(P + "regulatory--*.svg")
        + glob.glob(P + "information--*.svg")
        + glob.glob(P + "warning--*.svg")
    ):
        n = os.path.basename(f).split("--")[1]
        if f.count("regulatory") and any(n.startswith(u) for u in used):
            continue
        try:
            r = cv2.resize(ras(f, 384), (192, 192), interpolation=cv2.INTER_AREA)
        except Exception:
            continue
        a = r[..., 3] > 128
        c = r[..., :3][a]
        if f.count("warning--") and not ((c[:, 1] > 85) & (c[:, 2] > 150) & (c[:, 0] < 90)).mean() > 0.4:
            continue  # only the yellow/orange foreign ones
        O.append(r)
    bg = []
    for v in glob.glob("backgrounds/**/*.mp4", recursive=True):
        c = cv2.VideoCapture(v)
        n = int(c.get(7))
        for i in np.linspace(0, n - 1, 22).astype(int):
            c.set(1, int(i))
            ok, f = c.read()
            if ok:
                bg.append(cv2.resize(f, (1280, int(f.shape[0] * 1280 / f.shape[1]))))
    for f in glob.glob("backgrounds/**/*.*g", recursive=True) + ["../public/sample-road.jpg"]:
        im = cv2.imread(f)
        if im is None or min(im.shape[:2]) < 200 or im.std() < 20:
            continue
        bg.append(cv2.resize(im, None, fx=1280 / im.shape[1], fy=1280 / im.shape[1]))
    bg = [b for b in bg if b.shape[0] >= 300]
    d = ([(i, n, g) for i, n, g, _ in B], T, O, bg, pictos(), unknown())
    pickle.dump(d, open("pool.pkl", "wb"))
    return d


def dehaze(x, r, sg):
    """numpy copy of the site's dehaze shader, random strength"""
    om, cg, fl, ex, ga, sat = (
        r.uniform(0.6, 0.92),
        r.uniform(2.5, 5.5),
        r.uniform(0.25, 0.6),
        r.uniform(1, 1.3),
        r.uniform(0.82, 1),
        r.uniform(0.4, 1.3),
    )
    G = lambda a: cv2.GaussianBlur(a, (0, 0), sg)
    Y = x @ np.array([0.114, 0.587, 0.299], np.float32)
    D = G(x.min(2))
    M = G(Y)
    V = G(np.abs(Y - M))
    A = max(0.25, np.percentile(M, 99.5))
    Y = cv2.addWeighted(Y, 1 - 0.35, cv2.blur(Y, (3, 3)), 0.35, 0)
    t = np.clip(1 - om * D / A, 0.12, 1)
    J = (Y - A) / t + A
    m = (M - A) / t + A
    d = V / t
    q = np.clip((M - 0.025) / 0.095, 0, 1)
    lit = q * q * (3 - 2 * q)
    g = 1 + (np.clip(0.075 / (d + 0.004), 1, cg) - 1) * lit
    mo = m + (0.42 - m) * fl * lit
    Yo = mo + (J - m) * g
    ch = np.clip(x / np.maximum(Y, 0.02)[..., None], 0, 2)
    return np.clip(np.clip(Yo[..., None] * np.maximum(1 + (ch - 1) * sat, 0) * ex, 0, 1), 0, 1) ** ga


def pick(D, y, r):
    info, T, _, _, (A, C), _ = D
    i = info[y][0]
    if r.random() < 0.25:
        return T[y][r.integers(len(T[y]))]
    if i in ("speed-breaker", "rough-road") and r.random() < 0.75:
        return randtri(hump(r, 1 if i == "speed-breaker" else int(r.integers(2, 4))), r)
    if i in A:
        return randtri(A[i][r.integers(len(A[i]))], r)
    if i in C:
        return randcirc(
            C[i][r.integers(len(C[i]))], r, i in ("no-horn", "no-overtaking") or r.random() < 0.75
        )
    if i.startswith("speed-") and i[6:].isdigit():
        return randspeed(i[6:], r)
    if i == "no-parking":
        return randpark(r)
    if i == "no-stopping":
        return randstop2(r)
    return T[y][r.integers(len(T[y]))]


def board(im, x0, y0, x1, y1, r):
    """a plate behind and a plate below, as often seen"""
    s = y1 - y0
    if r.random() < 0.14:
        c = [
            float(v)
            for v in [
                (0.05, 0.5, 0.95),
                (0.05, 0.75, 0.95),
                (0.6, 0.25, 0.1),
                (0.92, 0.92, 0.92),
                (0.35, 0.45, 0.1),
            ][r.integers(5)]
        ]
        m = int(s * r.uniform(0.05, 0.3))
        cv2.rectangle(im, (x0 - m, y0 - m), (x1 + m, y1 + int(m * r.uniform(1, 4))), c, -1)
    if r.random() < 0.25:
        c = [(0.9, 0.9, 0.9), (0.5, 0.2, 0.05), (0.1, 0.1, 0.75), (0.1, 0.75, 0.9)][r.integers(4)]
        y = y1 + int(s * 0.05)
        h = int(s * r.uniform(0.2, 0.55))
        cv2.rectangle(im, (x0, y), (x1, y + h), c, -1)
        for q in range(int(r.integers(1, 7))):
            a = x0 + int((x1 - x0) * r.uniform(0.05, 0.8))
            cv2.rectangle(
                im, (a, y + h // 3), (a + max(1, int(s * 0.07)), y + 2 * h // 3), (0.1, 0.1, 0.1), -1
            )


def sign(tp, s, r):
    """random view of a template, about s px high -> premultiplied bgr, alpha"""
    k = max(8, int(round(s)))
    n = int(k * 1.5)
    z = cv2.resize(tp, (n, n), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    a = z[..., 3:]
    c = z[..., :3]
    if r.random() < 0.12 and tp[96, 96, :3].min() > 0:
        c = c * np.array([r.uniform(0.2, 0.8), 0.88, 1], np.float32)  # yellow face
    c = c * (1 - (f := r.uniform(0, 0.45))) + f * r.uniform(0.45, 0.8)
    c = c * r.uniform(0.35, 1.1) + r.uniform(-0.04, 0.08)
    c = c * np.float32([r.uniform(0.85, 1.12), 1, r.uniform(0.85, 1.12)])
    if r.random() < 0.35:
        c = c * (
            1
            + r.uniform(-0.4, 0.4)
            * np.linspace(-1, 1, n, dtype=np.float32)[
                (slice(None), None, None) if r.random() < 0.5 else (None, slice(None), None)
            ]
        )
    if r.random() < 0.15:
        c = c.copy()
        x, y = r.integers(0, n, 2)
        q = max(1, int(n * r.uniform(0.08, 0.3)))
        cv2.circle(c, (int(x), int(y)), q, [float(v) for v in r.uniform(0, 0.6, 3)], -1)
    p = max(2, int(k * 0.12))
    w = k + 2 * p
    sx = r.uniform(0.66, 1.08)
    an = np.deg2rad(r.normal(0, 5))
    cx = w / 2
    q = np.float32([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) * [sx, 1] + r.normal(
        0, 0.025, (4, 2)
    )
    R = np.array([[np.cos(an), -np.sin(an)], [np.sin(an), np.cos(an)]])
    q = (q @ R.T) * k + cx
    M = cv2.getPerspectiveTransform(np.float32([[0, 0], [n, 0], [n, n], [0, n]]), np.float32(q))
    o = cv2.warpPerspective(
        np.dstack([np.clip(c, 0, 1) * a, a]).astype(np.float32), M, (w, w), flags=cv2.INTER_LINEAR
    )
    al = o[..., 3]
    ys, xs = np.where(al > 0.4)
    if len(xs) < 6:
        return None
    return o[..., :3], al, (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)


def paste(im, sg, x, y, T=1.0, A=None):
    o, al, b = sg
    h, w = al.shape
    H, W = im.shape[:2]
    x0, y0, x1, y1 = max(0, x), max(0, y), min(W, x + w), min(H, y + h)
    if x1 <= x0 or y1 <= y0:
        return
    s = (slice(y0 - y, y1 - y), slice(x0 - x, x1 - x))
    im[y0:y1, x0:x1] = im[y0:y1, x0:x1] * (1 - al[s][..., None]) + o[s]


def distract(im, r, scale):
    H, W = im.shape[:2]
    c = [
        float(v)
        for v in (
            r.uniform(0, 1, 3)
            if r.random() < 0.5
            else [(0.1, 0.1, 0.85), (0.7, 0.35, 0.05), (0.05, 0.75, 0.95), (0.95, 0.95, 0.95)][r.integers(4)]
        )
    ]
    c2 = [float(v) for v in r.uniform(0, 1, 3)]
    x, y = int(r.integers(0, W)), int(r.integers(0, H))
    w, h = int(scale * r.uniform(0.5, 3)), int(scale * r.uniform(0.4, 2))
    k = r.random()
    q = max(2, int(scale * 0.5))
    if k < 0.45:
        cv2.rectangle(im, (x, y), (x + w, y + h), c, -1)
        if r.random() < 0.5:
            cv2.rectangle(im, (x, y), (x + w, y + h), c2, max(1, h // 10))
        if h > 6:
            u = (im * 255).astype(np.uint8)
            cv2.putText(
                u,
                "".join(chr(r.integers(65, 91)) for _ in range(r.integers(2, 9))),
                (x + 2, y + int(h * 0.7)),
                int(r.integers(0, 5)),
                h / 45,
                [v * 255 for v in c2],
                max(1, h // 16),
                cv2.LINE_AA,
            )
            im[:] = u.astype(np.float32) / 255
    elif k < 0.65:
        cv2.circle(im, (x, y), q, c, -1 if r.random() < 0.6 else max(1, q // 4), cv2.LINE_AA)
    elif k < 0.75:
        cv2.ellipse(im, (x, y), (w // 2 + 1, h // 2 + 1), 0, 0, 360, c, -1, cv2.LINE_AA)
    elif k < 0.85:
        cv2.fillPoly(im, [np.int32([[x, y], [x + w, y + h], [x - w // 2, y + h]])], c, cv2.LINE_AA)
    else:
        cv2.line(
            im,
            (x, y),
            (x + int(r.normal(0, 60)), y + int(r.normal(0, 60))),
            c,
            int(r.integers(1, 6)),
            cv2.LINE_AA,
        )


def camera(im, r, sg):
    if r.random() < 0.65:
        b = r.uniform(0.05, 2.2)
        H = im.shape[0]
        d = np.linspace(r.uniform(0.6, 1.2), r.uniform(0.4, 1), H, dtype=np.float32)[:, None, None]
        t = np.exp(-b * d)
        im = im * t + r.uniform(0.35, 0.85) * (1 - t)
    u = r.random()
    if u < 0.3:
        im = im * np.exp(r.uniform(np.log(0.14), np.log(0.7)))
    elif u < 0.5:
        im = np.minimum(im * r.uniform(1.2, 2.6), 1.0)
    if r.random() < 0.6:
        im = cv2.GaussianBlur(im, (0, 0), r.uniform(0.3, 1.1))
    if r.random() < 0.2:
        n = int(r.integers(2, 5))
        im = cv2.blur(im, (n, 1) if r.random() < 0.7 else (1, n))
    im = im + r.normal(0, r.uniform(0.002, 0.018), im.shape).astype(np.float32)
    im = np.clip(im, 0, 1).astype(np.float32)
    if r.random() < 0.6:
        im = dehaze(im, r, sg)
    im = (np.clip(im, 0, 1) * 255).astype(np.uint8)
    if r.random() < 0.5:
        im = cv2.imdecode(cv2.imencode(".jpg", im, [1, int(r.integers(45, 95))])[1], 1)
    return im


def backdrop(bg, w, h, r, half):
    b = bg[r.integers(len(bg))]
    z = r.uniform(0.6, 1.6) * (2 if half else 1)
    cw, ch = int(w * z), int(h * z)
    H, W = b.shape[:2]
    cw, ch = min(cw, W), min(ch, H)
    x, y = r.integers(0, W - cw + 1), r.integers(0, H - ch + 1)
    c = cv2.resize(b[y : y + ch, x : x + cw], (w, h), interpolation=cv2.INTER_AREA if z > 1 else 1)
    if r.random() < 0.5:
        c = c[:, ::-1]
    c = c.astype(np.float32) / 255
    return np.clip(c * r.uniform(0.6, 1.25) * np.float32(r.uniform(0.85, 1.15, 3)), 0, 1).copy()


def det_sample(D, r, N=192):
    info, T, O, bg, _, U = D
    im = backdrop(bg, N, N, r, True)
    boxes = []
    for _ in range(r.integers(0, 6)):
        distract(im, r, np.exp(r.uniform(2, 4)))
    for _ in range(r.choice([0, 1, 2, 3], p=[0.2, 0.45, 0.25, 0.1])):
        s = np.exp(r.uniform(np.log(9), np.log(85)))
        sg = sign(pick(D, int(r.integers(len(T))), r), s, r)
        if sg is None:
            continue
        w = sg[1].shape[0]
        x, y = int(r.uniform(-0.1 * w, N - 0.9 * w)), int(r.uniform(-0.1 * w, N - 0.9 * w))
        b = (x + sg[2][0], y + sg[2][1], x + sg[2][2], y + sg[2][3])
        if (
            any(min(b[2], q[2]) > max(b[0], q[0]) and min(b[3], q[3]) > max(b[1], q[1]) for q in boxes)
            or b[0] < -3
            or b[1] < -3
            or b[2] > N + 3
            or b[3] > N + 3
        ):
            continue
        if r.random() < 0.75:
            q = max(1, int(s * 0.07))
            c = [float(v) for v in np.repeat(r.uniform(0.1, 0.8), 3)]
            cv2.rectangle(
                im, ((b[0] + b[2]) // 2 - q // 2, b[3] - 2), ((b[0] + b[2]) // 2 - q // 2 + q, N), c, -1
            )
        board(im, *map(int, b), r)
        paste(im, sg, x, y)
        boxes.append(b)
    return camera(im, r, 9.5), boxes


def crop(im, b, r, j, out=48):
    cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
    s = max(b[2] - b[0], b[3] - b[1])
    cx += r.normal(0, j) * s
    cy += r.normal(0, j) * s
    s *= 1.2 * np.exp(r.normal(0, j))
    M = np.float32([[out / s, 0, out / 2 - cx * out / s], [0, out / s, out / 2 - cy * out / s]])
    if s > out * 1.5:
        f = out * 1.2 / s
        im = cv2.resize(im, None, fx=f, fy=f, interpolation=cv2.INTER_AREA)
        M = np.float32([[M[0, 0] / f, 0, M[0, 2]], [0, M[1, 1] / f, M[1, 2]]])
    return cv2.warpAffine(im, M, (out, out), flags=1, borderMode=cv2.BORDER_REPLICATE)


def cls_sample(D, r):
    info, T, O, bg, _, U = D
    s = np.exp(r.uniform(np.log(16), np.log(120)))
    N = int(max(64, s * 2.2))
    im = backdrop(bg, N, N, r, False)
    K = len(T)
    u = r.random()
    if u < 0.8:
        y = int(r.integers(K))
        sg = sign(pick(D, y, r), s, r)
    else:
        y = K
        sg = None
        if u > 0.88:
            m = U[r.integers(len(U))]
            q = r.random()
            sg = sign(
                O[r.integers(len(O))]
                if q < 0.4
                else randtri(m, r)
                if q < 0.75
                else randcirc(m, r, r.random() < 0.5),
                s,
                r,
            )
        if u <= 0.88:
            for _ in range(r.integers(0, 4)):
                distract(im, r, s)
    c = N // 2
    if sg:
        q = max(1, int(s * 0.07))
        if r.random() < 0.6:
            cv2.rectangle(
                im,
                (c - q // 2, c),
                (c + q // 2 + 1, N),
                [float(v) for v in np.repeat(r.uniform(0.1, 0.8), 3)],
                -1,
            )
        w = sg[1].shape[0]
        o = c - w // 2
        board(im, *[int(o + v) for v in sg[2]], r)
        paste(im, sg, o, o)
        b = tuple(o + v for v in sg[2])
    else:
        b = (c - s / 2, c - s / 2, c + s / 2, c + s / 2)
    return crop(camera(im, r, 19), b, r, 0.075), y


def many(a):
    kind, seed, n = a
    D = load()
    r = np.random.default_rng(seed)
    if kind == "c":
        X = np.zeros((n, 48, 48, 3), np.uint8)
        Y = np.zeros(n, np.int64)
        for i in range(n):
            X[i], Y[i] = cls_sample(D, r)
        return X, Y
    X = np.zeros((n, 192, 192, 3), np.uint8)
    B = []
    for i in range(n):
        X[i], b = det_sample(D, r)
        B.append(b)
    return X, B
