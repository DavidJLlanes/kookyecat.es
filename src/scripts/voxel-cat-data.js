// Modelo voxel de la mascota Kookye Cat.
// Cada celda es un cubo de 1x1x1. Ejes: x derecha, y arriba, z hacia el espectador.
// El gato mira hacia +z; el origen está en el suelo, centrado en el cuerpo.

// Colores medidos sobre la imagen original: saturación 1 (sin rojo), tono 217°.
export const PALETTE = {
  b: 0x0073ff, // azul eléctrico
  c: 0x00c4ff, // cian
  l: 0x009dff, // azul claro (babero)
  k: 0x0a0a0d, // negro (ojos, nariz)
  w: 0xf2f0ef, // brillo de los ojos
};

const key = (x, y, z) => `${x},${y},${z}`;

class Cells {
  constructor() {
    this.map = new Map();
  }
  box(x0, x1, y0, y1, z0, z1, c) {
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++)
        for (let z = z0; z <= z1; z++) this.map.set(key(x, y, z), { x, y, z, c });
    return this;
  }
  // Caja simétrica respecto al plano x = 0 (x0..x1 son positivos).
  sym(x0, x1, y0, y1, z0, z1, c) {
    this.box(x0, x1, y0, y1, z0, z1, c);
    this.box(-x1, -x0, y0, y1, z0, z1, c);
    return this;
  }
  set(x, y, z, c) {
    this.map.set(key(x, y, z), { x, y, z, c });
    return this;
  }
  paint(x, y, z, c) {
    const v = this.map.get(key(x, y, z));
    if (v) v.c = c;
    return this;
  }
  del(x, y, z) {
    this.map.delete(key(x, y, z));
    return this;
  }
  // Solo los cubos con alguna cara al aire: el interior nunca se ve.
  surface() {
    const out = [];
    const m = this.map;
    for (const v of m.values()) {
      const hidden =
        m.has(key(v.x + 1, v.y, v.z)) &&
        m.has(key(v.x - 1, v.y, v.z)) &&
        m.has(key(v.x, v.y + 1, v.z)) &&
        m.has(key(v.x, v.y - 1, v.z)) &&
        m.has(key(v.x, v.y, v.z + 1)) &&
        m.has(key(v.x, v.y, v.z - 1));
      if (!hidden) out.push(v);
    }
    return out;
  }
}

// Medidas tomadas de la imagen original contando cubos (37 px cada uno).
// La cabeza tiene 12 cubos de ancho (x -6..5), así que el eje de simetría
// está en x = -0.5; m(x) devuelve la columna simétrica.
const m = (x) => -1 - x;

// Lista de cubos visibles de cada pieza, con la máscara de sus 26 vecinos
// (para la oclusión ambiental). Los vecinos cuentan entre todas las piezas.
function packParts(parts) {
  const occupied = new Set();
  for (const c of Object.values(parts)) for (const k of c.map.keys()) occupied.add(k);
  const pack = (cells) =>
    cells.surface().map((v) => {
      // Índice del vecino (dx+1)*9+(dy+1)*3+(dz+1), sin el 13 (el propio cubo).
      let lo = 0,
        hi = 0;
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          for (let dz = -1; dz <= 1; dz++) {
            const i = (dx + 1) * 9 + (dy + 1) * 3 + (dz + 1);
            if (i === 13 || !occupied.has(key(v.x + dx, v.y + dy, v.z + dz))) continue;
            if (i < 13) lo |= 1 << i;
            else hi |= 1 << (i - 14);
          }
      return { ...v, nb: [lo, hi] };
    });
  return Object.fromEntries(Object.entries(parts).map(([k, c]) => [k, pack(c)]));
}

