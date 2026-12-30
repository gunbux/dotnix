#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["av>=16,<20", "numpy>=2", "scipy>=1.14","pillow>=11","imageio-ffmpeg>=0.6"]
# ///
"""Local 360° ski film tools. Run from the directory that will hold edit.json."""

import os
import sys

sys.dont_write_bytecode = True
import argparse
import hashlib
import json
import re
import subprocess
import shutil
import tempfile
import zipfile
from pathlib import Path
from fractions import Fraction
import av
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from imageio_ffmpeg import get_ffmpeg_exe
from camera import camera

TOOLS = Path(__file__).resolve().parent
PLAN = Path("edit.json")
WORK = Path("Project")
FULL = "Full-Run"
FF = get_ffmpeg_exe()


def require(ok, why):
    if not ok:
        raise ValueError(why)


def slug(v):
    require(
        isinstance(v, str) and re.fullmatch(r"[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*", v),
        f"Use a filename-safe hyphenated slug for {v!r}",
    )
    return v


def inspect(file):
    p = Path(file).expanduser().resolve(strict=True)
    require(
        not any(x in str(p) for x in "\t\r\n"),
        "Remove line breaks and tabs from source paths",
    )
    with av.open(str(p)) as c:
        vs = c.streams.video
        require(
            len(vs) in [1, 2] and c.streams.audio,
            f"Expected a 360 source with audio: {p}",
        )
        v = vs[0]
        lens = [(s.cctx.width, s.cctx.height) for s in vs]
        raw = len(vs) == 2
        if raw:
            require(
                lens == [(2880, 2880)] * 2 and p.suffix.lower() == ".insv",
                "Use 5.7K dual-track X5 INSV or stabilized 2:1 video",
            )
        else:
            require(
                v.cctx.width == 2 * v.cctx.height
                and p.suffix.lower() in [".mp4", ".mov"],
                "Expected a full-resolution stitched 2:1 MP4/MOV",
            )
        rate = Fraction(v.average_rate)
        require(
            rate
            in [
                Fraction(q)
                for q in [
                    "60000/1001",
                    "30000/1001",
                    "24000/1001",
                    "24",
                    "25",
                    "30",
                    "50",
                    "60",
                ]
            ],
            "Unsupported video cadence",
        )
        require(
            all(
                s.average_rate == v.average_rate
                and s.frames == v.frames
                and s.frames > 0
                and s.start_time in (0, None)
                for s in vs
            ),
            "Use synchronized constant-frame-rate sources starting at zero",
        )
        require(
            all(
                abs(float(s.duration * s.time_base * rate) - s.frames) < 1.1 for s in vs
            ),
            "Video timebase mismatch",
        )
        stat = p.stat()
        return dict(
            path=str(p),
            size=stat.st_size,
            mtime=stat.st_mtime_ns,
            raw=raw,
            rate=str(rate),
            frames=v.frames,
            seconds=round(float(v.frames / rate), 6),
        )


def load_config():
    d = json.loads(PLAN.read_text())
    slug(d["prefix"])
    names = list(d["films"])
    for event in d.get("moments", []):
        require(
            event["films"] and set(event["films"]) <= set(names), "Unknown moment film"
        )
    require(
        names and len({slug(n).lower() for n in names}) == len(names),
        "Duplicate film names",
    )
    for s in d["sources"]:
        require(
            inspect(s["path"]) == s,
            "Recording changed. Check your source order and re-scout in a new job.",
        )
    rates = {
        Fraction(s["rate"]) / (2 if Fraction(s["rate"]) > 31 else 1)
        for s in d["sources"]
    }
    require(len(rates) == 1, "Use a common output cadence or separate jobs")
    WORK.mkdir(exist_ok=True)
    return d, rates.pop()


def init(args):
    require(
        not Path("Films").exists()
        and not WORK.exists()
        and not Path(args.prefix + "-Riders.zip").exists(),
        "Choose a new job directory.",
    )
    require(
        not PLAN.exists(),
        "An edit.json already exists. Use a new directory or revise the plan.",
    )
    sources = [inspect(p) for p in args.files]
    require(len({s["path"] for s in sources}) == len(sources), "Duplicate recording")
    data = dict(
        prefix=slug(args.prefix),
        sources=sources,
        route=dict(start="START", end="BASE"),
        films={FULL: []},
    )
    require(
        len(
            {
                Fraction(s["rate"]) / (2 if Fraction(s["rate"]) > 31 else 1)
                for s in sources
            }
        )
        == 1,
        "Mixed frame rates. Make separate jobs.",
    )
    with PLAN.open("x") as out:
        json.dump(data, out, indent=2)
    for i, s in enumerate(sources, 1):
        print(i, Path(s["path"]).name, s["seconds"], "seconds", s["rate"], "fps")
    load_config()


