// scene.js — animated 3D trench reconstruction (Three.js).
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const BG = 0x0a0e1a;

export class TrenchScene {
  constructor(container) {
    this.el = container;
    const w = container.clientWidth || 600;
    const h = container.clientHeight || 460;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(BG, 0.05);

    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 100);
    this.camera.position.set(3.2, 2.6, 4.2);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 2;
    this.controls.maxDistance = 12;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.target.set(0, -0.6, 0);

    // lights
    const hemi = new THREE.HemisphereLight(0xbcd2ff, 0x2a1c12, 0.85);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff1dd, 2.1);
    key.position.set(4, 7, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 30;
    key.shadow.camera.left = -6;
    key.shadow.camera.right = 6;
    key.shadow.camera.top = 6;
    key.shadow.camera.bottom = -6;
    key.shadow.bias = -0.0003;
    this.scene.add(key);
    const rim = new THREE.PointLight(0x4ea1ff, 0.7, 25);
    rim.position.set(-5, 2, -4);
    this.scene.add(rim);

    this.soilMat = new THREE.MeshStandardMaterial({
      color: 0x9a7857,
      roughness: 1.0,
      metalness: 0.0,
      flatShading: true,
    });
    this.wallMat = new THREE.MeshStandardMaterial({
      color: 0x6f5235,
      roughness: 1.0,
      metalness: 0.0,
      flatShading: true,
    });
    this.pipeMat = new THREE.MeshStandardMaterial({
      color: 0x2b74ff,
      roughness: 0.35,
      metalness: 0.1,
      emissive: 0x0a2a6b,
      emissiveIntensity: 0.25,
    });

    this.trenchGroup = new THREE.Group();
    this.scene.add(this.trenchGroup);

    this._particles();
    this._addLabels();

    this.target = { w: 0.2, d: 1.1, pd: 0.05 };
    this.current = { w: 0.2, d: 0.001, pd: 0.05 };
    this.length = 3.2;
    this.color = 0x2b74ff;

    this._onResize = () => this.resize();
    window.addEventListener("resize", this._onResize);

    this._running = true;
    this._loop = this._loop.bind(this);
    this._loop();
    this._introT = 0;
  }

  _particles() {
    const n = 320;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3);
    this._pvel = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 10;
      pos[i * 3 + 1] = Math.random() * 4 - 0.5;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 10;
      this._pvel[i] = 0.05 + Math.random() * 0.12;
    }
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xffe6c0,
      size: 0.025,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    });
    this.dust = new THREE.Points(geo, mat);
    this.scene.add(this.dust);
  }

  _makeLabelSprite(text, accent = "#8fd0ff") {
    const c = document.createElement("canvas");
    c.width = 256; c.height = 96;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "rgba(10,16,30,0.82)";
    roundRect(ctx, 6, 22, 244, 52, 14); ctx.fill();
    ctx.strokeStyle = accent; ctx.lineWidth = 2;
    roundRect(ctx, 6, 22, 244, 52, 14); ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = "600 34px Inter, system-ui, sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(text, 128, 50);
    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sp.scale.set(0.9, 0.34, 1);
    sp.userData.canvas = c; sp.userData.ctx = ctx; sp.userData.tex = tex;
    return sp;
  }
  _setLabel(sp, text, accent) {
    const ctx = sp.userData.ctx;
    ctx.clearRect(0, 0, 256, 96);
    ctx.fillStyle = "rgba(10,16,30,0.82)";
    roundRect(ctx, 6, 22, 244, 52, 14); ctx.fill();
    ctx.strokeStyle = accent; ctx.lineWidth = 2;
    roundRect(ctx, 6, 22, 244, 52, 14); ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.font = "600 34px Inter, system-ui, sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(text, 128, 50);
    sp.userData.tex.needsUpdate = true;
  }

  _addLabels() {
    this.dimGroup = new THREE.Group();
    this.scene.add(this.dimGroup);
    this.widthLabel = this._makeLabelSprite("W", "#7ef0c0");
    this.depthLabel = this._makeLabelSprite("D", "#8fb4ff");
    this.dimGroup.add(this.widthLabel, this.depthLabel);
    const lineMat = (c) => new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.95 });
    this.widthLine = new THREE.Line(new THREE.BufferGeometry(), lineMat(0x7ef0c0));
    this.depthLine = new THREE.Line(new THREE.BufferGeometry(), lineMat(0x8fb4ff));
    this.dimGroup.add(this.widthLine, this.depthLine);
  }

  setData({ width_m, depth_m, pipe_m, color }) {
    this.target.w = Math.max(0.02, width_m);
    this.target.d = Math.max(0.02, depth_m);
    this.target.pd = Math.max(0.01, pipe_m || 0.05);
    if (color === "red") this.color = 0xff4d4d;
    else if (color === "blue") this.color = 0x2b74ff;
    this.pipeMat.color.setHex(this.color);
    this._introT = 0; // replay camera intro on new data
  }

  _buildTrench(w, d, pd) {
    this.trenchGroup.clear();
    const bank = Math.max(1.6, w * 1.5 + 1.2);
    const below = d + 0.6;
    const L = this.length;

    const shape = new THREE.Shape();
    shape.moveTo(-bank, -below);
    shape.lineTo(-bank, 0);
    shape.lineTo(-w / 2, 0);
    shape.lineTo(-w / 2, -d);
    shape.lineTo(w / 2, -d);
    shape.lineTo(w / 2, 0);
    shape.lineTo(bank, 0);
    shape.lineTo(bank, -below);
    shape.lineTo(-bank, -below);

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: L, bevelEnabled: false, steps: 1,
    });
    geo.translate(0, 0, -L / 2);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, this.soilMat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    this.trenchGroup.add(mesh);

    // pipe along the floor
    const pipeGeo = new THREE.CylinderGeometry(pd / 2, pd / 2, L + 0.1, 28);
    pipeGeo.rotateX(Math.PI / 2);
    const pipe = new THREE.Mesh(pipeGeo, this.pipeMat);
    pipe.position.set(0, -d + pd / 2, 0);
    pipe.castShadow = true; pipe.receiveShadow = true;
    this.trenchGroup.add(pipe);

    // dimension graphics at the front face
    const zf = L / 2 + 0.05;
    const tip = Math.min(0.05, w * 0.15);
    this.widthLine.geometry.setFromPoints([
      new THREE.Vector3(-w / 2, 0.03, zf),
      new THREE.Vector3(w / 2, 0.03, zf),
    ]);
    this.widthLabel.position.set(0, 0.22, zf);
    const xd = -w / 2 - 0.12;
    this.depthLine.geometry.setFromPoints([
      new THREE.Vector3(xd, 0, zf),
      new THREE.Vector3(xd, -d, zf),
    ]);
    this.depthLabel.position.set(xd - 0.28, -d / 2, zf);
  }

  _loop() {
    if (!this._running) return;
    requestAnimationFrame(this._loop);
    // ease current toward target
    const k = 0.06;
    let changed = false;
    for (const key of ["w", "d", "pd"]) {
      const diff = this.target[key] - this.current[key];
      if (Math.abs(diff) > 1e-4) { this.current[key] += diff * k; changed = true; }
    }
    if (changed || !this._built) {
      this._buildTrench(this.current.w, this.current.d, this.current.pd);
      this._built = true;
    }
    // camera intro sweep
    if (this._introT < 1) {
      this._introT = Math.min(1, this._introT + 0.012);
      const e = 1 - Math.pow(1 - this._introT, 3);
      const r = 6.5 - e * 1.7;
      const ang = -0.6 + e * 1.0;
      this.camera.position.set(Math.sin(ang) * r, 2.0 + e * 0.8, Math.cos(ang) * r);
    }
    // dust drift
    const p = this.dust.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let y = p.getY(i) + this._pvel[i] * 0.01;
      if (y > 3.6) y = -0.6;
      p.setY(i, y);
    }
    p.needsUpdate = true;
    this.dust.rotation.y += 0.0005;

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  setLabels(wText, dText) {
    this._setLabel(this.widthLabel, wText, "#7ef0c0");
    this._setLabel(this.depthLabel, dText, "#8fb4ff");
  }

  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  dispose() {
    this._running = false;
    window.removeEventListener("resize", this._onResize);
    this.renderer.dispose();
    this.el.removeChild(this.renderer.domElement);
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
