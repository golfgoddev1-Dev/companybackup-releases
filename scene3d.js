// Procedural 3D laptop (no model files) whose screen is a live canvas texture.
// createDeviceScene(canvas, opts) -> { setScreen(state), dispose() } or null without WebGL.
import * as THREE from "./vendor/three.module.min.js";

const FONT = "'Segoe UI', 'Leelawadee UI', 'Noto Sans Thai', Tahoma, sans-serif";
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

function roundedRect(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

// Flat rounded slab lying in the XZ plane, centred on the origin.
function slab(w, d, t, r, material) {
  const geo = new THREE.ExtrudeGeometry(roundedRect(w, d, r), {
    depth: t, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 3, curveSegments: 10,
  });
  geo.center();
  geo.rotateX(-Math.PI / 2);
  return new THREE.Mesh(geo, material);
}

function keyboardTexture() {
  const c = document.createElement("canvas");
  c.width = 1024; c.height = 380;
  const g = c.getContext("2d");
  g.fillStyle = "#0a0c10"; g.fillRect(0, 0, c.width, c.height);
  const rows = [14, 14, 13, 12, 9];
  const kh = 62, gap = 10;
  rows.forEach((n, r) => {
    const kw = (c.width - gap * (n + 1)) / n;
    for (let i = 0; i < n; i++) {
      const x = gap + i * (kw + gap), y = gap + r * (kh + gap);
      g.fillStyle = "#1a1f26";
      g.beginPath(); g.roundRect(x, y, kw, kh, 8); g.fill();
      g.fillStyle = "rgba(190,205,215,0.10)";
      g.fillRect(x + 4, y + kh - 6, kw - 8, 3);
    }
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function radialTexture(inner, outer) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, inner); grad.addColorStop(1, outer);
  g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---- screen drawing -------------------------------------------------------------
function drawShield(g, cx, cy, s, color, locked) {
  g.save();
  g.translate(cx, cy); g.scale(s, s);
  g.beginPath();
  g.moveTo(0, -1); g.bezierCurveTo(0.55, -0.8, 0.85, -0.78, 0.85, -0.78);
  g.lineTo(0.85, 0); g.bezierCurveTo(0.85, 0.55, 0.4, 0.85, 0, 1);
  g.bezierCurveTo(-0.4, 0.85, -0.85, 0.55, -0.85, 0); g.lineTo(-0.85, -0.78);
  g.bezierCurveTo(-0.85, -0.78, -0.55, -0.8, 0, -1); g.closePath();
  g.fillStyle = color + "33"; g.fill();
  g.lineWidth = 0.07; g.strokeStyle = color; g.stroke();
  g.lineWidth = 0.09; g.lineCap = "round"; g.lineJoin = "round";
  if (locked) {
    g.beginPath(); g.moveTo(-0.32, 0.02); g.lineTo(-0.08, 0.28); g.lineTo(0.38, -0.25); g.stroke();
  } else {
    g.beginPath(); g.moveTo(-0.25, -0.25); g.lineTo(0.25, 0.25); g.moveTo(0.25, -0.25); g.lineTo(-0.25, 0.25); g.stroke();
  }
  g.restore();
}

function drawScreen(g, w, h, s) {
  const color = s.color || "#ffb224";
  const bg = g.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, "#090c10"); bg.addColorStop(1, "#101519");
  g.fillStyle = bg; g.fillRect(0, 0, w, h);

  // subtle grid
  g.strokeStyle = "rgba(190,205,215,0.06)"; g.lineWidth = 1;
  for (let x = 0; x < w; x += 40) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
  for (let y = 0; y < h; y += 40) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }

  g.textAlign = "center"; g.textBaseline = "middle";

  if (s.mode === "gauge") {
    const cx = w * 0.5, cy = h * 0.46, r = h * 0.3;
    g.lineCap = "round"; g.lineWidth = 34;
    g.strokeStyle = "rgba(255,255,255,0.08)";
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
    const shown = Math.min(1, (s.anim ?? 1)) * (s.percent ?? 0);
    const grad = g.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    grad.addColorStop(0, color); grad.addColorStop(1, "#ffd27a");
    g.strokeStyle = grad;
    g.beginPath(); g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (shown / 100)); g.stroke();
    g.fillStyle = "#fff"; g.font = `700 120px ${FONT}`;
    g.fillText(Math.round(shown) + "%", cx, cy - 6);
    g.fillStyle = "rgba(226,234,242,0.72)"; g.font = `500 40px ${FONT}`;
    g.fillText(s.label || "", cx, cy + r + 78);
    if (s.sub) { g.fillStyle = "rgba(154,163,178,0.75)"; g.font = `400 30px ${FONT}`; g.fillText(s.sub, cx, cy + r + 124); }
  } else {
    drawShield(g, w * 0.5, h * 0.38, h * 0.2, color, s.locked !== false);
    g.fillStyle = "#fff"; g.font = `700 70px ${FONT}`;
    g.fillText(s.title || "", w * 0.5, h * 0.72);
    if (s.sub) { g.fillStyle = "rgba(200,209,220,0.75)"; g.font = `400 36px ${FONT}`; g.fillText(s.sub, w * 0.5, h * 0.82); }
  }

  // vignette
  const v = g.createRadialGradient(w / 2, h / 2, h * 0.3, w / 2, h / 2, w * 0.7);
  v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,0.45)");
  g.fillStyle = v; g.fillRect(0, 0, w, h);
}

