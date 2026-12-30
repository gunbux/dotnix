# Local rendering on Mac

Set `SK` to the directory containing this skill's SKILL.md. Run the commands from a fresh project directory on local storage. The executable uses uv to resolve Python dependencies including FFmpeg. It compiles the bundled Swift and Metal renderer using the Mac command line tools. No video leaves the machine.

Use full-resolution, constant-frame-rate SDR sources with audio. The native path targets X5 INSV with two 2880×2880 streams and embedded telemetry. The lens alignment is approximate. Inspect nearby objects at the seam. For other layouts, unsupported telemetry, 8K or bad alignment, use a full-resolution, stabilized, stitched 2:1 MP4 or MOV from Insta360 Studio or another suitable stitcher. Check color conversion for HDR. On other platforms, use the same edit decisions with an available 360 editor.

## Scout in source time

```sh
ride="$SK/scripts/ride.py"
"$ride" init 2027-01-10-Resort /path/to/first.insv /path/to/second.insv
"$ride" scout 1 --every 2
"$ride" scout 2 --every 2
"$ride" scout 1 --start 31 --end 39 --every 0.2 --stills
```

Pass the recordings in capture order. The 1-based source numbers refer to this list. The helper reads the originals in place. Keep them local and unchanged. Rates of 50, 59.94 and 60 fps map to 25, 29.97 and 30 fps. Lower supported rates retain native cadence. Use separate jobs for incompatible rates.

Inspect the pages in Project. Each panorama is 720×360 below a 28-pixel caption. With `--stills` each individual image is 1440×720 without the caption. For a point inside a panorama, measure from the upper left of that image. Use `yaw = 360*x/width - 180` and `pitch = 90 - 180*y/height`. The left and right edges join. Follow riders through that wrap. Scout often enough to resolve the direction of a quick turn. The level reference can drift over a long recording, so keep measuring new keys.

## Write the edit plan

Keep the generated `prefix` and `sources` in edit.json. Replace or add the following fields. This example shows one rider and a location change. Use the actual times and directions from the current shoot.

```json
{
  "route": {"start": "TOP", "end": "BASE"},
  "moments": [{"src": 1, "time": 34.5, "label": "Jump", "films": ["Full-Run", "Rider-One"]}],
  "films": {
    "Full-Run": [
      {"src": 1, "in": 31, "out": 39, "chapter": "First pitch", "keys": [[31, 172, -14, 100], [34.5, -178, -17, 82], [39, -154, -18, 92]]},
      {"src": 2, "in": 12, "out": 23, "chapter": "Lower trail", "keys": [[12, 32, -20, 105], [23, 61, -17, 110]]}
    ],
    "Rider-One": [
      {"src": 1, "in": 32, "out": 38, "keys": [[32, 175, -16, 94], [34.5, -178, -17, 76], [38, -158, -19, 90]]}
    ]
  }
}
```

Use one film key per confirmed rider. Keep a single Full-Run key for a chronological descent. The renderer supports only real-time shots. Each shot uses an inclusive start and exclusive end snapped to the output frame grid. Each key is `[source seconds, yaw, pitch, horizontal field of view]` in degrees. Pitch stays inside ±90°, and field of view is 25° to 150°. One key holds the view. Additional keys interpolate across the shortest yaw arc. Add keys at crossings, before takeoff and on the exit. Use adjacent shots for instant angle changes. Their audio stays continuous.

Start near 105° to 120° for the camera carrier. Check whole-board visibility at deep compression. Try 70° to 100° for another rider and inspect any narrower crop at native size. The optional shot fields `blend` and `grade` control projection from rectilinear 0 to stereographic 1 and the three values for midtone lift, contrast and saturation. The native renderer supersamples final frames. It does not apply an AI model. If using separate restoration tools, compare against the master, keep the original, and revalidate the revised deliverables separately.

Use short endpoint labels. The map displays APPROX. and advances over the included footage. Set `"hold": true` on a separate shot for a retained stop. Supply `route.points` as normalized [x,y] pairs from top left when a schematic route is known. Otherwise the straight line indicates progress. Use a separate overlay for a true GPS trace and set `"route": null` to disable the built-in one.

## Render and check

```sh
"$ride" preview Full-Run Rider-One
"$ride" render
"$ride" check
"$ride" pack
"$ride" share Full-Run
```

Preview makes 960×540 drafts under Project/Previews. The panel is larger relative to the draft. Inspect the final at 1920×1080. Render writes chaptered H.264 and AAC files under Films and saves per-shot records under Project. Omit names for all films or pass names after preview, render or check to limit the operation. A managed rerender archives the previous movie. Preserve a copy of the old plan when revising it.

Check rejects stale masters, missing event times, out-of-order group edits, frame or chapter discrepancies and detected audio offsets of a frame or more. It samples the orange marker and compares the sound near the middle of shots at least 0.6 seconds long. Inspect weak matches manually. Verify every event visually at the printed output time. For a shot beginning at source time `a` and output time `b`, an event at `t` appears at `b + t - a`, within frame rounding.

Pack runs the checks and compares every rider ZIP entry with its master. Share makes local HEVC copies and leaves uploads to a separate explicit request. For an existing collection without edit.json, run `"$ride" audit /path/to/Films /path/to/Riders.zip` to compare membership and bytes and inspect stream durations. Audit alone cannot verify framing or source sync.
