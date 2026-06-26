// geometry.js — pipe-anchored trench measurement from the 4 trench edges.
//
// Inputs the user (YOLO) supplies: 2 floor edges + 2 top edges. Everything else
// is a fixed default (phi=45, D=50 mm, camera height 1.2 m as a check, f from
// EXIF/FOV, floor reference row = 100 px above the bottom).
//
// Pinhole camera, pitch phi, focal f (px). Depression angle of a row:
//   alpha = phi + atan(b/f),  b = row - cy.
// Scale from the pipe: S = D / pipe_px (mm/px) at the floor.
// Depth: take the floor edge points at the reference row, walk UP the real
// vertical (toward the vertical vanishing point) to the top edges -> the top
// points give alpha_top; then
//   (h+d) = S*sqrt(f^2+bF^2)*sin(alpha_F),  d = (h+d)*(1 - tan(alpha_T)/tan(alpha_F)).

export const deg = (r) => (r * 180) / Math.PI;
export const rad = (d) => (d * Math.PI) / 180;

export function lineXAtY(line, y) {
  const { x1, y1, x2, y2 } = line;
  if (y2 === y1) return (x1 + x2) / 2;
  return x1 + ((x2 - x1) * (y - y1)) / (y2 - y1);
}
export function lineYAtX(line, x) {
  const { x1, y1, x2, y2 } = line;
  if (x2 === x1) return (y1 + y2) / 2;
  return y1 + ((y2 - y1) * (x - x1)) / (x2 - x1);
}
export function lineIntersection(a, b) {
  const d = (a.x1 - a.x2) * (b.y1 - b.y2) - (a.y1 - a.y2) * (b.x1 - b.x2);
  if (Math.abs(d) < 1e-9) return null;
  const t =
    ((a.x1 - b.x1) * (b.y1 - b.y2) - (a.y1 - b.y1) * (b.x1 - b.x2)) / d;
  return { x: a.x1 + t * (a.x2 - a.x1), y: a.y1 + t * (a.y2 - a.y1) };
}

export function focalFromFov(longSidePx, fovDeg = 69) {
  return longSidePx / 2 / Math.tan(rad(fovDeg) / 2);
}
export function focalFromExif(imageWidthPx, focalMm, sensorWidthMm) {
  if (!focalMm || !sensorWidthMm) return null;
  return (imageWidthPx * focalMm) / sensorWidthMm;
}

// world (X,Y,Z mm) -> pixel, for the self-test forward model
function projectToPixel(X, Y, Z, { f, phiDeg, cx, cy, h }) {
  const phi = rad(phiDeg);
  const vz = Z - h;
  const xc = -Y;
  const yc = -Math.sin(phi) * X - Math.cos(phi) * vz;
  const zc = Math.cos(phi) * X - Math.sin(phi) * vz;
  return { px: cx + (f * xc) / zc, py: cy + (f * yc) / zc };
}