def render_video(d, folder, segments, tr, fps, w, h, mbps, fine, overlay=()):
    require(sys.platform == "darwin", "This renderer needs macOS, Metal and swiftc")
    swift = TOOLS / "view.swift"
    exe = folder / "view"
    subprocess.run(["swiftc", "-O", "-suppress-warnings", swift, "-o", exe], check=True)
    plan = folder / "segments.tsv"
    # AVFoundation expects an MP4 extension for the dual-track movie.
    with plan.open("w") as f:
        for idx, k, step, count in segments:
            src = d["sources"][idx - 1]
            p = Path(src["path"])
            alias = folder / (str(idx) + (".mp4" if src["raw"] else p.suffix))
            if not alias.exists():
                alias.symlink_to(p)
            print(alias.absolute(), k, step, count, sep="\t", file=f)
    tr.tofile(folder / "camera.bin")
    out = folder / "picture.mp4"
    cmd = [
        exe,
        plan,
        folder / "camera.bin",
        out,
        w,
        h,
        mbps,
        int(fine),
        fps.numerator,
        fps.denominator,
        *overlay,
    ]
    subprocess.run(
        list(map(str, cmd)), check=True, env=dict(os.environ, SKI_TOOLS=str(TOOLS))
    )
    return out


def shot(s, t, keys=None, settings=None):
    settings = settings or {}
    grade = settings.get("grade", [0.25, 1, 1.04] if s["raw"] else [0, 1, 1])
    return camera(
        Path(s["path"]), s["raw"], t, keys, WORK, grade, settings.get("blend", 0.28)
    )


