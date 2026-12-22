"""
Reconstruct a mathematically identical Keras .h5 model (plant_model.h5)
from the TensorFlow.js MobileNetV2 graph model stored in ml-service/model/.

Verifies end-to-end numerical equivalence against a direct TensorFlow replay
of the original TF.js graph nodes before saving plant_model.h5.
"""

import json
import os
import numpy as np
import tensorflow as tf
from tensorflow.keras import layers, Model

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_DIR = os.path.join(BASE_DIR, "model")
MODEL_JSON = os.path.join(MODEL_DIR, "model.json")
OUTPUT_H5 = os.path.join(MODEL_DIR, "plant_model.h5")

PREFIX = "StatefulPartitionedCall/functional_1/"


def short_name(name: str) -> str:
    return name[len(PREFIX):] if name.startswith(PREFIX) else name


def load_tfjs_weights(model_json_path: str):
    with open(model_json_path, "r", encoding="utf-8") as f:
        data = json.load(f)

    manifest = data["weightsManifest"][0]
    raw_chunks = []
    model_dir = os.path.dirname(model_json_path)
    for rel_path in manifest["paths"]:
        with open(os.path.join(model_dir, rel_path), "rb") as wf:
            raw_chunks.append(wf.read())
    raw = b"".join(raw_chunks)

    weights = {}
    offset = 0
    for spec in manifest["weights"]:
        shape = spec["shape"]
        dtype = np.float32 if spec["dtype"] == "float32" else np.int32
        count = int(np.prod(shape))
        byte_len = count * 4
        arr = np.frombuffer(raw[offset:offset + byte_len], dtype=dtype).reshape(shape).copy()
        offset += byte_len
        weights[short_name(spec["name"])] = arr

    if offset != len(raw):
        raise ValueError(f"Weight shard size mismatch: consumed {offset} of {len(raw)} bytes")

    return data, weights


def replay_tfjs_graph(graph_data: dict, weights: dict, x_np: np.ndarray) -> np.ndarray:
    """Directly replay the exact TF.js graph nodes in TensorFlow for verification."""
    import base64

    def get_attr_list_i(node, key):
        return [int(v) for v in node["attr"][key]["list"]["i"]]

    def get_attr_str(node, key):
        return base64.b64decode(node["attr"][key]["s"]).decode("utf-8")

    def get_attr_list_s(node, key):
        return [base64.b64decode(v).decode("utf-8") for v in node["attr"][key]["list"]["s"]]

    tensors = {name: tf.constant(arr) for name, arr in weights.items()}

    for node in graph_data["modelTopology"]["node"]:
        op = node["op"]
        if op == "Const":
            continue
        name = short_name(node["name"])
        ins = [short_name(i) for i in node.get("input", [])]

        if op == "Placeholder":
            tensors[name] = tf.constant(x_np, dtype=tf.float32)
        elif op == "_FusedConv2D":
            inp, kernel, bias = tensors[ins[0]], tensors[ins[1]], tensors[ins[2]]
            strides = get_attr_list_i(node, "strides")
            padding = get_attr_str(node, "padding")
            fused_ops = get_attr_list_s(node, "fused_ops")
            y = tf.nn.conv2d(inp, kernel, strides=strides, padding=padding)
            y = tf.nn.bias_add(y, bias)
            if "Relu6" in fused_ops:
                y = tf.nn.relu6(y)
            tensors[name] = y
        elif op == "Conv2D":
            inp, kernel = tensors[ins[0]], tensors[ins[1]]
            strides = get_attr_list_i(node, "strides")
            padding = get_attr_str(node, "padding")
            tensors[name] = tf.nn.conv2d(inp, kernel, strides=strides, padding=padding)
        elif op == "DepthwiseConv2dNative":
            inp, kernel = tensors[ins[0]], tensors[ins[1]]
            strides = get_attr_list_i(node, "strides")
            padding = get_attr_str(node, "padding")
            tensors[name] = tf.nn.depthwise_conv2d(inp, kernel, strides=strides, padding=padding)
        elif op == "Pad":
            tensors[name] = tf.pad(tensors[ins[0]], tensors[ins[1]])
        elif op == "Mul":
            tensors[name] = tf.multiply(tensors[ins[0]], tensors[ins[1]])
        elif op == "AddV2":
            tensors[name] = tf.add(tensors[ins[0]], tensors[ins[1]])
        elif op == "AddN":
            tensors[name] = tf.add_n([tensors[i] for i in ins])
        elif op == "Relu6":
            tensors[name] = tf.nn.relu6(tensors[ins[0]])
        elif op == "Mean":
            tensors[name] = tf.reduce_mean(tensors[ins[0]], axis=tensors[ins[1]])
        elif op == "_FusedMatMul":
            y = tf.matmul(tensors[ins[0]], tensors[ins[1]])
            y = tf.nn.bias_add(y, tensors[ins[2]])
            tensors[name] = y
        elif op == "Softmax":
            tensors[name] = tf.nn.softmax(tensors[ins[0]])
        elif op == "Identity":
            tensors[name] = tf.identity(tensors[ins[0]])
        else:
            raise ValueError(f"Unsupported op {op} at node {name}")

    return tensors["Identity"].numpy()


