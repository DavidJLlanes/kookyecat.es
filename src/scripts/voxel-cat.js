import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildCat, PALETTE } from './voxel-cat-data.js';

// ---- Sensación de la interacción ----
const SPRING_K = 60; // fuerza con la que cada cubo vuelve a su sitio
const SPRING_C = 9; // amortiguación (menos = más rebote)

// ---- Entrada: el gato llega caminando desde el fondo y se sienta (~3 s) ----
// El esqueleto se monta sobre el gato sentado: esa es su pose de reposo. De
// pie, los huesos están doblados; al sentarse vuelven a cero, así que el
// gato termina exactamente en la pose calibrada.
const WALK_TIME = 1.9; // segundos caminando
const SIT_TIME = 1.15; // segundos sentándose
// Recorrido en curva (x, z): sale del fondo a la derecha y llega al primer
// plano cruzando de lado, para que se vea el cuerpo de perfil al caminar.
const WALK_PATH = [
  [20, -72],
  [21, -13],
  [0, 0],
];
const STRIDE = 8; // avance por cada ciclo de patas, en cubos
const STAND_PITCH = Math.PI / 2; // de pie, la columna va horizontal: el tronco gira 90°
const STAND_SHIFT = -3; // de pie, el cuerpo va más atrás: hombros sobre las patas delanteras
const STAND_LIFT = 0.8; // de pie, el cuerpo va algo más alto
const SIT_FLEX = 0.32; // al sentarse la columna se curva y la grupa se mete debajo (rad)
// Recorrido con el scroll
const STAND_UP_TIME = 0.38; // segundos en levantarse
const SIT_DOWN_TIME = 1.05; // segundos en sentarse
const MAX_SPEED = 52; // velocidad máxima al trotar, en cubos por segundo
const FOLLOW = 6; // con qué ganas persigue su sitio (más = más rápido)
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
  // opts.introAt: congela la entrada en ese segundo (para revisar poses)
  const intro = (!settled && opts.intro !== false) || opts.introAt != null;
  const facing = opts.yaw ?? FACING;
  const tilt = opts.tilt ?? CAMERA_TILT;
  const fov = opts.fov ?? FOV;
  const small = Math.min(window.innerWidth, window.innerHeight) < 700;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      // En pantallas muy densas el antialiasing apenas se nota y cuesta mucho.
      antialias: (window.devicePixelRatio || 1) < 2,
      alpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: still,
    });
  } catch (err) {
    container.classList.add('no-webgl');
    return null;
  }
  // Móvil: como mucho 1,5 píxeles por punto (la mitad de píxeles que a 2x,
  // y el gato sigue viéndose nítido).
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse || small ? 1.5 : 2));
  // Si un shader no compila, se registra el motivo y se pasa a la imagen.
  let shaderFailed = false;
  renderer.debug.onShaderError = (gl, program, vs, fs) => {
    shaderFailed = true;
    console.error(
      '[kookye-cat] shader no válido:',
      gl.getProgramInfoLog(program),
      gl.getShaderInfoLog(vs),
      gl.getShaderInfoLog(fs),
    );
  };
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;width:100%;height:100%;pointer-events:none;';
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 2000);
  if (intro) scene.fog = new THREE.Fog(0x07102a, 100, 250);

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
  const pivot = new THREE.Group(); // posición y giro general del gato
  scene.add(pivot);
  const root = new THREE.Group(); // centra el modelo
  root.position.set(-cat.center[0], -cat.center[1], -cat.center[2]);
  pivot.add(root);

  const breathe = new THREE.Group(); // respiración (escala desde el suelo)
  root.add(breathe);

  // Esqueleto (coordenadas del gato sentado):
  // hombros -> columna -> cadera; la cabeza cuelga de los hombros.
  const SHOULDER = [-0.5, 6, 1];
  const SPINE = [-0.5, 4.5, -3];
  const FLEG = { r: [2.5, 5.5, 1.5], l: [-3.5, 5.5, 1.5] };
  const HFOOT = { r: [5.5, 0.5, 0.5], l: [-6.5, 0.5, 0.5] };
  // Donde nace cada pata trasera: de pie, abajo y atrás del cuerpo; sentado,
  // justo encima del pie (la pata queda plegada dentro del anca).
  const HIP = { r: [5.5, 1.5, 0], l: [-6.5, 1.5, 0] };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const bone = (pos, parent) => {
    const g = new THREE.Group();
    g.position.set(...pos);
    parent.add(g);
    return g;
  };

  const chestBone = bone(SHOULDER, breathe);
  const hipsBone = bone(sub(SPINE, SHOULDER), chestBone);
  const headGroup = bone(sub(cat.pivots.neck, SHOULDER), chestBone);
  headGroup.rotation.order = 'YXZ'; // primero gira, luego cabecea
  const eyesGroup = bone(sub(cat.pivots.eyes, cat.pivots.neck), headGroup);
  const legGroups = { r: bone(FLEG.r, breathe), l: bone(FLEG.l, breathe) };
  const footGroups = { r: bone(HFOOT.r, breathe), l: bone(HFOOT.l, breathe) };
  const tailGroup = bone(cat.pivots.tail, breathe);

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

      if (settled || intro) {
        asleep[i] = 1;
      } else {
        // Sin entrada animada: los cubos empiezan dispersos y se montan.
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

  // El cuerpo se reparte entre los huesos según dónde está cada cubo.
  const bodyCells = { chest: [], hips: [], legR: [], legL: [], footR: [], footL: [] };
  for (const v of cat.body) {
    const { x, y, z } = v;
    if (y <= 5 && z >= 1 && x >= 1 && x <= 4) bodyCells.legR.push(v);
    else if (y <= 5 && z >= 1 && x >= -5 && x <= -2) bodyCells.legL.push(v);
    else if (y <= 1 && z >= 0 && z <= 1 && x >= 5 && x <= 6) bodyCells.footR.push(v);
    else if (y <= 1 && z >= 0 && z <= 1 && x >= -7 && x <= -6) bodyCells.footL.push(v);
    else if (y >= 6 && x >= -5 && x <= 4) bodyCells.chest.push(v);
    else bodyCells.hips.push(v);
  }

  const parts = {
    chest: buildPart(bodyCells.chest, SHOULDER, chestBone),
    hips: buildPart(bodyCells.hips, SPINE, hipsBone),
    legR: buildPart(bodyCells.legR, FLEG.r, legGroups.r),
    legL: buildPart(bodyCells.legL, FLEG.l, legGroups.l),
    footR: buildPart(bodyCells.footR, HFOOT.r, footGroups.r),
    footL: buildPart(bodyCells.footL, HFOOT.l, footGroups.l),
    head: buildPart(cat.head, cat.pivots.neck, headGroup),
    eyes: buildPart(cat.eyes, cat.pivots.eyes, eyesGroup),
    tail: buildPart(cat.tail, cat.pivots.tail, tailGroup),
  };
  const partList = Object.values(parts);
  const springK = SPRING_K;
  const springC = SPRING_C;

  // ---- Patas traseras (solo de pie) ----
  // Sentado, las patas traseras van plegadas dentro de las ancas y no se
  // ven. De pie se dibujan como una columna de cubos entre la cadera y el
  // pie; al sentarse la cadera baja hasta el pie y la columna se pliega.
  const HLEG_LEVELS = 7;
  const hindLegs = {};
  for (const side of ['r', 'l']) {
    const n = HLEG_LEVELS * 4;
    const mesh = new THREE.InstancedMesh(geo.clone(), mat, n);
    mesh.geometry.setAttribute('aNb', new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2));
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    tmpColor.setHex(PALETTE.b);
    for (let i = 0; i < n; i++) mesh.setColorAt(i, tmpColor);
    mesh.visible = intro;
    breathe.add(mesh);
    hindLegs[side] = mesh;
  }
  // La pata trasera tiene dos tramos (muslo y caña) unidos por el corvejón,
  // que sobresale hacia atrás cuando la cadera se acerca al pie, como en un
  // gato de verdad al sentarse.
  const tmpM4 = new THREE.Matrix4();
  const hock = new THREE.Vector3();
  const HLEG_REST = 7.1; // largo de la pata estirada (cadera a pie)
  function placeHindLeg(side, hip, foot) {
    const mesh = hindLegs[side];
    const top = new THREE.Vector3(foot.x, foot.y + 1, foot.z);
    const d = hip.distanceTo(top);
    const half = HLEG_REST / 2;
    const bend = Math.sqrt(Math.max(0, half * half - (d / 2) * (d / 2)));
    // corvejón: punto medio desplazado hacia atrás (en -z del cuerpo)
    hock.addVectors(top, hip).multiplyScalar(0.5);
    hock.z -= bend;
    const lowLevels = 3;
    let i = 0;
    for (let l = 0; l < HLEG_LEVELS; l++) {
      let a, b, f;
      if (l < lowLevels) {
        a = top;
        b = hock;
        f = (l + 0.5) / lowLevels;
      } else {
        a = hock;
        b = hip;
        f = (l - lowLevels + 0.5) / (HLEG_LEVELS - lowLevels);
      }
      const x = a.x + (b.x - a.x) * f;
      const y = a.y + (b.y - a.y) * f;
      const z = a.z + (b.z - a.z) * f;
      for (const dx of [-0.5, 0.5]) {
        for (const dz of [-0.5, 0.5]) {
          tmpM4.makeTranslation(x + dx, y, z + dz);
          mesh.setMatrixAt(i++, tmpM4);
        }
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  // ---- Cola en cadena ----
  // Cada cubo de la cola se asocia a un punto de su eje (u: 0 base, 1 punta)
  // para poder doblarla: levantada al caminar, enroscada en el suelo al sentarse.
  const tailInfo = (() => {
    const pts = cat.tailCurve;
    const seg = [];
    let total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const L = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      seg.push([total, L]);
      total += L;
    }
    const p = parts.tail;
    const u = new Float32Array(p.n);
    const side = new Float32Array(p.n); // desplazamiento lateral respecto al eje
    const up = new Float32Array(p.n); // capa inferior o superior
    for (let i = 0; i < p.n; i++) {
      const cx = p.home[i * 3] + cat.pivots.tail[0] - 0.5;
      const cz = p.home[i * 3 + 2] + cat.pivots.tail[2] - 0.5;
      let best = Infinity;
      for (let k = 0; k < pts.length - 1; k++) {
        const [ax, az] = pts[k];
        const [bx, bz] = pts[k + 1];
        const dx = bx - ax;
        const dz = bz - az;
        const tt = clamp(((cx - ax) * dx + (cz - az) * dz) / (dx * dx + dz * dz), 0, 1);
        const px = ax + dx * tt;
        const pz = az + dz * tt;
        const d = Math.hypot(cx - px, cz - pz);
        if (d < best) {
          best = d;
          u[i] = (seg[k][0] + seg[k][1] * tt) / total;
          // lado: producto vectorial con la dirección del eje
          side[i] = Math.sign(dx * (cz - pz) - dz * (cx - px)) * Math.min(0.5, d);
        }
      }
      up[i] = p.home[i * 3 + 1] + cat.pivots.tail[1] > 0.5 ? 0.5 : -0.5;
    }
    // Levantada, la cola es una tira de 2 cubos de ancho centrada en el eje:
    // en cada capa, los cubos ordenados por u se reparten a uno y otro lado.
    for (const layer of [-0.5, 0.5]) {
      const idx = [];
      for (let i = 0; i < p.n; i++) if (up[i] === layer) idx.push(i);
      idx.sort((a, b) => u[a] - u[b]);
      idx.forEach((i, r) => (side[i] = r % 2 ? 0.5 : -0.5));
    }
    return { u, side, up, length: total };
  })();

  // ---- Entrada ----
  // Curva del recorrido, recorrida a velocidad uniforme.
  const pathLut = (() => {
    // En pantallas estrechas (móvil) el recorrido se estrecha y se acorta
    // para que el gato no salga del encuadre.
    const aspect = container.clientWidth / Math.max(1, container.clientHeight);
    const sx = clamp(aspect / 1.5, 0.25, 1);
    const sz = clamp(0.3 + aspect * 0.45, 0.5, 1);
    const [a, c, b] = WALK_PATH.map(([x, z]) => [x * sx, z * sz]);
    const pts = [];
    let len = 0;
    let prev = null;
    for (let i = 0; i <= 200; i++) {
      const u = i / 200;
      const x = (1 - u) ** 2 * a[0] + 2 * (1 - u) * u * c[0] + u * u * b[0];
      const z = (1 - u) ** 2 * a[1] + 2 * (1 - u) * u * c[1] + u * u * b[1];
      if (prev) len += Math.hypot(x - prev[0], z - prev[1]);
      pts.push([x, z, len]);
      prev = [x, z];
    }
    return { pts, len };
  })();
  function pathAt(s) {
    const d = s * pathLut.len;
    const pts = pathLut.pts;
    let i = 1;
    while (i < pts.length - 1 && pts[i][2] < d) i++;
    const [x0, z0, l0] = pts[i - 1];
    const [x1, z1, l1] = pts[i];
    const f = l1 > l0 ? (d - l0) / (l1 - l0) : 0;
    return { x: x0 + (x1 - x0) * f, z: z0 + (z1 - z0) * f, yaw: Math.atan2(x1 - x0, z1 - z0) };
  }
  const walkEndYaw = pathAt(1).yaw;

  // Velocidad constante y frenada suave al final (0..1).
  function travel(u) {
    const a = 0.5;
    const v = 1 / (a + (1 - a) / 2);
    if (u <= a) return { s: v * u, speed: 1 };
    const w = u - a;
    return { s: v * a + v * w - (v * w * w) / (2 * (1 - a)), speed: 1 - w / (1 - a) };
  }
  const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const easeInOut = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
  const span = (k, a, b) => clamp((k - a) / (b - a), 0, 1);

  let introState = intro ? 'walk' : 'done';
  let restFacing = facing; // hacia dónde mira sentado (depende de la parada)
  // Recorrido con el scroll: standK 0 sentado, 1 de pie.
  let standK = 0;
  let moveV = 0; // cubos por segundo (en pantalla, + derecha)
  let heading = 0;
  let headingTarget = 0;
  let wantAt = -10;
  let seated = true;
  let gaitPhase = 0;
  let introStart = 0;
  const keyOffset = key.position.clone();
  const hipW = new THREE.Vector3();
  const tailBase = new THREE.Vector3();
  const footPos = { r: new THREE.Vector3(), l: new THREE.Vector3() };
  const footFrom = { r: new THREE.Vector3(), l: new THREE.Vector3() };
  const breatheInv = new THREE.Matrix4();

  // Punto del hueso de la cadera, en coordenadas del cuerpo (breathe).
  function hipsPoint(p, out) {
    // Solo hace falta la cadena del cuerpo, no toda la escena.
    chestBone.updateMatrixWorld(true);
    breatheInv.copy(breathe.matrixWorld).invert();
    out.set(p[0] - SPINE[0], p[1] - SPINE[1], p[2] - SPINE[2]);
    return out.applyMatrix4(hipsBone.matrixWorld).applyMatrix4(breatheInv);
  }

  // Pose del esqueleto: pitch = 1 de pie (columna horizontal), 0 sentado.
  // flex curva la columna (la grupa se mete debajo); lift y shift mueven el
  // cuerpo respecto a las patas delanteras.
  function poseSpine(pitch, flex, lift, shift) {
    chestBone.rotation.x = STAND_PITCH * pitch;
    hipsBone.rotation.x = -SIT_FLEX * flex;
    chestBone.position.set(SHOULDER[0], SHOULDER[1] + lift, SHOULDER[2] + shift);
    // La cabeza se mantiene nivelada, como en un gato de verdad.
    headGroup.rotation.x = -chestBone.rotation.x;
  }

  // Cola: mezcla entre levantada (1) y enroscada en el suelo (0), cubo a cubo.
  const tailUp = new THREE.Vector3();
  const TAIL_ROOT = [-0.5, 1.5, -8]; // centro de la grupa, justo detrás del último cubo
  function poseTail(amount, t, sweepK) {
    const p = parts.tail;
    const arr = p.mesh.instanceMatrix.array;
    // La base de la cola sigue a la cadera, centrada en el eje del cuerpo
    // (sentado, la cola nace a un lado porque se enrosca alrededor).
    hipsPoint(TAIL_ROOT, tailBase);
    const T = cat.pivots.tail;
    const L = tailInfo.length;
    for (let i = 0; i < p.n; i++) {
      const j = i * 3;
      const u = tailInfo.u[i];
      // Cada tramo se recoge con retraso respecto al anterior (de la base a la punta)
      const local = sweepK === undefined ? amount : 1 - easeInOut(span(sweepK, 0.3 + u * 0.18, 0.78 + u * 0.22));
      // Levantada: sube detrás de la cadera, se arquea hacia atrás y la punta se curva.
      const sway = Math.sin(t * 3 + u * 2.5) * 0.6 * u;
      tailUp.set(
        tailBase.x + sway + tailInfo.side[i],
        tailBase.y + u * L * 0.62 - u * u * 1.5,
        tailBase.z - Math.sin(u * Math.PI * 0.85) * L * 0.18 + tailInfo.up[i] * 0.9,
      );
      const hx = p.home[j] + T[0];
      const hy = p.home[j + 1] + T[1];
      const hz = p.home[j + 2] + T[2];
      // Al barrer, la cola pasa un poco por encima del suelo (arco)
      const arc = Math.sin(Math.PI * local) * 1.2 * (1 - u * 0.3);
      const base = i * 16;
      arr[base + 12] = hx + (tailUp.x - hx) * local - T[0];
      arr[base + 13] = hy + (tailUp.y - hy) * local + arc * (sweepK === undefined ? 0 : 1) - T[1];
      arr[base + 14] = hz + (tailUp.z - hz) * local - T[2];
    }
    p.mesh.instanceMatrix.needsUpdate = true;
  }

  function updateIntro(t, dt) {
    const it = t - introStart;
    if (introState === 'walk') {
      const u = Math.min(1, it / WALK_TIME);
      const { s, speed } = travel(u);
      const at = pathAt(Math.min(1, s));
      pivot.position.set(at.x, 0, at.z);
      pivot.rotation.y = at.yaw; // mira hacia donde camina
      const dist = s * pathLut.len;
      const phase = (dist / STRIDE) * Math.PI * 2;
      const gait = Math.min(1, speed * 1.6); // las patas se calman al frenar

      // Columna: de pie, con un leve balanceo al paso
      const bob = Math.abs(Math.cos(phase)) * 0.3 * gait;
      poseSpine(1, 0, STAND_LIFT + bob, STAND_SHIFT);
      chestBone.rotation.z = Math.sin(phase) * 0.03 * gait;
      headGroup.rotation.y = Math.sin(phase * 0.5) * 0.05 * gait;

      // Paso en diagonal: delantera derecha con trasera izquierda y viceversa.
      // La amplitud hace que el pie apoyado no resbale (STRIDE / 2π).
      const A = (STRIDE / (2 * Math.PI)) * gait;
      const legLen = 5;
      for (const [side, ph] of [['r', phase], ['l', phase + Math.PI]]) {
        const g = legGroups[side];
        g.rotation.x = Math.asin(clamp((A * Math.sin(ph)) / legLen, -1, 1));
        g.position.y = FLEG[side][1] + Math.max(0, -Math.cos(ph)) * 0.9 * gait;
      }
      for (const [side, ph] of [['r', phase + Math.PI], ['l', phase]]) {
        hipsPoint(HIP[side], hipW);
        footPos[side].set(
          hipW.x,
          0.5 + Math.max(0, -Math.cos(ph)) * 1.3 * gait,
          hipW.z + 0.5 - A * Math.sin(ph),
        );
        footGroups[side].position.copy(footPos[side]);
        placeHindLeg(side, hipW, footPos[side]);
      }
      poseTail(1, t);

      if (u >= 1) {
        introState = 'sit';
        footFrom.r.copy(footPos.r);
        footFrom.l.copy(footPos.l);
      }
    } else if (introState === 'sit') {
      const k = clamp((it - WALK_TIME) / SIT_TIME, 0, 1);
      pivot.position.set(0, 0, 0);

      // 1) Las patas delanteras se plantan rectas.
      for (const side of ['r', 'l']) {
        legGroups[side].rotation.x *= 1 - span(k, 0, 0.12);
        legGroups[side].position.y = FLEG[side][1];
      }
      // 2) Adelanta las patas traseras bajo el cuerpo, una tras otra.
      for (const [side, a0] of [['r', 0.18], ['l', 0.26]]) {
        const f = easeInOut(span(k, a0, a0 + 0.36));
        const target = HFOOT[side];
        footPos[side].set(
          footFrom[side].x + (target[0] - footFrom[side].x) * f,
          footFrom[side].y + (target[1] - footFrom[side].y) * f + Math.sin(Math.PI * f) * 0.9,
          footFrom[side].z + (target[2] - footFrom[side].z) * f,
        );
        footGroups[side].position.copy(footPos[side]);
      }
      // 3) Baja la grupa: el cuerpo pivota sobre los hombros, la grupa
      //    desciende en arco y se adelanta, y la columna se curva por el camino.
      // 4) Al final empuja con las delanteras y se yergue, con un pequeño
      //    exceso que se asienta (el rebote del cuerpo al sentarse).
      const pk = span(k, 0.1, 0.88);
      const settle = Math.sin(Math.PI * span(k, 0.8, 1)) * 0.05;
      const pitch = 1 - easeInOut(pk) - settle;
      const flex = Math.sin(Math.PI * pk) * (1 - pk * 0.3);
      const lift = STAND_LIFT * (1 - easeInOut(span(k, 0.1, 0.55)));
      const shift = STAND_SHIFT * (1 - easeInOut(span(k, 0.15, 0.85)));
      poseSpine(pitch, flex, lift, shift);
      chestBone.rotation.z = 0;
      // Al acabar, un ligero asentimiento de cabeza
      headGroup.rotation.x += Math.sin(Math.PI * span(k, 0.8, 1)) * 0.07;
      headGroup.rotation.y *= 1 - span(k, 0, 0.3);
      // Las patas traseras se pliegan entre la cadera (que baja) y el pie
      for (const side of ['r', 'l']) {
        hipsPoint(HIP[side], hipW);
        placeHindLeg(side, hipW, footPos[side]);
      }
      // 5) La cola se recoge alrededor, de la base a la punta.
      poseTail(1, t, k);
      // Gira hacia su pose de reposo mientras se sienta
      const turn = easeInOut(span(k, 0.15, 0.9));
      pivot.rotation.y = walkEndYaw + (restFacing - walkEndYaw) * turn;
      yaw = pivot.rotation.y;

      if (k >= 1) finishIntro();
    }
    // La luz y su sombra siguen al gato
    key.position.set(pivot.position.x + keyOffset.x, keyOffset.y, pivot.position.z + keyOffset.z);
    key.target.position.set(pivot.position.x, 0, pivot.position.z);
  }

  // Deja el esqueleto exactamente en la pose sentada.
  function finishIntro() {
    introState = 'done';
    seatPose();
    container.dispatchEvent(new CustomEvent('cat:ready'));
  }
  function seatPose() {
    seated = true;
    standK = 0;
    moveV = 0;
    poseSpine(0, 0, 0, 0);
    headGroup.rotation.set(0, 0, 0);
    for (const side of ['r', 'l']) {
      legGroups[side].rotation.set(0, 0, 0);
      legGroups[side].position.set(...FLEG[side]);
      footGroups[side].position.set(...HFOOT[side]);
      hindLegs[side].visible = false;
    }
    poseTail(0, 0);
    pivot.position.set(0, 0, 0);
    chestBone.rotation.z = 0;
    pivot.rotation.y = restFacing;
    yaw = restFacing;
    key.position.copy(keyOffset);
    key.target.position.set(0, 0, 0);
  }

  // Volver a ver la entrada
  function resetCubes() {
    for (const p of partList) {
      p.off.fill(0);
      p.vel.fill(0);
      p.asleep.fill(1);
      const arr = p.mesh.instanceMatrix.array;
      for (let i = 0; i < p.n; i++) {
        arr[i * 16 + 12] = p.home[i * 3];
        arr[i * 16 + 13] = p.home[i * 3 + 1];
        arr[i * 16 + 14] = p.home[i * 3 + 2];
      }
      p.mesh.instanceMatrix.needsUpdate = true;
    }
  }
  function replayIntro() {
    if (!intro) return;
    resetCubes();
    seatPose();
    hindLegs.r.visible = hindLegs.l.visible = true;
    headGroup.rotation.set(0, 0, 0);
    eyesGroup.scale.y = 1;
    breathe.scale.y = 1;
    tailGroup.rotation.set(0, 0, 0);
    introStart = performance.now() / 1000 - t0;
    introState = 'walk';
  }

  // ---- Recorrido con el scroll ----
  // El gato persigue su sitio en pantalla: si está lejos se levanta, trota
  // hasta allí (las patas avanzan según la distancia recorrida, sin
  // resbalar) y al llegar se sienta mirando hacia el contenido.
  function updateTravel(t, dt, tgt) {
    catY = tgt.y;
    catPpu = tgt.ppu;
    restFacing = tgt.facing;
    if (settled) {
      catX = damp(catX, tgt.x, 5, dt);
      return;
    }
    const err = (tgt.x - catX) / catPpu; // en cubos
    if (Math.abs(err) > 0.6) wantAt = t;
    const go = t - wantAt < 0.2;
    if (go && seated) {
      seated = false;
      resetCubes();
      hindLegs.r.visible = hindLegs.l.visible = true;
      eyesGroup.scale.y = 1;
      breathe.scale.y = 1;
      tailGroup.rotation.y = 0;
      blinkStart = -1;
      headingTarget = heading = Math.atan2(Math.sign(err), 0.35);
    }
    if (seated) return;
    standK = clamp(standK + (go ? dt / STAND_UP_TIME : -dt / SIT_DOWN_TIME), 0, 1);
    // Solo echa a andar cuando ya está casi de pie
    const gate = span(standK, 0.55, 1);
    moveV = damp(moveV, clamp(err * FOLLOW, -MAX_SPEED, MAX_SPEED) * gate, 10, dt);
    catX += moveV * dt * catPpu;
    gaitPhase += (Math.abs(moveV) * dt * Math.PI * 2) / STRIDE;
    if (Math.abs(moveV) > 1.5) headingTarget = Math.atan2(Math.sign(moveV), 0.35);
    heading = damp(heading, headingTarget, 6, dt);
    if (standK <= 0) seatPose();
    else poseWalk(t, dt);
  }

  // Mezcla entre caminar (standK 1) y sentado (0), con los mismos tiempos
  // escalonados que la entrada: al sentarse primero se plantan las
  // delanteras, luego llegan las traseras y baja la grupa; al levantarse,
  // lo mismo al revés.
  function poseWalk(t, dt) {
    const k = 1 - standK;
    const gait = clamp(Math.abs(moveV) / 10, 0, 1);
    const ph0 = gaitPhase;
    const A = (STRIDE / (2 * Math.PI)) * gait;
    const straight = 1 - span(k, 0, 0.12);
    const bob = Math.abs(Math.cos(ph0)) * 0.3 * gait;
    const pk = span(k, 0.1, 0.88);
    poseSpine(
      1 - easeInOut(pk),
      Math.sin(Math.PI * pk) * (1 - pk * 0.3),
      STAND_LIFT * (1 - easeInOut(span(k, 0.1, 0.55))) + bob,
      STAND_SHIFT * (1 - easeInOut(span(k, 0.15, 0.85))),
    );
    chestBone.rotation.z = Math.sin(ph0) * 0.03 * gait;
    headGroup.rotation.y = damp(headGroup.rotation.y, Math.sin(ph0 * 0.5) * 0.05 * gait, 6, dt);
    headGroup.rotation.z = damp(headGroup.rotation.z, 0, 6, dt);
    for (const [side, ph] of [['r', ph0], ['l', ph0 + Math.PI]]) {
      const g = legGroups[side];
      g.rotation.x = Math.asin(clamp((A * Math.sin(ph)) / 5, -1, 1)) * straight;
      g.position.y = FLEG[side][1] + Math.max(0, -Math.cos(ph)) * 0.9 * gait * straight;
    }
    for (const [side, ph, a0] of [['r', ph0 + Math.PI, 0.18], ['l', ph0, 0.26]]) {
      hipsPoint(HIP[side], hipW);
      const f = easeInOut(span(k, a0, a0 + 0.36));
      const T = HFOOT[side];
      const wx = hipW.x;
      const wy = 0.5 + Math.max(0, -Math.cos(ph)) * 1.3 * gait;
      const wz = hipW.z + 0.5 - A * Math.sin(ph);
      footPos[side].set(
        wx + (T[0] - wx) * f,
        wy + (T[1] - wy) * f + Math.sin(Math.PI * f) * 0.9,
        wz + (T[2] - wz) * f,
      );
      footGroups[side].position.copy(footPos[side]);
      placeHindLeg(side, hipW, footPos[side]);
    }
    poseTail(1, t, k);
    // De pie mira hacia donde va; al sentarse gira hacia su pose de reposo
    const turn = easeInOut(span(k, 0.15, 0.9));
    pivot.rotation.y = heading + (restFacing - heading) * turn;
    yaw = pivot.rotation.y;
  }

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

      vx += (-springK * ox - springC * vx) * dt;
      vy += (-springK * oy - springC * vy) * dt;
      vz += (-springK * oz - springC * vz) * dt;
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
    if (settled || introState !== 'done' || t - lastBurst < 0.6) return;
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

  // ¿Está el puntero sobre el gato? (caja aproximada alrededor de él)
  let hover = false;
  function overCat(x, y) {
    return (
      Math.abs(x - crLeft - catX) < catW * catPpu * 0.42 && Math.abs(y - crTop - catY) < catH * catPpu * 0.48
    );
  }
  function onWindowMove(e) {
    look.x = clamp((e.clientX - crLeft - catX) / (window.innerWidth / 2), -1, 1);
    look.y = clamp(-(e.clientY - crTop - catY) / (window.innerHeight / 2), -1, 1);
    hasPointer = true;
    const lx = e.clientX - crLeft;
    const ly = e.clientY - crTop;
    pointerInside = lx >= 0 && lx <= W && ly >= 0 && ly <= H;
    if (pointerInside) {
      ndc.x = (lx / W) * 2 - 1;
      ndc.y = -((ly / H) * 2 - 1);
    }
    const over = seated && introState === 'done' && overCat(e.clientX, e.clientY);
    if (over !== hover) {
      hover = over;
      document.documentElement.style.cursor = over ? 'pointer' : '';
    }
  }
  function onLeave() {
    pointerInside = false;
  }
  function onDown(e) {
    if (e.target?.closest?.('a, button, input, textarea, select, label')) return;
    if (seated && overCat(e.clientX, e.clientY)) burst(performance.now() / 1000 - t0);
  }
  if (!still) {
    window.addEventListener('pointermove', onWindowMove, { passive: true });
    window.addEventListener('pointerdown', onDown);
    document.documentElement.addEventListener('pointerleave', onLeave);
  }

  // ---- Tamaño y paradas ----
  // Cada parada es un elemento de la página donde el gato se sienta. Al
  // hacer scroll, entre una parada y la siguiente el gato se queda a la
  // misma altura de la pantalla y cruza de un lado al otro.
  // El contenedor debe ser fijo (position: fixed) si la página tiene scroll.
  const spotEls = opts.spots?.length ? opts.spots : [anchor];
  const catH = opts.catHeight ?? CAT_HEIGHT;
  const catW = opts.catWidth ?? CAT_WIDTH;
  let W = 1;
  let H = 1;
  let crLeft = 0;
  let crTop = 0;
  let spots = [];
  let attached = false;
  function measure() {
    const cr = container.getBoundingClientRect();
    const sy = window.scrollY;
    crLeft = cr.left;
    crTop = cr.top;
    const viewH = window.innerHeight;
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - viewH);
    attached = window.innerWidth <= 800;
    spots = spotEls.map((el) => {
      const r = el.getBoundingClientRect();
      const docY = r.top + r.height / 2 + sy;
      // Scroll con el que la parada queda centrada en la pantalla
      const rest = clamp(docY - viewH / 2, 0, maxScroll);
      const f = parseFloat(el.dataset.catFacing);
      return {
        x: r.left + r.width / 2 - cr.left,
        docY,
        rest,
        restY: docY - rest - crTop,
        ppu: Math.max(1, Math.min(r.height / catH, r.width / catW)), // px por cubo
        facing: Number.isFinite(f) ? f : facing,
      };
    });
  }
  const smoother = (x) => x * x * x * (x * (x * 6 - 15) + 10);
  // Dónde debe estar el gato (en px del contenedor) para un scroll dado.
  function targetAt(sc) {
    const first = spots[0];
    if (spots.length === 1 || sc <= first.rest) {
      return { x: first.x, y: first.docY - sc - crTop, ppu: first.ppu, facing: first.facing };
    }
    for (let i = 0; i < spots.length - 1; i++) {
      const a = spots[i];
      const b = spots[i + 1];
      if (sc <= b.rest) {
        const p = b.rest > a.rest ? (sc - a.rest) / (b.rest - a.rest) : 1;
        // Cruza en la parte central del tramo; cerca de cada sección se queda quieto.
        const e = smoother(span(p, 0.12, 0.88));
        return {
          x: a.x + (b.x - a.x) * e,
          // Con las paradas a la misma altura (escritorio) se queda fijo en
          // vertical; si no (móvil), va pegado a su sección y la cambia al cruzar.
          y: attached
            ? a.docY - sc - crTop + (b.docY - a.docY) * e
            : a.restY + (b.restY - a.restY) * p,
          ppu: a.ppu + (b.ppu - a.ppu) * e,
          facing: e < 0.5 ? a.facing : b.facing,
        };
      }
    }
    const last = spots[spots.length - 1];
    return { x: last.x, y: last.docY - sc - crTop, ppu: last.ppu, facing: last.facing };
  }

  let camPpu = -1;
  let camX = NaN;
  let camY = NaN;
  function resize() {
    W = Math.max(1, container.clientWidth);
    H = Math.max(1, container.clientHeight);
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    measure();
    camPpu = -1;
  }
  // Cámara: la distancia fija el tamaño del gato y el desplazamiento de la
  // imagen lo coloca en (sx, sy) sin cambiar el ángulo con que se ve.
  function placeCamera(ppu, sx, sy) {
    if (ppu === camPpu && sx === camX && sy === camY) return;
    if (ppu !== camPpu) {
      const visibleH = H / ppu;
      const dist = clamp(visibleH / (2 * Math.tan((fov * Math.PI) / 360)), 30, 1200);
      const cy = opts.camYaw ?? 0;
      const horiz = dist * Math.sqrt(1 - tilt * tilt);
      camera.position.set(Math.sin(cy) * horiz, dist * tilt, Math.cos(cy) * horiz);
      camera.lookAt(0, 0, 0);
      // Niebla del color del fondo: lo lejano se funde en la oscuridad.
      if (scene.fog) {
        scene.fog.near = dist + 8;
        scene.fog.far = dist + 150;
      }
    }
    camPpu = ppu;
    camX = sx;
    camY = sy;
    camera.setViewOffset(W, H, -(sx - W / 2), -(sy - H / 2), W, H);
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  for (const el of spotEls) if (el !== container) ro.observe(el);
  ro.observe(document.body);
  window.addEventListener('load', measure);
  window.addEventListener('resize', measure, { passive: true });
  document.fonts?.ready.then(measure);
  resize();

  const start = targetAt(window.scrollY);
  let catX = start.x;
  let catY = start.y;
  let catPpu = start.ppu;
  restFacing = start.facing;
  placeCamera(catPpu, catX, catY);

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
  let yaw = restFacing;
  let wasVisible = true;
  let frames = 0;

  let failed = false;
  function frame() {
    if (failed) return;
    raf = requestAnimationFrame(frame);
    try {
      frameBody();
    } catch (err) {
      failed = true;
      cancelAnimationFrame(raf);
      console.error('[kookye-cat] error en la animación:', err);
      container.dispatchEvent(new CustomEvent('cat:error'));
    }
  }

  function frameBody() {
    // Reloj monótono propio: el parámetro de rAF puede ser anterior a `last`.
    const now = performance.now();
    const dt = clamp((now - last) / 1000, 0, 1 / 20);
    last = now;
    const t = opts.introAt != null ? opts.introAt : Math.max(0, now / 1000 - t0);
    opts.onFrame?.(now);
    const tgt = targetAt(window.scrollY);

    if (introState !== 'done') {
      // Durante la entrada acompaña al scroll en vertical, sin cruzar.
      catY = tgt.y;
      catPpu = tgt.ppu;
      updateIntro(t, dt);
      if (opts.lockYaw != null) {
        pivot.rotation.y = opts.lockYaw;
        pivot.position.set(0, 0, 0);
      }
    } else if (still) {
      catX = tgt.x;
      catY = tgt.y;
      catPpu = tgt.ppu;
      pivot.rotation.y = facing;
      headGroup.rotation.set(0, opts.headYaw ?? 0, 0);
    } else {
      updateTravel(t, dt, tgt);
    }
    if (introState === 'done' && !still && seated) {
      // Mirada: sigue el cursor; sin cursor, curiosea.
      const wander = hasPointer ? 0 : 1;
      const tx = look.x + wander * Math.sin(t * 0.5) * 0.5;
      const ty = look.y + wander * Math.sin(t * 0.7 + 1) * 0.2;
      const amp = reduceMotion ? 0.35 : 1;
      headGroup.rotation.y = damp(headGroup.rotation.y, tx * 0.55 * amp, 7, dt);
      headGroup.rotation.x = damp(headGroup.rotation.x, -ty * 0.3 * amp, 7, dt);
      headGroup.rotation.z = damp(headGroup.rotation.z, -tx * 0.07 * amp, 7, dt);
      yaw = damp(yaw, restFacing + tx * 0.12 * amp + (reduceMotion ? 0 : Math.sin(t * 0.4) * 0.04), 3, dt);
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
    if (pointerInside && !settled && introState === 'done' && seated) {
      scene.updateMatrixWorld(true);
      raycaster.setFromCamera(ndc, camera);
      rayWorld = raycaster.ray;
    }
    for (const p of partList) {
      if (introState !== 'done' || !seated) continue; // en movimiento manda el esqueleto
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

    placeCamera(catPpu, catX, catY);
    opts.onMove?.(catX + crLeft, catY + crTop, catPpu);
    // Si el gato ha salido de la pantalla no hace falta dibujar.
    const visible = catY + catH * catPpu > 0 && catY - catH * catPpu < H;
    if (visible || wasVisible || frames < 3) renderer.render(scene, camera);
    wasVisible = visible;
    if (++frames === 3) {
      // Si el shader no compila, WebGL no lanza excepción: se comprueba aquí.
      if (shaderFailed || renderer.getContext().isContextLost()) {
        throw new Error('el shader del gato no compila en este navegador');
      }
      container.dataset.rendered = '1';
    }
  }

  raf = requestAnimationFrame(frame);

  container.classList.add('is-ready');
  container.__replay = replayIntro;
  if (!intro) setTimeout(() => container.dispatchEvent(new CustomEvent('cat:ready')), 0);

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
    window.removeEventListener('load', measure);
    window.removeEventListener('resize', measure);
    document.documentElement.style.cursor = '';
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
