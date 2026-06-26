// app.js — user drags ONLY the 4 trench edges (YOLO later). Everything else is a
// fixed default: phi=45, D=50 mm, height 1.2 m, f from EXIF/FOV, ref row 100 px up,
// pipe auto-detected for scale. Output = pipe-anchored width + depth.
import { measure, focalFromFov, focalFromExif, lineXAtY } from "./geometry.js";
import { detect } from "./detect.js";
import { readExif } from "./exif.js";
import { TrenchScene } from "./scene.js";
import * as history from "./history.js";

const $ = (s) => document.querySelector(s);
const DEFAULTS = { D: 50, phi: 45, rigH: 1200 }; // fixed assumptions

const state = {
  img: null, W: 0, H: 0, scale: 1, f: 1150,
  lines: null, refY: 0, pipe: { lx: 0, rx: 0, a: 0 }, color: "blue",
  scene: null, drag: null, r: null,
  id: null, imgURL: null, gps: "—", time: "—",
};

function downscaleURL(img, max) {
  const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * s), h = Math.round(img.naturalHeight * s);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  c.getContext("2d").drawImage(img, 0, 0, w, h);
  return c.toDataURL("image/jpeg", 0.82);
}

const photo = $("#photo-canvas");
const overlay = $("#overlay-canvas");
const pctx = photo.getContext("2d");
const octx = overlay.getContext("2d");
const COL = { floor: "#22c55e", top: "#3b82f6", pipe: "#e879f9", ref: "#f59e0b", refTop: "#22d3ee", constr: "#a78bfa" };

// ---------- upload ----------
const drop = $("#dropzone"), fileInput = $("#file-input");
drop.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", (e) => e.target.files[0] && loadFile(e.target.files[0]));
["dragover", "dragenter"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", (e) => { const f = e.dataTransfer.files[0]; if (f) loadFile(f); });
$("#new-image").addEventListener("click", () => {
  $("#results-view").classList.remove("show");
  $("#upload-view").classList.remove("hide");
});

async function loadFile(file) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = async () => {
    state.img = img; state.W = img.naturalWidth; state.H = img.naturalHeight;

    const exif = await readExif(file, Math.max(state.W, state.H));
    state.f = exif.fPx || focalFromExif(state.W, exif.focalMm, null) || focalFromFov(Math.max(state.W, state.H), 69);
    state.gps = exif.gps ? `${exif.gps.lat.toFixed(5)}, ${exif.gps.lng.toFixed(5)}` : "—";
    state.time = exif.time ? new Date(exif.time).toLocaleString() : "—";
    state.id = String(Date.now());
    state.imgURL = downscaleURL(img, 1280);
    $("#meta-f").textContent = `f ≈ ${Math.round(state.f)} px (${exif.fPx ? "EXIF" : "assumed FOV"})`;
    $("#meta-gps").textContent = state.gps;
    $("#meta-time").textContent = state.time;

    const det = detect(img);
    state.lines = defaultLines();
    state.refY = state.H - 100;
    state.color = det.color;
    // pipe defaults to a small vertical band at the centre (user drags onto it)
    const cxp = state.W / 2, pw = state.W * 0.02;
    state.pipe.a = 0;
    state.pipe.lx = cxp - pw;
    state.pipe.rx = cxp + pw;

    showResults();
  };
  img.src = url;
}

// default placement: 4 vertical lines near the centre (user drags them out)
function defaultLines() {
  const cx = state.W / 2, yT = state.H * 0.15, yB = state.H * 0.9;
  const fw = state.W * 0.06, tw = state.W * 0.16;
  const vline = (x) => ({ x1: x, y1: yT, x2: x, y2: yB });
  return {
    floorL: vline(cx - fw), floorR: vline(cx + fw),
    topL: vline(cx - tw), topR: vline(cx + tw),
  };
}

// ---------- results ----------
function showResults(restored = false) {
  $("#upload-view").classList.add("hide");
  $("#results-view").classList.add("show");
  layoutCanvas();
  if (!state.scene) state.scene = new TrenchScene($("#scene-container"));
  setTimeout(() => state.scene.resize(), 60);

  const finish = () => { overlay.style.opacity = "1"; recompute(true); saveCurrent(); renderHistory(); };
  if (restored) { finish(); return; }
  overlay.style.opacity = "0";
  const scan = $("#scan");
  scan.classList.remove("run"); void scan.offsetWidth; scan.classList.add("run");
  setTimeout(finish, 1500);
}