export function buildCat() {
  const body = new Cells();
  const head = new Cells();
  const eyes = new Cells();
  const tail = new Cells();

  // Caja simétrica respecto a x = -0.5 (x0..x1 en el lado derecho, x >= 0)
  const msym = (cells, x0, x1, y0, y1, z0, z1, c) => {
    cells.box(x0, x1, y0, y1, z0, z1, c);
    cells.box(m(x1), m(x0), y0, y1, z0, z1, c);
  };

  // ================= CUERPO (sentado) =================
  // Torso: 10 de ancho, 12 de alto; bajo el pecho queda retrasado para que
  // las patas sobresalgan y el hueco entre ellas quede en sombra.
  body.box(-5, 4, 0, 11, -7, 0, 'b');
  // Pecho: a ras de las patas; el babero abulta un cubo más.
  body.box(-5, 4, 6, 11, 1, 2, 'b');
  const bib = { 11: [-4, 3], 10: [-4, 3], 9: [-3, 2], 8: [-2, 1], 7: [-1, 0] };
  for (const [y, [a, b]] of Object.entries(bib)) {
    for (let x = a; x <= b; x++) body.set(x, +y, 3, 'l').paint(x, +y, 2, 'l');
  }

  // Patas delanteras: columnas de 4 que sobresalen 2, con un hueco de 2 entre ellas.
  msym(body, 1, 4, 0, 5, 1, 2, 'b');
  body.paint(-4, 2, 2, 'c').paint(-4, 3, 2, 'c').paint(3, 2, 2, 'c');
  // Patitas: 4 de ancho, sobresalen 2 más, con cian en el centro de arriba.
  msym(body, 1, 4, 0, 1, 3, 4, 'b');
  msym(body, 2, 3, 1, 1, 3, 4, 'c');
  for (const x of [1, 4]) body.del(x, 1, 4).del(m(x), 1, 4); // esquinas redondeadas

  // Ancas: cúpula redondeada a cada lado (elipsoide), como en la imagen.
  const hc = { x: 5.2, y: 3.2, z: -3.2 }, hr = { x: 2.3, y: 6.3, z: 4.4 };
  for (let x = 5; x <= 7; x++) {
    for (let y = 0; y <= 10; y++) {
      for (let z = -8; z <= 1; z++) {
        const yy = Math.max(0, y - hc.y); // por debajo del centro, recto hasta el suelo
        const d = ((x - hc.x) / hr.x) ** 2 + (yy / hr.y) ** 2 + ((z - hc.z) / hr.z) ** 2;
        if (d <= 1) body.set(x, y, z, 'b').set(m(x), y, z, 'b');
      }
    }
  }
  // Reflejo cian en lo alto del anca
  for (const [y, z] of [[7, -3], [7, -2], [8, -3], [6, -4]]) {
    body.paint(7, y, z, 'c').paint(m(7), y, z, 'c');
  }
  // Lomo: redondea la arista trasera superior del torso
  for (let x = -5; x <= 4; x++) {
    for (const [y, z] of [[11, -7], [11, -6], [10, -7], [11, -5], [9, -7], [10, -6]]) body.del(x, y, z);
  }

  // Pies traseros delante del anca
  msym(body, 5, 6, 0, 1, 0, 1, 'b');
  msym(body, 5, 6, 1, 1, 0, 1, 'c');

  // ================= CABEZA =================
  // 12 de ancho, 8 de alto en la cara, 8 de fondo; sobresale 1 sobre el pecho.
  const X0 = -6, X1 = 5, Y0 = 12, Y1 = 19, Z0 = -4, Z1 = 3;
  head.box(X0, X1, Y0, Y1, Z0, Z1, 'b');
  // Esquinas redondeadas: aristas verticales, borde superior delantero y trasero.
  // Solo las aristas verticales de atrás; delante, solo la esquina de arriba.
  for (let y = Y0; y <= Y1; y++) head.del(X0, y, Z0).del(X1, y, Z0);
  head.del(X0, Y1 - 1, Z1).del(X1, Y1 - 1, Z1).del(X0, Y0, Z1).del(X1, Y0, Z1);
  for (let x = X0; x <= X1; x++) head.del(x, Y1, Z1).del(x, Y1, Z0).del(x, Y0, Z0);
  for (let z = Z0; z <= Z1; z++) head.del(X0, Y1, z).del(X1, Y1, z);
  head.del(X0 + 1, Y1, Z1 - 1).del(X1 - 1, Y1, Z1 - 1);

  // Ojos 2x2 (columnas 2-3 y 8-9), filas 3-4 desde arriba, brillo arriba a la izquierda.
  for (const [xa, xb] of [[-4, -3], [2, 3]]) {
    for (let x = xa; x <= xb; x++) {
      for (let y = 16; y <= 17; y++) {
        head.del(x, y, Z1);
        eyes.set(x, y, Z1, x === xa && y === 17 ? 'w' : 'k');
      }
    }
  }

  // Hocico justo bajo los ojos: nariz de 1 cubo arriba, surco debajo y dos
  // mofletes abultados.
  const F = Z1 + 1;
  for (const x of [-2, -1, 1, 2]) head.set(x, 15, F, 'c');
  for (let x = -3; x <= 3; x++) head.set(x, 14, F, x === 0 ? 'b' : 'c');
  for (const x of [-2, -1, 1, 2]) head.set(x, 13, F, 'c').set(x, 12, F, 'c');
  head.set(0, 13, F, 'b');
  for (const x of [-2, -1, 1, 2]) head.set(x, 14, F + 1, 'c').set(x, 13, F + 1, 'c');
  head.set(0, 15, F, 'k').set(0, 15, F + 1, 'k'); // nariz

  // Orejas: finas (2 de fondo), con el lado exterior recto en el borde de la
  // cabeza, escalonadas por dentro y con el interior hundido. El borde
  // interior y la punta son cian.
  // [y, x exterior, x interior]  (lado izquierdo; el derecho es simétrico)
  const ear = [
    [20, -6, -1],
    [21, -6, -2],
    [22, -6, -3],
    [23, -6, -4],
    [24, -6, -5],
  ];
  const EZ = -1; // cara delantera de la oreja (asentada en la mitad trasera)
  ear.forEach(([y, xo, xi], i) => {
    const last = i === ear.length - 1;
    for (let x = xo; x <= xi; x++) {
      // capa trasera: siempre llena
      head.set(x, y, EZ - 1, 'b').set(m(x), y, EZ - 1, 'b');
      // capa delantera: solo el borde exterior, el borde interior y la base
      const inner = x === xi;
      const outer = x === xo;
      if (outer || inner || i === 0 || last) {
        const c = inner && i >= 1 ? 'c' : last ? 'c' : 'b';
        head.set(x, y, EZ, c).set(m(x), y, EZ, c);
      } else {
        // hueco: el fondo, un cubo más atrás, en azul (lo oscurece la oclusión)
        head.paint(x, y, EZ - 1, 'b');
      }
    }
  });
  // Mofletes: la cabeza se ensancha un cubo a cada lado en la parte baja.
  for (const x of [X0 - 1, X1 + 1]) head.box(x, x, 12, 15, -2, 1, 'b');

  // ================= COLA =================
  // Gruesa (2x2): sale de atrás y rodea el anca pegada al suelo hasta delante.
  // Puntos de control (x, z) de la curva; se rellena con una sección 2x2.
  const ctrl = [
    [3, -9],
    [5.5, -8.5],
    [7.2, -6.5],
    [7.4, -3],
    [7, 0],
    [6, 2],
    [4.5, 2.6],
  ];
  const tailCells = [];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const [ax, az] = ctrl[i];
    const [bx, bz] = ctrl[i + 1];
    const steps = Math.ceil(Math.hypot(bx - ax, bz - az) * 3);
    for (let k = 0; k <= steps; k++) {
      const x = Math.round(ax + ((bx - ax) * k) / steps);
      const z = Math.round(az + ((bz - az) * k) / steps);
      tail.box(x, x + 1, 0, 1, z, z + 1, 'b');
    }
  }
  // La cola no puede ocupar celdas del cuerpo
  for (const k of [...tail.map.keys()]) if (body.map.has(k)) tail.map.delete(k);
  // Punta cian: los cubos superiores del extremo delantero
  for (const v of tail.map.values()) if (v.y === 1 && v.z >= 1) v.c = 'c';

  const packed = packParts({ body, head, eyes, tail });

  return {
    ...packed,
    // Celdas en bruto, para construir el gato de pie con la misma cabeza.
    _head: head,
    _eyes: eyes,
    pivots: {
      neck: [-0.5, 11.5, -0.5],
      eyes: [-0.5, 16.5, 3],
      tail: [3.5, 0.5, -8.5],
    },
    center: [-0.5, 12.5, -2],
    // Eje de la cola (x, z) sobre el suelo, de la base a la punta.
    tailCurve: ctrl,
  };
}