// ---- scene ---------------------------------------------------------------------
export function createDeviceScene(canvas, opts = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
  } catch {
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.compact ? 1.5 : 2));
  const maxFps = opts.maxFps ?? (opts.compact ? 30 : 60);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(opts.fov ?? 32, 1, 0.1, 100);
  const camBase = new THREE.Vector3(...(opts.camera ?? [0, 2.7, 7.2]));
  const lookAt = new THREE.Vector3(0, 0.55, 0);

  scene.add(new THREE.HemisphereLight(0xaebbc9, 0x0a0c10, 0.9));
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(3, 5, 4); scene.add(key);
  const rim = new THREE.PointLight(0xffb224, 14, 12);
  rim.position.set(-3.5, 2.5, -2.5); scene.add(rim);
  const screenLight = new THREE.PointLight(0xffb224, 5, 6);
  screenLight.position.set(0, 1.2, 0.6); scene.add(screenLight);

  // laptop
  const device = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x242a31, metalness: 0.55, roughness: 0.38 });
  const base = slab(3.2, 2.2, 0.1, 0.14, metal);
  device.add(base);

  const keys = new THREE.Mesh(new THREE.PlaneGeometry(2.75, 1.02),
    new THREE.MeshStandardMaterial({ map: keyboardTexture(), roughness: 0.8 }));
  keys.rotation.x = -Math.PI / 2; keys.position.set(0, 0.076, -0.3);
  device.add(keys);

  const pad = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.55),
    new THREE.MeshStandardMaterial({ color: 0x2b3138, roughness: 0.5 }));
  pad.rotation.x = -Math.PI / 2; pad.position.set(0, 0.076, 0.62);
  device.add(pad);

  const hinge = new THREE.Group();
  hinge.position.set(0, 0.05, -1.08);
  const lid = slab(3.2, 2.1, 0.07, 0.14, metal);
  lid.position.set(0, 0.04, 1.05);
  hinge.add(lid);

  const sc = document.createElement("canvas");
  sc.width = 1024; sc.height = 640;
  const sg = sc.getContext("2d");
  const screenTex = new THREE.CanvasTexture(sc);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  screenTex.anisotropy = 4;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(2.92, 1.83),
    new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false }));
  screen.rotation.x = Math.PI / 2;
  screen.position.set(0, -0.022, 1.05); // just below the lid's bevelled underside, or the lid hides it
  hinge.add(screen);

  // Scan line is its own moving quad: animating it inside the screen texture would mean
  // re-uploading a 1024x640 texture every frame.
  const scanCanvas = document.createElement("canvas");
  scanCanvas.width = 4; scanCanvas.height = 128;
  const scg = scanCanvas.getContext("2d");
  const sgrad = scg.createLinearGradient(0, 0, 0, 128);
  sgrad.addColorStop(0, "rgba(126,232,216,0)"); sgrad.addColorStop(0.85, "rgba(126,232,216,0.16)"); sgrad.addColorStop(1, "rgba(126,232,216,0)");
  scg.fillStyle = sgrad; scg.fillRect(0, 0, 4, 128);
  const scan = new THREE.Mesh(new THREE.PlaneGeometry(2.92, 0.3), new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(scanCanvas), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  }));
  scan.rotation.x = Math.PI / 2;
  scan.position.set(0, -0.026, 1.05);
  scan.visible = !reduceMotion;
  hinge.add(scan);

  const logo = new THREE.Mesh(new THREE.CircleGeometry(0.16, 40),
    new THREE.MeshBasicMaterial({ color: 0xe3e9ef, transparent: true, opacity: 0.85 }));
  logo.rotation.x = -Math.PI / 2; logo.position.set(0, 0.081, 1.05);
  hinge.add(logo);
  device.add(hinge);
  scene.add(device);

  // floor glow + grid
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshBasicMaterial({
    map: radialTexture("rgba(255,178,36,0.26)", "rgba(255,178,36,0)"), transparent: true, depthWrite: false,
  }));
  glow.rotation.x = -Math.PI / 2; glow.position.y = -0.09;
  scene.add(glow);
  if (!opts.compact) {
    const grid = new THREE.GridHelper(26, 52, 0x343c46, 0x171b21);
    grid.material.transparent = true; grid.material.opacity = 0.22;
    grid.position.y = -0.1;
    scene.add(grid);
  }

  // orbit ring + satellite
  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.45, 0.012, 8, 160),
    new THREE.MeshBasicMaterial({ color: 0xffb224, transparent: true, opacity: 0.45 }));
  ring.rotation.x = Math.PI / 2.3; ring.position.y = 0.7;
  scene.add(ring);
  const sat = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 16), new THREE.MeshBasicMaterial({ color: 0xffd27a }));
  scene.add(sat);

  // particles
  let points = null;
  if (!opts.compact) {
    const n = 420, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const r = 3 + Math.random() * 6, th = Math.random() * Math.PI * 2, y = Math.random() * 5 - 0.5;
      pos[i * 3] = Math.cos(th) * r; pos[i * 3 + 1] = y; pos[i * 3 + 2] = Math.sin(th) * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    points = new THREE.Points(geo, new THREE.PointsMaterial({
      color: 0x9aa7b6, size: 0.035, transparent: true, opacity: 0.45, depthWrite: false,
    }));
    scene.add(points);
  }

  // ---- state & interaction -----------------------------------------------------
  let screenState = { mode: "brand", title: "", color: "#ffb224", locked: true };
  let screenAnimStart = performance.now();
  const OPEN = -1.92;
  let lidAngle = reduceMotion ? OPEN : 0;
  const started = performance.now();
  let drag = 0, dragVel = 0, dragging = false, lastX = 0;
  const mouse = { x: 0, y: 0 }, mouseSmooth = { x: 0, y: 0 };

  const onDown = e => { dragging = true; lastX = e.clientX; canvas.setPointerCapture?.(e.pointerId); };
  const onMove = e => {
    const r = canvas.getBoundingClientRect();
    mouse.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    mouse.y = ((e.clientY - r.top) / r.height) * 2 - 1;
    if (dragging) { const dx = e.clientX - lastX; lastX = e.clientX; drag += dx * 0.01; dragVel = dx * 0.01; }
  };
  const onUp = () => { dragging = false; };
  if (opts.interactive !== false) {
    canvas.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    canvas.style.cursor = "grab";
  }

  let zoom = 1; // pull back on narrow/tall canvases so the laptop still fits
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    zoom = Math.min(2.4, Math.max(1, 1.35 / camera.aspect));
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  let lastScreenDraw = 0, lastRender = 0, screenDirty = true;
  function frame(now) {
    if (now - lastRender < 1000 / maxFps - 2) return;
    lastRender = now;
    const t = (now - started) / 1000;
    const k = reduceMotion ? 0 : 1;

    if (!reduceMotion) {
      const p = Math.min(1, Math.max(0, (t - 0.25) / 1.4));
      const ease = 1 + 2.2 * Math.pow(p - 1, 3) + 1.2 * Math.pow(p - 1, 2); // ease-out-back
      lidAngle = OPEN * ease;
    }
    hinge.rotation.x = lidAngle;

    if (!dragging) { drag += dragVel; dragVel *= 0.94; drag *= 0.985; }
    mouseSmooth.x += (mouse.x - mouseSmooth.x) * 0.05;
    mouseSmooth.y += (mouse.y - mouseSmooth.y) * 0.05;
    device.rotation.y = k * Math.sin(t * 0.35) * 0.38 + drag;
    device.position.y = k * Math.sin(t * 1.1) * 0.06;

    camera.position.set((camBase.x + mouseSmooth.x * 0.6 * k) * zoom, (camBase.y - mouseSmooth.y * 0.35 * k) * zoom, camBase.z * zoom);
    camera.lookAt(lookAt);

    ring.rotation.z = t * 0.25 * k;
    const a = t * 0.8 * k;
    sat.position.set(Math.cos(a) * 2.45, 0.7 + Math.sin(a) * 2.45 * Math.cos(Math.PI / 2.3), Math.sin(a) * 2.45 * Math.sin(Math.PI / 2.3) * -1);
    if (points) points.rotation.y = t * 0.03 * k;
    scan.position.z = 1.05 + 0.75 - ((t * 0.12) % 1) * 1.5;

    // Redraw + re-upload the screen only when its content changes (or the gauge is animating).
    const anim = reduceMotion ? 1 : Math.min(1, (now - screenAnimStart) / 1200);
    const animating = anim < 1;
    if ((screenDirty || animating) && now - lastScreenDraw > 33) {
      lastScreenDraw = now;
      drawScreen(sg, sc.width, sc.height, { ...screenState, anim: 1 - Math.pow(1 - anim, 3) });
      screenTex.needsUpdate = true;
      screenDirty = animating; // one last draw at anim = 1 after the animation ends
    }
    renderer.render(scene, camera);
  }

  // pause when hidden / off-screen
  let visible = true, running = false, paused = false;
  function sync() {
    const should = visible && !document.hidden && !paused;
    if (should && !running) { renderer.setAnimationLoop(frame); running = true; }
    if (!should && running) { renderer.setAnimationLoop(null); running = false; }
  }
  let lost = false;
  const onLost = (e) => { e.preventDefault(); running = false; lost = true; };
  const onRestored = () => { lost = false; screenDirty = true; resize(); sync(); };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); });
  io.observe(canvas);
  document.addEventListener("visibilitychange", sync);
  sync();

  return {
    setScreen(state) {
      const changed = state.percent !== screenState.percent || state.mode !== screenState.mode;
      screenState = { ...screenState, ...state };
      if (changed) screenAnimStart = performance.now();
      screenDirty = true;
      const c = new THREE.Color(screenState.color || "#ffb224");
      screenLight.color.copy(c);
      ring.material.color.copy(c);
      logo.material.color.copy(c).lerp(new THREE.Color(0xffffff), 0.3);
    },
    setPaused(p) { paused = p; sync(); },
    refresh() { resize(); screenDirty = true; sync(); },
    isLost() { return lost; },
    dispose() {
      renderer.setAnimationLoop(null);
      io.disconnect(); ro.disconnect();
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      document.removeEventListener("visibilitychange", sync);
      canvas.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      // One bad object must never skip the renderer release below: that's what leaks a WebGL context
      // slot and silently blanks the oldest canvas once the browser's context cap is hit.
      try {
        scene.traverse(o => {
          o.geometry?.dispose();
          for (const m of o.material ? [].concat(o.material) : []) { m.map?.dispose(); m.dispose(); }
        });
      } catch {}
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
