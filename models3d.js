// Small decorative 3D models, one per page (no model files, no data shown).
// createUsbModel(canvas) -> { dispose() } or null without WebGL. Same renderer rules as scene3d.js:
// drag to rotate, paused off-screen, still when the user asks for reduced motion.
import * as THREE from "./vendor/three.module.min.js";

const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const AMBER = 0xffb224;
const OK_GREEN = 0x3ddc84;

function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,178,36,0.30)"); grad.addColorStop(1, "rgba(255,178,36,0)");
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// build(group) fills the model and may return update(t, k); k is 0 when motion is reduced.
function createModelScene(canvas, build, { camera: cam = [0, 1.7, 5.2], lookAt = [0, 0.3, 0] } = {}) {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" }); }
  catch { return null; }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
  camera.position.set(...cam);
  scene.add(new THREE.HemisphereLight(0xc9c2b4, 0x3a3d42, 1.6));
  const key = new THREE.DirectionalLight(0xfff3e0, 3.0);
  key.position.set(3.2, 5, 3.4);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 1; key.shadow.camera.far = 14;
  key.shadow.camera.left = -3; key.shadow.camera.right = 3; key.shadow.camera.top = 3; key.shadow.camera.bottom = -3;
  key.shadow.bias = -0.0015;
  key.shadow.radius = 3;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0x8fb4ff, 0.35); fill.position.set(-2.5, 1.6, 2); scene.add(fill);
  const rim = new THREE.PointLight(AMBER, 14, 10); rim.position.set(-3.2, 2.2, -2.3); scene.add(rim);

  const ground = new THREE.Mesh(new THREE.CircleGeometry(4, 48), new THREE.ShadowMaterial({ opacity: 0.38 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.551; ground.receiveShadow = true;
  scene.add(ground);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, depthWrite: false }));
  glow.rotation.x = -Math.PI / 2; glow.position.y = -0.55;
  scene.add(glow);

  const group = new THREE.Group();
  scene.add(group);
  const update = build(group) || (() => {});

  let drag = 0, vel = 0, dragging = false, lastX = 0;
  const onDown = e => { dragging = true; lastX = e.clientX; canvas.setPointerCapture?.(e.pointerId); };
  const onMove = e => { if (!dragging) return; const dx = e.clientX - lastX; lastX = e.clientX; drag += dx * 0.01; vel = dx * 0.01; };
  const onUp = e => { dragging = false; if (canvas.hasPointerCapture?.(e.pointerId)) canvas.releasePointerCapture(e.pointerId); };
  canvas.addEventListener("pointerdown", onDown);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  canvas.style.cursor = "grab";

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.position.z = cam[2] * Math.min(2, Math.max(1, 1.5 / camera.aspect));
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  const started = performance.now();
  let last = 0;
  function frame(now) {
    if (now - last < 30) return;
    last = now;
    const t = (now - started) / 1000, k = reduceMotion ? 0 : 1;
    if (!dragging) { drag += vel; vel *= 0.94; drag *= 0.985; }
    group.rotation.y = -0.6 + k * Math.sin(t * 0.4) * 0.35 + drag;
    update(t, k);
    camera.lookAt(...lookAt);
    renderer.render(scene, camera);
  }
  let visible = true, running = false;
  const sync = () => {
    const should = visible && !document.hidden;
    if (should && !running) { renderer.setAnimationLoop(frame); running = true; }
    if (!should && running) { renderer.setAnimationLoop(null); running = false; }
  };
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); });
  io.observe(canvas);
  document.addEventListener("visibilitychange", sync);
  sync();
  if (reduceMotion) frame(performance.now() + 100);

  return {
    dispose() {
      renderer.setAnimationLoop(null);
      io.disconnect(); ro.disconnect();
      document.removeEventListener("visibilitychange", sync);
      canvas.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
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

const metal = (color, rough = 0.35) => new THREE.MeshStandardMaterial({ color, metalness: 0.9, roughness: rough });
const plastic = (color, rough = 0.45) => new THREE.MeshStandardMaterial({ color, metalness: 0.15, roughness: rough });

// A box with chamfered (angle-cut) edges, built by hand so no geometry addon is needed.
function chamferedBox(w, h, d, c = 0.04) {
  const s = new THREE.Shape();
  const x = w / 2, y = h / 2;
  s.moveTo(-x + c, -y); s.lineTo(x - c, -y); s.lineTo(x, -y + c);
  s.lineTo(x, y - c); s.lineTo(x - c, y); s.lineTo(-x + c, y);
  s.lineTo(-x, y - c); s.lineTo(-x, -y + c); s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelThickness: c * 0.6, bevelSize: c * 0.6, bevelSegments: 2, curveSegments: 2 });
  geo.center();
  return geo;
}

