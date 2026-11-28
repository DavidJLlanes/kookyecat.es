import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildCat, PALETTE } from './voxel-cat-data.js';

// ---- Sensación de la interacción ----
const SPRING_K = 60; // fuerza con la que cada cubo vuelve a su sitio
const SPRING_C = 9; // amortiguación (menos = más rebote)
const PUSH_RADIUS = 4.5; // radio de influencia del cursor (en cubos)
const PUSH_FORCE = 500; // cuánto se apartan los cubos

// ---- Encuadre ----
const CAT_HEIGHT = 30; // alto (en cubos) que debe ocupar el gato en su zona
const CAT_WIDTH = 23; // ancho (en cubos) que debe ocupar el gato en su zona
const FACING = -0.55; // giro del cuerpo en reposo (calibrado con la imagen original)
const CAMERA_TILT = 0.3; // elevación de la cámara (calibrada: se ve la tapa de la cabeza)
const FOV = 28; // calibrado con la imagen original

// ---- Luz (calibrada sobre la imagen original) ----
// La imagen tiene saturación 1: el azul siempre al máximo y todo el sombreado
// en el canal verde (más verde = más cian). Por eso ninguna luz lleva rojo.
// Three.js divide la luz difusa entre π, de ahí el factor.
// Objetivo: frente #0073fc, lateral en sombra #003ce2, tapa #0390fb.
const KEY_INTENSITY = 1.0 * Math.PI; // luz blanca principal, desde delante
const TOP_INTENSITY = 1.05 * Math.PI; // luz verde cenital: tapas cian
const AMBIENT_INTENSITY = 0.42 * Math.PI; // ambiente azul puro: sombras azules
const SHADOW_STRENGTH = 0.8; // cuánto oscurecen las sombras proyectadas
const AO_EDGE = 0.7; // oclusión en las aristas interiores
const AO_CORNER = 0.5; // oclusión en las esquinas interiores
const GLOW_INTENSITY = 0.62; // línea de brillo en la arista superior

function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Acabado de cada cara (degradado, juntas oscuras, línea de brillo cian) y
// oclusión ambiental a partir de los 26 vecinos de cada cubo. Se calcula en
// el shader con la posición dentro del cubo, así se ve igual aunque cada
// cubo mida pocos píxeles.
function addCubeFinish(material) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGlow = { value: GLOW_INTENSITY };
    shader.uniforms.uAoEdge = { value: AO_EDGE };
    shader.uniforms.uAoCorner = { value: AO_CORNER };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec2 aNb;
varying vec3 vCubePos;
varying vec3 vCubeNormal;
varying vec2 vNb;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vCubePos = position;
vCubeNormal = normal;
vNb = aNb;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vCubePos;
varying vec3 vCubeNormal;
varying vec2 vNb;
uniform float uGlow;
uniform float uAoEdge;
uniform float uAoCorner;
float cubeHighlight;
vec3 cubeGlowColor;

