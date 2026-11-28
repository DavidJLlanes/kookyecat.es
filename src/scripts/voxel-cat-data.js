// Modelo voxel de la mascota Kookye Cat.
// Cada celda es un cubo de 1x1x1. Ejes: x derecha, y arriba, z hacia el espectador.
// El gato mira hacia +z; el origen está en el suelo, centrado en el cuerpo.

// Colores medidos sobre la imagen original.
export const PALETTE = {
  b: 0x0074ff, // azul base
  c: 0x14c2ff, // cian (hocico, pecho, patas, orejas)
  k: 0x0b0b0e, // negro (ojos, nariz)
  w: 0xf3f1f0, // brillo de los ojos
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

export function buildCat() {
  const body = new Cells();
  const head = new Cells();
  const eyes = new Cells();
  const tail = new Cells();

  // ================= CUERPO (sentado) =================
  body.box(-5, 5, 0, 11, -5, 2, 'b'); // torso
  body.box(-4, 4, 5, 11, 3, 3, 'b'); // pecho abultado
  // Babero cian: ancho arriba y en punta hacia abajo.
  for (const [y, a, b] of [[11, -3, 3], [10, -3, 2], [9, -2, 2], [8, -1, 1]]) {
    for (let x = a; x <= b; x++) body.paint(x, y, 3, 'c');
  }

  // Patas delanteras (3 de ancho, separadas por un hueco)
  body.sym(1, 4, 0, 6, 3, 4, 'b');
  body.sym(1, 1, 2, 5, 4, 4, 'c');
  // Patitas: salen 2 cubos hacia delante, con cian en la parte de arriba
  body.sym(1, 4, 0, 1, 5, 6, 'b');
  body.sym(2, 3, 1, 1, 5, 6, 'c');

  // Ancas grandes y redondeadas en los laterales
  body.sym(6, 8, 0, 6, -6, 1, 'b');
  body.sym(6, 7, 7, 7, -5, 0, 'b');
  body.sym(6, 6, 8, 8, -4, -1, 'b');
  for (const sx of [-1, 1]) {
    body.del(sx * 8, 6, -6).del(sx * 8, 6, 1).del(sx * 8, 5, 1);
  }
  // Pies traseros asomando delante de las ancas
  body.sym(6, 8, 0, 1, 2, 3, 'b');
  body.sym(7, 8, 1, 1, 2, 3, 'c');

  // ================= CABEZA =================
  const HX = 6, Y0 = 12, Y1 = 21, HZ = 5;
  head.box(-HX, HX, Y0, Y1, -HZ, HZ, 'b');
  // Aristas redondeadas
  for (let y = Y0; y <= Y1; y++) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) head.del(sx * HX, y, sz * HZ);
  }
  for (let x = -HX; x <= HX; x++) head.del(x, Y1, HZ).del(x, Y1, -HZ).del(x, Y0, -HZ);
  for (let z = -HZ; z <= HZ; z++) head.del(HX, Y1, z).del(-HX, Y1, z);
  // Mofletes abultados en la parte baja de los lados
  head.sym(7, 7, 13, 17, -2, 3, 'b');

  // Orejas: triángulo con el lado exterior recto, escalonado por dentro,
  // con un hueco interior y cian en los escalones y la punta.
  // [y, x interior, x exterior]
  const ear = [
    [22, 1, 6],
    [23, 2, 6],
    [24, 3, 6],
    [25, 4, 6],
    [26, 5, 6],
  ];
  ear.forEach(([y, xa, xb], i) => {
    for (let x = xa; x <= xb; x++) {
      for (let z = -3; z <= 0; z++) {
        const front = z === 0;
        // Hueco: la capa delantera se quita en el interior de la oreja
        if (front && x > xa && x < xb && i < ear.length - 2) continue;
        let c = 'b';
        if (front && x === xa) c = 'c'; // escalones del borde interior
        if (i === ear.length - 1 && x === xa && z >= -1) c = 'c'; // punta
        head.set(x, y, z, c).set(-x, y, z, c);
      }
    }
  });

  // Hocico cian de 2 de fondo, con la nariz negra arriba en el centro
  head.box(-3, 3, 12, 14, 6, 6, 'c');
  head.box(-2, -1, 12, 13, 7, 7, 'c');
  head.box(1, 2, 12, 13, 7, 7, 'c');
  head.paint(0, 12, 6, 'b');
  head.set(0, 14, 7, 'k').paint(0, 14, 6, 'k').paint(0, 13, 6, 'k');

  // Ojos 2x2 con brillo blanco arriba a la izquierda
  for (const [xa, xb] of [[-4, -3], [3, 4]]) {
    for (let x = xa; x <= xb; x++) {
      for (let y = 16; y <= 17; y++) {
        head.del(x, y, HZ);
        eyes.set(x, y, HZ, x === xa && y === 17 ? 'w' : 'k');
      }
    }
  }

  // ================= COLA =================
  // Gruesa (2x2), sale de detrás y rodea el anca hasta delante, punta cian.
  const path = [
    [7, -8],
    [8, -7],
    [9, -5],
    [9, -3],
    [9, -1],
    [9, 1],
    [9, 3],
    [8, 4],
    [6, 5],
  ];
  path.forEach(([x, z]) => tail.box(x, x + 1, 0, 1, z, z + 1, 'b'));
  // Punta: los cubos superiores del final en cian
  tail.box(6, 7, 1, 1, 5, 6, 'c');
  tail.box(8, 9, 1, 1, 4, 5, 'c');

  return {
    body: body.surface(),
    head: head.surface(),
    eyes: eyes.surface(),
    tail: tail.surface(),
    pivots: {
      neck: [0, 11, 0],
      eyes: [0, 16.5, 5],
      tail: [7.5, 0.5, -7.5],
    },
    center: [0.5, 13, 0],
  };
}
