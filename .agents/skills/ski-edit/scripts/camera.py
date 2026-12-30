"""Build per-frame cameras from source-relative keys and embedded X5 telemetry."""

import struct
import hashlib
import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.interpolate import PchipInterpolator
from scipy.spatial.transform import Rotation

RATE = 120


def sensor(path):
    with path.open("rb") as f:
        size = f.seek(0, 2)
        f.seek(-40, 2)
        n = int.from_bytes(f.read(4), "little")
        if not 72 < n <= min(size, 512 * 1024**2):
            raise ValueError(
                "Unsupported telemetry trailer. Use a stabilized 2:1 export."
            )
        f.seek(-n, 2)
        raw = f.read(n)
    end = n - 72
    blocks = {}
    while end >= 6:
        _, tag, length = struct.unpack_from("<BBI", raw, end - 6)
        end -= 6
        if not 0 < length <= end:
            break
        blocks[tag] = raw[end - length : end]
        end -= length
        if tag == 0:
            break
    for tag, _, length, offset in struct.iter_unpack("<BBII", blocks.get(0, b"")):
        if tag:
            blocks[tag] = raw[offset : offset + length]
    meta = blocks.get(1, b"")
    if b"Insta360 X5" not in meta or 3 not in blocks or b"\xc0\x01" not in meta:
        raise ValueError("No recognized X5 telemetry. Use a stabilized 2:1 export.")
    first = 0
    for j, c in enumerate(meta.split(b"\xc0\x01", 1)[1][:10]):
        first |= (c & 127) << (7 * j)
        if c < 128:
            break
    data = np.frombuffer(blocks[3], dtype=[("t", "<u8"), ("v", "<u2", 6)])
    t = (data["t"].astype(float) - first) * 1e-6 - 0.0016
    v = data["v"].astype(float) - 32768
    if (
        len(t) < 100
        or abs(t[0]) > 1
        or np.min(np.diff(t)) < 0
        or not 0.0008 < np.median(np.diff(t)) < 0.0012
    ):
        raise ValueError("Unrecognized IMU timing. Export a stabilized 2:1 master.")
    return t, v[:, :3], v[:, 3:]


def unit(v):
    return v / np.maximum(1e-9, np.linalg.norm(v, axis=-1, keepdims=True))


def attitude(path):
    t, a, g = sensor(path)
    gyro = np.deg2rad(g[:, [2, 0, 1]] / 16.384)
    acc = a[:, [2, 0, 1]]
    # Use only quiet, nearly stationary seconds. A moving clip may contain none.
    m = gyro[: len(gyro) // 1000 * 1000].reshape(-1, 1000, 3)
    if len(m):
        good = (np.linalg.norm(m.std(1), axis=1) < 0.05) & (
            np.linalg.norm(m.mean(1), axis=1) < 0.04
        )
        if good.sum() >= 3:
            gyro -= np.median(m.mean(1)[good], axis=0)
    n = round(t[-1] * RATE)
    edges = np.clip(t.searchsorted(np.arange(n + 1) / RATE), 0, len(t) - 1)

    def avg(x):
        c = np.vstack((np.zeros(3), np.cumsum(x, axis=0)))
        return np.diff(c[edges], axis=0) / np.maximum(1, np.diff(edges))[:, None]

    w = avg(gyro)
    R = Rotation.from_rotvec(w / RATE).as_matrix()
    step = 1
    while step < n:  # prefix products
        R[step:] = R[:-step] @ R[step:]
        step *= 2
    f = avg(acc)  # specific force, camera axes
    mag = np.linalg.norm(f, axis=1)
    g0 = np.median(mag)
    weight = (
        np.exp(-(((mag / g0 - 1) / 0.07) ** 2)) + 0.02
    )  # trust moments close to 1 g
    world = (R @ (-f / g0)[:, :, None])[:, :, 0]
    sig = 6 * RATE
    G = (
        gaussian_filter1d(world * weight[:, None], sig, axis=0, mode="nearest")
        / gaussian_filter1d(weight, sig, mode="nearest")[:, None]
    )
    G = unit(G)
    R = np.concatenate([np.eye(3)[None], R[:-1]])
    # shortest-arc rotation taking the estimated gravity to +y (down in view coordinates)
    y = np.array([0.0, 1.0, 0.0])
    axis = np.cross(G, y)
    s = np.linalg.norm(axis, axis=1)
    ang = np.arctan2(s, G @ y)
    Q = Rotation.from_rotvec(
        axis / np.maximum(s, 1e-9)[:, None] * ang[:, None]
    ).as_matrix()
    return (Q @ R).astype(np.float32)


def frames_from_forward(fwd, roll=0.0):
    """Level-frame view bases (right, down, forward) with a level horizon, optional roll in degrees."""
    fwd = unit(fwd)
    down = np.array([0.0, 1.0, 0.0])
    right = unit(np.cross(np.broadcast_to(down, fwd.shape), fwd))
    dn = np.cross(fwd, right)
    r = np.radians(np.broadcast_to(roll, fwd.shape[:1]))[:, None]
    right, dn = right * np.cos(r) + dn * np.sin(r), dn * np.cos(r) - right * np.sin(r)
    return np.stack([right, dn, fwd], axis=2)


def camera(path, raw, t, keys, cache, grade, blend=0.28):
    if keys is None:
        yaw, el, zoom = np.zeros((3, len(t)))
    else:
        k = np.asarray(keys, float)
        if k.ndim != 2 or k.shape[1] != 4 or not len(k) or not np.isfinite(k).all():
            raise ValueError(
                "Each shot needs [source seconds, yaw, pitch, horizontal FOV] keys."
            )
        if (
            (np.diff(k[:, 0]) <= 0).any()
            or np.max(abs(k[:, 2])) >= 90
            or not np.all((k[:, 3] >= 25) & (k[:, 3] <= 150))
        ):
            raise ValueError("Sort keys. Pitch must be inside ±90°, FOV 25..150°.")
        k[:, 1] = np.unwrap(k[:, 1], period=360)
        if len(k) == 1:
            yaw, el, zoom = np.repeat(k[:, 1:].T, len(t), axis=1)
        else:
            yaw, el, zoom = PchipInterpolator(k[:, 0], k[:, 1:])(
                np.clip(t, k[0, 0], k[-1, 0])
            ).T
    az, el = np.radians(yaw), np.radians(el)
    fwd = np.stack([np.sin(az) * np.cos(el), -np.sin(el), np.cos(az) * np.cos(el)], 1)
    basis = frames_from_forward(fwd)
    if raw:
        stat = path.stat()
        stamp = hashlib.sha256(
            f"v1|{path}|{stat.st_size}|{stat.st_mtime_ns}".encode()
        ).hexdigest()[:20]
        file = cache / (stamp + ".npy")
        if not file.exists():
            level = attitude(path)
            np.save(file, level)
        level = np.load(file, mmap_mode="r")
        if t[-1] * RATE > len(level) + RATE * 0.25:
            raise ValueError("IMU ends before video")
        basis = (
            level[np.clip(np.rint(t * RATE).astype(int), 0, len(level) - 1)].transpose(
                0, 2, 1
            )
            @ basis
        )
    tr = np.zeros((len(t), 20), "f")
    tr[:, :12].reshape(-1, 3, 4)[:, :, :3] = basis
    if keys is None:
        tr[:, [3, 7, 11]] = [np.pi, np.pi / 2, 1]
    else:
        tr[:, 3] = np.tan(np.radians(zoom / 2))
        tr[:, 7] = blend
    tr[:, 12:16] = [*grade, 1]
    return tr