export function measure({
  W, H, f, phiDeg, D_mm, rigH_mm = 1200, pipePx, refY, lines, xDeg = 80,
}) {
  const cy = H / 2, cx = W / 2;
  const phi = rad(phiDeg);
  const yF = refY ?? H - 100;

  const xFL = lineXAtY(lines.floorL, yF);
  const xFR = lineXAtY(lines.floorR, yF);
  const floorWidthPx = Math.abs(xFR - xFL);
  const bF = yF - cy;
  const S = D_mm / pipePx;
  const width_mm = floorWidthPx * S;
  const alphaF = phi + Math.atan(bF / f);

  // construction: from each floor point go up at the fixed x-angle, outward
  // (away from the trench centre), to the matching top edge -> alpha_top
  const xr = rad(xDeg);
  const xcen = (xFL + xFR) / 2;
  const big = H;
  const sgnL = xFL <= xcen ? -1 : 1;
  const sgnR = xFR <= xcen ? -1 : 1;
  const realL = { x1: xFL, y1: yF, x2: xFL + sgnL * Math.cos(xr) * big, y2: yF - Math.sin(xr) * big };
  const realR = { x1: xFR, y1: yF, x2: xFR + sgnR * Math.cos(xr) * big, y2: yF - Math.sin(xr) * big };
  const TL = lineIntersection(realL, lines.topL);
  const TR = lineIntersection(realR, lines.topR);
  let yTop;
  if (TL && TR) yTop = (TL.y + TR.y) / 2;
  else if (TL) yTop = TL.y;
  else if (TR) yTop = TR.y;
  else yTop = yF - 1;

  const bT = yTop - cy;
  const alphaT = phi + Math.atan(bT / f);

  const hd = S * Math.sqrt(f * f + bF * bF) * Math.sin(alphaF);
  let depth_mm = hd * (1 - Math.tan(alphaT) / Math.tan(alphaF));
  const impliedH_mm = hd - depth_mm;

  const degenerate =
    alphaF >= rad(89.5) || alphaT >= rad(89.5) || depth_mm <= 0 || yTop >= yF;
  const heightErr = Math.abs(impliedH_mm - rigH_mm) / rigH_mm;
  const score = degenerate ? 0 : Math.max(0, 1 - heightErr * 1.5);

  const reasons = [];
  if (degenerate)
    reasons.push("degenerate — the top edges must sit above the floor edges");
  if (heightErr > 0.2 && !degenerate)
    reasons.push(
      `pipe implies camera height ${(impliedH_mm / 1000).toFixed(2)} m vs ${(
        rigH_mm / 1000
      ).toFixed(2)} m assumed — depth still shown, treat as ±`
    );

  let level;
  if (degenerate) level = "low";
  else if (heightErr <= 0.12) level = "high";
  else if (heightErr <= 0.3) level = "medium";
  else level = "low";

  return {
    width_mm, depth_mm: Math.max(0, depth_mm), impliedH_mm, S, f, phiDeg,
    alphaF_deg: deg(alphaF), alphaT_deg: deg(alphaT), floorWidthPx,
    refY: yF, yTop,
    points: { FL: { x: xFL, y: yF }, FR: { x: xFR, y: yF }, TL, TR },
    confidence: { score, level, reasons },
  };
}

export function solvePhiForHeight(args) {
  let best = null, bestErr = Infinity;
  for (let p = 8; p <= 82; p += 0.25) {
    const r = measure({ ...args, phiDeg: p });
    if (!isFinite(r.depth_mm) || r.depth_mm <= 0) continue;
    const err = Math.abs(r.impliedH_mm - args.rigH_mm);
    if (err < bestErr) { bestErr = err; best = p; }
  }
  return best;
}

// forward-project a known vertical-walled trench, then recover it.
export function selfTest() {
  const W = 900, H = 1600, f = 1150, phiDeg = 45, D = 50;
  const cx = W / 2, cy = H / 2;
  const h = 1200, d = 1100, w = 200; // mm
  const cam = { f, phiDeg, cx, cy, h };
  const x0 = 500, x1 = 3000; // mm along the trench
  const P = (X, Y, Z) => projectToPixel(X, Y, Z, cam);
  const mkLine = (a, b) => ({ x1: a.px, y1: a.py, x2: b.px, y2: b.py });

  const floorL = mkLine(P(x0, +w / 2, -d), P(x1, +w / 2, -d));
  const floorR = mkLine(P(x0, -w / 2, -d), P(x1, -w / 2, -d));
  const topL = mkLine(P(x0, +w / 2, 0), P(x1, +w / 2, 0));
  const topR = mkLine(P(x0, -w / 2, 0), P(x1, -w / 2, 0));

  // floor reference row = the near floor point's row
  const nearFloor = P(x0, 0, -d);
  const refY = nearFloor.py;
  // true scale at that point -> pipe px
  const phi = rad(phiDeg);
  const zc = Math.cos(phi) * x0 - Math.sin(phi) * (-d - h);
  const pipePx = (f * D) / zc;

  const r = measure({ W, H, f, phiDeg, D_mm: D, rigH_mm: h, pipePx, refY, lines: { floorL, floorR, topL, topR } });
  return {
    depthErrPct: (100 * (r.depth_mm - d)) / d,
    widthErrPct: (100 * (r.width_mm - w)) / w,
    heightErrPct: (100 * (r.impliedH_mm - h)) / h,
    r,
  };
}