function layoutCanvas() {
  const pane = $(".photo-pane");
  const maxW = pane.clientWidth - 32, maxH = window.innerHeight * 0.8;
  const ar = state.W / state.H;
  let dw = maxW, dh = dw / ar;
  if (dh > maxH) { dh = maxH; dw = dh * ar; }
  state.scale = dw / state.W;
  for (const c of [photo, overlay]) {
    c.width = Math.round(dw * devicePixelRatio); c.height = Math.round(dh * devicePixelRatio);
    c.style.width = dw + "px"; c.style.height = dh + "px";
  }
  pctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  octx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  pctx.drawImage(state.img, 0, 0, dw, dh);
}

const D = (v) => v * state.scale;
const pipeColor = () => COL.pipe;

function drawOverlay() {
  const w = overlay.width / devicePixelRatio, h = overlay.height / devicePixelRatio;
  octx.clearRect(0, 0, w, h);

  // pipe band (draggable width handles at the reference row) — sets scale
  octx.strokeStyle = pipeColor(); octx.globalAlpha = 0.3;
  octx.lineWidth = Math.max(3, D(Math.abs(state.pipe.rx - state.pipe.lx)));
  const cxp = (state.pipe.lx + state.pipe.rx) / 2;
  octx.beginPath();
  octx.moveTo(D(cxp - state.pipe.a * state.refY), 0);
  octx.lineTo(D(cxp + state.pipe.a * (state.H - state.refY)), h);
  octx.stroke(); octx.globalAlpha = 1; octx.lineWidth = 1;
  handle(D(state.pipe.lx), D(state.refY), pipeColor());
  handle(D(state.pipe.rx), D(state.refY), pipeColor());

  // floor reference row (fixed, non-interactive)
  octx.strokeStyle = COL.ref; octx.globalAlpha = 0.5; octx.lineWidth = 1.5; octx.setLineDash([8, 6]);
  octx.beginPath(); octx.moveTo(0, D(state.refY)); octx.lineTo(w, D(state.refY)); octx.stroke();
  octx.setLineDash([]); octx.globalAlpha = 1;
  octx.fillStyle = COL.ref; octx.font = "600 12px Inter, sans-serif"; octx.textAlign = "left";
  octx.fillText("trench bottom", 10, D(state.refY) - 7);

  // construction (the real-vertical / x-angle) + trench-top reference line
  const r = state.r;
  if (r && r.points.TL && r.points.TR && r.yTop < state.refY) {
    octx.beginPath();
    octx.moveTo(D(r.points.FL.x), D(r.points.FL.y)); octx.lineTo(D(r.points.TL.x), D(r.points.TL.y));
    octx.moveTo(D(r.points.FR.x), D(r.points.FR.y)); octx.lineTo(D(r.points.TR.x), D(r.points.TR.y));
    octx.strokeStyle = "rgba(0,0,0,0.55)"; octx.lineWidth = 4; octx.stroke();
    octx.strokeStyle = COL.constr; octx.lineWidth = 2; octx.stroke();
    octx.strokeStyle = COL.refTop; octx.globalAlpha = 0.7; octx.lineWidth = 1.5; octx.setLineDash([8, 6]);
    octx.beginPath(); octx.moveTo(0, D(r.yTop)); octx.lineTo(w, D(r.yTop)); octx.stroke();
    octx.setLineDash([]); octx.globalAlpha = 1;
    octx.fillStyle = COL.refTop; octx.font = "600 12px Inter, sans-serif"; octx.textAlign = "left";
    octx.fillText("trench top", 10, D(r.yTop) - 7);
    dot(D(r.points.TL.x), D(r.points.TL.y), COL.refTop);
    dot(D(r.points.TR.x), D(r.points.TR.y), COL.refTop);
  }

  // the 4 draggable edges
  drawEdge(state.lines.topL, COL.top);
  drawEdge(state.lines.topR, COL.top);
  drawEdge(state.lines.floorL, COL.floor);
  drawEdge(state.lines.floorR, COL.floor);
}

