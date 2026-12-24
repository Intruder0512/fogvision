"""Turns the Mapillary sign drawings into pictures."""

import os

import cairosvg
import cv2
import numpy as np

P = os.environ.get("SPRITES", "sprites/package_signs") + "/"


def ras(f, s=128):
    b = cairosvg.svg2png(url=f, output_width=s, output_height=s)
    return cv2.imdecode(np.frombuffer(b, np.uint8), cv2.IMREAD_UNCHANGED)
