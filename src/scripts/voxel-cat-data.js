// Modelo voxel de la mascota Kookye Cat.
// Cada celda es un cubo de 1x1x1. Ejes: x derecha, y arriba, z hacia el espectador.
// El gato mira hacia +z; el origen está en el suelo, centrado en el cuerpo.

export const PALETTE = {
  b: 0x1a80ff, // azul base
  c: 0x38d6ff, // cian (hocico, pecho, patas, orejas)
  k: 0x060910, // negro (ojos, nariz)
  w: 0xffffff, // brillo de los ojos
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
  // Torso más estrecho que la cabeza.
  body.box(-5, 5, 0, 11, -5, 2, 'b');
  // Pecho abultado con babero cian en forma de corazón invertido.
  body.box(-4, 4, 5, 11, 3, 3, 'b');
  for (const [y, w] of [[11, 3], [10, 3], [9, 2], [8, 2], [7, 1], [6, 0]]) {
    for (let x = -w; x <= w; x++) body.paint(x, y, 3, 'c');
  }

  // Patas delanteras, con una franja cian en el borde interior.
  body.sym(1, 4, 0, 6, 3, 4, 'b');
  body.sym(1, 1, 2, 5, 4, 4, 'c');
  // Patitas delanteras: sobresalen, con la parte de arriba cian.
  body.sym(1, 4, 0, 1, 5, 6, 'b');
  body.sym(1, 4, 1, 1, 5, 6, 'c');

  // Ancas a los lados, redondeadas arriba, con reflejos cian.
  body.sym(6, 7, 0, 7, -6, 1, 'b');
  body.sym(6, 6, 8, 8, -5, 0, 'b');
  for (const sx of [-1, 1]) body.del(sx * 7, 7, -6).del(sx * 7, 7, 1);
  body.sym(7, 7, 3, 5, -4, -1, 'c');
  body.sym(7, 7, 2, 2, -2, -2, 'c');
  // Patas traseras asomando delante de las ancas.
  body.sym(6, 7, 0, 1, 2, 3, 'b');
  body.sym(6, 7, 1, 1, 2, 3, 'c');

  // ================= CABEZA =================
  // Más ancha que el cuerpo, con las aristas redondeadas.
  const HX = 7, Y0 = 12, Y1 = 21, HZ = 5;
  head.box(-HX, HX, Y0, Y1, -HZ, HZ, 'b');
  for (let y = Y0; y <= Y1; y++) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) head.del(sx * HX, y, sz * HZ);
  }
  for (let x = -HX; x <= HX; x++) {
    head.del(x, Y1, HZ).del(x, Y1, -HZ).del(x, Y0, HZ).del(x, Y0, -HZ);
  }
  for (let z = -HZ; z <= HZ; z++) {
    head.del(HX, Y1, z).del(-HX, Y1, z).del(HX, Y0, z).del(-HX, Y0, z);
  }
  // Mofletes en la parte baja de los lados.
  head.sym(8, 8, 13, 16, -2, 2, 'b');

  // Orejas triangulares escalonadas, con cian en el borde interior y la punta.
  // [y, x interior, x exterior, z trasera, z delantera]
  const ear = [
    [22, 2, 7, -2, 1],
    [23, 3, 7, -2, 1],
    [24, 3, 6, -2, 0],
    [25, 4, 6, -1, 0],
    [26, 4, 6, -1, 0],
    [27, 5, 6, -1, 0],
  ];
  ear.forEach(([y, xa, xb, za, zb], i) => {
    const top = i === ear.length - 1;
    for (let x = xa; x <= xb; x++) {
      for (let z = za; z <= zb; z++) {
        const inner = z === zb && (x === xa || x === xa + 1) && !top && i > 0;
        const c = inner || top ? 'c' : 'b';
        head.set(x, y, z, c).set(-x, y, z, c);
      }
    }
  });

  // Hocico cian que sobresale, en dos bollitos con el surco en medio.
  head.box(-2, 2, 13, 15, 6, 6, 'c');
  head.box(-2, -1, 13, 14, 7, 7, 'c');
  head.box(1, 2, 13, 14, 7, 7, 'c');
  head.paint(0, 13, 6, 'b');
  // Nariz negra arriba del hocico.
  head.set(0, 15, 6, 'k').set(0, 15, 7, 'k').set(-1, 15, 7, 'k');

  // Ojos 2x2 con brillo arriba a la izquierda.
  // Se sacan de la cabeza para poder parpadear por separado.
  for (const [xa, xb] of [[-4, -3], [3, 4]]) {
    for (let x = xa; x <= xb; x++) {
      for (let y = 17; y <= 18; y++) {
        head.del(x, y, HZ);
        eyes.set(x, y, HZ, x === xa && y === 18 ? 'w' : 'k');
      }
    }
  }

  // ================= COLA (enroscada en el suelo, lado derecho) =================
  const path = [
    [6, -7],
    [8, -6],
    [8, -4],
    [8, -2],
    [8, 0],
    [8, 2],
    [7, 4],
    [5, 5],
  ];
  path.forEach(([x, z], i) => {
    const c = i >= path.length - 2 ? 'c' : 'b';
    tail.box(x, x + 1, 0, 1, z, z + 1, c);
  });

  return {
    body: body.surface(),
    head: head.surface(),
    eyes: eyes.surface(),
    tail: tail.surface(),
    // Puntos de giro (coordenadas del modelo)
    pivots: {
      neck: [0, 11, 0],
      eyes: [0, 17.5, 5],
      tail: [6.5, 0.5, -6.5],
    },
    // Centro aproximado del modelo, para encuadrar
    center: [0.5, 14, 0],
  };
}
