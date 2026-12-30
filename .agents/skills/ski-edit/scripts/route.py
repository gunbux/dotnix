"""Optional, time-based schematic. Coordinates describe the panel, never a GPS fix."""

import numpy as np
from PIL import Image, ImageDraw, ImageFont


def panel(folder, cfg, tr, weights, width):
    points = np.asarray(cfg.get("points", [[0, 0], [1, 1]]), float)
    if (
        points.ndim != 2
        or points.shape[1] != 2
        or len(points) < 2
        or not np.all((points >= 0) & (points <= 1))
    ):
        raise ValueError("Supply at least two normalized map coordinates in [0,1]")
    if weights.sum() == 0:
        raise ValueError("No moving footage for route progress")
    w, h = 268, 188
    x, y = width - w - 36, 36
    scale = 3
    im = Image.new("RGBA", (w * scale, h * scale))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle(
        (0, 0, w * scale - 1, h * scale - 1), radius=48, fill=(11, 26, 39, 170)
    )

    def label(text, x, y, sz, anchor, limit):
        while sz >= 11:
            font = ImageFont.truetype(
                "/System/Library/Fonts/Avenir Next.ttc", sz * scale, index=2
            )
            if d.textlength(text, font=font) <= limit * scale:
                break
            sz -= 1
        else:
            raise ValueError("Shorten route labels")
        d.text((x * scale, y * scale), text, font=font, fill="white", anchor=anchor)

    label(cfg["start"], 16, 12, 17, "la", 138)
    label("APPROX.", 252, 14, 13, "ra", 82)
    label(cfg["end"], 252, 152, 17, "ra", 236)
    nodes = points * [206, 78] + [31, 56]
    distances = np.r_[0, np.cumsum(np.linalg.norm(np.diff(nodes, axis=0), axis=1))]
    if (np.diff(distances) < 0.5).any():
        raise ValueError("Remove repeated map points")
    distances /= distances[-1]

    def xy(p):
        return np.stack([np.interp(p, distances, col) for col in nodes.T], axis=-1)

    p = np.cumsum(weights, dtype=float)
    p = (p - p[0]) / max(1, p[-1] - p[0])
    tr[:, 16:18] = xy(p)
    tr[:, 18] = 1
    tr[:, 19] = p
    for u, v in nodes[[0, -1]]:
        for r, color in [(6, "white"), (3, "#162535")]:
            d.ellipse(tuple(np.array([u - r, v - r, u + r, v + r]) * scale), fill=color)
    hud = folder / "map.rgba"
    hud.write_bytes(im.resize((w, h), Image.Resampling.LANCZOS).tobytes())
    # R holds the closest progress fraction. G holds antialiased path coverage.
    from scipy.spatial import cKDTree

    q = np.linspace(0, 1, 2048)
    grid = np.indices((h, w))[::-1].transpose(1, 2, 0) + 0.5
    dist, idx = cKDTree(xy(q)).query(grid)
    rt = np.zeros((h, w, 4), np.uint8)
    rt[:, :, 0] = np.rint(q[idx] * 255)
    rt[:, :, 1] = np.rint(255 * np.clip(2.9 - dist, 0, 1))
    for pt in nodes[[0, -1]]:
        rt[np.linalg.norm(grid - pt, axis=2) < 6, 1] = 0
    route = folder / "path.rgba"
    rt.tofile(route)
    return hud, route, w, h, x, y