float nbOcc(ivec3 d) {
  int i = (d.x + 1) * 9 + (d.y + 1) * 3 + (d.z + 1);
  int lo = int(vNb.x + 0.5);
  int hi = int(vNb.y + 0.5);
  if (i < 13) return float((lo >> i) & 1);
  return float((hi >> (i - 14)) & 1);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 n = vCubeNormal;
  vec3 a = abs(n);
  vec2 f;          // coordenadas en la cara: x a la derecha, y hacia arriba
  ivec3 N, T, B;   // normal, derecha y arriba de la cara, en celdas
  if (a.y > a.x && a.y > a.z) {
    float s = sign(n.y);
    f = vec2(vCubePos.x, -vCubePos.z * s);
    N = ivec3(0, int(s), 0); T = ivec3(1, 0, 0); B = ivec3(0, 0, -int(s));
  } else if (a.x > a.z) {
    float s = sign(n.x);
    f = vec2(-vCubePos.z * s, vCubePos.y);
    N = ivec3(int(s), 0, 0); T = ivec3(0, 0, -int(s)); B = ivec3(0, 1, 0);
  } else {
    float s = sign(n.z);
    f = vec2(vCubePos.x * s, vCubePos.y);
    N = ivec3(0, 0, int(s)); T = ivec3(int(s), 0, 0); B = ivec3(0, 1, 0);
  }
  f = clamp(f / 0.98, -0.5, 0.5);

  // Oclusión ambiental: oscurece la cara junto a cada vecino que sobresale.
  float wR = f.x + 0.5, wL = 0.5 - f.x, wU = f.y + 0.5, wD = 0.5 - f.y;
  float oR = nbOcc(N + T), oL = nbOcc(N - T), oU = nbOcc(N + B), oD = nbOcc(N - B);
  float occl = 0.0;
  occl = max(occl, oR * wR * wR);
  occl = max(occl, oL * wL * wL);
  occl = max(occl, oU * wU * wU);
  occl = max(occl, oD * wD * wD);
  float edges = occl * uAoEdge;
  float corner = 0.0;
  corner = max(corner, nbOcc(N + T + B) * (1.0 - max(oR, oU)) * wR * wU);
  corner = max(corner, nbOcc(N + T - B) * (1.0 - max(oR, oD)) * wR * wD);
  corner = max(corner, nbOcc(N - T + B) * (1.0 - max(oL, oU)) * wL * wU);
  corner = max(corner, nbOcc(N - T - B) * (1.0 - max(oL, oD)) * wL * wD);
  float ao = (1.0 - edges) * (1.0 - corner * corner * uAoCorner);

  // Acabado de la cara
  float shade = mix(0.9, 1.0, f.y + 0.5);
  shade *= mix(1.0, 0.4, smoothstep(-0.38, -0.49, f.y)); // junta inferior
  shade *= mix(1.0, 0.6, smoothstep(0.40, 0.495, f.x));  // junta derecha
  shade *= mix(1.0, 0.85, smoothstep(-0.44, -0.495, f.x)); // junta izquierda

  vec3 base = diffuseColor.rgb;
  diffuseColor.rgb *= shade * ao;

  // Línea de brillo arriba (y un poco a la izquierda). En los cubos azules es
  // cian, sin rojo, para no apagar el color; en los negros y blancos, blanca.
  cubeHighlight = smoothstep(0.36, 0.43, f.y) * (1.0 - smoothstep(0.455, 0.49, f.y))
                * (1.0 - smoothstep(0.40, 0.48, abs(f.x)) * 0.6);
  cubeHighlight += 0.18 * smoothstep(-0.38, -0.44, f.x) * (1.0 - smoothstep(-0.47, -0.495, f.x));
  cubeHighlight *= mix(0.35, 1.0, ao);
  float colored = step(0.5, base.b - base.r);
  cubeGlowColor = mix(vec3(0.75), vec3(0.0, 0.55 + base.g * 0.45, 1.0), colored);
}`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += cubeHighlight * uGlow * cubeGlowColor;`,
      );
  };
  material.customProgramCacheKey = () => 'kookye-cube-finish-v2';
  return material;
}

