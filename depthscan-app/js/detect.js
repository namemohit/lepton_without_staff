// detect.js — best-effort auto-detection of the pipe and the four trench edges.
// Works on a downscaled copy for speed; results are scaled back to full pixels.
// Everything it returns is a *starting guess* the user can drag to correct.

import { lineIntersection } from "./geometry.js";

const WORK = 360; // downscale long side for analysis

function toWorkCanvas(img) {
  const scale = WORK / Math.max(img.naturalWidth, img.naturalHeight);
  const w = Math.round(img.naturalWidth * scale);
  const h = Math.round(img.naturalHeight * scale);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  return { data: ctx.getImageData(0, 0, w, h), w, h, scale };
}

// least-squares fit of x = a*y + b over points; returns a line spanning [y0,y1]
function fitVerticalLine(pts, y0, y1) {
  const n = pts.length;
  if (n < 2) return null;
  let sy = 0, sx = 0, syy = 0, sxy = 0;
  for (const p of pts) {
    sy += p.y; sx += p.x; syy += p.y * p.y; sxy += p.x * p.y;
  }
  const denom = n * syy - sy * sy;
  const a = Math.abs(denom) < 1e-6 ? 0 : (n * sxy - sy * sx) / denom;
  const b = (sx - a * sy) / n;
  return { x1: a * y0 + b, y1: y0, x2: a * y1 + b, y2: y1, a, b };
}

function detectPipe(d, w, h) {
  const blue = [], red = [];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      const r = d[i], g = d[i + 1], b = d[i + 2];
      if (b > 70 && b > r * 1.25 && b > g * 1.05) blue.push({ x, y });
      else if (r > 80 && r > g * 1.4 && r > b * 1.3) red.push({ x, y });
    }
  }
  const set = blue.length >= red.length ? blue : red;
  const color = blue.length >= red.length ? "blue" : "red";
  if (set.length < w * h * 0.002) return null; // too few — no clear pipe
  const line = fitVerticalLine(set, 0, h - 1);
  if (!line) return null;
  // width: per-row horizontal run near the centerline, then perpendicular
  const runs = [];
  for (let y = 0; y < h; y += 2) {
    let count = 0;
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const isPipe =
        color === "blue"
          ? b > 70 && b > r * 1.25 && b > g * 1.05
          : r > 80 && r > g * 1.4 && r > b * 1.3;
      if (isPipe) count++;
    }
    if (count > 0) runs.push(count);
  }
  runs.sort((p, q) => p - q);
  const medRun = runs.length ? runs[Math.floor(runs.length / 2)] : 4;
  const pipePxWork = medRun / Math.sqrt(1 + line.a * line.a); // perpendicular
  return { line, pipePxWork, color };
}

// per-row dark band (trench floor) boundaries
function detectFloorEdges(d, w, h) {
  const L = [], R = [];
  const rows = 40;
  for (let k = 1; k < rows; k++) {
    const y = Math.round((h * k) / rows);
    // brightness profile (luma)
    const prof = new Float32Array(w);
    let mn = 1e9, mx = -1e9;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      prof[x] = v;
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    // smooth
    const sm = new Float32Array(w);
    const r = 4;
    for (let x = 0; x < w; x++) {
      let s = 0, c = 0;
      for (let j = -r; j <= r; j++) {
        const xx = x + j;
        if (xx >= 0 && xx < w) { s += prof[xx]; c++; }
      }
      sm[x] = s / c;
    }
    // darkest column = trench center; expand to threshold
    let cx = 0, cv = 1e9;
    for (let x = w * 0.15; x < w * 0.85; x++) if (sm[x] < cv) { cv = sm[x]; cx = x; }
    const thr = mn + (mx - mn) * 0.42;
    let xl = cx, xr = cx;
    while (xl > 0 && sm[xl] < thr) xl--;
    while (xr < w - 1 && sm[xr] < thr) xr++;
    if (xr - xl > 2 && xr - xl < w * 0.7) {
      L.push({ x: xl, y });
      R.push({ x: xr, y });
    }
  }
  return {
    floorL: fitVerticalLine(L, 0, h - 1),
    floorR: fitVerticalLine(R, 0, h - 1),
  };
}

// build top edges through the shared vanishing point of the floor edges,
// wider at the bottom (so the depth construction has convergence to work with)
function synthTopEdges(floorL, floorR, w, h, widen = 1.7) {
  let vp = lineIntersection(floorL, floorR);
  if (!vp || vp.y > h * 0.2) vp = { x: w / 2, y: -h * 0.6 }; // far above as fallback
  const xFLb = floorL.a * (h - 1) + floorL.b;
  const xFRb = floorR.a * (h - 1) + floorR.b;
  const cxb = (xFLb + xFRb) / 2;
  const half = Math.abs(xFRb - xFLb) / 2;
  const topLb = cxb - half * widen;
  const topRb = cxb + half * widen;
  return {
    topL: { x1: vp.x, y1: vp.y, x2: topLb, y2: h - 1 },
    topR: { x1: vp.x, y1: vp.y, x2: topRb, y2: h - 1 },
  };
}

// main entry: returns lines in FULL pixel coords + pipePx + meta
export function detect(img) {
  const { data, w, h, scale } = toWorkCanvas(img);
  const d = data.data;
  const pipe = detectPipe(d, w, h);
  const floor = detectFloorEdges(d, w, h);

  // sensible fallback if floor detection failed
  if (!floor.floorL || !floor.floorR) {
    floor.floorL = { x1: w * 0.44, y1: 0, x2: w * 0.44, y2: h - 1, a: 0, b: w * 0.44 };
    floor.floorR = { x1: w * 0.56, y1: 0, x2: w * 0.56, y2: h - 1, a: 0, b: w * 0.56 };
  }
  const tops = synthTopEdges(floor.floorL, floor.floorR, w, h);

  const up = (ln) => ({
    x1: ln.x1 / scale, y1: ln.y1 / scale, x2: ln.x2 / scale, y2: ln.y2 / scale,
  });
  const lines = {
    floorL: up(floor.floorL),
    floorR: up(floor.floorR),
    topL: up(tops.topL),
    topR: up(tops.topR),
  };
  let pipeLine = null, pipePx = null, color = null;
  if (pipe) {
    pipeLine = up(pipe.line);
    pipePx = pipe.pipePxWork / scale;
    color = pipe.color;
  } else {
    // fallback pipe: midline of the floor band
    pipeLine = {
      x1: (lines.floorL.x1 + lines.floorR.x1) / 2, y1: lines.floorL.y1,
      x2: (lines.floorL.x2 + lines.floorR.x2) / 2, y2: lines.floorL.y2,
    };
    pipePx = (img.naturalWidth * 0.025); // weak guess
    color = "unknown";
  }
  return { lines, pipeLine, pipePx, color, detectedPipe: !!pipe };
}
