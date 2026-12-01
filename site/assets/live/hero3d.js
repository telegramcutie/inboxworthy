// hero3d.js: the hero in real 3D (WebGL, three.js 0.160 kept in assets/vendor, no CDN).
// The logo's story in 3D: glossy red pieces that are spheres or rounded cubes and change between the two,
// because the square in the mark is the dot that landed.
// - the mark floats behind the frosted report card and assembles on load (3 pop in, the 4th flies in and becomes the square)
// - loose pieces drift around the page and keep changing shape
// - a floor of dots in perspective rises and turns red around the pointer and ripples where things land
// - every few seconds a sphere drops onto the floor, bounces, and becomes a cube
// - the domain check: a wave while it runs; a problem knocks the 4th piece out of the mark (it comes back),
//   a clean result spins the mark
// Same small API as the 2D floor in live.js: { pulse(kind, x, y), at(el) }. Pauses when the hero is off screen.
import * as THREE from '../vendor/three/three.module.min.js';
import { RoomEnvironment } from '../vendor/three/addons/RoomEnvironment.js';

const RED = new THREE.Color('#d92b21'), GREY = new THREE.Color('#a8a8a8'), WHITE = new THREE.Color('#ffffff'), INK = new THREE.Color('#0a0a0a');
const ease = { outBack: x => { const c = 1.9; x -= 1; return 1 + (c + 1) * x * x * x + c * x * x; }, inOut: x => x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2, out: x => 1 - (1 - x) ** 3 };
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));

