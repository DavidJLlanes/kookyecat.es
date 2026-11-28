// Modelo voxel de la mascota Kookye Cat.
// Cada celda es un cubo de 1x1x1. Ejes: x derecha, y arriba, z hacia el espectador.
// El gato mira hacia +z; el origen está en el suelo, centrado en el cuerpo.

export const PALETTE = {
  b: 0x0e6bf0, // azul base
  c: 0x19c6ff, // cian (hocico, pecho, patas, orejas)
  k: 0x070a12, // negro (ojos, nariz)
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
  del(x, y, z) {
    this.map.delete(key(x, y, z));
    return this;
  }
  // Solo los cubos con alguna cara al aire: el interior nunca se ve.
  surface() {
    const out = [];
    for (const v of this.map.values()) {
      const m = this.map;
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

  // ---------- CUERPO (sentado) ----------
  body.box(-5, 5, 0, 12, -6, 4, 'b'); // torso
  body.sym(6, 8, 0, 8, -7, 2, 'b'); // ancas
  body.sym(8, 8, 3, 6, -5, -2, 'c'); // reflejo en las ancas
  body.sym(2, 5, 0, 7, 4, 6, 'b'); // patas delanteras
  body.box(-3, 3, 6, 11, 4, 5, 'c'); // pecho
  body.sym(2, 2, 2, 5, 5, 6, 'c'); // cara interior de las patas
  body.sym(2, 6, 0, 1, 6, 8, 'b'); // patitas
  body.sym(2, 6, 1, 1, 6, 8, 'c'); // parte superior de las patitas

  // ---------- CABEZA ----------
  head.box(-9, 9, 13, 26, -6, 6, 'b'); // cráneo
  head.sym(10, 10, 13, 20, -4, 4, 'b'); // mofletes

  // Esquinas superiores achaflanadas (cabeza menos cuadrada)
  for (const sx of [-1, 1]) {
    for (let z = -6; z <= 6; z++) head.del(sx * 9, 26, z);
  }
  for (let x = -9; x <= 9; x++) {
    head.del(x, 26, 6);
    head.del(x, 26, -6);
  }

  // Orejas escalonadas, con el interior en cian.
  const earLayers = [
    [27, 5, 8],
    [28, 5, 8],
    [29, 6, 8],
    [30, 6, 8],
    [31, 7, 8],
    [32, 7, 8],
    [33, 7, 8],
  ];
  for (const [y, xa, xb] of earLayers) {
    const [za, zb] = y <= 30 ? [-3, 0] : [-2, -1];
    for (let ax = xa; ax <= xb; ax++) {
      for (let z = za; z <= zb; z++) {
        const front = z === zb;
        const inner = front && ax > xa && ax < xb && y <= 31;
        const c = y === 33 || inner ? 'c' : 'b';
        head.set(ax, y, z, c);
        head.set(-ax, y, z, c);
      }
    }
  }

  head.box(-3, 3, 14, 18, 7, 8, 'c'); // hocico
  head.set(0, 14, 8, 'b'); // línea de la boca
  head.set(0, 15, 8, 'b');
  head.box(0, 0, 18, 19, 8, 9, 'k'); // nariz

  // Ojos: se sacan de la cabeza para poder parpadear por separado.
  for (const sx of [-1, 1]) {
    for (let x = 5; x <= 7; x++) {
      for (let y = 19; y <= 21; y++) {
        head.del(sx * x, y, 6);
        eyes.set(sx * x, y, 6, 'k');
      }
    }
  }
  eyes.set(-7, 21, 6, 'w'); // brillo arriba a la izquierda de cada ojo
  eyes.set(5, 21, 6, 'w');

  // ---------- COLA (enroscada en el suelo) ----------
  const path = [
    [8, -9],
    [9, -7],
    [10, -5],
    [10, -3],
    [10, -1],
    [9, 1],
    [8, 3],
    [6, 4],
  ];
  path.forEach(([x, z], i) => {
    tail.box(x, x + 1, 0, 1, z, z + 1, i >= path.length - 2 ? 'c' : 'b');
  });

  return {
    body: body.surface(),
    head: head.surface(),
    eyes: eyes.surface(),
    tail: tail.surface(),
    // Puntos de giro (coordenadas del modelo)
    pivots: {
      neck: [0, 13, 0],
      eyes: [0, 20, 6],
      tail: [8.5, 0.5, -8.5],
    },
    // Centro aproximado del modelo y su altura, para encuadrar
    center: [0.5, 17, -0.5],
  };
}
