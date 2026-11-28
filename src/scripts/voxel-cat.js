import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildCat, PALETTE } from './voxel-cat-data.js';

// ---- Parámetros de "sensación" (ajustables) ----
const SPRING_K = 60; // fuerza con la que cada cubo vuelve a su sitio
const SPRING_C = 9; // amortiguación (menos = más rebote)
const PUSH_RADIUS = 4.5; // radio de influencia del cursor
const PUSH_FORCE = 500; // cuánto se apartan los cubos
const CAT_HEIGHT = 32; // alto (en cubos) que debe ocupar el gato en su zona
const CAT_WIDTH = 26; // ancho (en cubos) que debe ocupar el gato en su zona
const FACING = -0.5; // giro del cuerpo en reposo (ligeramente a la izquierda)

function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const damp = (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// container: capa a pantalla completa donde se dibuja el lienzo.
// anchor: elemento que marca dónde debe quedar el gato.
export function mountCat(container, anchor = container) {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
  } catch (err) {
    container.classList.add('no-webgl');
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;width:100%;height:100%;pointer-events:none;';
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const FOV = 32;
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 1000);
  camera.position.set(0, 3, 72);
  camera.lookAt(0, 0, 0);

  // ---- Luces ----
  scene.add(new THREE.HemisphereLight(0xd6ecff, 0x0b1430, 1.35));
  const key = new THREE.DirectionalLight(0xffffff, 2.9);
  key.position.set(30, 55, 45);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x38d0ff, 1.8);
  rim.position.set(-45, 20, -30);
  scene.add(rim);

  // ---- Jerarquía ----
  const cat = buildCat();
  const pivot = new THREE.Group(); // giro general del gato
  scene.add(pivot);
  const root = new THREE.Group(); // centra el modelo
  root.position.set(-cat.center[0], -cat.center[1], -cat.center[2]);
  pivot.add(root);

  const breathe = new THREE.Group(); // respiración (escala desde el suelo)
  root.add(breathe);

  const headGroup = new THREE.Group();
  headGroup.rotation.order = 'YXZ'; // primero gira, luego cabecea
  headGroup.position.set(...cat.pivots.neck);
  breathe.add(headGroup);

  const eyesGroup = new THREE.Group();
  eyesGroup.position.set(
    cat.pivots.eyes[0] - cat.pivots.neck[0],
    cat.pivots.eyes[1] - cat.pivots.neck[1],
    cat.pivots.eyes[2] - cat.pivots.neck[2],
  );
  headGroup.add(eyesGroup);

  const tailGroup = new THREE.Group();
  tailGroup.position.set(...cat.pivots.tail);
  breathe.add(tailGroup);

  // Sombra suave en el suelo
  {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, 'rgba(0,0,0,0.55)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(28, 28),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0.5, -0.49, 0);
    root.add(shadow);
  }

  // ---- Cubos ----
  const geo = new RoundedBoxGeometry(1, 1, 1, 2, 0.12);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.28, metalness: 0.0 });
  const rnd = mulberry32(20261128);
  const tmpColor = new THREE.Color();

  function buildPart(cells, origin, parent) {
    const n = cells.length;
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    const home = new Float32Array(n * 3);
    const off = new Float32Array(n * 3);
    const vel = new Float32Array(n * 3);
    const delay = new Float32Array(n);
    const asleep = new Uint8Array(n);
    const arr = mesh.instanceMatrix.array;

    for (let i = 0; i < n; i++) {
      const c = cells[i];
      const j = i * 3;
      home[j] = c.x - origin[0];
      home[j + 1] = c.y - origin[1];
      home[j + 2] = c.z - origin[2];

      if (reduceMotion) {
        asleep[i] = 1;
      } else {
        // Los cubos empiezan dispersos y se montan de abajo hacia arriba.
        const u = rnd() * 2 - 1;
        const th = rnd() * Math.PI * 2;
        const s = Math.sqrt(1 - u * u);
        const R = 22 + rnd() * 28;
        off[j] = s * Math.cos(th) * R;
        off[j + 1] = u * R + 6;
        off[j + 2] = s * Math.sin(th) * R;
        delay[i] = (c.y / 34) * 0.55 + rnd() * 0.45;
      }

      const base = i * 16;
      arr[base] = 1;
      arr[base + 5] = 1;
      arr[base + 10] = 1;
      arr[base + 15] = 1;
      arr[base + 12] = home[j] + off[j];
      arr[base + 13] = home[j + 1] + off[j + 1];
      arr[base + 14] = home[j + 2] + off[j + 2];

      tmpColor.setHex(PALETTE[c.c]);
      if (c.c === 'b' || c.c === 'c') tmpColor.multiplyScalar(0.93 + rnd() * 0.1);
      mesh.setColorAt(i, tmpColor);
    }
    mesh.instanceColor.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
    parent.add(mesh);
    return { mesh, n, home, off, vel, delay, asleep };
  }

  const parts = {
    body: buildPart(cat.body, [0, 0, 0], breathe),
    head: buildPart(cat.head, cat.pivots.neck, headGroup),
    eyes: buildPart(cat.eyes, cat.pivots.eyes, eyesGroup),
    tail: buildPart(cat.tail, cat.pivots.tail, tailGroup),
  };
  const partList = Object.values(parts);

  function stepPart(p, dt, t, ray) {
    const { n, home, off, vel, delay, asleep, mesh } = p;
    const arr = mesh.instanceMatrix.array;
    let dirty = false;
    const R = PUSH_RADIUS;
    const R2 = R * R;

    for (let i = 0; i < n; i++) {
      if (t < delay[i]) continue;
      const j = i * 3;
      let ox = off[j],
        oy = off[j + 1],
        oz = off[j + 2];
      let vx = vel[j],
        vy = vel[j + 1],
        vz = vel[j + 2];

      if (ray) {
        // Distancia del cubo al rayo del cursor: los cubos se apartan del rayo.
        const wx = home[j] + ox - ray.ox;
        const wy = home[j + 1] + oy - ray.oy;
        const wz = home[j + 2] + oz - ray.oz;
        const s = wx * ray.dx + wy * ray.dy + wz * ray.dz;
        const px = wx - s * ray.dx;
        const py = wy - s * ray.dy;
        const pz = wz - s * ray.dz;
        const d2 = px * px + py * py + pz * pz;
        if (d2 < R2) {
          const d = Math.sqrt(d2) || 1e-4;
          const f = 1 - d / R;
          const k = (f * f * PUSH_FORCE * dt) / d;
          vx += px * k - ray.dx * f * f * PUSH_FORCE * dt * 0.4;
          vy += py * k - ray.dy * f * f * PUSH_FORCE * dt * 0.4;
          vz += pz * k - ray.dz * f * f * PUSH_FORCE * dt * 0.4;
          asleep[i] = 0;
        }
      }

      if (asleep[i]) continue;

      vx += (-SPRING_K * ox - SPRING_C * vx) * dt;
      vy += (-SPRING_K * oy - SPRING_C * vy) * dt;
      vz += (-SPRING_K * oz - SPRING_C * vz) * dt;
      ox += vx * dt;
      oy += vy * dt;
      oz += vz * dt;

      const base = i * 16;
      if (
        ox * ox + oy * oy + oz * oz < 1e-5 &&
        vx * vx + vy * vy + vz * vz < 1e-4
      ) {
        off[j] = off[j + 1] = off[j + 2] = 0;
        vel[j] = vel[j + 1] = vel[j + 2] = 0;
        asleep[i] = 1;
        arr[base + 12] = home[j];
        arr[base + 13] = home[j + 1];
        arr[base + 14] = home[j + 2];
      } else {
        off[j] = ox;
        off[j + 1] = oy;
        off[j + 2] = oz;
        vel[j] = vx;
        vel[j + 1] = vy;
        vel[j + 2] = vz;
        arr[base + 12] = home[j] + ox;
        arr[base + 13] = home[j + 1] + oy;
        arr[base + 14] = home[j + 2] + oz;
      }
      dirty = true;
    }
    if (dirty) mesh.instanceMatrix.needsUpdate = true;
  }

  // Al hacer clic, los cubos salen despedidos y vuelven a montarse.
  let lastBurst = -10;
  function burst(t) {
    if (reduceMotion || t - lastBurst < 0.6) return;
    lastBurst = t;
    for (const p of partList) {
      for (let i = 0; i < p.n; i++) {
        const j = i * 3;
        let dx = p.home[j] + (rnd() - 0.5) * 6;
        let dy = p.home[j + 1] + 8 + (rnd() - 0.5) * 6;
        let dz = p.home[j + 2] + (rnd() - 0.5) * 6;
        const len = Math.hypot(dx, dy, dz) || 1;
        const speed = 30 + rnd() * 40;
        p.vel[j] += (dx / len) * speed;
        p.vel[j + 1] += (dy / len) * speed;
        p.vel[j + 2] += (dz / len) * speed;
        p.asleep[i] = 0;
        p.delay[i] = 0;
      }
    }
  }

  // ---- Puntero ----
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let pointerInside = false;
  const look = { x: 0, y: 0 }; // hacia dónde mira (-1..1), relativo al contenedor
  let hasPointer = false;

  function onWindowMove(e) {
    const r = container.getBoundingClientRect();
    const a = anchor.getBoundingClientRect();
    const cx = a.left + a.width / 2;
    const cy = a.top + a.height / 2;
    look.x = clamp((e.clientX - cx) / (window.innerWidth / 2), -1, 1);
    look.y = clamp(-(e.clientY - cy) / (window.innerHeight / 2), -1, 1);
    hasPointer = true;
    pointerInside =
      e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (pointerInside) {
      ndc.x = ((e.clientX - r.left) / r.width) * 2 - 1;
      ndc.y = -(((e.clientY - r.top) / r.height) * 2 - 1);
    }
  }
  function onLeave() {
    pointerInside = false;
  }
  function onDown(e) {
    const a = anchor.getBoundingClientRect();
    if (e.clientX >= a.left && e.clientX <= a.right && e.clientY >= a.top && e.clientY <= a.bottom) {
      burst(performance.now() / 1000 - t0);
    }
  }
  window.addEventListener('pointermove', onWindowMove, { passive: true });
  window.addEventListener('pointerdown', onDown);
  document.documentElement.addEventListener('pointerleave', onLeave);

  // ---- Tamaño ----
  function resize() {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;

    // Escala para que el gato ocupe la zona marcada por el ancla.
    const cr = container.getBoundingClientRect();
    const ar = anchor.getBoundingClientRect();
    const ppu = Math.max(1, Math.min(ar.height / CAT_HEIGHT, ar.width / CAT_WIDTH)); // píxeles por cubo
    const visibleH = h / ppu;
    const dist = clamp(visibleH / (2 * Math.tan((FOV * Math.PI) / 360)), 30, 600);
    camera.position.set(0, dist * 0.2, dist * 0.98);
    camera.lookAt(0, 0, 0);

    // Desplaza la imagen para que el gato quede en el centro del ancla.
    const dx = ar.left + ar.width / 2 - (cr.left + w / 2);
    const dy = ar.top + ar.height / 2 - (cr.top + h / 2);
    camera.setViewOffset(w, h, -dx, -dy, w, h);
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  if (anchor !== container) ro.observe(anchor);
  resize();

  // ---- Bucle ----
  const tmpRay = { ox: 0, oy: 0, oz: 0, dx: 0, dy: 0, dz: -1 };
  const inv = new THREE.Matrix4();
  const lo = new THREE.Vector3();
  const ld = new THREE.Vector3();

  let blinkAt = 2.2;
  let blinkStart = -1;
  let t0 = performance.now() / 1000;
  let last = performance.now();
  let raf = 0;
  let running = true;
  let yaw = FACING;

  function frame() {
    raf = requestAnimationFrame(frame);
    // Reloj monótono propio: el parámetro de rAF puede ser anterior a `last`.
    const now = performance.now();
    const dt = clamp((now - last) / 1000, 0, 1 / 20);
    last = now;
    const t = Math.max(0, now / 1000 - t0);

    // Mirada: sigue el cursor; sin cursor, curiosea.
    const wander = hasPointer ? 0 : 1;
    const tx = look.x + wander * Math.sin(t * 0.5) * 0.5;
    const ty = look.y + wander * Math.sin(t * 0.7 + 1) * 0.2;
    const amp = reduceMotion ? 0.35 : 1;
    headGroup.rotation.y = damp(headGroup.rotation.y, tx * 0.55 * amp, 7, dt);
    headGroup.rotation.x = damp(headGroup.rotation.x, -ty * 0.3 * amp, 7, dt);
    headGroup.rotation.z = damp(headGroup.rotation.z, -tx * 0.07 * amp, 7, dt);
    yaw = damp(yaw, FACING + tx * 0.12 * amp + (reduceMotion ? 0 : Math.sin(t * 0.4) * 0.04), 3, dt);
    pivot.rotation.y = yaw;

    // Cola y respiración
    tailGroup.rotation.y = reduceMotion ? 0 : Math.sin(t * 2.2) * 0.18;
    breathe.scale.y = reduceMotion ? 1 : 1 + 0.012 * Math.sin(t * 1.6);

    // Parpadeo
    if (blinkStart < 0 && t > blinkAt && !reduceMotion) blinkStart = t;
    if (blinkStart >= 0) {
      const k = (t - blinkStart) / 0.17;
      if (k >= 1) {
        blinkStart = -1;
        blinkAt = t + 2.4 + Math.random() * 3.4;
        eyesGroup.scale.y = 1;
      } else {
        eyesGroup.scale.y = 1 - 0.92 * Math.sin(Math.PI * k);
      }
    }

    // Rayo del cursor en el espacio local de cada pieza
    let rayWorld = null;
    if (pointerInside && !reduceMotion) {
      scene.updateMatrixWorld(true);
      raycaster.setFromCamera(ndc, camera);
      rayWorld = raycaster.ray;
    }
    for (const p of partList) {
      let ray = null;
      if (rayWorld) {
        inv.copy(p.mesh.matrixWorld).invert();
        lo.copy(rayWorld.origin).applyMatrix4(inv);
        ld.copy(rayWorld.direction).transformDirection(inv);
        tmpRay.ox = lo.x;
        tmpRay.oy = lo.y;
        tmpRay.oz = lo.z;
        tmpRay.dx = ld.x;
        tmpRay.dy = ld.y;
        tmpRay.dz = ld.z;
        ray = tmpRay;
      }
      stepPart(p, dt, t, ray);
    }

    renderer.render(scene, camera);
  }

  // Solo renderiza mientras es visible.
  const io = new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting && !running) {
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    } else if (!entry.isIntersecting && running) {
      running = false;
      cancelAnimationFrame(raf);
    }
  });
  io.observe(container);
  raf = requestAnimationFrame(frame);

  container.classList.add('is-ready');

  return function destroy() {
    running = false;
    cancelAnimationFrame(raf);
    io.disconnect();
    ro.disconnect();
    window.removeEventListener('pointermove', onWindowMove);
    document.documentElement.removeEventListener('pointerleave', onLeave);
    window.removeEventListener('pointerdown', onDown);
    renderer.dispose();
    geo.dispose();
    mat.dispose();
    canvas.remove();
  };
}
