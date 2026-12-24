"""The Indian road signs (IRC:67) the site knows, fixed and randomly varied. The order here is the class order."""

import os

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from artwork import P, ras

S = 192
F = lambda n: cv2.resize(ras(P + n + ".svg", S * 2), (S, S), interpolation=cv2.INTER_AREA)
RED = (38, 28, 200)
BLUE = (150, 80, 10)


def canvas(sc=4):
    return Image.new("L", (S * sc, S * sc), 0)


def shape(kind, k=1.0):
    im = canvas()
    d = ImageDraw.Draw(im)
    n = S * 4
    c = n / 2
    if kind == "circle":
        r = 0.485 * n * k
        d.ellipse([c - r, c - r, c + r, c + r], fill=255)
    else:
        cy = 0.62 * n
        R = 0.60 * n * k * 0.98
        pts = [(c + R * np.sin(a), cy - R * np.cos(a)) for a in (0, 2.0944, 4.1888)]
        q = 0.035 * n
        d.polygon([(c + (x - c) * (1 - q / R), cy + (y - cy) * (1 - q / R)) for x, y in pts], fill=255)
        d.line(
            [(c + (x - c) * (1 - q / R), cy + (y - cy) * (1 - q / R)) for x, y in pts + pts[:2]],
            fill=255,
            width=int(q * 1),
            joint="curve",
        )
        for x, y in pts:
            x, y = c + (x - c) * (1 - q / R), cy + (y - cy) * (1 - q / R)
            d.ellipse([x - q / 2, y - q / 2, x + q / 2, y + q / 2], fill=255)
    return np.array(im.resize((S, S), Image.LANCZOS), np.float32) / 255


def lay(b, m, col):
    m = m[..., None]
    return b * (1 - m) + np.array(col, np.float32) * m


def rgba(b, a):
    return np.dstack([b, a * 255]).clip(0, 255).astype(np.uint8)


def picto(name, keep=None):
    """dark pictogram of a sign, tight, as 0..1 mask"""
    r = F(name).astype(np.float32)
    v = r[..., :3].max(2)
    a = r[..., 3] / 255
    m = np.clip((95 - v) / 50, 0, 1) * (a > 0.9)
    bw = (m > 0.4).astype(np.uint8)
    n, l, st, _ = cv2.connectedComponentsWithStats(bw)
    for i in range(1, n):
        x, y, w, h, ar = st[i]
        if (w > 0.72 * S and h > 0.72 * S) or ar < 12:
            m[l == i] = 0  # border line, specks
    if keep:
        m = keep(m)
    ys, xs = np.where(m > 0.4)
    return m[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]


def place(m, cx, cy, W, H):
    s = min(W / m.shape[1], H / m.shape[0]) * S
    r = cv2.resize(
        m, (max(1, int(m.shape[1] * s)), max(1, int(m.shape[0] * s))), interpolation=cv2.INTER_AREA
    )
    o = np.zeros((S, S), np.float32)
    x = int(cx * S - r.shape[1] / 2)
    y = int(cy * S - r.shape[0] / 2)
    o[y : y + r.shape[0], x : x + r.shape[1]] = r
    return o


def tri(m, W=0.5, H=0.42, cy=0.63, k=0.70):
    a = shape("tri")
    b = lay(np.zeros((S, S, 3), np.float32), a, RED)
    b = lay(b, shape("tri", k), (250, 250, 250))
    return rgba(lay(b, place(m, 0.5, cy, W, H), (20, 18, 18)), a)


FT = {}


def font(p, s):
    return FT.setdefault((p, s), ImageFont.truetype(p, s))


def text(t, p, H):
    f = font(p, 600)
    x0, y0, x1, y1 = f.getbbox(t)
    im = Image.new("L", (x1 - x0, y1 - y0), 0)
    ImageDraw.Draw(im).text((-x0, -y0), t, 255, f)
    return np.array(im, np.float32) / 255


def ring(k=0.79):
    a = shape("circle")
    b = lay(np.zeros((S, S, 3), np.float32), a, RED)
    return lay(b, shape("circle", k), (250, 250, 250)), a


def slash():
    im = canvas()
    d = ImageDraw.Draw(im)
    n = S * 4
    d.line([n * 0.19, n * 0.19, n * 0.81, n * 0.81], fill=255, width=int(n * 0.075))
    return np.array(im.resize((S, S), Image.LANCZOS), np.float32) / 255


