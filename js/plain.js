/* The light 3D view, for computers that struggle: the simple figures and vehicles of the first versions, a few boxes each, in the colours of the map.
   Same calls as Figures (js/figures.js) and Vehicles (js/vehicles.js), so that the 3D view need not know which it draws. */
'use strict';
const PLAIN = {
  box(w, h, d, x, y, z, rx) { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); return g.translate(x, y, z); },
  lin(h) { const c = new THREE.Color(h).convertSRGBToLinear(); return [c.r, c.g, c.b]; },
  many(scene, geo, n) { const m = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }), n); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3 * n).fill(1), 3); m.count = 0; m.frustumCulled = false; scene.add(m); return m; },
};
class PlainFigures {
  constructor(scene, merge) {
    const { box, lin, many } = PLAIN, head = y => new THREE.IcosahedronGeometry(.15, 1).translate(0, y, .02);
    this.man = many(scene, merge([[box(.15, .85, .17, -.11, .42, .08, -.18), 0x6d6d78], [box(.15, .85, .17, .11, .42, -.08, .18), 0x6d6d78], [box(.46, .66, .25, 0, 1.14, 0), 0xffffff], [box(.1, .6, .12, -.29, 1.12, 0), 0xdddddd], [box(.1, .6, .12, .29, 1.12, 0), 0xdddddd], [head(1.62), 0xffd9b8]]), 5000);
    this.zed = many(scene, merge([[box(.15, .85, .17, -.12, .42, .12, -.28), 0x4c4a40], [box(.15, .85, .17, .12, .42, -.06, .14), 0x4c4a40], [box(.46, .66, .25, 0, 1.12, .06, .22), 0xb9c79a], [box(.1, .1, .66, -.22, 1.3, .42), 0xffffff], [box(.1, .1, .66, .22, 1.22, .42), 0xffffff], [head(1.58), 0xffffff]]), 5000);
    this.shirts = [0xd9d5dd, 0xcfcad2, 0xe2dcd6, 0xc9ccd4, 0xdad3cd].map(lin); this.pink = lin(0xf0509f); this.purple = [lin(0x9a4cf0), lin(0x7f36d6)]; this.police = lin(0x1f6fe8); this.army = lin(0x2f9e3f); this.fire = lin(0xe02a1f);
  }
  begin() { this.man.count = this.zed.count = 0; }
  add(who, clip, phase, x, y, z, yaw, size, look, top, dead) {
    const m = dead > 0 ? this.zed : this.man; if (m.count >= 5000) return; const k = m.count++, M = m.instanceMatrix.array, o = k * 16, c = Math.cos(yaw) * size, q = Math.sin(yaw) * size; M.fill(0, o, o + 16);
    if (clip === 6) { M[o] = c; M[o + 2] = -q; M[o + 4] = q; M[o + 6] = c; M[o + 9] = size; } else { M[o] = c; M[o + 2] = -q; M[o + 5] = size; M[o + 8] = q; M[o + 10] = c; if (clip % 3) y += Math.abs(Math.sin(phase * 6.283)) * .07; }
    M[o + 12] = x; M[o + 13] = y; M[o + 14] = z; M[o + 15] = 1; m.instanceColor.array.set(dead > 0 ? this.purple[look & 1] : dead < 0 ? this.pink : who > 8 ? this.fire : who === 8 ? this.army : who > 5 ? this.police : this.shirts[look % 5], 3 * k);
  }
  end() { for (const m of [this.man, this.zed]) { m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true; } }
}
class PlainVehicles {
  constructor(scene, merge) {
    const { box, many } = PLAIN, wheel = (x, z) => box(.24, .62, .62, x, .31, z), white = 0xf3f1ec, glass = 0x26323d, hull = (w, h, l, c) => { const s = new THREE.Shape([[-w / 2, -l / 2], [w / 2, -l / 2], [w / 2, l * .2], [0, l / 2], [-w / 2, l * .2]].map(p => new THREE.Vector2(...p))), g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.rotateY(Math.PI); g.deleteAttribute('uv'); return [g, c]; }, mk = (l, n) => many(scene, merge(l), n);
    const car = mk([[box(1.75, .62, 4.1, 0, .72, 0), 0xffffff], [box(1.5, .55, 2.1, 0, 1.28, -.2), 0x2c3440], [box(1.42, .06, 1.9, 0, 1.58, -.2), 0xffffff], [wheel(-.8, 1.3), 0x1c1a20], [wheel(.8, 1.3), 0x1c1a20], [wheel(-.8, -1.3), 0x1c1a20], [wheel(.8, -1.3), 0x1c1a20]], 4000);
    const tram = c => mk([[box(2.65, 2.5, 8.5, 0, 1.85, 0), c], [box(2.69, 1.15, 7.6, 0, 2.05, 0), 0x232b35], [box(2.3, .25, 7, 0, 3.2, 0), 0xb9bcc2], [box(2.68, .3, 8.5, 0, .75, 0), 0x4a4c52]], 200), t1 = tram(0xa9a39b), t2 = tram(0xd4483a);
    const train = mk([[box(2.8, 2.7, 17.4, 0, 2.1, 0), 0xe9e6e2], [box(2.84, .9, 16.4, 0, 2.5, 0), 0x27303c], [box(2.86, .5, 17.4, 0, 1.1, 0), 0x2f6fb0], [box(2.2, .7, 15, 0, .5, 0), 0x2a272e]], 96);
    this.kinds = { hatch: car, saloon: car, suv: car, van: car, tram: t1, tramEnd: t1, tramRed: t2, tramRedEnd: t2, train, trainEnd: train,
      engine: mk([[box(2.2, 1.9, 4.2, 0, 1.6, -.7), 0xc8281e], [box(2.2, 1.7, 1.5, 0, 1.5, 2.1), 0xc8281e], [box(2.22, .7, 1.1, 0, 1.9, 2.2), glass], [box(2.26, .28, 5.6, 0, 1.25, 0), 0xf2c21c], [box(1.6, .2, .4, 0, 2.6, 1.9), 0x2a7bff], ...[[-1, 1.9], [1, 1.9], [-1, -1.8], [1, -1.8]].map(([x, z]) => [box(.3, .75, .75, x, .38, z), 0x1c1a20])], 60),
      ferry: mk([hull(14, 5, 72, white), [box(13.2, 3, 48, 0, 6.4, -6), white], [box(13.4, 1.2, 46, 0, 6.8, -6), glass], [box(11, 3, 32, 0, 9.4, -8), white], [box(11.2, 1.2, 30, 0, 9.8, -8), glass], [box(12, 2.6, 6, 0, 9.4, 14), 0x2f6fb0], [box(3, 5, 5, 0, 13, -16), 0x2f6fb0]], 40),
      yacht: mk([hull(4, 1.8, 14, white), [box(3, 1.2, 6, 0, 2.4, -1), glass], [box(2.8, .3, 5.4, 0, 3.15, -1.2), white], [box(3, .15, 2.6, 0, 1.85, -5.2), 0xb98a58]], 500),
      lifeboat: mk([hull(6, 2, 20, 0xe8762c), [box(4, 2.4, 5, 0, 3.2, 3), white], [box(4.1, .9, 4, 0, 3.6, 3.2), glass]], 60),
      ship: mk([hull(26, 11, 180, 0x9aa4ad), [box(22, 9, 50, 0, 15, -40), 0xc3cad0], [box(22.3, 2, 48, 0, 17, -40), glass], [box(8, 9, 8, 0, 23, -44), 0xc3cad0], [box(20, .4, 70, 0, 11.2, 25), 0x6d757c]], 8) };
    this.all = [...new Set(Object.values(this.kinds))];
  }
  begin() { for (const m of this.all) m.count = 0; }
  add(kind, matrix, dist, r, g, b) { const m = this.kinds[kind]; if (m.count >= m.instanceMatrix.count) return; if (kind === 'engine') r = g = b = 1; m.instanceColor.array.set([r, g, b], 3 * m.count); matrix.toArray(m.instanceMatrix.array, 16 * m.count++); }
  end() { for (const m of this.all) if (m.count) m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true; }
  day() {}
}