function withEdges(mesh, color = 0x000000, opacity = 0.35) {
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 28),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
  mesh.add(edges);
  return mesh;
}

// A rounded shield with a checkmark cut into its face — reads as "protected / allowed" at a glance.
function shieldMesh(color = AMBER) {
  const s = new THREE.Shape();
  s.moveTo(0, 0.5); s.bezierCurveTo(0.3, 0.4, 0.45, 0.39, 0.45, 0.39);
  s.lineTo(0.45, 0); s.bezierCurveTo(0.45, -0.28, 0.2, -0.43, 0, -0.5);
  s.bezierCurveTo(-0.2, -0.43, -0.45, -0.28, -0.45, 0); s.lineTo(-0.45, 0.39);
  s.bezierCurveTo(-0.45, 0.39, -0.3, 0.4, 0, 0.5);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.09, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.025, bevelSegments: 3, curveSegments: 12 });
  geo.center();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    color, metalness: 0.45, roughness: 0.25, emissive: color, emissiveIntensity: 0.4,
  }));
  mesh.castShadow = true;

  // checkmark, raised slightly off the shield's face so it catches its own highlight
  const check = new THREE.Shape();
  check.moveTo(-0.19, 0.0); check.lineTo(-0.06, -0.13); check.lineTo(0.2, 0.17);
  check.lineTo(0.14, 0.23); check.lineTo(-0.06, 0.01); check.lineTo(-0.13, 0.08); check.closePath();
  const checkGeo = new THREE.ExtrudeGeometry(check, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 1 });
  checkGeo.center();
  const checkMesh = new THREE.Mesh(checkGeo, new THREE.MeshStandardMaterial({ color: 0x121315, metalness: 0.2, roughness: 0.5 }));
  checkMesh.position.set(0, -0.01, 0.1);
  checkMesh.castShadow = true;
  mesh.add(checkMesh);
  return mesh;
}

// A USB flash drive sliding in and out of a port, a protective shield with a checkmark floating
// above it — the pairing reads as "this connection is being checked / allowed" without any numbers.
export function createUsbModel(canvas) {
  return createModelScene(canvas, group => {
    const port = new THREE.Mesh(chamferedBox(1.5, 0.55, 1.0, 0.07), metal(0x4b5058, 0.4));
    port.position.set(0, 0, -0.9);
    port.castShadow = true; port.receiveShadow = true;
    withEdges(port, 0x000000, 0.4);

    const slot = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.22, 0.12), new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.9 }));
    slot.position.set(0, 0, -0.36);
    // a hint of metal contacts inside the slot, just visible at the mouth
    const pins = new THREE.Group();
    for (let i = -2; i <= 2; i++) {
      const pin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.05), metal(0xd9dde2, 0.2));
      pin.position.set(i * 0.16, -0.06, -0.3);
      pins.add(pin);
    }

    const drive = new THREE.Group();
    const body = new THREE.Mesh(chamferedBox(0.95, 0.34, 1.5, 0.05), plastic(0x40454d, 0.4));
    body.position.z = 0.75; body.castShadow = true; body.receiveShadow = true;
    withEdges(body, 0x000000, 0.3);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.38, 0.5), plastic(AMBER, 0.3));
    stripe.position.set(0, 0, 1.25); stripe.castShadow = true;
    const keyring = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.018, 10, 24), metal(0xbfc5cc, 0.3));
    keyring.position.set(0, 0.1, 1.48); keyring.rotation.x = Math.PI / 2; keyring.castShadow = true;
    const plug = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.14, 0.75), metal(0xc7ccd1, 0.2));
    plug.position.z = -0.1; plug.castShadow = true;
    const plugRidge = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.02, 0.02), metal(0x8e949c, 0.3));
    plugRidge.position.set(0, 0.075, 0.15);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 16), new THREE.MeshStandardMaterial({ color: OK_GREEN, emissive: OK_GREEN, emissiveIntensity: 1.4, roughness: 0.3 }));
    led.position.set(0.3, 0.18, 1.35);
    drive.add(body, stripe, keyring, plug, plugRidge, led);

    const shield = shieldMesh();
    shield.position.set(0, 1.25, -0.1);

    group.add(port, slot, pins, drive, shield);
    group.position.y = -0.1;

    return (t, k) => {
      drive.position.z = -0.9 + 0.5 + k * (0.5 + Math.sin(t * 0.9) * 0.5) * 0.45;
      shield.position.y = 1.25 + k * Math.sin(t * 1.4) * 0.08;
      shield.rotation.y = k * t * 0.6;
      led.visible = !k || Math.sin(t * 5) > -0.6;
    };
  });
}