def circ(m, W=0.56, H=0.5, sl=False):
    b, a = ring()
    b = lay(b, place(m, 0.5, 0.5, W, H), (20, 18, 18))
    b = lay(b, slash(), RED) if sl else b
    return rgba(b, a)


def speed(t, p, W=0.60, H=0.36):
    return circ(text(t, p, H), W, H)


FONTS = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-Bold.ttf",
]
import glob

FONTS += [f for f in glob.glob("fonts/*.ttf")] + [
    f
    for f in glob.glob("/usr/share/fonts/truetype/liberation*/*")
    if f.endswith(("LiberationSans-Bold.ttf", "LiberationSansNarrow-Bold.ttf"))
]
W = "warning--"
R = "regulatory--"
flipv = lambda m: m[::-1]
fliph = lambda m: m[:, ::-1]


def T(*ns, **kw):
    big = dict(k=0.765, W=0.58, H=kw.get("H", 0.42) * 1.17, cy=0.625)

    def make():
        return [tri(picto(W + n), **kw) for n in ns] + [tri(picto(W + n), **big) for n in ns]

    make.symbols = ns
    return make


def Rr(*ns):
    return lambda: [F(R + n) for n in ns]


def both(a, b):
    return lambda: a() + b()


def Cc(n, sl):
    return lambda: [circ(picto(R + n), sl=sl)]