const damp = (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// container: capa donde se dibuja el lienzo.
// anchor: elemento que marca dónde debe quedar el gato.
// opts.still: pose fija sin animación (para calibrar y capturas).
export function mountCat(container, anchor = container, opts = {}) {
  const still = !!opts.still;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const settled = reduceMotion || still;
  const facing = opts.yaw ?? FACING;
  const tilt = opts.tilt ?? CAMERA_TILT;
  const fov = opts.fov ?? FOV;
  const small = Math.min(window.innerWidth, window.innerHeight) < 700;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: still,
    });
  } catch (err) {
    container.classList.add('no-webgl');
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;width:100%;height:100%;pointer-events:none;';
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 2000);

  // ---- Luces ----
  // Principal: blanca, desde delante, arriba y algo a la izquierda. Proyecta
  // las sombras (cabeza sobre el pecho, orejas sobre la cabeza, cola...).
  const key = new THREE.DirectionalLight(0xffffff, KEY_INTENSITY);
  key.position.set(-21, 42, 88);
  key.castShadow = true;
  key.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
  key.shadow.camera.left = -24;
  key.shadow.camera.right = 24;
  key.shadow.camera.top = 24;
  key.shadow.camera.bottom = -24;
  key.shadow.camera.near = 40;
  key.shadow.camera.far = 160;
  key.shadow.bias = -0.0008;
  key.shadow.normalBias = 0.04;
  key.shadow.radius = 3;
  key.shadow.intensity = SHADOW_STRENGTH;
  scene.add(key);
  scene.add(key.target);
  // Cenital verde: aclara solo las caras de arriba hacia el cian.
  const top = new THREE.DirectionalLight(0x00ff6a, TOP_INTENSITY);
  top.position.set(0, 100, 0);
  scene.add(top);
  // Ambiente azul puro: lo que no recibe luz directa queda azul profundo.
  scene.add(new THREE.AmbientLight(0x0000ff, AMBIENT_INTENSITY));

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

  // Suelo invisible que solo recibe la sombra del gato, más un halo suave.
  if (opts.ground !== false) {
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60),
      new THREE.ShadowMaterial({ color: 0x000820, opacity: 0.5 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(cat.center[0], -0.5, cat.center[2]);
    ground.receiveShadow = true;
    root.add(ground);

    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, 'rgba(0,0,0,0.5)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const halo = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 30),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.set(cat.center[0], -0.51, cat.center[2]);
    root.add(halo);
  }

  // ---- Cubos ----
  const geo = new RoundedBoxGeometry(0.98, 0.98, 0.98, 3, 0.11);
  // Sin especular: el reflejo blanco añadiría rojo y apagaría el azul. Los
  // brillos los pinta el shader, en cian.
  const mat = addCubeFinish(new THREE.MeshLambertMaterial());
  const rnd = mulberry32(20261128);
  const tmpColor = new THREE.Color();

  function buildPart(cells, origin, parent) {
    const n = cells.length;
    const pgeo = geo.clone();
    const nb = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      nb[i * 2] = cells[i].nb[0];
      nb[i * 2 + 1] = cells[i].nb[1];
    }
    pgeo.setAttribute('aNb', new THREE.InstancedBufferAttribute(nb, 2));
    const mesh = new THREE.InstancedMesh(pgeo, mat, n);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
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

      if (settled) {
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
      if (ox * ox + oy * oy + oz * oz < 1e-5 && vx * vx + vy * vy + vz * vz < 1e-4) {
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
    if (settled || t - lastBurst < 0.6) return;
    lastBurst = t;
    for (const p of partList) {
      for (let i = 0; i < p.n; i++) {
        const j = i * 3;
        const dx = p.home[j] + (rnd() - 0.5) * 6;
        const dy = p.home[j + 1] + 8 + (rnd() - 0.5) * 6;
        const dz = p.home[j + 2] + (rnd() - 0.5) * 6;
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
  const look = { x: 0, y: 0 }; // hacia dónde mira (-1..1), relativo al ancla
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
  if (!still) {
    window.addEventListener('pointermove', onWindowMove, { passive: true });
    window.addEventListener('pointerdown', onDown);
    document.documentElement.addEventListener('pointerleave', onLeave);
  }

  // ---- Tamaño ----
  function resize() {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;

    // Escala para que el gato ocupe la zona marcada por el ancla.
    const cr = container.getBoundingClientRect();
    const ar = anchor.getBoundingClientRect();
    const catH = opts.catHeight ?? CAT_HEIGHT;
    const catW = opts.catWidth ?? CAT_WIDTH;
    const ppu = Math.max(1, Math.min(ar.height / catH, ar.width / catW)); // px por cubo
    const visibleH = h / ppu;
    const dist = clamp(visibleH / (2 * Math.tan((fov * Math.PI) / 360)), 30, 1200);
    camera.position.set(0, dist * tilt, dist * Math.sqrt(1 - tilt * tilt));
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
  const t0 = performance.now() / 1000;
  let last = performance.now();
  let raf = 0;
  let running = true;
  let yaw = facing;
  let frames = 0;

  function frame() {
    raf = requestAnimationFrame(frame);
    // Reloj monótono propio: el parámetro de rAF puede ser anterior a `last`.
    const now = performance.now();
    const dt = clamp((now - last) / 1000, 0, 1 / 20);
    last = now;
    const t = Math.max(0, now / 1000 - t0);

    if (still) {
      pivot.rotation.y = facing;
      headGroup.rotation.set(0, opts.headYaw ?? 0, 0);
    } else {
      // Mirada: sigue el cursor; sin cursor, curiosea.
      const wander = hasPointer ? 0 : 1;
      const tx = look.x + wander * Math.sin(t * 0.5) * 0.5;
      const ty = look.y + wander * Math.sin(t * 0.7 + 1) * 0.2;
      const amp = reduceMotion ? 0.35 : 1;
      headGroup.rotation.y = damp(headGroup.rotation.y, tx * 0.55 * amp, 7, dt);
      headGroup.rotation.x = damp(headGroup.rotation.x, -ty * 0.3 * amp, 7, dt);
      headGroup.rotation.z = damp(headGroup.rotation.z, -tx * 0.07 * amp, 7, dt);
      yaw = damp(yaw, facing + tx * 0.12 * amp + (reduceMotion ? 0 : Math.sin(t * 0.4) * 0.04), 3, dt);
      pivot.rotation.y = yaw;

      // Cola y respiración
      tailGroup.rotation.y = reduceMotion ? 0 : Math.sin(t * 2.2) * 0.05;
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
    }

    // Rayo del cursor en el espacio local de cada pieza
    let rayWorld = null;
    if (pointerInside && !settled) {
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
    if (++frames === 3) container.dataset.rendered = '1';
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

  if (still) {
    // Para calibrar: proyecta un punto del modelo a píxeles de pantalla.
    const v = new THREE.Vector3();
    container.__project = (x, y, z, part = 'body') => {
      const grp = part === 'head' ? headGroup : root;
      const o = part === 'head' ? cat.pivots.neck : [0, 0, 0];
      scene.updateMatrixWorld(true);
      v.set(x - o[0], y - o[1], z - o[2]).applyMatrix4(grp.matrixWorld).project(camera);
      const r = container.getBoundingClientRect();
      return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
    };
    container.__cells = cat;
  }

  return function destroy() {
    running = false;
    cancelAnimationFrame(raf);
    io.disconnect();
    ro.disconnect();
    window.removeEventListener('pointermove', onWindowMove);
    window.removeEventListener('pointerdown', onDown);
    document.documentElement.removeEventListener('pointerleave', onLeave);
    renderer.dispose();
    geo.dispose();
    for (const p of partList) p.mesh.geometry.dispose();
    mat.dispose();
    canvas.remove();
  };
}