// A desk calendar with a clock and a check mark — "scheduled visits".
export function createCalendarModel(canvas) {
  return createModelScene(canvas, group => {
    const board = new THREE.Mesh(chamferedBox(2.0, 1.5, 0.14, 0.07), plastic(0x6a707a, 0.4));
    board.castShadow = true; board.receiveShadow = true; withEdges(board, 0x000000, 0.35);
    const head = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.36, 0.22), plastic(AMBER, 0.3));
    head.position.set(0, 0.57, 0.01); head.castShadow = true;
    const page = new THREE.Group();
    page.add(board, head);

    const cell = plastic(0x8b919a, 0.5);
    const cells = new THREE.InstancedMesh(new THREE.BoxGeometry(0.2, 0.15, 0.04), cell, 28);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 28; i++) {
      m4.setPosition(-0.78 + (i % 7) * 0.26, 0.2 - Math.floor(i / 7) * 0.2, 0.12);
      cells.setMatrixAt(i, m4);
    }
    cells.castShadow = true;
    page.add(cells);
    for (const x of [-0.55, 0.55]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.022, 10, 24), metal(0xcfd4da, 0.25));
      ring.position.set(x, 0.78, 0.02); ring.castShadow = true;
      page.add(ring);
    }
    page.position.set(0, 0.4, -0.3);
    page.rotation.x = -0.12;

    const mark = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.15, 0.05), new THREE.MeshStandardMaterial({ color: OK_GREEN, emissive: OK_GREEN, emissiveIntensity: 0.9 }));
    mark.position.set(-0.26 + 0.26 * 2, 0.2 - 0.2, 0.14);
    page.add(mark);

    const clock = new THREE.Group();
    const face = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.1, 40), plastic(0xe9e6df, 0.35));
    face.rotation.x = Math.PI / 2; face.castShadow = true;
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.04, 12, 40), metal(AMBER, 0.3));
    bezel.position.z = 0.05; bezel.castShadow = true;
    const hand = (len, w) => { const g = new THREE.Mesh(new THREE.BoxGeometry(w, len, 0.015), plastic(0x121315, 0.5)); g.geometry.translate(0, len / 2, 0); g.position.z = 0.07; return g; };
    const hour = hand(0.2, 0.035), minute = hand(0.31, 0.025);
    clock.add(face, bezel, hour, minute);
    clock.position.set(0.95, -0.3, 0.55);

    const shield = shieldMesh();
    shield.scale.setScalar(0.55);
    shield.position.set(-0.9, 1.45, 0.1);

    group.add(page, clock, shield);
    group.position.y = -0.05;
    return (t, k) => {
      minute.rotation.z = -t * 0.8 * k - 1.2;
      hour.rotation.z = -t * 0.07 * k - 0.4;
      shield.position.y = 1.45 + k * Math.sin(t * 1.4) * 0.06;
      shield.rotation.y = k * t * 0.6;
      mark.material.emissiveIntensity = 0.9 + k * Math.sin(t * 2.5) * 0.4;
    };
  }, { camera: [0, 1.5, 5.6], lookAt: [0, 0.5, 0] });
}