Q = [  # id, name, group, templates
    ("stop", "Stop", "rule", Rr("stop--g1")),
    ("give-way", "Give way", "rule", Rr("yield--g1")),
    ("no-entry", "No entry", "rule", Rr("no-entry--g1")),
    ("no-parking", "No parking", "rule", Rr("no-parking--g1", "no-parking--g1", "no-parking--g2")),
    ("no-stopping", "No stopping", "rule", Rr("no-stopping--g1")),
    ("no-u-turn", "No U-turn", "rule", Rr("no-u-turn--g1", "no-u-turn--g2", "no-u-turn--g3")),
    ("no-left-turn", "No left turn", "rule", Rr("no-left-turn--g1", "no-left-turn--g2", "no-left-turn--g5")),
    ("no-right-turn", "No right turn", "rule", Rr("no-right-turn--g1", "no-right-turn--g2")),
    ("no-overtaking", "No overtaking", "rule", Rr("no-overtaking--g1", "no-overtaking--g5")),
    ("no-horn", "No horn", "rule", Rr("no-horn--g1", "no-horn--g2")),
    ("no-trucks", "No trucks", "rule", Rr("no-heavy-goods-vehicles--g1", "no-heavy-goods-vehicles--g4")),
    ("no-pedestrians", "No pedestrians", "rule", Rr("no-pedestrians--g1", "no-pedestrians--g2")),
    ("no-cycles", "No cycles", "rule", Rr("no-bicycles--g1", "no-bicycles--g2")),
    ("height-limit", "Height limit", "rule", Rr("height-limit--g1")),
    *[
        (
            f"speed-{v}",
            f"Speed limit {v}",
            "speed",
            (
                lambda v: (
                    lambda: [speed(str(v), p, w, h) for p in FONTS for w, h in ((0.62, 0.37), (0.68, 0.45))]
                )
            )(v),
        )
        for v in (10, 15, 20, 25, 30, 40, 50, 60, 65, 70, 80, 90, 100, 120)
    ],
    ("keep-left", "Keep left", "must", Rr("keep-left--g1")),
    ("turn-left", "Turn left", "must", Rr("turn-left--g1", "turn-left-ahead--g1")),
    ("turn-right", "Turn right", "must", Rr("turn-right--g1", "turn-right-ahead--g1")),
    ("ahead-only", "Ahead only", "must", Rr("go-straight--g1")),
    ("ahead-or-left", "Ahead or left", "must", Rr("go-straight-or-turn-left--g1")),
    ("ahead-or-right", "Ahead or right", "must", Rr("go-straight-or-turn-right--g1")),
    ("roundabout-must", "Roundabout", "must", Rr("roundabout--g1")),
    ("sound-horn", "Sound horn", "must", Rr("horn--g1")),
    ("left-bend", "Left bend", "warn", T("curve-left--g1", "curve-left--g2")),
    (
        "right-bend",
        "Right bend",
        "warn",
        lambda: [
            tri(picto(W + "curve-right--g1")),
            tri(picto(W + "curve-right--g2")),
            tri(fliph(picto(W + "curve-left--g1"))),
        ],
    ),
    ("left-hairpin", "Left hairpin bend", "warn", T("hairpin-curve-left--g3", "hairpin-curve-left--g1")),
    (
        "right-hairpin",
        "Right hairpin bend",
        "warn",
        lambda: [
            tri(picto(W + "hairpin-curve-right--g3")),
            tri(fliph(picto(W + "hairpin-curve-left--g3"))),
            tri(fliph(picto(W + "hairpin-curve-left--g1"))),
        ],
    ),
    (
        "left-reverse-bend",
        "Bends, first left",
        "warn",
        T("double-curve-first-left--g1", "double-curve-first-left--g2"),
    ),
    (
        "right-reverse-bend",
        "Bends, first right",
        "warn",
        T("double-curve-first-right--g1", "double-curve-first-right--g2"),
    ),
    ("crossroads", "Crossroads", "warn", T("crossroads--g1", "crossroads--g3", "crossroads--g6")),
    (
        "side-road-left",
        "Side road on left",
        "warn",
        T(
            "junction-with-a-side-road-perpendicular-left--g1",
            "junction-with-a-side-road-perpendicular-left--g3",
        ),
    ),
    (
        "side-road-right",
        "Side road on right",
        "warn",
        T(
            "junction-with-a-side-road-perpendicular-right--g1",
            "junction-with-a-side-road-perpendicular-right--g3",
        ),
    ),
    ("t-junction", "T-junction", "warn", T("t-roads--g2")),
    ("y-junction", "Y-junction", "warn", T("y-roads--g1", "y-roads--g2")),
    ("roundabout", "Roundabout ahead", "warn", T("roundabout--g1", "roundabout--g2")),
    ("narrow-road", "Road narrows", "warn", T("road-narrows--g1", "road-narrows--g2")),
    (
        "road-widens",
        "Road widens",
        "warn",
        lambda: [tri(flipv(picto(W + "road-narrows--g1"))), tri(flipv(picto(W + "road-narrows--g2")))],
    ),
    ("narrow-bridge", "Narrow bridge", "warn", T("narrow-bridge--g3", "narrow-bridge--g1")),
    ("slippery", "Slippery road", "warn", T("slippery-road-surface--g1", "slippery-road-surface--g2")),
    (
        "loose-gravel",
        "Loose gravel",
        "warn",
        T("loose-road-surface--g1", "loose-road-surface--g3", "loose-road-surface--g4"),
    ),
    (
        "pedestrian-crossing",
        "Pedestrian crossing",
        "warn",
        T("pedestrians-crossing--g1", "pedestrians-crossing--g5", "pedestrians-crossing--g4"),
    ),
    (
        "school",
        "School ahead",
        "warn",
        T("children--g1", "children--g2", "children--g3", "children--g4", "children--g6"),
    ),
    ("men-at-work", "Men at work", "warn", T("roadworks--g1", "roadworks--g2", "roadworks--g3")),
    (
        "cattle",
        "Cattle",
        "warn",
        T("domestic-animals--g3", "domestic-animals--g1", "domestic-animals--g7", "domestic-animals--g8"),
    ),
    ("cycle-crossing", "Cycle crossing", "warn", T("bicycles-crossing--g1", "bicycles-crossing--g2")),
    (
        "falling-rocks",
        "Falling rocks",
        "warn",
        T(
            "falling-rocks-or-debris-left--g1",
            "falling-rocks-or-debris-right--g1",
            "falling-rocks-or-debris-right--g4",
        ),
    ),
    ("steep-ascent", "Steep climb", "warn", T("steep-ascent--g1", "steep-ascent--g2")),
    ("steep-descent", "Steep descent", "warn", T("steep-descent--g2", "steep-descent--g1")),
    ("speed-breaker", "Speed breaker", "warn", T("road-bump--g1", "road-bump--g2", H=0.2)),
    ("rough-road", "Rough road", "warn", T("uneven-road--g1", "uneven-road--g2", H=0.2)),
    ("dip", "Dangerous dip", "warn", T("dip--g1", "dip--g2", H=0.24)),
    (
        "level-crossing-gate",
        "Railway crossing with gate",
        "warn",
        T("railroad-crossing-with-barriers--g1", "railroad-crossing-with-barriers--g4"),
    ),
    (
        "level-crossing-open",
        "Railway crossing without gate",
        "warn",
        T(
            "railroad-crossing-without-barriers--g2",
            "railroad-crossing-without-barriers--g3",
            "railroad-crossing-without-barriers--g4",
            "railroad-crossing-without-barriers--g1",
        ),
    ),
    (
        "merge-left",
        "Traffic joins from left",
        "warn",
        T("traffic-merges-left--g2", "traffic-merges-left--g1"),
    ),
    (
        "merge-right",
        "Traffic joins from right",
        "warn",
        T("traffic-merges-right--g2", "traffic-merges-right--g1"),
    ),
    ("two-way", "Two-way traffic", "warn", T("two-way-traffic--g1", "two-way-traffic--g2")),
    ("signals", "Traffic lights ahead", "warn", lambda: [F(W + "traffic-signals--g1")]),
    ("danger", "Danger", "warn", T("other-danger--g1", "other-danger--g3")),
]