def fold_depthwise_bn(kernel: np.ndarray, mul: np.ndarray, sub: np.ndarray):
    """Fold depthwise BN affine transform (y * mul + sub) into depthwise kernel + bias."""
    # Depthwise kernel shape: (kh, kw, in_channels, depth_multiplier=1)
    folded_kernel = kernel * mul.reshape(1, 1, -1, 1)
    folded_bias = sub.copy()
    return folded_kernel.astype(np.float32), folded_bias.astype(np.float32)


def build_keras_mobilenetv2(weights: dict) -> Model:
    """Build Keras MobileNetV2 with folded BN weights matching the TF.js graph model."""
    inp = layers.Input(shape=(224, 224, 3), name="keras_tensor")

    # Initial Conv1
    c1_k = weights["Conv1_1/convolution/merged_input"]
    c1_b = weights["bn_Conv1_1/batchnorm/sub"]
    x = layers.Conv2D(
        filters=c1_k.shape[-1], kernel_size=3, strides=2, padding="same",
        use_bias=True, name="Conv1"
    )(inp)
    x = layers.ReLU(max_value=6.0, name="Conv1_relu")(x)

    # Set initial conv weights via deferred assignment map
    layer_weights = {"Conv1": [c1_k, c1_b]}

    # expanded_conv block (no expand conv, no residual)
    dw_k, dw_b = fold_depthwise_bn(
        weights["expanded_conv_depthwise_1/depthwise/ReadVariableOp"],
        weights["expanded_conv_depthwise_BN_1/batchnorm/mul"],
        weights["expanded_conv_depthwise_BN_1/batchnorm/sub"],
    )
    x = layers.DepthwiseConv2D(
        kernel_size=3, strides=1, padding="same",
        use_bias=True, name="expanded_conv_depthwise"
    )(x)
    x = layers.ReLU(max_value=6.0, name="expanded_conv_depthwise_relu")(x)
    layer_weights["expanded_conv_depthwise"] = [dw_k, dw_b]

    pr_k = weights["expanded_conv_project_1/convolution/merged_input"]
    pr_b = weights["expanded_conv_project_BN_1/batchnorm/sub"]
    x = layers.Conv2D(
        filters=pr_k.shape[-1], kernel_size=1, strides=1, padding="same",
        use_bias=True, name="expanded_conv_project"
    )(x)
    layer_weights["expanded_conv_project"] = [pr_k, pr_b]

    # Blocks 1..16
    pad_blocks = {1, 3, 6, 13}
    residual_blocks = {2, 4, 5, 7, 8, 9, 11, 12, 14, 15}

    for i in range(1, 17):
        block_in = x

        ex_k = weights[f"block_{i}_expand_1/convolution/merged_input"]
        ex_b = weights[f"block_{i}_expand_BN_1/batchnorm/sub"]
        ex_name = f"block_{i}_expand"
        x = layers.Conv2D(
            filters=ex_k.shape[-1], kernel_size=1, strides=1, padding="same",
            use_bias=True, name=ex_name
        )(x)
        x = layers.ReLU(max_value=6.0, name=f"block_{i}_expand_relu")(x)
        layer_weights[ex_name] = [ex_k, ex_b]

        if i in pad_blocks:
            x = layers.ZeroPadding2D(padding=((0, 1), (0, 1)), name=f"block_{i}_pad")(x)
            dw_stride, dw_pad = 2, "valid"
        else:
            dw_stride, dw_pad = 1, "same"

        dw_k, dw_b = fold_depthwise_bn(
            weights[f"block_{i}_depthwise_1/depthwise/ReadVariableOp"],
            weights[f"block_{i}_depthwise_BN_1/batchnorm/mul"],
            weights[f"block_{i}_depthwise_BN_1/batchnorm/sub"],
        )
        dw_name = f"block_{i}_depthwise"
        x = layers.DepthwiseConv2D(
            kernel_size=3, strides=dw_stride, padding=dw_pad,
            use_bias=True, name=dw_name
        )(x)
        x = layers.ReLU(max_value=6.0, name=f"block_{i}_depthwise_relu")(x)
        layer_weights[dw_name] = [dw_k, dw_b]

        pr_k = weights[f"block_{i}_project_1/convolution/merged_input"]
        pr_b = weights[f"block_{i}_project_BN_1/batchnorm/sub"]
        pr_name = f"block_{i}_project"
        x = layers.Conv2D(
            filters=pr_k.shape[-1], kernel_size=1, strides=1, padding="same",
            use_bias=True, name=pr_name
        )(x)
        layer_weights[pr_name] = [pr_k, pr_b]

        if i in residual_blocks:
            x = layers.Add(name=f"block_{i}_add")([block_in, x])

    # Final 1x1 Conv_1
    cl_k = weights["Conv_1_1/convolution/merged_input"]
    cl_b = weights["Conv_1_bn_1/batchnorm/sub"]
    x = layers.Conv2D(
        filters=cl_k.shape[-1], kernel_size=1, strides=1, padding="valid",
        use_bias=True, name="Conv_1"
    )(x)
    x = layers.ReLU(max_value=6.0, name="out_relu")(x)
    layer_weights["Conv_1"] = [cl_k, cl_b]

    # Head
    x = layers.GlobalAveragePooling2D(name="global_average_pooling2d")(x)
    dk = weights["dense_1/Cast/ReadVariableOp"]
    db = weights["dense_1/BiasAdd/ReadVariableOp"]
    out = layers.Dense(units=dk.shape[-1], activation="softmax", use_bias=True, name="dense_1")(x)
    layer_weights["dense_1"] = [dk, db]

    model = Model(inputs=inp, outputs=out, name="krishi_plantvillage_mobilenetv2_9class")

    for name, wlist in layer_weights.items():
        model.get_layer(name).set_weights(wlist)

    return model


