# DepthScan — trench width & depth from a photo

A build-free web app: upload a steep top-down trench photo (with the known-diameter pipe on the
floor), it auto-detects the edges + pipe, lets you drag-correct them, and computes **width** and
**depth** using the **pipe-anchored** method — then reconstructs the trench in animated 3D.

## Run

No install, no build. Serve the folder and open it (ES modules need http, not file://):

```bash
cd depthscan-app
python3 -m http.server 5173
# open http://localhost:5173
```

(Three.js and exifr load from a CDN, so an internet connection is needed the first time.)

## How it works

- **Scale** comes from the pipe: `mm/px = D / pipe_px` (measured ⟂ to the pipe, on the floor).
- **Width** = floor-edge gap × scale.
- **Depth** = from the two depression angles `α = φ + atan(b/f)`, with the pipe setting absolute
  scale: `(h+d) = S·√(f²+b²)·sinα_F`, `d = (h+d)·(1 − tanα_top/tanα_F)`.
- **Camera height is a check, not an input**: the app back-computes the implied height and lowers
  confidence when it disagrees with the expected rig height.

## Honesty

`φ` (camera pitch) and `pipe_px` are still assumptions, and depth is sensitive to both. The app
therefore shows a **confidence badge**, the **implied-height check**, and flags bad framing — it does
not present a bare number. Trained YOLO detection, IMU-measured φ, and lens calibration are the
accuracy roadmap (see `../gentle-meandering-garden.md` plan, "Out of scope for v1").

## Files

- `index.html` — shell + import map
- `styles.css` — UI
- `js/geometry.js` — the math (with a `selfTest()` round-trip)
- `js/detect.js` — pipe color + edge heuristics
- `js/exif.js` — focal length / GPS / time
- `js/scene.js` — Three.js 3D trench
- `js/app.js` — flow + draggable line editor