# --- random versions, for training ---
def pictos():
    t = lambda *n: [picto(W + x) for x in n]
    g = lambda *n: [picto(R + x) for x in n]
    D = {}
    for cid, _, _, make in Q:
        if hasattr(make, "symbols"):
            D[cid] = [picto(W + n) for n in make.symbols]
    D["right-bend"] = t("curve-right--g1", "curve-right--g2") + [
        fliph(m) for m in t("curve-left--g1", "curve-left--g2")
    ]
    D["right-hairpin"] = t("hairpin-curve-right--g3") + [
        fliph(m) for m in t("hairpin-curve-left--g3", "hairpin-curve-left--g1")
    ]
    D["left-hairpin"] += [fliph(m) for m in t("hairpin-curve-right--g3")]
    D["road-widens"] = [flipv(m) for m in t("road-narrows--g1", "road-narrows--g2")]
    C = {
        "no-u-turn": t("hairpin-curve-left--g1")
        + [fliph(m) for m in t("hairpin-curve-left--g1", "hairpin-curve-right--g3")]
        + t("hairpin-curve-right--g3"),
        "no-left-turn": t("turn-left--g1", "turn-left--g2", "curve-left--g2", "curve-left--g3"),
        "no-right-turn": t("turn-right--g1", "turn-right--g2", "curve-right--g2", "curve-right--g3"),
        "no-trucks": g("no-heavy-goods-vehicles--g1", "no-heavy-goods-vehicles--g3"),
        "no-pedestrians": g("no-pedestrians--g1") + t("pedestrians-crossing--g4"),
        "no-cycles": g("no-bicycles--g1") + t("bicycles-crossing--g1"),
        "no-horn": g("no-horn--g1", "no-horn--g2"),
        "no-overtaking": g("no-overtaking--g5"),
    }
    return D, C


def hump(r, n):
    """speed breaker (one hump) or rough road (two or three), as painted in India"""
    w = 300
    H = int(w / n * r.uniform(0.28, 0.62))
    base = int(r.uniform(0, 28))
    m = np.zeros((H + base + 2, w), np.uint8)
    u = w / n
    gap = r.uniform(0.0, 0.14) * u
    fl = r.uniform(0.0, 0.16) * w if n == 1 else 0
    x = np.arange(w)
    for i in range(n):
        a, b = i * u + gap / 2 + fl, (i + 1) * u - gap / 2 - fl
        t = np.clip((x - a) / (b - a), 0, 1)
        y = np.sin(np.pi * t) ** r.uniform(0.5, 1.2) * H
        for q in np.where((x >= a) & (x <= b))[0]:
            m[H - int(y[q]) : H + 1, q] = 255
    if base:
        m[H:] = 255
    return m.astype(np.float32) / 255


def unknown():
    bad = "curve hairpin crossroads junction roads roundabout narrow widens slippery loose pedest child school roadwork animals railroad falling steep descent ascent bump uneven dip merge signal danger two-way bicycl winding turn divided go-straight lane keep yield stop danger triple reverse overtak".split()
    o = []
    for f in sorted(glob.glob(P + "warning--*.svg") + glob.glob(P + "regulatory--no-*.svg")):
        n = os.path.basename(f)[:-4]
        if any(b in n for b in bad + ["horn", "parking", "heavy", "entry"]):
            continue
        try:
            m = picto(n)
        except Exception:
            continue
        if m.sum() > 400:
            o.append(m)
    return o


def thick(m, r, top=3):
    k = r.integers(-1, top)
    m = m.astype(np.float32)
    return m if k <= 0 else cv2.dilate(m, np.ones((k + 1, k + 1), np.uint8))


def red(r):
    return (float(r.uniform(15, 60)), float(r.uniform(15, 60)), float(r.uniform(165, 235)))