// An envelope with an "@" seal, flap slowly breathing open — "e-mail accounts".
export function createEnvelopeModel(canvas) {
  return createModelScene(canvas, group => {
    const body = new THREE.Mesh(chamferedBox(2.0, 1.3, 0.16, 0.06), plastic(0x6a707a, 0.4));
    body.castShadow = true; body.receiveShadow = true; withEdges(body, 0x000000, 0.35);
    const paper = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.0, 0.02), plastic(0xe9e6df, 0.6));
    paper.position.set(0, 0.1, 0.0);
    const flapShape = new THREE.Shape();
    flapShape.moveTo(-1.0, 0.65); flapShape.lineTo(1.0, 0.65); flapShape.lineTo(0, -0.1); flapShape.closePath();
    const flapGeo = new THREE.ExtrudeGeometry(flapShape, { depth: 0.05, bevelEnabled: false });
    flapGeo.translate(0, -0.65, 0);
    const flap = new THREE.Mesh(flapGeo, plastic(AMBER, 0.35));
    flap.position.set(0, 0.65, 0.12); flap.castShadow = true;

    const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 32), metal(0xcfd4da, 0.25));
    seal.rotation.x = Math.PI / 2; seal.position.set(0, -0.02, 0.24); seal.castShadow = true;
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d");
    g.fillStyle = "#cfd4da"; g.fillRect(0, 0, 128, 128);
    g.fillStyle = "#121315"; g.font = "bold 92px Arial, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("@", 64, 70);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.19, 32), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4, metalness: 0.4 }));
    face.position.set(0, -0.02, 0.2655);

    const shield = shieldMesh();
    shield.scale.setScalar(0.6);
    shield.position.set(0, 1.35, 0.1);

    const env = new THREE.Group();
    env.add(body, paper, flap, seal, face);
    env.rotation.x = -0.1;
    group.add(env, shield);
    group.position.y = 0.1;
    return (t, k) => {
      flap.rotation.x = k * (0.5 + Math.sin(t * 0.9) * 0.5) * 0.5;
      shield.position.y = 1.35 + k * Math.sin(t * 1.4) * 0.07;
      shield.rotation.y = k * t * 0.6;
    };
  }, { camera: [0, 1.4, 5.4], lookAt: [0, 0.5, 0] });
}

// A licence key card with a hologram seal next to a four-pane window tile — "licences & Windows".
export function createLicenseModel(canvas) {
  return createModelScene(canvas, group => {
    const card = new THREE.Mesh(chamferedBox(1.7, 1.1, 0.08, 0.05), plastic(0x6a707a, 0.35));
    card.castShadow = true; card.receiveShadow = true; withEdges(card, 0x000000, 0.35);
    const band = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.2, 0.1), plastic(AMBER, 0.3));
    band.position.set(0, 0.4, 0);
    const lines = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(1.0 - i * 0.2, 0.05, 0.02), plastic(0xcfd4da, 0.5));
      l.position.set(-0.25 - i * 0.1, 0.05 - i * 0.16, 0.06);
      lines.add(l);
    }
    const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.03, 40), new THREE.MeshStandardMaterial({ color: 0xdfe6ff, metalness: 1, roughness: 0.12, emissive: 0x4466ff, emissiveIntensity: 0.15 }));
    seal.rotation.x = Math.PI / 2; seal.position.set(0.55, -0.25, 0.07); seal.castShadow = true;
    const cardGroup = new THREE.Group();
    cardGroup.add(card, band, lines, seal);
    cardGroup.position.set(-0.35, 0.3, 0);
    cardGroup.rotation.z = 0.06;

    const win = new THREE.Group();
    const cols = [0x0a84ff, 0x34c759, 0xffb224, 0xff5a4f];
    [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(([x, y], i) => {
      const pane = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.1), new THREE.MeshStandardMaterial({ color: cols[i], metalness: 0.2, roughness: 0.35, emissive: cols[i], emissiveIntensity: 0.2 }));
      pane.position.set(x * 0.2, y * 0.2, 0); pane.castShadow = true;
      win.add(pane);
    });
    win.position.set(1.15, 0.05, 0.45);
    win.rotation.y = -0.3;

    const shield = shieldMesh();
    shield.scale.setScalar(0.6);
    shield.position.set(-0.6, 1.45, 0.1);
    group.add(cardGroup, win, shield);
    group.position.y = -0.05;
    return (t, k) => {
      seal.material.emissiveIntensity = 0.15 + k * (0.15 + Math.sin(t * 2) * 0.12);
      win.position.y = 0.05 + k * Math.sin(t * 1.1) * 0.05;
      shield.position.y = 1.45 + k * Math.sin(t * 1.4) * 0.07;
      shield.rotation.y = k * t * 0.6;
    };
  }, { camera: [0, 1.5, 5.8], lookAt: [0.2, 0.5, 0] });
}