def main():
    print(f"Loading TF.js graph model from: {MODEL_JSON}")
    graph_data, weights = load_tfjs_weights(MODEL_JSON)
    print(f"Loaded {len(weights)} tensors from shards.")

    model = build_keras_mobilenetv2(weights)
    print(f"Built Keras model: input={model.input_shape}, output={model.output_shape}")

    # Verify numerical equivalence on random inputs in both [-1, 1] and [0, 1]
    rng = np.random.default_rng(42)
    for label, x in [
        ("range [-1, 1]", rng.uniform(-1.0, 1.0, size=(2, 224, 224, 3)).astype(np.float32)),
        ("range [0, 1]",  rng.uniform(0.0, 1.0, size=(2, 224, 224, 3)).astype(np.float32)),
    ]:
        ref = replay_tfjs_graph(graph_data, weights, x)
        got = model.predict(x, verbose=0)
        max_err = float(np.max(np.abs(ref - got)))
        print(f"Verification ({label}): max abs error = {max_err:.3e}")
        if max_err > 1e-4:
            raise RuntimeError(f"Verification failed! max_err={max_err}")

    # Save legacy HDF5 (.h5) model as expected by ml-service/main.py
    model.save(OUTPUT_H5)
    size_mb = os.path.getsize(OUTPUT_H5) / (1024 * 1024)
    print(f"Saved: {OUTPUT_H5} ({size_mb:.2f} MB)")

    # Reload via tf.keras.models.load_model exactly like main.py
    reloaded = tf.keras.models.load_model(OUTPUT_H5)
    x_test = rng.uniform(-1.0, 1.0, size=(1, 224, 224, 3)).astype(np.float32)
    diff = float(np.max(np.abs(model.predict(x_test, verbose=0) - reloaded.predict(x_test, verbose=0))))
    print(f"Reload check: input={reloaded.input_shape}, output={reloaded.output_shape}, diff={diff:.3e}")
    if diff > 1e-6:
        raise RuntimeError(f"Reload mismatch! diff={diff}")
    print("SUCCESS: plant_model.h5 reconstructed and verified!")


if __name__ == "__main__":
    main()
