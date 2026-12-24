"""python export.py cd: writes both networks to public/models."""

import os
import sys

os.environ["TF_CPP_MIN_LOG_LEVEL"] = "3"
import numpy as np
import onnxruntime as ort
import tensorflow as tf

from train import detnet

O = "../public/models/"


def go(mode, iname, oname, out, shape, test):
    import tf2onnx

    m = tf.keras.models.load_model(f"{mode}.keras")
    if mode == "d":
        n = detnet()
        n.set_weights(m.get_weights())
        m = n
    f = tf.function(
        lambda x: tf.identity(m(x, training=False), name=oname),
        input_signature=[tf.TensorSpec(shape, tf.float32, name=iname)],
    )
    p, _ = tf2onnx.convert.from_function(
        f, input_signature=[tf.TensorSpec(shape, tf.float32, name=iname)], opset=17
    )
    g = p.graph
    print([i.name for i in g.input], [o.name for o in g.output], len(g.node))
    old = g.output[0].name
    for nd in g.node:
        for k, v in enumerate(nd.output):
            if v == old:
                nd.output[k] = oname
        for k, v in enumerate(nd.input):
            if v == old:
                nd.input[k] = oname
    g.output[0].name = oname
    open(O + out, "wb").write(p.SerializeToString())
    x = np.random.default_rng(0).uniform(-1, 1, test).astype(np.float32)
    a = ort.InferenceSession(O + out).run([oname], {iname: x})[0]
    b = m(x, training=False).numpy()
    print(out, os.path.getsize(O + out), a.shape, "max diff", np.abs(a - b).max())


if "c" in sys.argv[1]:
    go("c", "crops", "scores", "signs_read.onnx", [None, 48, 48, 3], (3, 48, 48, 3))
if "d" in sys.argv[1]:
    go("d", "picture", "cells", "signs_find.onnx", [1, None, None, 3], (1, 384, 640, 3))