function dot(x, y, color) {
  octx.beginPath(); octx.arc(x, y, 4.5, 0, Math.PI * 2);
  octx.fillStyle = color; octx.fill();
}

function drawEdge(ln, color) {
  const h = overlay.height / devicePixelRatio;
  const x0 = D(lineXAtY(ln, 0)), x1 = D(lineXAtY(ln, state.H));
  octx.strokeStyle = "rgba(0,0,0,0.6)"; octx.lineWidth = 6;
  octx.beginPath(); octx.moveTo(x0, 0); octx.lineTo(x1, h); octx.stroke();
  octx.strokeStyle = color; octx.lineWidth = 3;
  octx.beginPath(); octx.moveTo(x0, 0); octx.lineTo(x1, h); octx.stroke();
  handle(D(ln.x1), D(ln.y1), color);
  handle(D(ln.x2), D(ln.y2), color);
}
function handle(x, y, color) {
  octx.beginPath(); octx.arc(x, y, 9.5, 0, Math.PI * 2);
  octx.fillStyle = "rgba(0,0,0,0.5)"; octx.fill();
  octx.beginPath(); octx.arc(x, y, 8, 0, Math.PI * 2);
  octx.fillStyle = color; octx.fill();
  octx.lineWidth = 2.5; octx.strokeStyle = "#fff"; octx.stroke();
}

// ---------- dragging (only the 4 edges) ----------
function handles() {
  const list = [];
  for (const key of ["topL", "topR", "floorL", "floorR"]) {
    const ln = state.lines[key];
    list.push({ getp: () => ({ x: ln.x1, y: ln.y1 }), setp: (p) => { ln.x1 = p.x; ln.y1 = p.y; } });
    list.push({ getp: () => ({ x: ln.x2, y: ln.y2 }), setp: (p) => { ln.x2 = p.x; ln.y2 = p.y; } });
  }
  list.push({ getp: () => ({ x: state.pipe.lx, y: state.refY }), setp: (p) => { state.pipe.lx = p.x; } });
  list.push({ getp: () => ({ x: state.pipe.rx, y: state.refY }), setp: (p) => { state.pipe.rx = p.x; } });
  return list;
}
function toImg(e) {
  const r = overlay.getBoundingClientRect();
  return { x: (e.clientX - r.left) / state.scale, y: (e.clientY - r.top) / state.scale };
}
overlay.addEventListener("pointerdown", (e) => {
  const p = toImg(e); let best = null, bd = 22 / state.scale;
  for (const hnd of handles()) {
    const g = hnd.getp(); const d = Math.hypot(g.x - p.x, g.y - p.y);
    if (d < bd) { bd = d; best = hnd; }
  }
  if (best) { state.drag = best; overlay.setPointerCapture(e.pointerId); }
});
overlay.addEventListener("pointermove", (e) => {
  if (!state.drag) return;
  state.drag.setp(toImg(e)); recompute(false);
});
overlay.addEventListener("pointerup", () => {
  if (state.drag) { state.drag = null; saveCurrent(); renderHistory(); }
});

// ---------- compute ----------
function currentPipePx() {
  return Math.abs(state.pipe.rx - state.pipe.lx) / Math.sqrt(1 + state.pipe.a * state.pipe.a);
}
function recompute(animate) {
  const r = measure({
    W: state.W, H: state.H, f: state.f, phiDeg: DEFAULTS.phi,
    D_mm: DEFAULTS.D, rigH_mm: DEFAULTS.rigH, pipePx: currentPipePx(),
    refY: state.refY, lines: state.lines,
  });
  state.r = r;
  setNum($("#res-width"), r.width_mm / 1000, "m", animate);
  setNum($("#res-depth"), r.depth_mm / 1000, "m", animate);
  $("#res-impliedh").textContent = (r.impliedH_mm / 1000).toFixed(2) + " m";
  $("#res-scale").textContent = r.S.toFixed(2) + " mm/px";

  const badge = $("#confidence-badge");
  badge.className = "badge " + r.confidence.level;
  badge.textContent = r.confidence.level + " confidence";
  $("#confidence-reasons").innerHTML = r.confidence.reasons.length
    ? r.confidence.reasons.map((x) => `<li>${x}</li>`).join("")
    : "<li>checks passed — pipe-implied height ≈ assumed</li>";

  if (state.scene) {
    state.scene.setData({
      width_m: r.width_mm / 1000, depth_m: r.depth_mm / 1000,
      pipe_m: DEFAULTS.D / 1000, color: state.color,
    });
    state.scene.setLabels(
      "W " + (r.width_mm / 1000).toFixed(2) + " m",
      "D " + (r.depth_mm / 1000).toFixed(2) + " m"
    );
  }
  drawOverlay();
}