export function hero3d(hero, canvas) {
  const small = () => hero.clientWidth < 768;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0xffffff, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xffffff, 11, 24);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 80);
  const LOOK = new THREE.Vector3(0, 0.9, 0), CAM = new THREE.Vector3(0, 3.4, 12);

  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(3, 11, 7); sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 30 });
  sun.shadow.mapSize.set(1024, 1024); sun.shadow.radius = 6; sun.shadow.bias = -0.0005;
  scene.add(sun);
  const catcher = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.09 }));
  catcher.rotation.x = -Math.PI / 2; catcher.receiveShadow = true; scene.add(catcher);

  // ---- the floor of dots ----
  let floor, cols = 0, rows = 0, base = [], vis = new Float32Array(0);
  const dummy = new THREE.Object3D(), tmpC = new THREE.Color();
  function buildFloor() {
    if (floor) { scene.remove(floor); floor.geometry.dispose(); floor.material.dispose(); }
    const step = small() ? 0.6 : 0.45, X = 15, Z0 = -14, Z1 = 5.8;
    cols = Math.floor((2 * X) / step) + 1; rows = Math.floor((Z1 - Z0) / step) + 1; base = [];
    floor = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.024, 1), new THREE.MeshBasicMaterial({ toneMapped: false }), cols * rows);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { base.push(-X + i * step, Z0 + j * step); floor.setColorAt(j * cols + i, GREY); }
    floor.frustumCulled = false; scene.add(floor);
  }

  // ---- the pieces: a rounded cube that can become a sphere ----
  // a finely divided cube; base shape = rounded cube, morph target = sphere, both worked out per vertex
  const geo = new THREE.BoxGeometry(1, 1, 1, 22, 22, 22);
  { const p = geo.attributes.position, n = p.count, R = 0.17, IN = 0.5 - R;
    const cube = new Float32Array(n * 3), cubeN = new Float32Array(n * 3), sph = new Float32Array(n * 3), sphN = new Float32Array(n * 3);
    const v = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3();
    for (let k = 0; k < n; k++) {
      v.fromBufferAttribute(p, k);
      c.set(clamp(v.x, -IN, IN), clamp(v.y, -IN, IN), clamp(v.z, -IN, IN));
      d.subVectors(v, c).normalize();
      cube.set([c.x + d.x * R, c.y + d.y * R, c.z + d.z * R], k * 3); cubeN.set([d.x, d.y, d.z], k * 3);
      v.normalize(); sph.set([v.x * 0.5, v.y * 0.5, v.z * 0.5], k * 3); sphN.set([v.x, v.y, v.z], k * 3);
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(cube, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(cubeN, 3));
    geo.morphAttributes.position = [new THREE.Float32BufferAttribute(sph, 3)];
    geo.morphAttributes.normal = [new THREE.Float32BufferAttribute(sphN, 3)]; }
  const mat = new THREE.MeshPhysicalMaterial({ color: RED, roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.12 });
  const piece = (round = 1) => { const m = new THREE.Mesh(geo, mat); m.morphTargetInfluences[0] = round; return m; };

  // the mark: 3 spheres and the square, in a group
  const mark = new THREE.Group(); scene.add(mark);
  const S = 1, GAP = 0.22, OFF = (S + GAP) / 2;
  const slots = [[-OFF, OFF], [OFF, OFF], [-OFF, -OFF], [OFF, -OFF]];
  const markPieces = slots.map(([x, y], i) => { const m = piece(i < 3 ? 1 : 0); m.position.set(x, y, 0); m.scale.setScalar(0.001); mark.add(m); return m; });
  let markT0 = 0, kick = null, spin = null;

  // loose pieces around the page, placed by screen position so they sit around the content
  // two only, both on the right, away from the headline and the check (visual hierarchy: the text and the form come first)
  const LOOSE = [[0.985, 0.2, -3, 0.8], [0.95, 0.9, 0.5, 0.45]];
  const loose = LOOSE.map(([fx, fy, z, s], i) => { const m = piece(i % 2); m.userData = { fx, fy, z, s, ph: i * 1.7 }; scene.add(m); return m; });

  // drops
  const drops = [];
  let nextDrop = 5;

  // ripples on the floor, mouse on the floor
  const ripples = [], mouse = new THREE.Vector2(9, 9), mFloor = new THREE.Vector3(1e3, 0, 1e3), par = new THREE.Vector2();
  const ray = new THREE.Raycaster(), floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
  const toFloor = (sx, sy) => { ray.setFromCamera(new THREE.Vector2(sx / W * 2 - 1, -(sy / H) * 2 + 1), camera); return ray.ray.intersectPlane(floorPlane, hit) ? hit.clone() : null; };
  const worldAt = (sx, sy, z) => { ray.setFromCamera(new THREE.Vector2(sx / W * 2 - 1, -(sy / H) * 2 + 1), camera); const p = new THREE.Plane(new THREE.Vector3(0, 0, 1), -z), out = new THREE.Vector3(); return ray.ray.intersectPlane(p, out) || out.set(0, 0, z); };

  let W = 1, H = 1;
  function layout() {
    W = hero.clientWidth; H = hero.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small() ? 1.5 : 1.75));
    renderer.setSize(W, H, false);
    renderer.shadowMap.enabled = !small();
    camera.aspect = W / H; camera.position.copy(CAM); camera.lookAt(LOOK); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    buildFloor();
    const rep = hero.querySelector('.rep'), hr = hero.getBoundingClientRect();
    if (rep) {
      const r = rep.getBoundingClientRect();
      const sx = r.left - hr.left + r.width * (small() ? 0.7 : 0.66), sy = r.top - hr.top + Math.min(r.height * 0.36, 300);
      mark.position.copy(worldAt(sx, sy, -2.2)); mark.userData.home = mark.position.clone();
      mark.scale.setScalar(small() ? 0.95 : 1.25);
    }
    quietZone();
    loose.forEach(m => { const u = m.userData; u.home = worldAt(u.fx * W, u.fy * H, u.z); m.scale.setScalar(u.s); m.visible = !small() || u.fy > 0.5; });
  }

  // dots fade out near the headline and the form, so nothing moves behind the words
  function quietZone() {
    const txt = hero.querySelector('.hero__text'), hr = hero.getBoundingClientRect();
    vis = new Float32Array(cols * rows).fill(1);
    if (!txt) return;
    const r = txt.getBoundingClientRect(), L = r.left - hr.left - 24, T = r.top - hr.top - 24, Rr = r.right - hr.left + 24, B = r.bottom - hr.top + 24;
    const v = new THREE.Vector3();
    for (let n = 0; n < cols * rows; n++) {
      v.set(base[n * 2], 0, base[n * 2 + 1]).project(camera);
      const sx = (v.x + 1) / 2 * W, sy = (1 - v.y) / 2 * H;
      const dx = Math.max(L - sx, 0, sx - Rr), dy = Math.max(T - sy, 0, sy - B);
      vis[n] = clamp(Math.hypot(dx, dy) / 160);
    }
  }

  function pulse(kind, sx, sy) {
    const t = clock.elapsedTime;
    if (kind === 'scan') { ripples.push({ x: 0, z: 6.5, t, amp: 0.35, red: 0, speed: 6 }); return; }
    const p = (sx != null && toFloor(sx, sy)) || new THREE.Vector3(mark.position.x, 0, 1);
    ripples.push({ x: p.x, z: p.z, t, amp: kind === 'bad' ? 0.55 : 0.35, red: kind === 'bad' ? 1 : 0, speed: 4.5 });
    if (ripples.length > 6) ripples.shift();
    if (kind === 'bad') kick = { t, from: markPieces[3].position.clone() };
    if (kind === 'good') spin = { t };
  }

  function drop(t) {
    const m = piece(1); m.castShadow = true; m.scale.setScalar(0.6);
    const x = 1.2 + Math.random() * 4.5, z = -2 + Math.random() * 4;
    m.position.set(x, 6 + Math.random() * 2, z);
    m.userData = { v: 0, t, landed: 0, bounces: 0, rx: Math.random() * 2 - 1 };
    scene.add(m); drops.push(m);
  }

  const clock = new THREE.Clock();
  let running = false, visible = true;
  function frame() {
    if (!running) return;
    const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;

    // camera parallax
    par.lerp(mouse.x > 5 ? new THREE.Vector2() : mouse, 0.04);
    camera.position.set(CAM.x + par.x * 0.7, CAM.y + par.y * 0.35, CAM.z); camera.lookAt(LOOK);

    // the mark: assemble, float, react
    const at = t - markT0;
    markPieces.forEach((m, i) => {
      if (i < 3) m.scale.setScalar(Math.max(0.001, ease.outBack(clamp((at - 0.15 - i * 0.14) / 0.5))));
    });
    const sq = markPieces[3], la = clamp((at - 0.65) / 0.9);
    if (!kick) {
      sq.position.set(OFF + (1 - ease.out(la)) * 6, -OFF, 0);
      sq.scale.setScalar(Math.max(0.001, clamp(la * 4)));
      sq.morphTargetInfluences[0] = 1 - ease.inOut(clamp((at - 1.35) / 0.35));
    } else {
      const k = t - kick.t;
      if (k < 1.6) { sq.position.set(OFF + k * 3.2, -OFF + k * 2.2 - k * k * 3.2, k * 1.5); sq.morphTargetInfluences[0] = clamp(k * 3); sq.rotation.set(k * 5, k * 3, 0); }
      else if (k < 2.6) { const r = ease.out((k - 1.6)); sq.position.set(OFF + (1 - r) * 6, -OFF, 0); sq.rotation.set(0, 0, 0); sq.morphTargetInfluences[0] = 1; }
      else if (k < 3.0) sq.morphTargetInfluences[0] = 1 - ease.inOut((k - 2.6) / 0.4);
      else { kick = null; markT0 = t - 3; }
    }
    const home = mark.userData.home || mark.position;
    mark.position.set(home.x, home.y + Math.sin(t * 0.6) * 0.06, home.z);
    let ry = Math.sin(t * 0.25) * 0.3 + par.x * 0.15;
    if (spin) { const s = (t - spin.t) / 1.4; if (s >= 1) spin = null; else ry += ease.inOut(s) * Math.PI * 2; }
    mark.rotation.set(-0.18 + Math.sin(t * 0.5) * 0.08 - par.y * 0.12, ry, Math.sin(t * 0.3) * 0.05);

    // loose pieces: float, turn, change shape
    loose.forEach(m => {
      const u = m.userData; if (!u.home) return;
      m.position.set(u.home.x + Math.sin(t * 0.4 + u.ph) * 0.25, u.home.y + Math.sin(t * 0.7 + u.ph) * 0.22, u.home.z);
      m.rotation.set(t * 0.12 + u.ph, t * 0.16 + u.ph, 0);
      m.morphTargetInfluences[0] = ease.inOut(clamp(0.5 + Math.sin(t * 0.2 + u.ph) * 1.2));
    });

    // drops: fall, bounce, become a cube, sink away
    if (t > nextDrop && !drops.length && !small()) { drop(t); nextDrop = t + 6 + Math.random() * 3; }
    for (let k = drops.length - 1; k >= 0; k--) {
      const m = drops[k], u = m.userData, r = 0.3;
      if (!u.landed || u.bounces < 3) {
        u.v -= 22 * dt; m.position.y += u.v * dt; m.rotation.x += u.rx * dt * 3;
        if (m.position.y < r) { m.position.y = r; u.v = -u.v * 0.42; u.bounces++; if (!u.landed) { u.landed = t; ripples.push({ x: m.position.x, z: m.position.z, t, amp: 0.4, red: 1, speed: 4 }); } }
      }
      if (u.landed) {
        const a = t - u.landed;
        m.morphTargetInfluences[0] = 1 - ease.inOut(clamp((a - 0.1) / 0.4));
        m.rotation.x *= 0.9; m.rotation.z *= 0.9;
        if (a > 2.4) m.scale.setScalar(Math.max(0.001, 0.6 * (1 - (a - 2.4) / 0.5)));
        if (a > 2.9) { scene.remove(m); drops.splice(k, 1); }
      }
    }

    // the floor
    for (let k = ripples.length - 1; k >= 0; k--) if (t - ripples[k].t > 4) ripples.splice(k, 1);
    const mx = mFloor.x, mz = mFloor.z;
    for (let n = 0, j = 0; j < rows; j++) for (let i = 0; i < cols; i++, n++) {
      const x = base[n * 2], z = base[n * 2 + 1];
      let y = 0.06 * Math.sin(x * 0.9 + t * 0.9) * Math.cos(z * 0.6 - t * 0.55), red = 0;
      for (const rp of ripples) {
        const age = t - rp.t, band = Math.hypot(x - rp.x, z - rp.z) - age * rp.speed, q = Math.exp(-band * band / 0.35) * Math.exp(-age * 0.8);
        y += rp.amp * q; red = Math.max(red, rp.red * q * 1.5);
      }
      const md = Math.hypot(x - mx, z - mz), mm = Math.max(0, 1 - md / 1.8);
      y += mm * mm * 0.4; red = Math.min(1, Math.max(red, mm * 1.3));
      dummy.position.set(x, y, z); dummy.scale.setScalar(1 + red * 1.4); dummy.updateMatrix();
      floor.setMatrixAt(n, dummy.matrix);
      floor.setColorAt(n, tmpC.copy(GREY).lerp(RED, red > 0.02 ? red : 0).lerp(WHITE, 1 - vis[n]));
    }
    floor.instanceMatrix.needsUpdate = true; floor.instanceColor.needsUpdate = true;

    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  const start = () => { if (!running && visible && !document.hidden) { running = true; clock.getDelta(); requestAnimationFrame(frame); } };
  const stop = () => { running = false; };

  layout();
  let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(layout, 120); });
  hero.addEventListener('pointermove', e => {
    const r = hero.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
    mouse.set(sx / W * 2 - 1, -(sy / H) * 2 + 1);
    const p = toFloor(sx, sy); if (p) mFloor.copy(p); else mFloor.set(1e3, 0, 1e3);
  });
  hero.addEventListener('pointerleave', () => { mouse.set(9, 9); mFloor.set(1e3, 0, 1e3); });
  hero.addEventListener('pointerdown', e => { if (e.target.closest('input, button, a, summary, .rep')) return; const r = hero.getBoundingClientRect(); pulse('good', e.clientX - r.left, e.clientY - r.top); });
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; visible ? start() : stop(); }).observe(hero);
  document.addEventListener('visibilitychange', () => document.hidden ? stop() : start());
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); stop(); });
  markT0 = 0.2;
  setTimeout(layout, 1500);   // again once the hero's entrance and the fonts have settled
  start();
  requestAnimationFrame(() => canvas.classList.add('is-on'));
  return { pulse, at(el) { const a = el.getBoundingClientRect(), b = hero.getBoundingClientRect(); return [a.left - b.left + a.width / 2, Math.min(H - 20, a.bottom - b.top)]; } };
}