def scout(d, fps, args):
    i = args.src
    require(1 <= i <= len(d["sources"]), "Unknown source number")
    s = d["sources"][i - 1]
    rate = Fraction(s["rate"])
    a = round(args.start * rate)
    b = s["frames"] if args.end is None else round(args.end * rate)
    require(0 <= a < b <= s["frames"] and args.every > 0, "Invalid scout interval")
    stride = max(1, round(args.every * rate))
    t = np.arange(a, b, stride) / float(rate)
    name = f"source-{i}-{a}-{b}-{stride}"
    folder = WORK / name
    folder.mkdir(exist_ok=True)
    # Sparse scouting uses a separate output clock. The native timestamps are printed on every still.
    with tempfile.TemporaryDirectory(dir=WORK) as temp:
        video = render_video(
            d,
            Path(temp),
            [(i, a, stride, len(t))],
            shot(s, t),
            rate / stride,
            1440,
            720,
            8,
            False,
        )
        with av.open(str(video)) as c:
            font = ImageFont.truetype(
                "/System/Library/Fonts/Supplemental/Arial.ttf", 18
            )
            count = 0
            for j, frame in enumerate(c.decode(video=0)):
                if j % 8 == 0:
                    page = Image.new("RGB", (1440, 4 * 388))
                im = frame.to_image()
                if args.stills:
                    im.save(folder / f"frame-{j:06d}.jpg", quality=95)
                x, y = (j % 2) * 720, ((j % 8) // 2) * 388
                page.paste(im.resize((720, 360), Image.Resampling.LANCZOS), (x, y + 28))
                ImageDraw.Draw(page).text(
                    (x + 6, y + 2),
                    f"Source {i}    {t[j]:.3f}s    frame {a + j * stride}",
                    font=font,
                    fill="white",
                )
                if j % 8 == 7 or j + 1 == len(t):
                    page.save(folder / f"page-{j // 8:04d}.jpg", quality=92)
                count += 1
            require(count == len(t), "Missing scout frames")
    print(folder, count, "panoramas")


def track(d, fps, name):
    seq = d["films"][name]
    require(seq, f"No shots for {name}")
    pieces, rows, weights = [], [], []
    previous = None
    for c in seq:
        i = c["src"]
        require(type(i) == int and 1 <= i <= len(d["sources"]), "Bad source number")
        s = d["sources"][i - 1]
        step = int(Fraction(s["rate"]) / fps)
        a, b = round(c["in"] * fps), round(c["out"] * fps)
        require(
            0 <= c["in"] < c["out"] <= s["seconds"] + 0.00001
            and 0 <= a < b
            and (b - 1) * step < s["frames"],
            f"Bad shot bounds in {name}: {c}",
        )
        if name == FULL and previous is not None:
            require((i, a) >= previous, "Full-Run is out of order or overlaps")
        previous = i, b
        keys = c["keys"]
        require(
            keys
            and min(k[0] for k in keys) >= c["in"] - 0.05
            and max(k[0] for k in keys) <= c["out"] + 0.05,
            "Keys need source seconds within the shot",
        )
        t = np.arange(a, b) / float(fps)
        rows.append(shot(s, t, keys, c))
        pieces.append((i, a * step, step, b - a))
        weights.append(np.full(b - a, 0 if c.get("hold") else 1))
    return pieces, np.vstack(rows), np.concatenate(weights)


def mix(d, pieces, fps, dest):
    import wave
    from scipy.ndimage import gaussian_filter1d

    sr = 48000
    # Join adjoining angles from the same source before cutting sound.
    spans = []
    for i, k, step, n in pieces:
        if spans and spans[-1][0] == i and spans[-1][1] + step * spans[-1][3] == k:
            spans[-1][3] += n
        else:
            spans.append([i, k, step, n])
    end = 0
    with wave.open(str(dest), "wb") as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(sr)
        for j, (i, k, step, n) in enumerate(spans):
            count = round((end + n) * sr / fps) - round(end * sr / fps)
            end += n
            src = d["sources"][i - 1]["path"]
            audio = subprocess.check_output(
                [
                    FF,
                    "-v",
                    "error",
                    "-nostdin",
                    "-ss",
                    str(float(k / (fps * step))),
                    "-t",
                    str(count / sr + 0.04),
                    "-i",
                    src,
                    "-map",
                    "0:a:0",
                    "-af",
                    "highpass=f=110,lowpass=f=15000",
                    "-ar",
                    str(sr),
                    "-ac",
                    "2",
                    "-f",
                    "f32le",
                    "-",
                ]
            )
            a = np.frombuffer(audio, np.float32).reshape(-1, 2)[:count].copy()
            require(
                len(a) >= max(1, count - sr // 16), "Short source audio. Check timing."
            )
            if len(a) < count:
                a = np.pad(a, ((0, count - len(a)), (0, 0)))
            w = sr // 4
            rms = np.sqrt(
                np.mean(
                    np.pad(a, ((0, -len(a) % w), (0, 0))).reshape(-1, w * 2) ** 2,
                    axis=1,
                )
            )
            gain = np.clip(
                0.070 / (gaussian_filter1d(rms, 6, mode="nearest") + 0.001), 0.3, 4
            )
            a *= np.interp(np.arange(count) / w, np.arange(len(gain)) + 0.5, gain)[
                :, None
            ]
            left = min(count // 3, sr // 6 if j == 0 else 240)
            right = min(count // 3, sr // 3 if j == len(spans) - 1 else 240)
            a[:left] *= np.linspace(0, 1, left)[:, None]
            a[-right:] *= np.linspace(1, 0, right)[:, None]
            f.writeframes((0.76 * np.tanh(a / 0.96) * 32767).astype("<i2").tobytes())


def chapters(d, name, pieces, fps, path):
    seq = d["films"][name]
    edges = np.cumsum([0] + [p[-1] for p in pieces]) * fps.denominator
    marks = {0: name.replace("-", " ")}
    for j, c in enumerate(seq):
        if c.get("chapter"):
            marks[j] = c["chapter"]
    lines = [";FFMETADATA1"]
    for j, end in zip(marks, list(marks)[1:] + [len(pieces)]):
        title = re.sub(
            r"([=;#\\])", r"\\\1", str(marks[j]).replace("\n", " ").replace("\r", " ")
        )
        lines += [
            "[CHAPTER]",
            f"TIMEBASE=1/{fps.numerator}",
            f"START={edges[j]}",
            f"END={edges[end]}",
            "title=" + title,
        ]
    path.write_text("\n".join(lines) + "\n")


def output(d, name, draft=False):
    return (WORK / "Previews" if draft else Path("Films")) / (
        d["prefix"] + "-" + name + ".mp4"
    )


def fingerprint(d, name):
    return hashlib.sha256(
        json.dumps(
            [
                d["prefix"],
                d["sources"],
                d.get("route") if name == FULL else None,
                d["films"][name],
            ],
            sort_keys=True,
        ).encode()
    ).hexdigest()


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def render(d, fps, name, draft):
    from route import panel

    pieces, tr, weights = track(d, fps, name)
    print("Output moments", moment_times(d, name, pieces, fps), flush=True)
    dest = output(d, name, draft)
    dest.parent.mkdir(exist_ok=True, parents=True)
    if dest.exists() and not draft:
        record = WORK / (name + ".cuts.json")
        require(
            record.is_file()
            and json.loads(record.read_text())["sha256"] == digest(dest),
            "Existing master is unmanaged or was changed externally. Use a fresh directory.",
        )
    width = 960 if draft else 1920
    with tempfile.TemporaryDirectory(dir=WORK) as temp:
        folder = Path(temp)
        overlay = (
            panel(folder, d["route"], tr, weights, width)
            if name == FULL and d.get("route")
            else ()
        )
        for col in (15, 18):
            n = min(8, len(tr) // 2)
            if n:
                tr[:n, col] *= np.linspace(0.1, 1, n)
                tr[-n:, col] *= np.linspace(1, 0.1, n)
        pic = render_video(
            d,
            folder,
            pieces,
            tr,
            fps,
            width,
            width * 9 // 16,
            7 if draft else 22,
            not draft,
            overlay,
        )
        sound = folder / "sound.wav"
        mix(d, pieces, fps, sound)
        meta = folder / "chapters.txt"
        chapters(d, name, pieces, fps, meta)
        result = folder / "final.mp4"
        subprocess.run(
            [
                FF,
                "-v",
                "error",
                "-nostdin",
                "-i",
                pic,
                "-i",
                sound,
                "-f",
                "ffmetadata",
                "-i",
                meta,
                "-map",
                "0:v:0",
                "-map",
                "1:a:0",
                "-map_chapters",
                "2",
                "-c:v",
                "copy",
                "-c:a",
                "aac",
                "-b:a",
                "256k",
                "-video_track_timescale",
                str(fps.numerator),
                "-movflags",
                "+faststart",
                result,
            ],
            check=True,
        )
        if not draft:
            cuts = []
            offset = 0
            for (i, k, step, n), c in zip(pieces, d["films"][name]):
                cuts.append(
                    dict(
                        src=i,
                        source_frame=k,
                        step=step,
                        frames=n,
                        output_seconds=float(offset / fps),
                        note=c.get("note", ""),
                    )
                )
                offset += n
            data = dict(plan=fingerprint(d, name), sha256=digest(result), cuts=cuts)
            (folder / "record.json").write_text(json.dumps(data, indent=2))
            if dest.exists():
                archive = WORK / "Earlier" / digest(dest)[:16]
                archive.mkdir(parents=True, exist_ok=True)
                shutil.copy2(dest, archive / dest.name)
            (folder / "record.json").replace(WORK / (name + ".cuts.json"))
        result.replace(dest)
    print(dest, round(float(len(tr) / fps), 3), "seconds", flush=True)


def moment_times(d, name, pieces, fps):
    times = {}
    for event in d.get("moments", []):
        if name not in event["films"]:
            continue
        offset = 0
        for i, k, step, n in pieces:
            delta = event["time"] - float(k / (step * fps))
            if i == event["src"] and 0 <= delta < float(n / fps):
                times[event["label"]] = round(float(offset / fps) + delta, 3)
                break
            offset += n
        else:
            raise ValueError(f"{name} misses {event['label']}")
    return times


def sample_audio(path, start, duration, raw):
    af = "highpass=f=110,lowpass=f=15000" if raw else "anull"
    cmd = [
        FF,
        "-v",
        "error",
        "-nostdin",
        "-ss",
        str(float(start)),
        "-t",
        str(float(duration)),
        "-i",
        str(path),
        "-map",
        "0:a:0",
        "-af",
        af,
        "-ac",
        "1",
        "-ar",
        "16000",
        "-f",
        "f32le",
        "-",
    ]
    return np.frombuffer(subprocess.check_output(cmd), np.float32)


def check(d, fps, name):
    from scipy.signal import correlate
    from route import panel

    path = output(d, name)
    data = json.loads((WORK / (name + ".cuts.json")).read_text())
    require(
        data["plan"] == fingerprint(d, name) and digest(path) == data["sha256"],
        f"Render {name} again. Plan or movie changed.",
    )
    pieces, tr, weights = track(d, fps, name)
    marks = moment_times(d, name, pieces, fps)
    mapping = name == FULL and d.get("route")
    N = len(tr)
    if mapping:
        with tempfile.TemporaryDirectory(dir=WORK) as temp:
            *_, x, y = panel(Path(temp), d["route"], tr, weights, 1920)
        require(
            (np.diff(tr[:, 19]) >= 0).all() and tr[-1, 19] > 0.999,
            "Invalid map progression",
        )
    with av.open(str(path)) as c:
        v = c.streams.video[0]
        a = c.streams.audio[0]
        require(
            v.frames == N
            and (v.cctx.width, v.cctx.height) == (1920, 1080)
            and Fraction(v.average_rate) == fps,
            "Unexpected frame count, size or rate",
        )
        require(
            abs(float(v.duration * v.time_base - a.duration * a.time_base)) < 0.05,
            "A/V durations differ",
        )
        require(
            len(c.chapters())
            == 1 + sum(bool(cut.get("chapter")) for cut in d["films"][name][1:]),
            "Chapter count mismatch",
        )
        v.cctx.thread_count = 6
        v.cctx.thread_type = "AUTO"
        seen = 0
        for j, frame in enumerate(c.decode(video=0)):
            require(
                abs(float(frame.pts * frame.time_base * fps) - j) < 0.01,
                "Dropped or duplicated timestamp",
            )
            if mapping and 8 <= j < N - 8 and j % 15 == 0:
                u, vv = np.rint(tr[j, 16:18]).astype(int) + [x, y]
                rgb = frame.to_ndarray(format="rgb24")[
                    vv - 3 : vv + 3, u - 3 : u + 3
                ].mean(axis=(0, 1))
                require(rgb[0] - rgb[2] > 78, f"Missing map marker at frame {j}")
            seen += 1
        require(seen == N, "Incomplete video decode")
    subprocess.run(
        [
            FF,
            "-v",
            "error",
            "-xerror",
            "-nostdin",
            "-i",
            path,
            "-map",
            "0:a:0",
            "-f",
            "null",
            "-",
        ],
        check=True,
    )
    off = 0
    lags = []
    weak = []
    for i, k, step, n in pieces:
        length = float(n / fps)
        if length >= 0.6:
            window = min(1.5, length * 0.55)
            mid = (length - window) / 2
            out = sample_audio(path, float(off / fps) + mid, window, False)
            src = sample_audio(
                d["sources"][i - 1]["path"],
                float(k / (step * fps)) + mid - 0.07,
                window + 0.14,
                True,
            )
            require(len(src) > len(out) > 0, "Audio sample missing")
            score = correlate(src, out, mode="valid", method="fft")
            peak = score.argmax()
            strength = score[peak] / max(
                1e-9, np.linalg.norm(out) * np.linalg.norm(src[peak : peak + len(out)])
            )
            if strength < 0.45:
                weak.append(round(float(off / fps), 2))
            else:
                lags.append(abs(peak / 16 - 70))
        off += n
    require(
        max(lags, default=0) < 1000 / float(fps),
        f"A/V offset exceeds one frame in {name}",
    )
    print(
        path,
        "frames",
        N,
        "audio matches",
        len(lags),
        "worst ms",
        max(lags, default=None),
        "weak matches at",
        weak,
        "moments",
        marks,
        flush=True,
    )


def pack(d):
    names = [n for n in d["films"] if n != FULL]
    require(names, "No rider films requested")
    dst = Path(d["prefix"] + "-Riders.zip")
    with tempfile.TemporaryDirectory(dir=WORK) as temp:
        tmp = Path(temp) / dst.name
        with zipfile.ZipFile(tmp, "w") as z:
            for n in names:
                p = output(d, n)
                z.write(p, p.name)
        with zipfile.ZipFile(tmp) as z:
            require(len(z.namelist()) == len(names), "Wrong archive count")
            for n in names:
                p = output(d, n)
                with z.open(p.name) as item:
                    require(
                        hashlib.file_digest(item, "sha256").hexdigest() == digest(p),
                        "ZIP member mismatch",
                    )
        if dst.exists():
            old = WORK / "Earlier" / digest(dst)[:16]
            old.mkdir(parents=True, exist_ok=True)
            shutil.copy2(dst, old / dst.name)
        tmp.replace(dst)
    print(dst, len(names), "rider films")


def share(d, name):
    """Make a local HEVC copy. Never call a messaging service."""
    path = output(d, name)
    folder = Path("Share")
    folder.mkdir(exist_ok=True)
    dest = folder / path.name
    require(
        not dest.exists(),
        f"{dest} exists. Move the old sharing copy to the archive first.",
    )
    with tempfile.TemporaryDirectory(dir=WORK) as tmp:
        target = Path(tmp) / path.name
        subprocess.run(
            [
                FF,
                "-v",
                "error",
                "-nostdin",
                "-i",
                path,
                "-map",
                "0:v:0",
                "-map",
                "0:a:0",
                "-map_chapters",
                "0",
                "-c:v",
                "hevc_videotoolbox",
                "-b:v",
                "9M",
                "-tag:v",
                "hvc1",
                "-c:a",
                "copy",
                "-movflags",
                "+faststart",
                target,
            ],
            check=True,
        )
        with av.open(str(path)) as src, av.open(str(target)) as out:
            require(
                src.streams.video[0].frames == out.streams.video[0].frames
                and len(src.chapters()) == len(out.chapters()),
                "Share copy lost frames or chapters",
            )
        subprocess.run(
            [
                FF,
                "-v",
                "error",
                "-xerror",
                "-nostdin",
                "-i",
                target,
                "-map",
                "0:v",
                "-map",
                "0:a",
                "-f",
                "null",
                "-",
            ],
            check=True,
        )
        target.replace(dest)
    print(dest, dest.stat().st_size, "bytes")


def audit(folder, archive):
    """Check an existing collection independently of its production tool."""
    paths = sorted(Path(folder).glob("*.mp4"))
    require(paths, "No MP4 masters found")
    riders = []
    for path in paths:
        require(" " not in path.name, "Spaces in delivery filename")
        with av.open(str(path)) as c:
            v = c.streams.video[0]
            a = c.streams.audio[0]
            require(
                v.frames > 0
                and abs(float(v.duration * v.time_base - a.duration * a.time_base))
                < 0.05,
                "A/V duration mismatch",
            )
            print(path, v.frames, "frames", len(c.chapters()), "chapters", flush=True)
        if not path.name.endswith("-Full-Run.mp4"):
            riders.append(path)
    require(len(paths) - len(riders) == 1, "Expected one full ride")
    with zipfile.ZipFile(archive) as z:
        require(
            sorted(z.namelist()) == [p.name for p in riders],
            "Archive membership mismatch",
        )
        for p in riders:
            with z.open(p.name) as f:
                require(
                    hashlib.file_digest(f, "sha256").hexdigest() == digest(p),
                    f"Archive differs: {p}",
                )
    print("Verified", len(riders), "rider files against", archive)


def process(d, fps, args):
    names = getattr(args, "names", []) or list(d["films"])
    for name in names:
        require(name in d["films"], f"Unknown film {name}")
        if args.command in ["render", "preview"]:
            render(d, fps, name, args.command == "preview")
        else:
            check(d, fps, name)
    if args.command == "pack":
        pack(d)
    if args.command == "share":
        for name in names:
            share(d, name)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="command", required=True)
    create = sub.add_parser("init", help="Start a job in an empty working directory")
    create.add_argument("prefix")
    create.add_argument("files", nargs="+")
    scan = sub.add_parser(
        "scout", help="Make full-sphere contact sheets in source time"
    )
    scan.add_argument("src", type=int)
    scan.add_argument("--start", type=float, default=0)
    scan.add_argument("--end", type=float)
    scan.add_argument("--every", type=float, default=2)
    scan.add_argument("--stills", action="store_true")
    audit_p = sub.add_parser(
        "audit", help="Check a prior master folder against a rider ZIP"
    )
    audit_p.add_argument("folder")
    audit_p.add_argument("archive")
    for task in ["preview", "render", "check", "pack", "share"]:
        item = sub.add_parser(task)
        if task != "pack":
            item.add_argument("names", nargs="*")
    args = p.parse_args()
    if args.command == "audit":
        audit(args.folder, args.archive)
    elif args.command == "init":
        init(args)
    else:
        d, fps = load_config()
        if args.command == "scout":
            scout(d, fps, args)
        else:
            process(d, fps, args)