function setNum(el, to, suffix, animate) {
  if (!isFinite(to)) { el.textContent = "— " + suffix; return; }
  if (!animate) { el.textContent = to.toFixed(2) + " " + suffix; return; }
  const t0 = performance.now(), dur = 900;
  function step(t) {
    const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    el.textContent = (to * e).toFixed(2) + " " + suffix;
    if (k < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

window.addEventListener("resize", () => {
  if ($("#results-view").classList.contains("show")) { layoutCanvas(); drawOverlay(); }
});

// ---------- history (persistent saved scans) ----------
function snapshot() {
  const r = state.r || {};
  return {
    id: state.id, imgURL: state.imgURL, W: state.W, H: state.H, f: state.f,
    lines: state.lines, pipe: state.pipe, refY: state.refY, color: state.color,
    gps: state.gps, time: state.time, savedAt: Date.now(),
    res: { w: r.width_mm || 0, d: r.depth_mm || 0, impl: r.impliedH_mm || 0, conf: r.confidence?.level || "low" },
  };
}
function saveCurrent() { if (state.id && state.imgURL) history.upsert(snapshot()); }

function renderHistory() {
  const el = $("#history-list");
  const recs = history.loadAll().slice().reverse();
  el.innerHTML = "";
  if (!recs.length) { el.innerHTML = '<p class="hist-empty">No saved scans yet</p>'; return; }
  for (const rec of recs) {
    const item = document.createElement("div");
    item.className = "hist-item" + (rec.id === state.id ? " active" : "");
    item.innerHTML =
      `<img src="${rec.imgURL}" alt="" />` +
      `<div class="hist-meta"><div class="hist-dim">D ${(rec.res.d / 1000).toFixed(2)} · W ${(rec.res.w / 1000).toFixed(2)} m</div>` +
      `<div class="hist-time">${rec.time && rec.time !== "—" ? rec.time : new Date(rec.savedAt).toLocaleString()}</div></div>` +
      `<button class="hist-del" title="delete">×</button>`;
    item.addEventListener("click", (e) => {
      if (e.target.classList.contains("hist-del")) return;
      if (rec.id !== state.id) restore(rec);
    });
    item.querySelector(".hist-del").addEventListener("click", (e) => {
      e.stopPropagation(); history.remove(rec.id); renderHistory();
    });
    el.appendChild(item);
  }
}

function restore(rec) {
  const img = new Image();
  img.onload = () => {
    state.img = img; state.W = rec.W; state.H = rec.H; state.f = rec.f;
    state.lines = rec.lines; state.pipe = rec.pipe; state.refY = rec.refY;
    state.color = rec.color; state.id = rec.id; state.imgURL = rec.imgURL;
    state.gps = rec.gps; state.time = rec.time;
    $("#meta-f").textContent = `f ≈ ${Math.round(rec.f)} px`;
    $("#meta-gps").textContent = rec.gps || "—";
    $("#meta-time").textContent = rec.time || "—";
    showResults(true);
  };
  img.src = rec.imgURL;
}

// on load, reopen the most recent scan if any
(() => {
  const recs = history.loadAll();
  if (recs.length) restore(recs[recs.length - 1]);
})();

import("./geometry.js").then((m) => {
  const t = m.selfTest();
  console.log(`[geometry self-test] depth err ${t.depthErrPct.toFixed(2)}% · width err ${t.widthErrPct.toFixed(2)}%`);
});