_sh = {}


def sh(kind, k):
    k = round(k, 2)
    return _sh.setdefault((kind, k), shape(kind, k))


def slash2(r):
    n = S
    m = np.zeros((n, n), np.uint8)
    cv2.line(
        m,
        (int(n * 0.17), int(n * 0.17)),
        (int(n * 0.83), int(n * 0.83)),
        255,
        int(n * r.uniform(0.055, 0.11)),
        cv2.LINE_AA,
    )
    m = m.astype(np.float32) / 255
    return m if r.random() < 0.72 else m[:, ::-1]


def randtri(m, r):
    k = r.uniform(0.66, 0.84)
    q = (k - 0.66) / 0.18
    z = r.uniform(0.42, 0.54) + 0.12 * q
    a = sh("tri", 1.0)
    rd = red(r)
    b = lay(np.zeros((S, S, 3), np.float32), a, rd)
    b = lay(b, sh("tri", k), (248, 248, 248))
    wide = m.shape[1] / m.shape[0] > 1.7
    p = place(
        thick(m, r),
        0.5 + r.normal(0, 0.012),
        (0.66 if wide else 0.625) + r.normal(0, 0.015),
        z * (1.12 if wide else 1),
        z * 0.86,
    )
    return rgba(lay(b, p, (20, 18, 18)), a)


def randcirc(m, r, sl, top=3):
    k = r.uniform(0.70, 0.87)
    z = k * r.uniform(0.66, 0.84)
    a = sh("circle", 1.0)
    rd = red(r)
    b = lay(np.zeros((S, S, 3), np.float32), a, rd)
    b = lay(b, sh("circle", k), (248, 248, 248))
    p = place(thick(m, r, top), 0.5 + r.normal(0, 0.01), 0.5 + r.normal(0, 0.01), z, z * 0.9)
    d = slash2(r)
    if not sl:
        return rgba(lay(b, p, (20, 18, 18)), a)
    return (
        rgba(lay(lay(b, p, (20, 18, 18)), d, rd), a)
        if r.random() < 0.6
        else rgba(lay(lay(b, d, rd), p, (20, 18, 18)), a)
    )


def randspeed(v, r):
    m = text(v, FONTS[r.integers(len(FONTS))], 0)
    h, w = m.shape
    m = cv2.resize(m, (int(w * r.uniform(0.8, 1.1)), h))
    if r.random() < 0.2:
        q = text(["km/h", "KMPH", "km"][r.integers(3)], FONTS[0], 0)
        q = cv2.resize(q, (int(m.shape[1] * 0.75), int(m.shape[0] * 0.28)))
        z = np.zeros((int(m.shape[0] * 1.42), m.shape[1]), np.float32)
        z[: m.shape[0]] = m
        x = (m.shape[1] - q.shape[1]) // 2
        z[-q.shape[0] :, x : x + q.shape[1]] = q
        m = z
    return randcirc(m, r, False, 1)


def randpark(r):
    k = r.uniform(0.72, 0.86)
    a = sh("circle", 1.0)
    rd = red(r)
    wh = r.random() < 0.45
    b = lay(np.zeros((S, S, 3), np.float32), a, rd)
    b = lay(
        b,
        sh("circle", k),
        (248, 248, 248)
        if wh
        else (float(r.uniform(130, 200)), float(r.uniform(50, 110)), float(r.uniform(5, 50))),
    )
    p = (
        place(text("P", FONTS[r.integers(len(FONTS))], 0), 0.5, 0.5, 0.4, r.uniform(0.4, 0.52))
        if wh
        else None
    )
    d = slash2(r)
    if p is None:
        return rgba(lay(b, d, rd), a)
    return rgba(
        lay(lay(b, p, (20, 18, 18)), d, rd) if r.random() < 0.6 else lay(lay(b, d, rd), p, (20, 18, 18)), a
    )


def randstop2(r):
    k = r.uniform(0.74, 0.87)
    a = sh("circle", 1.0)
    rd = red(r)
    b = lay(np.zeros((S, S, 3), np.float32), a, rd)
    b = lay(
        b, sh("circle", k), (float(r.uniform(120, 200)), float(r.uniform(40, 100)), float(r.uniform(5, 40)))
    )
    d = slash2(r)
    return rgba(lay(lay(b, d, rd), d[:, ::-1], rd), a)


def build():
    return [(i, n, g, f()) for i, n, g, f in Q]
