/* 3D street view of the stage, one square kilometre that can be moved: real footprints extruded to their real heights.
   x = east, y = up, z = south. */
'use strict';
class View3D {
  constructor(canvas, world) {
    this.canvas = canvas; this.w = world; this.d = world.d; this.follow = true;
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: true });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.shadowMap.autoUpdate = false;
    r.outputEncoding = THREE.sRGBEncoding;
    this.scene = new THREE.Scene(); this.scene.fog = new THREE.Fog(0xffffff, 500, 1700);
    this.cam = new THREE.PerspectiveCamera(42, 1, 1, 4000);
    this.cam.position.set(70, 95, 165);
    const c = this.ctl = new THREE.OrbitControls(this.cam, canvas);
    c.enableDamping = true; c.maxPolarAngle = 1.5; c.minDistance = 12; c.maxDistance = 900; c.target.set(0, 2, 0);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x8a7566, .6); this.scene.add(this.hemi);
    const s = this.sun = new THREE.DirectionalLight(0xffffff, 1);
    s.castShadow = true; s.shadow.mapSize.set(2048, 2048); s.shadow.bias = -.0006; s.shadow.normalBias = .4;
    Object.assign(s.shadow.camera, { left: -330, right: 330, top: 330, bottom: -330, near: 10, far: 1500 });
    this.scene.add(s, s.target);
    this.uni = { uInfo: { value: null }, uN: { value: 1 }, uNight: { value: 0 } }; this.fig = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0 });
    this.crowd(); this.flashes(); this.stage();
    this.frame = 0; this.ray = new THREE.Raycaster();
  }
  stage() {                            // build the place the world's stage now covers
    if (this.set) { this.scene.remove(this.set); this.set.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material !== this.fig) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } }); this.infoTex.dispose(); }
    this.set = new THREE.Group(); this.scene.add(this.set); this.ids = this.w.stage.buildings; this.corpses = []; this.down = [];
    this.ground(); this.roads(); this.decks(); this.buildings(); this.trees(); this.statues(); this.r.shadowMap.needsUpdate = true;
  }
  inStage(x, y, m = 0) { const s = this.w.stage; return x > s.x0 - m && x < s.x1 + m && y > s.y0 - m && y < s.y1 + m; }
  clip(r) {                            // cut a ring to the stage
    const s = this.w.stage; let p = []; for (let i = 0; i < r.length; i += 2) p.push([r[i], r[i + 1]]);
    for (const [ax, lim, sg] of [[0, s.x0, 1], [0, s.x1, -1], [1, s.y0, 1], [1, s.y1, -1]]) {
      const q = []; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], ia = (a[ax] - lim) * sg >= 0, ib = (b[ax] - lim) * sg >= 0; if (ia) q.push(a); if (ia !== ib) { const u = (lim - a[ax]) / (b[ax] - a[ax]); q.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]); } }
      p = q; if (p.length < 3) return null;
    }
    return p.map(a => new THREE.Vector2(a[0], a[1]));
  }
  /* Lays flat triangles on the relief: cut along the squares and diagonals of the height grid, so that layers never cross. */
  drape(geo) {
    const R = this.w.R; if (!R) return geo; if (geo.index) geo = geo.toNonIndexed(); const P = geo.attributes.position.array, out = [], nor = [], S = R.s, w = this.w;
    const cut = (p, a, b, c) => { const q = []; let l = p.length; for (let i = 0; i < l; i++) { const u = p[i], v = p[(i + 1) % l], du = a * u[0] + b * u[1] - c, dv = a * v[0] + b * v[1] - c; if (du >= 0) q.push(u); if ((du > 1e-6 && dv < -1e-6) || (du < -1e-6 && dv > 1e-6)) { const f = du / (du - dv); q.push([u[0] + (v[0] - u[0]) * f, u[1] + (v[1] - u[1]) * f]); } } return q; };
    const put = p => { const dx = (w.alt(p[0] - S / 2, p[1]) - w.alt(p[0] + S / 2, p[1])) / S, dy = (w.alt(p[0], p[1] - S / 2) - w.alt(p[0], p[1] + S / 2)) / S, l = Math.hypot(dx, dy, 1); out.push(p[0], p[1], w.alt(p[0], p[1])); nor.push(dx / l, dy / l, 1 / l); };
    for (let t = 0; t < P.length; t += 9) {
      const T = [[P[t], P[t + 1]], [P[t + 3], P[t + 4]], [P[t + 6], P[t + 7]]], X = T.map(p => (p[0] - R.x0) / S), Y = T.map(p => (p[1] - R.y0) / S);
      for (let i = Math.floor(Math.min(...X)); i <= Math.floor(Math.max(...X)); i++) {
        let a = cut(T, 1, 0, R.x0 + i * S); if (a.length > 2) a = cut(a, -1, 0, -(R.x0 + (i + 1) * S)); if (a.length < 3) continue;
        for (let j = Math.floor(Math.min(...Y)); j <= Math.floor(Math.max(...Y)); j++) {
          let b = cut(a, 0, 1, R.y0 + j * S); if (b.length > 2) b = cut(b, 0, -1, -(R.y0 + (j + 1) * S)); if (b.length < 3) continue; const c = R.x0 + i * S - R.y0 - j * S;
          for (const g of [1, -1]) { const q = cut(b, g, -g, g * c); for (let k = 2; k < q.length; k++) { put(q[0]); put(q[k - 1]); put(q[k]); } }
        }
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    const uv = new Float32Array(out.length / 3 * 2); for (let i = 0; i < uv.length / 2; i++) { uv[2 * i] = out[3 * i]; uv[2 * i + 1] = out[3 * i + 1]; } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.dispose(); return g;
  }
  tilt(o, x, y, turn = 0) {            // lays a flat marker on the slope
    const w = this.w, a = w.alt(x - 6, y) - w.alt(x + 6, y), b = w.alt(x, y - 6) - w.alt(x, y + 6), n = (this.nrm || (this.nrm = new THREE.Vector3())).set(a / 12, 1, -b / 12).normalize();
    o.quaternion.setFromUnitVectors(this.upv || (this.upv = new THREE.Vector3(0, 1, 0)), n); if (turn) o.quaternion.multiply((this.trn || (this.trn = new THREE.Quaternion())).setFromAxisAngle(this.upv, turn));
  }
  flat(geo, color, k, map) {
    geo = this.drape(geo);
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color, map: map || null, polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -k * 4 }));
    m.rotation.x = -Math.PI / 2; m.position.y = .03 + k * .03; m.receiveShadow = true; m.renderOrder = k; this.set.add(m);
  }
  ground() {
    const { x0, y0, x1, y1 } = this.w.stage;
    const w = this.w, low = Math.min(...[[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(p => w.alt(...p)), 0) - 14, soil = new THREE.MeshLambertMaterial({ color: 0xc9b79f, side: THREE.DoubleSide });
    const slab = new THREE.Mesh(this.drape(new THREE.PlaneGeometry(x1 - x0, y1 - y0).translate((x0 + x1) / 2, (y0 + y1) / 2, 0)), soil); slab.rotation.x = -Math.PI / 2; slab.receiveShadow = true; this.set.add(slab);
    const side = []; for (const [ax, ay, bx, by] of [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]]) for (let k = 0; k < 100; k++) { const p = u => [ax + (bx - ax) * u / 100, ay + (by - ay) * u / 100], a = p(k), b = p(k + 1), A = [a[0], w.alt(...a), -a[1]], B = [b[0], w.alt(...b), -b[1]]; side.push(...A, B[0], low, B[2], ...B, ...A, A[0], low, A[2], B[0], low, B[2]); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(side, 3)); sg.computeVertexNormals(); this.set.add(new THREE.Mesh(sg, soil));
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d'); g.fillStyle = '#ece6dc'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#8f8a88'; g.fillRect(0, 0, 32, 32); g.fillRect(32, 32, 32, 32);
    const tex = new THREE.CanvasTexture(cv); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(1 / 7, 1 / 7); tex.anisotropy = 8; tex.encoding = THREE.sRGBEncoding;
    [['beach', 0xd8cdb8, 0], ['paved', 0xdccbb2, 2], ['green', 0x7f9a52, 3], ['sea', 0x1f86b5, 4], ['water', 0x5fb3cc, 5], ['massena', 0xffffff, 6]].forEach(([name, color, k]) => {
      const shapes = []; for (const p of this.d.layers[name]) { const o = this.clip(p[0]); if (!o) continue; const q = new THREE.Shape(o); q.holes = p.slice(1).map(h => this.clip(h)).filter(Boolean).map(h => new THREE.Path(h)); shapes.push(q); }
      if (shapes.length) this.flat(new THREE.ShapeGeometry(shapes), color, k, name === 'massena' ? tex : null);
    });
  }
  roads() {                            // streets from the same lines people walk along; rails
    const w = this.w, P = [[], [], []], strip = (p, ax, ay, bx, by, h) => { const l = Math.hypot(bx - ax, by - ay) || 1, u = -(by - ay) / l * h, v = (bx - ax) / l * h; p.push(ax - u, ay - v, 0, bx - u, by - v, 0, bx + u, by + v, 0, ax - u, ay - v, 0, bx + u, by + v, 0, ax + u, ay + v, 0); };
    const disc = (p, x, y, h) => { for (let k = 0; k < 6; k++) p.push(x, y, 0, x + Math.cos(k * 1.0472) * h, y + Math.sin(k * 1.0472) * h, 0, x + Math.cos((k + 1) * 1.0472) * h, y + Math.sin((k + 1) * 1.0472) * h, 0); };
    for (let k = 0; k < w.ea.length; k++) {
      const a = w.ea[k], b = w.eb[k], c = w.ec[k] % 20; if (w.ec[k] === 12 || w.el[k] < 0 || w.nz[a] > .1 || w.nz[b] > .1 || !this.inStage(w.nx[a], w.ny[a]) || !this.inStage(w.nx[b], w.ny[b])) continue;
      const h = ZWorld.ROAD[c][0] / 2, p = P[c > 8 ? 1 : 0]; strip(p, w.nx[a], w.ny[a], w.nx[b], w.ny[b], h); disc(p, w.nx[a], w.ny[a], h); disc(p, w.nx[b], w.ny[b], h);
    }
    for (const [{ p: r, z, under }, h] of [...this.d.rail.map(r => [r, 1.3]), ...this.d.tram.map(r => [r, .9])]) for (let i = 2; i < r.length; i += 2) if (!under && !(z && z[i / 2] + z[i / 2 - 1] > .1) && this.inStage(r[i - 2], r[i - 1]) && this.inStage(r[i], r[i + 1])) strip(P[2], r[i - 2], r[i - 1], r[i], r[i + 1], h);
    [[0x77727a, 7], [0xcdbda6, 1], [0x4d4950, 8]].forEach(([color, k], i) => { if (!P[i].length) return; const g = new THREE.BufferGeometry(), n = new Float32Array(P[i].length); for (let q = 2; q < n.length; q += 3) n[q] = 1; g.setAttribute('position', new THREE.Float32BufferAttribute(P[i], 3)); g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); this.flat(g, color, k); });
    this.links = w.links.filter(l => l.nodes.some(v => this.inStage(w.nx[v], w.ny[v]))).map(l => ({ l, two: (w.linkFrom.get(l.b) || []).some(k => w.links[k].b === l.a) }));
  }
  decks() {                            // bridges, their ramps, pillars and tunnel mouths; heights come from tools/build_map.py
    const w = this.w, P = [], N = [], K = [], C = new THREE.Color(), col = h => { C.set(h).convertSRGBToLinear(); return [C.r, C.g, C.b]; }, road = col(0x827d85), path = col(0xcdbda6), wall = col(0xb7aea2), rail = col(0x4d4950), bed = col(0xa39b90), dark = col(0x120f16);
    const quad = (a, b, c, d, k) => { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]; let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...n) || 1; n = n.map(q => q / l); if (n[1] < 0) n = n.map(q => -q); for (const q of [a, b, c, a, c, d]) { P.push(...q); N.push(...n); K.push(...k); } };
    const box = (x, y, z0, z1, hx, hy, ux, uy, k) => { const h0 = w.alt(x, y); z0 = z0 ? z0 + h0 : h0 - 2; z1 += h0; const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => [x + ux * hx * p - uy * hy * q, -(y + uy * hx * p + ux * hy * q)]); for (let i = 0; i < 4; i++) { const a = c[i], b = c[(i + 1) % 4]; quad([a[0], z0, a[1]], [b[0], z0, b[1]], [b[0], z1, b[1]], [a[0], z1, a[1]], k); } quad(...c.map(q => [q[0], z1, q[1]]), k); };
    const deck = (ax, ay, az, bx, by, bz, h, over, top, rim) => {
      const l = Math.hypot(bx - ax, by - ay) || 1, u = -(by - ay) / l * h, v = (bx - ax) / l * h, A = [ax - u, ay - v], B = [bx - u, by - v], D = [bx + u, by + v], E = [ax + u, ay + v], ha = w.alt(ax, ay), hb = w.alt(bx, by), at = (q, z) => [q[0], z + (q === A || q === E ? ha : hb), -q[1]], lo = z => over ? Math.max(0, z - 1.1) : -1;
      quad(at(A, az), at(B, bz), at(D, bz), at(E, az), top); if (over) quad(at(A, lo(az)), at(B, lo(bz)), at(D, lo(bz)), at(E, lo(az)), wall);
      for (const [p, q] of [[A, B], [E, D]]) { const r = rim && Math.min(az, bz) > 1 ? .8 : 0; quad(at(p, lo(az)), at(q, lo(bz)), at(q, bz + r), at(p, az + r), wall); }
    };
    const disc = (x, y, z, h, k) => { z += w.alt(x, y); for (let i = 0; i < 3; i++) { const q = j => [x + Math.cos(j * 1.0472) * h, z, -(y + Math.sin(j * 1.0472) * h)]; quad([x, z, -y], q(i * 2), q(i * 2 + 1), q(i * 2 + 2), k); } };
    const low = [], legs = [], onGround = new Set(); for (let k = 0; k < w.ea.length; k++) { const a = w.ea[k], c = w.ec[k]; if (w.el[k] === 0) { onGround.add(a); onGround.add(w.eb[k]); } if (c !== 12 && c % 20 < 8 && w.el[k] === 0 && w.nz[a] < 1 && this.inStage(w.nx[a], w.ny[a])) low.push(a); }
    for (let k = 0; k < w.ea.length; k++) {
      const a = w.ea[k], b = w.eb[k], c = w.ec[k] % 20; if (w.ec[k] === 12) continue; const ax = w.nx[a], ay = w.ny[a], bx = w.nx[b], by = w.ny[b]; if (!this.inStage(ax, ay) || !this.inStage(bx, by)) continue;
      const h = ZWorld.ROAD[c][0] / 2, az = w.nz[a], bz = w.nz[b];
      if (w.el[k] < 0) {               // a mouth where the street goes under
        for (const [v, m] of [[a, b], [b, a]]) if (onGround.has(v)) { const l = Math.hypot(w.nx[m] - w.nx[v], w.ny[m] - w.ny[v]) || 1, ux = (w.nx[m] - w.nx[v]) / l, uy = (w.ny[m] - w.ny[v]) / l, H = c > 7 ? 2.8 : 4.6, g = w.nz[v] > 0 ? w.nz[v] : 0; for (const s of [-1, 1]) box(w.nx[v] + ux * 1.5 - uy * s * (h + .35), w.ny[v] + uy * 1.5 + ux * s * (h + .35), 0, g + H, 1.5, .35, ux, uy, wall); box(w.nx[v] + ux * 1.5, w.ny[v] + uy * 1.5, g + H - .5, g + H + .2, 1.5, h + .7, ux, uy, wall); box(w.nx[v] + ux * 1.9, w.ny[v] + uy * 1.9, 0, g + H - .5, 1, h, ux, uy, dark); }
        continue;
      }
      if (az <= .1 && bz <= .1) continue;
      const top = c > 8 ? path : road, over = w.el[k] > 0; deck(ax, ay, az + .12, bx, by, bz + .12, h, over, top, false); disc(ax, ay, az + .11, h, top); disc(bx, by, bz + .11, h, top);
      if (over && az > 4 && !(a % 2)) legs.push([ax, ay, az, h, (bx - ax), (by - ay)]);
    }
    for (const [list, h] of [[this.d.rail, 2.3], [this.d.tram, 1.7]]) for (const { p, z, over, under } of list) if (z && !under) for (let i = 2; i < p.length; i += 2) {
      const a = z[i / 2 - 1], b = z[i / 2]; if (a + b <= .1 || !this.inStage(p[i - 2], p[i - 1]) || !this.inStage(p[i], p[i + 1])) continue;
      deck(p[i - 2], p[i - 1], a + .1, p[i], p[i + 1], b + .1, h, over, bed, false); deck(p[i - 2], p[i - 1], a + .16, p[i], p[i + 1], b + .16, h - 1, true, rail, false);
    }
    for (const [x, y, z, h, dx, dy] of legs) { if (low.some(v => Math.abs(w.nx[v] - x) < 5 && Math.abs(w.ny[v] - y) < 5)) continue; const l = Math.hypot(dx, dy) || 1; box(x, y, 0, z - .9, .6, Math.max(.6, h * .45), dx / l, dy / l, wall); }
    if (!P.length) return; const g = new THREE.BufferGeometry(); for (const [n, a] of [['position', P], ['normal', N], ['color', K]]) g.setAttribute(n, new THREE.Float32BufferAttribute(a, 3));
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })); m.castShadow = m.receiveShadow = true; this.set.add(m);
  }
  roofline(ring) {                     // the ring moved inwards for a sloping roof, or null where that would fold over
    const n = ring.length / 2; if (n > 24) return null; let A = 0; for (let k = 0; k < n; k++) { const j = (k + 1) % n; A += ring[2 * k] * ring[2 * j + 1] - ring[2 * j] * ring[2 * k + 1]; }
    const sg = A > 0 ? 1 : -1, D = 1.7, out = [];
    for (let k = 0; k < n; k++) {
      const p = (k + n - 1) % n, q = (k + 1) % n; let ax = ring[2 * k] - ring[2 * p], ay = ring[2 * k + 1] - ring[2 * p + 1], bx = ring[2 * q] - ring[2 * k], by = ring[2 * q + 1] - ring[2 * k + 1]; const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by); if (la < .2 || lb < .2) return null;
      ax /= la; ay /= la; bx /= lb; by /= lb; const c = 1 + ax * bx + ay * by; if (c < .15) return null;
      out.push(ring[2 * k] + (-ay - by) * sg * D / c, ring[2 * k + 1] + (ax + bx) * sg * D / c);
    }
    for (let k = 0; k < n; k++) { const q = (k + 1) % n; if ((out[2 * q] - out[2 * k]) * (ring[2 * q] - ring[2 * k]) + (out[2 * q + 1] - out[2 * k + 1]) * (ring[2 * q + 1] - ring[2 * k + 1]) <= 0) return null; }
    return out;
  }
  buildings() {
    const pos = [], nor = [], col = [], win = [], ids = [], C = new THREE.Color();
    const B = this.ids.map(i => this.d.buildings[i]), h01 = i => { const v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
    const tri = (a, b, c, n, rgb, w, id) => { for (const p of [a, b, c]) { pos.push(p[0], p[1], -p[2]); nor.push(n[0], n[1], -n[2]); col.push(rgb.r, rgb.g, rgb.b); ids.push(id); } win.push(...w); };
    this.base = this.base || new Float32Array(this.d.buildings.length);
    B.forEach((b, i) => {
      let lo = Infinity, mid = 0; for (let k = 0; k < b.p[0].length; k += 2) { const h = this.w.alt(b.p[0][k], b.p[0][k + 1]); lo = Math.min(lo, h); mid += h * 2 / b.p[0].length; }
      const G = this.base[this.ids[i]] = Math.max(mid, this.w.alt(b.d[1], b.d[2])), D = Math.min(-.3, lo - G - .3), H = G + b.h;      // ground floor level; walls go down to the lowest ground
      const ring = b.p[0], cx = ring[0], cy = ring[1], q = h01(i);
      const old = cx > 215 && cx < 900 && cy < 130 && cy > -700, sq = Math.hypot(cx + 5, cy - 20) < 135;
      const pal = sq ? [0xb8452f, 0xb04a30, 0xbd5236] : old ? [0xd98f45, 0xcf6f3f, 0xe0b05a, 0xc9583e, 0xe3c07c] : [0xecdcc0, 0xe6c79f, 0xf0e6d6, 0xe2b79a, 0xd9c2a6, 0xefd5ad];
      const wall = C.set(pal[q * pal.length | 0]).convertSRGBToLinear().clone(), roof = C.set([0xb5623f, 0xa9583b, 0xbf704a][i % 3]).convertSRGBToLinear().clone();
      const flatRoof = C.set(0xc2b5a6).convertSRGBToLinear().clone();
      if (!b.z) { const g = C.set(0xcfc6bd).convertSRGBToLinear().clone(); wall.lerp(g, .55); roof.lerp(g, .5); }
      b.p.forEach(f => {
        let u = 0; const n = f.length;
        let area = 0; for (let k = 0; k < n; k += 2) area += f[k] * f[(k + 3) % n] - f[(k + 2) % n] * f[k + 1];
        const sg = (f === ring) === (area > 0) ? 1 : -1;
        for (let k = 0; k < n; k += 2) {
          const ax = f[k], ay = f[k + 1], bx = f[(k + 2) % n], by = f[(k + 3) % n], L = Math.hypot(bx - ax, by - ay);
          if (L < .05) continue;
          const N = [(by - ay) / L * sg, 0, -(bx - ax) / L * sg], v = u + L;
          const a0 = [ax, G + D, ay], a1 = [ax, H, ay], b0 = [bx, G + D, by], b1 = [bx, H, by];
          tri(a0, b0, b1, N, wall, [u, D, b.h, v, D, b.h, v, b.h, b.h], i); tri(a0, b1, a1, N, wall, [u, D, b.h, v, b.h, b.h, u, b.h, b.h], i);
          u = v;
        }
      });
      const vec = f => { const a = []; for (let k = 0; k < f.length; k += 2) a.push(new THREE.Vector2(f[k], f[k + 1])); return a; };
      const cap = (outer, holes, zO, zI, color) => {
        const all = [outer, ...holes].flat(), nO = outer.length;
        for (const [a, c, e] of THREE.ShapeUtils.triangulateShape(outer, holes)) {
          const P = [a, c, e].map(k => [all[k].x, k < nO ? zO : zI, all[k].y]);
          const u = [P[1][0] - P[0][0], P[1][1] - P[0][1], P[1][2] - P[0][2]], v = [P[2][0] - P[0][0], P[2][1] - P[0][1], P[2][2] - P[0][2]];
          let N = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...N) || 1;
          N = N.map(x => x / l * (N[1] < 0 ? -1 : 1));
          tri(P[0], P[1], P[2], N, color, [0, 0, 0, 0, 0, 0, 0, 0, 0], i);
        }
      };
      const outer = vec(ring);
      const slope = b.h > 4 && b.h < 32 && b.p.length === 1 ? this.roofline(ring) : null;
      if (slope) { const inn = vec(slope); cap(outer, [inn], H, H + 1.7, roof); cap(inn, [], H + 1.7, H + 1.7, q > .5 ? roof : flatRoof); }
      else cap(outer, b.p.slice(1).map(vec), H, H, b.k === 'other' ? flatRoof : roof);
    });
    const g = new THREE.BufferGeometry(), F = (a, n) => new THREE.Float32BufferAttribute(a, n);
    g.setAttribute('position', F(pos, 3)); g.setAttribute('normal', F(nor, 3)); g.setAttribute('color', F(col, 3)); g.setAttribute('aW', F(win, 3)); g.setAttribute('aB', F(ids, 1));
    this.info = new Uint8Array(B.length * 4);
    this.infoTex = new THREE.DataTexture(this.info, B.length, 1); this.infoTex.needsUpdate = true;
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.uni.uInfo.value = this.infoTex; this.uni.uN.value = B.length;
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, this.uni);
      s.vertexShader = 'attribute vec3 aW;attribute float aB;varying vec3 vW;varying float vB;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=aW;vB=aB;');
      s.fragmentShader = `varying vec3 vW;varying float vB;uniform sampler2D uInfo;uniform float uN,uNight;vec3 glow;
float hh(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}\n` + s.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
glow=vec3(0.);
vec4 inf=texture2D(uInfo,vec2((floor(vB+.5)+.5)/uN,.5));
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(dot(diffuseColor.rgb,vec3(.3,.59,.11))*.8+.03),step(inf.a,.25)*.93);
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.95,.93,.9),step(.25,inf.a)*step(inf.a,.75)*.7);
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.17,.05,.32),inf.g*.72);
if(vW.z>3.5&&vW.y>0.&&vW.y<vW.z-.7){
 vec2 c=vec2(vW.x/2.9,vW.y/3.3);vec2 id=floor(c),f=fract(c);
 float aa=clamp(1.6-max(fwidth(c.x),fwidth(c.y))*2.2,0.,1.);
 float shop=step(id.y,.5);
 float w=mix(step(.33,f.x)*step(f.x,.67)*step(.2,f.y)*step(f.y,.78),step(.1,f.x)*step(f.x,.9)*step(f.y,.74),shop);
 float sh=(1.-shop)*(step(.17,f.x)*step(f.x,.83)*step(.2,f.y)*step(f.y,.78)-w);
 float r=hh(id+vB*3.7);
 diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.33,.5,.47),sh*aa*.75*(1.-inf.g*.6));
 diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.05,.07,.1),w*aa*.85);
 float lit=step(r,inf.r*.62),sick=step(1.-inf.g*.5,r);
 glow=(vec3(1.,.62,.24)*lit*(1.-sick)+vec3(.45,.13,.85)*sick)*w*aa*uNight*mix(1.,.55,shop);
 diffuseColor.rgb*=1.-.18*step(vW.y,.7);
}
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.,.72,.3),inf.b*.55);`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=glow;');
    };
    this.bmesh = new THREE.Mesh(g, m); this.bmesh.castShadow = this.bmesh.receiveShadow = true; this.set.add(this.bmesh);
  }
  merge(parts) {                       // [geometry, colour] pairs into one vertex-coloured geometry
    const p = [], n = [], c = [], C = new THREE.Color();
    for (let [g, color] of parts) {
      g = g.index ? g.toNonIndexed() : g; C.set(color).convertSRGBToLinear();
      p.push(...g.attributes.position.array); n.push(...g.attributes.normal.array);
      for (let i = 0; i < g.attributes.position.count; i++) c.push(C.r, C.g, C.b);
    }
    const g = new THREE.BufferGeometry(), F = a => new THREE.Float32BufferAttribute(a, 3);
    g.setAttribute('position', F(p)); g.setAttribute('normal', F(n)); g.setAttribute('color', F(c)); return g;
  }
  instanced(geo, list, place, shadow) {
    const m = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), list.length), o = new THREE.Object3D();
    list.forEach((t, i) => { place(o, t, i); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
    m.castShadow = shadow; m.frustumCulled = false; this.set.add(m); return m;
  }
  trees() {
    const leaf = [];
    for (let i = 0; i < 9; i++) {
      const g = new THREE.PlaneGeometry(.75, 3.4, 1, 3), a = g.attributes.position;
      for (let k = 0; k < a.count; k++) { const s = (a.getY(k) + 1.7) / 3.4; a.setXYZ(k, a.getX(k) * (1 - s * .7), 8 + Math.sin(s * 2.4) * .9 - s * s * 1.5, s * 3.1); }
      g.computeVertexNormals(); g.rotateY(i * .698); leaf.push([g, i % 2 ? 0x5f8038 : 0x4f7032]);
    }
    const palm = this.merge([[new THREE.CylinderGeometry(.16, .26, 8, 5).translate(0, 4, 0), 0x8a7258], ...leaf]);
    const tree = this.merge([[new THREE.CylinderGeometry(.15, .22, 3, 5).translate(0, 1.5, 0), 0x6d5640], [new THREE.IcosahedronGeometry(2.1, 0).scale(1, 1.1, 1).translate(0, 4.4, 0), 0x6a8a45], [new THREE.IcosahedronGeometry(1.4, 0).translate(.9, 5.5, .4), 0x7b9a50]]);
    const place = (o, t, i) => { const s = .8 + (i * 37 % 100) / 220; o.position.set(t[0], this.w.alt(t[0], t[1]), -t[1]); o.rotation.y = i * 1.7; o.scale.setScalar(s); };
    const here = this.d.trees.filter(t => this.inStage(t[0], t[1]));
    this.instanced(palm, here.filter(t => t[2]), place, true); this.instanced(tree, here.filter(t => !t[2]), place, true);
  }
  statues() {                          // the seated figures on masts, where OpenStreetMap puts them
    const list = this.d.artworks.filter(a => !a[2] && Math.abs(a[0]) < 70 && a[1] > -30 && a[1] < 110 && this.inStage(a[0], a[1]));
    for (const a of list) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(.14, .2, 10, 8), new THREE.MeshLambertMaterial({ color: 0xb9bcc2 }));
      const body = new THREE.Mesh(new THREE.SphereGeometry(.6, 8, 6).scale(.8, 1.15, .8), this.fig), head = new THREE.Mesh(new THREE.SphereGeometry(.32, 8, 6), this.fig), legs = new THREE.Mesh(new THREE.BoxGeometry(1, .4, 1.4), this.fig);
      mast.position.set(a[0], 5, -a[1]); legs.position.set(a[0], 10.2, -a[1]); body.position.set(a[0], 10.9, -a[1] + .2); head.position.set(a[0], 11.8, -a[1]);
      for (const m of [mast, legs, body, head]) { m.position.y += this.w.alt(a[0], a[1]); m.castShadow = true; this.set.add(m); }
    }
  }
  crowd() {
    const box = (w, h, d, x, y, z, rx) => { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); return g.translate(x, y, z); };
    const head = y => new THREE.IcosahedronGeometry(.15, 1).translate(0, y, .02);
    const human = this.merge([[box(.15, .85, .17, -.11, .42, .08, -.18), 0x6d6d78], [box(.15, .85, .17, .11, .42, -.08, .18), 0x6d6d78], [box(.46, .66, .25, 0, 1.14, 0), 0xffffff], [box(.1, .6, .12, -.29, 1.12, 0), 0xdddddd], [box(.1, .6, .12, .29, 1.12, 0), 0xdddddd], [head(1.62), 0xffd9b8]]);
    const zed = this.merge([[box(.15, .85, .17, -.12, .42, .12, -.28), 0x4c4a40], [box(.15, .85, .17, .12, .42, -.06, .14), 0x4c4a40], [box(.46, .66, .25, 0, 1.12, .06, .22), 0xb9c79a], [box(.1, .1, .66, -.22, 1.3, .42), 0xffffff], [box(.1, .1, .66, .22, 1.22, .42), 0xffffff], [head(1.58), 0xffffff]]);
    const MAX = this.max = 7000, mk = g => {
      const m = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }), MAX);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3); m.frustumCulled = false; m.castShadow = false; this.scene.add(m); return m;
    };
    this.hm = mk(human); this.zm = mk(zed);
    const plank = (y, r) => { const g = new THREE.BoxGeometry(3.4, .34, .16); g.rotateZ(r); return g.translate(0, y, 0); };
    this.planks = new THREE.InstancedMesh(this.merge([[plank(.7, .12), 0xc98a45], [plank(1.4, -.14), 0xb87838], [plank(2.1, .08), 0xd79a55], [box(1.1, 1.2, .9, -.9, .6, .2), 0x8a5a34], [box(.9, .8, .9, .7, .4, .3), 0x6f7f96]]), new THREE.MeshLambertMaterial({ vertexColors: true }), 4000);
    this.planks.frustumCulled = false; this.scene.add(this.planks); this.dummy = new THREE.Object3D();
    this.heap = new THREE.InstancedMesh(this.merge([[box(2.1, .75, 1.7, 0, .5, 0), 0x7d8794], [box(1.3, .6, 1.5, 0, 1.15, 0), 0x39404c], [box(.8, 1, .8, -.7, 1.9, .1, .2), 0x4f7a4a], [box(1.9, .25, .5, .1, 1.7, .5, .3), 0xc98a45], [box(1.8, .2, .5, 0, 2.2, -.2, -.25), 0xb87838], [box(.7, .7, .7, .6, 1.9, -.2, .1), 0x8a5a34]]), new THREE.MeshLambertMaterial({ vertexColors: true }), 1500);
    this.heap.count = 0; this.heap.frustumCulled = false; this.scene.add(this.heap);
    const inst = (g, n) => { const m = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }), n); m.count = 0; m.frustumCulled = false; m.castShadow = true; this.scene.add(m); return m; };
    const wheel = (x, z) => box(.24, .62, .62, x, .31, z), carG = this.merge([[box(1.75, .62, 4.1, 0, .72, 0), 0xffffff], [box(1.5, .55, 2.1, 0, 1.28, -.2), 0x2c3440], [box(1.42, .06, 1.9, 0, 1.58, -.2), 0xffffff], [wheel(-.8, 1.3), 0x1c1a20], [wheel(.8, 1.3), 0x1c1a20], [wheel(-.8, -1.3), 0x1c1a20], [wheel(.8, -1.3), 0x1c1a20]]);
    this.cars = inst(carG, 4000); this.cars.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(12000), 3);
    this.engines = inst(this.merge([[box(2.4, 2, 5.2, 0, 1.75, -1), 0xc8281e], [box(2.4, 1.9, 1.7, 0, 1.6, 2.6), 0xc8281e], [box(2.42, .75, 1.2, 0, 2, 2.75), 0x26323d], [box(2.46, .28, 7, 0, 1.3, 0), 0xf3f1ec], [box(1.7, .2, .4, 0, 2.68, 2.5), 0x2a7bff], [box(.5, .12, 4.4, 0, 2.85, -1.2), 0xb9bcc2], ...[[-1, 2.3], [1, 2.3], [-1, -2.2], [1, -2.2]].map(([x, z]) => [box(.35, .95, .95, x * 1.05, .48, z), 0x1c1a20])]), 60); this.engines.frustumCulled = false;
    this.train = inst(this.merge([[box(2.8, 2.7, 17.4, 0, 2.1, 0), 0xe9e6e2], [box(2.84, .9, 16.4, 0, 2.5, 0), 0x27303c], [box(2.86, .5, 17.4, 0, 1.1, 0), 0x2f6fb0], [box(2.2, .7, 15, 0, .5, 0), 0x2a272e]]), 96);
    const white = 0xf3f1ec, glass = 0x26323d, hull = (w, h, l, c) => { const s = new THREE.Shape([[-w / 2, -l / 2], [w / 2, -l / 2], [w / 2, l * .2], [0, l / 2], [-w / 2, l * .2]].map(p => new THREE.Vector2(...p))), g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.rotateY(Math.PI); g.deleteAttribute('uv'); return [g, c]; };
    this.boats = [0, 0,
      inst(this.merge([hull(14, 5, 72, white), [box(13.2, 3, 48, 0, 6.4, -6), white], [box(13.4, 1.2, 46, 0, 6.8, -6), glass], [box(11, 3, 32, 0, 9.4, -8), white], [box(11.2, 1.2, 30, 0, 9.8, -8), glass], [box(12, 2.6, 6, 0, 9.4, 14), 0x2f6fb0], [box(3, 5, 5, 0, 13, -16), 0x2f6fb0]]), 40),
      inst(this.merge([hull(4, 1.8, 14, white), [box(3, 1.2, 6, 0, 2.4, -1), glass], [box(2.8, .3, 5.4, 0, 3.15, -1.2), white], [box(3, .15, 2.6, 0, 1.85, -5.2), 0xb98a58]]), 500),
      inst(this.merge([hull(6, 2, 20, 0xe8762c), [box(4, 2.4, 5, 0, 3.2, 3), white], [box(4.1, .9, 4, 0, 3.6, 3.2), glass]]), 60)];
    for (const m of this.boats) if (m) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(1500).fill(1), 3);
    this.rescue = new THREE.Group(); this.scene.add(this.rescue); this.big = this.merge([hull(26, 11, 180, 0x9aa4ad), [box(22, 9, 50, 0, 15, -40), 0xc3cad0], [box(22.3, 2, 48, 0, 17, -40), glass], [box(8, 9, 8, 0, 23, -44), 0xc3cad0], [box(20, .4, 70, 0, 11.2, 25), 0x6d757c]]);
    this.jetty = this.merge([[box(8, .8, 7.6, 0, .5, 0), 0xd9c27a], [box(.3, 1, 7.6, -3.8, 1.2, 0), 0xe8762c], [box(.3, 1, 7.6, 3.8, 1.2, 0), 0xe8762c]]);
    this.trams = inst(this.merge([[box(2.65, 2.5, 8.5, 0, 1.85, 0), 0xf1efec], [box(2.69, 1.15, 7.6, 0, 2.05, 0), 0x232b35], [box(2.3, .25, 7, 0, 3.2, 0), 0xb9bcc2], [box(2.68, .3, 8.5, 0, .75, 0), 0xc3d3dc]]), 200);
    for (const [m, n] of [[this.train, 96], [this.trams, 200]]) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3 * n).fill(1), 3);
    const fan = new THREE.CircleGeometry(1, 24, -1.137, 2.274); fan.rotateX(-Math.PI / 2);      // 130 degrees, facing east
    this.fan = new THREE.Mesh(fan, new THREE.MeshBasicMaterial({ color: 0xffd9a8, transparent: true, opacity: .3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -20, polygonOffsetUnits: -100, side: THREE.DoubleSide })); this.scene.add(this.fan);
    const rim = [0, 0, 0]; for (let k = 0; k <= 24; k++) { const q = -1.137 + 2.274 * k / 24; rim.push(Math.cos(q), 0, -Math.sin(q)); }
    const edge = new THREE.BufferGeometry(); edge.setAttribute('position', new THREE.Float32BufferAttribute(rim, 3));
    this.fan.add(new THREE.LineLoop(edge, new THREE.LineBasicMaterial({ color: 0xff7a2f, depthTest: false, transparent: true })));
    this.tags = new Map();
    this.mark = new THREE.Mesh(new THREE.RingGeometry(.8, 1, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd9a8, polygonOffset: true, polygonOffsetFactor: -22, polygonOffsetUnits: -110 })); this.scene.add(this.mark);
    this.pin = new THREE.Mesh(new THREE.ConeGeometry(1.1, 2.6, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: 0xff5fae })); this.scene.add(this.pin);
    const lin = h => { const c = new THREE.Color(h).convertSRGBToLinear(); return [c.r, c.g, c.b]; };
    this.shirts = [0xd9d5dd, 0xcfcad2, 0xe2dcd6, 0xc9ccd4, 0xdad3cd].map(lin); this.pink = lin(0xf0509f); this.purple = [lin(0x9a4cf0), lin(0x7f36d6)]; this.white = lin(0xffffff); this.police = lin(0x1f6fe8); this.army = lin(0x2f9e3f); this.fire = lin(0xe02a1f); this.dead = lin(0x5a5248);
  }
  flashes() {
    { const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.BufferAttribute(new Float32Array(240), 3)); q.setDrawRange(0, 0); this.tracers = new THREE.LineSegments(q, new THREE.LineBasicMaterial({ color: 0xfff0a0 })); this.tracers.frustumCulled = false; this.scene.add(this.tracers); }      // shots
    this.rings = Array.from({ length: 16 }, () => { const m = new THREE.Mesh(new THREE.RingGeometry(.86, 1, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff5fae, transparent: true, depthWrite: false })); m.visible = false; this.scene.add(m); return m; });
  }
  reset(sim) { this.sim = sim; this.yaw = new Float32Array(sim.N); this.focusAt = null; this.follow = true; }
  updateBuildings(live, ill, selected, bare) {   // shares of people awake with the light on and of infected, 0..1, by building
    this.ids.forEach((b, i) => { this.info[4 * i] = live[b] * 255; this.info[4 * i + 1] = ill[b] * 255; this.info[4 * i + 2] = b === selected ? 255 : 0; this.info[4 * i + 3] = !bare ? 255 : bare[b] === 1 ? 0 : bare[b] === 2 && this.living ? 128 : 255; });
    this.infoTex.needsUpdate = true;
    if (this.sim) { const S = this.sim, l = []; for (let k = S.bodies.length - 1; k >= 0 && l.length < 1500; k--) if (this.inStage(S.x[S.bodies[k]], S.y[S.bodies[k]])) l.push(S.bodies[k]); this.corpses = l; this.down = S.lying.filter(i => this.inStage(S.x[i], S.y[i])).slice(0, 1500); }
    let n = 0; const o = this.dummy, w = this.w;
    for (const i of this.ids) {
      const s = this.sim ? this.sim.bar[i] : 0, b = this.d.buildings[i]; if (!(s > 5) || n >= 4000) continue;
      o.position.set(b.d[1], w.alt(b.d[1], b.d[2]), -b.d[2]); o.rotation.y = Math.atan2(w.nx[b.d[0]] - b.d[1], -(w.ny[b.d[0]] - b.d[2])); o.scale.setScalar(.7 + s / 160); o.updateMatrix(); this.planks.setMatrixAt(n++, o.matrix);
    }
    this.planks.count = n; this.planks.instanceMatrix.needsUpdate = true;
    n = 0;                              // street barricades: cars, bins and planks from wall to wall
    for (const b of this.sim ? this.sim.walls : []) {
      const l = Math.hypot(b.bx - b.ax, b.by - b.ay), c = Math.max(1, Math.round(l / 2)); if (b.s < 3 || !this.inStage(b.x, b.y)) continue;
      for (let k = 0; k < c && n < 1500; k++) {
        const u = (k + .5) / c, sc = .25 + b.s / 100 * (.75 + .15 * ((k * 7) % 3));
        o.position.set(b.ax + (b.bx - b.ax) * u, (b.h || 0) + w.alt(b.ax + (b.bx - b.ax) * u, b.ay + (b.by - b.ay) * u), -(b.ay + (b.by - b.ay) * u)); o.rotation.y = Math.atan2(b.by - b.ay, b.bx - b.ax) + (k % 2 ? Math.PI : 0); o.scale.set(l / c / 2.1, sc, 1); o.updateMatrix(); this.heap.setMatrixAt(n++, o.matrix);
      }
    }
    this.heap.count = n; this.heap.instanceMatrix.needsUpdate = true;
  }
  sky(t) {
    const h = 6 + t % 86400 / 3600, K = [[6, 0x4a4468, 0x6a6a92, .3, .25], [7, 0xf0b48c, 0xffd0a0, .75, .5], [9, 0xb9dcec, 0xfff0d8, 1.15, .62], [13, 0xa9d6ee, 0xfffaf0, 1.25, .66], [18, 0xf2d3a6, 0xffd9a0, 1.05, .55], [20, 0xe0805c, 0xff9a60, .55, .42], [21, 0x3a2f55, 0x8080c0, .22, .3], [23, 0x161329, 0x8090d0, .2, .24], [29, 0x1b1830, 0x8090d0, .2, .24], [30, 0x4a4468, 0x9090b0, .3, .27]];
    let k = 0; while (k < K.length - 2 && K[k + 1][0] < h) k++;
    const a = K[k], b = K[k + 1], u = Math.min(1, Math.max(0, (h - a[0]) / (b[0] - a[0]))), bg = new THREE.Color(a[1]).lerp(new THREE.Color(b[1]), u);
    this.scene.background = bg; this.scene.fog.color.copy(bg);
    this.sun.color.set(a[2]).lerp(new THREE.Color(b[2]), u); this.sun.intensity = (a[3] + (b[3] - a[3]) * u) * .72; this.hemi.intensity = (a[4] + (b[4] - a[4]) * u) * .8;
    const day = h > 6.3 && h < 20.5, ang = day ? (h - 6) / 14.7 * Math.PI : 1.9, el = Math.max(.22, Math.sin(ang)) * (day ? 1 : .8);
    this.sunDir = new THREE.Vector3(Math.cos(ang) * 1.1, el, .55).normalize();
    const night = this.uni.uNight.value = Math.min(1, Math.max(0, h > 13 ? (h - 19.6) / 1.4 : (7 - h) / .9)) * (h > 28.8 ? Math.max(.2, 30 - h) : 1);
    this.fig.emissiveIntensity = night * .95; this.fig.emissive.setHSL((t / 2400) % 1, .75, .55);
  }
  focus(x, y, dist) {                  // glide to a place, or cut to it when it is far away
    const t = this.ctl.target, up = 2 + this.w.alt(x, y); if (Math.hypot(t.x - x, t.z + y) > 450) { this.cam.position.x += x - t.x; this.cam.position.y += up - t.y; this.cam.position.z += -y - t.z; t.set(x, up, -y); }
    this.focusAt = new THREE.Vector3(x, up, -y); this.focusDist = dist || 0;
    this.focusDir = this.follow || (dist && dist <= 60) ? this.clearView(x, y, dist || 60) : null;
  }
  clearView(x, y, dist) {              // the angle nearest the current one that no building blocks
    const w = this.sim.w, v = this.cam.position.clone().sub(this.ctl.target), a0 = Math.atan2(v.x, v.z), e0 = Math.asin(v.y / v.length());
    let best = null, bs = Infinity; const h0 = w.alt(x, y);
    for (const el of [.5, .7, .9, 1.1, 1.3]) for (let k = 0; k < 16; k++) {
      const a = k * Math.PI / 8, turn = Math.abs(Math.atan2(Math.sin(a - a0), Math.cos(a - a0))), dx = Math.sin(a) * Math.cos(el), dz = Math.cos(a) * Math.cos(el), dy = Math.sin(el);
      let hidden = 0;
      for (let d = 3; d < dist && d * dy < 25; d += 2.5) { const c = w.cellAt(x + dx * d, y - dz * d); if ((c >= 0 && !w.free[c]) || w.alt(x + dx * d, y - dz * d) > h0 + 2 + d * dy) hidden++; }
      const cost = hidden * 3 + turn + Math.abs(el - e0) * .5 + el * 1.2;
      if (cost < bs) { bs = cost; best = new THREE.Vector3(dx, dy, dz); }
    }
    return best;
  }
  render(alpha, now, slide) {
    const s = this.sim, w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!s || !w || !h) return;
    const pr = Math.min(2, devicePixelRatio || 1);
    if (this.sw !== w || this.sh !== h || this.pr !== pr) { this.sw = w; this.sh = h; this.pr = pr; this.r.setPixelRatio(pr); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
    if (this.focusAt) {
      const el = Math.min(1, (now - (this.was || now)) / 1000), k = 1 - Math.exp(-3.6 * el), dx = this.focusAt.clone().sub(this.ctl.target).multiplyScalar(k);
      this.ctl.target.add(dx); this.cam.position.add(dx);
      if (this.focusDist) { const v = this.cam.position.clone().sub(this.ctl.target), l = v.length(); const L = l + (this.focusDist - l) * k;
        if (this.focusDir) v.divideScalar(l).lerp(this.focusDir, 1 - Math.exp(-2.4 * el)).normalize().multiplyScalar(L); else v.multiplyScalar(L / l);
        this.cam.position.copy(this.ctl.target).add(v); }
      if (el && dx.length() < .004 && !this.follow) this.focusAt = null;
    }
    this.was = now; this.ctl.update();
    const floor = this.w.alt(this.cam.position.x, -this.cam.position.z) + 2; if (this.cam.position.y < floor) this.cam.position.y = floor;
    if (!this.focusAt) { const u = 2 + this.w.alt(this.ctl.target.x, -this.ctl.target.z) - this.ctl.target.y; if (Math.abs(u) > 3) { const k = (u - Math.sign(u) * 3) * .1; this.ctl.target.y += k; this.cam.position.y += k; } }      // panning over a hill
    this.sky(s.t); const away = this.cam.position.distanceTo(this.ctl.target); this.scene.fog.near = away + 170; this.scene.fog.far = away + 640;
    const tg = this.ctl.target; this.sun.target.position.copy(tg); this.sun.position.copy(tg).addScaledVector(this.sunDir, 700);
    if (this.frame++ % 12 === 0) this.r.shadowMap.needsUpdate = true;

    const dist = this.cam.position.distanceTo(tg), scale = Math.min(5, Math.max(1.15, dist / 62)), body = 1.05, far = Math.max(420, dist * 1.8) ** 2;
    const H = this.hm.instanceMatrix.array, Z = this.zm.instanceMatrix.array, HC = this.hm.instanceColor.array, ZC = this.zm.instanceColor.array;
    let nh = 0, nz = 0; const w3 = this.w, cx = this.cam.position.x, cy = -this.cam.position.z, tau = now / 1000;
    const put = (M, k, x, y, up, a, lie) => {
      const c = Math.cos(a) * body, q = Math.sin(a) * body, o = k * 16;      // people keep their size: only pins and names grow with the distance
      if (lie) { M[o] = c; M[o + 1] = 0; M[o + 2] = -q; M[o + 4] = q; M[o + 5] = 0; M[o + 6] = c; M[o + 8] = 0; M[o + 9] = body; M[o + 10] = 0; }
      else { M[o] = c; M[o + 1] = 0; M[o + 2] = -q; M[o + 4] = 0; M[o + 5] = body; M[o + 6] = 0; M[o + 8] = q; M[o + 9] = 0; M[o + 10] = c; }
      M[o + 3] = M[o + 7] = M[o + 11] = 0; M[o + 12] = x; M[o + 13] = up + w3.alt(x, y); M[o + 14] = -y; M[o + 15] = 1;
    };
    const paint = (C, k, c) => { C[3 * k] = c[0]; C[3 * k + 1] = c[1]; C[3 * k + 2] = c[2]; };
    for (const i of s.street) {
      const a = s.fine[i] ? alpha : slide, x = s.px[i] + (s.x[i] - s.px[i]) * a, y = s.py[i] + (s.y[i] - s.py[i]) * a;
      if ((x - cx) ** 2 + (y - cy) ** 2 > far || !this.inStage(x, y)) continue;
      const dx = s.x[i] - s.px[i], dy = s.y[i] - s.py[i], moving = dx * dx + dy * dy > .01;
      if (s.fine[i] && s.state[i] !== ZSim.ZOMBIE) this.yaw[i] = s.head[i] + Math.PI / 2; else if (moving) this.yaw[i] = Math.atan2(dx, -dy);
      const hi = s.up(i); if (hi < -.5) continue; const up = hi + .06 + (moving ? Math.abs(Math.sin(tau * 7 + i)) * .07 : 0);
      if (s.state[i] === ZSim.ZOMBIE) { if (nz < this.max) { put(Z, nz, x, y, up, this.yaw[i] + Math.sin(tau * 3 + i) * .15); paint(ZC, nz++, this.purple[i & 1]); } }
      else if (nh < this.max) { const down = s.mode[i] === ZSim.DOWN; put(H, nh, x, y, down ? hi + .2 : up, this.yaw[i], down); paint(HC, nh++, s.state[i] === ZSim.BITTEN ? this.pink : s.kind[i] === 4 ? this.army : s.kind[i] === 3 ? this.police : s.aware[i] === 3 ? this.fire : s.aware[i] ? this.white : this.shirts[i % 5]); }
    }
    for (const i of this.down) { if (nz >= this.max) break; if ((s.x[i] - cx) ** 2 + (s.y[i] - cy) ** 2 < far) { put(Z, nz, s.x[i], s.y[i], .15, i, true); paint(ZC, nz++, this.purple[i % 2]); } }      // zombies lying in the street
    this.tracers.geometry.setDrawRange(0, 2 * Math.min(40, s.shots.length)); s.shots.slice(0, 40).forEach((q, k) => { this.tracers.geometry.attributes.position.setXYZ(2 * k, q.x, 1.4 + this.w.alt(q.x, q.y), -q.y); this.tracers.geometry.attributes.position.setXYZ(2 * k + 1, q.u, 1.1 + this.w.alt(q.u, q.v), -q.v); }); this.tracers.geometry.attributes.position.needsUpdate = true;
    for (const i of this.corpses) { if (nz >= this.max) break; if ((s.x[i] - cx) ** 2 + (s.y[i] - cy) ** 2 < far) { put(Z, nz, s.x[i], s.y[i], .15, i, true); paint(ZC, nz++, this.dead); } }
    this.hm.count = nh; this.zm.count = nz; this.drive(s.focus ? s.t + alpha : s.lastCoarse + slide * s.coarseDt);
    for (const m of [this.hm, this.zm]) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }

    const z = s.zero, on = s.state[z] < ZSim.DEAD && s.loc[z] !== ZSim.AWAY && this.inStage(s.x[z], s.y[z]);
    this.pin.visible = on && s.bites < 40;
    if (on) { const top = s.loc[z] === ZSim.INSIDE ? this.d.buildings[s.bld[z]].h + 4 : 2 * scale + s.up(z); this.pin.position.set(s.x[z], this.w.alt(s.x[z], s.y[z]) + top + 2 * scale + Math.sin(tau * 3) * .4, -s.y[z]); this.pin.scale.setScalar(Math.max(.6, scale * .6)); this.pin.material.color.set(s.state[z] === ZSim.ZOMBIE ? 0x86e043 : 0xff5fae); }
    const me = this.chosen, seen = me >= 0 && s.loc[me] !== ZSim.AWAY; this.mark.visible = seen; if (seen) { this.mark.position.set(s.x[me], .4 + s.up(me) + this.w.alt(s.x[me], s.y[me]), -s.y[me]); this.tilt(this.mark, s.x[me], s.y[me]); this.mark.scale.setScalar(1.4 * scale); }
    this.fan.visible = seen && !(s.state[me] === ZSim.ZOMBIE && s.isBlind(me)) && s.loc[me] === ZSim.STREET && s.fine[me] === 1 && s.state[me] !== ZSim.DEAD; if (this.fan.visible) { this.fan.position.set(s.x[me], .35 + s.up(me) + this.w.alt(s.x[me], s.y[me]), -s.y[me]); this.tilt(this.fan, s.x[me], s.y[me], s.head[me]); this.fan.scale.setScalar(s.sight(s.state[me] === ZSim.ZOMBIE ? 25 : 45)); }
    this.names(scale);
    const loud = s.noises.filter(n => this.inStage(n.x, n.y));
    this.rings.forEach((m, k) => { const n = loud[loud.length - 1 - k], age = n ? s.t + alpha - n.t : 99; m.visible = age < 45; if (m.visible) { m.position.set(n.x, .5 + this.w.alt(n.x, n.y), -n.y); this.tilt(m, n.x, n.y); m.scale.setScalar(1 + age * .22 * scale); m.material.opacity = 1 - age / 45; } });
    this.r.render(this.scene, this.cam);
  }
  drive(now) {                         // cars on the roads here, those left standing, and the train
    const s = this.sim, o = this.dummy, C = this.cars.instanceColor.array, paint = this.paint || (this.paint = [0xe8e6e3, 0x2f3138, 0x8d9299, 0xa8322d, 0x2d4f7d, 0xc9c2b4, 0x55606b].map(h => { const c = new THREE.Color(h).convertSRGBToLinear(); return [c.r, c.g, c.b]; })); let n = 0;
    const put = (x, y, u, v, seed, dim, up = 0) => { if (n >= 4000 || up < -.5) return; const g = this.w.alt(x, y); o.position.set(x, .05 + up + g, -y); o.rotation.set(up ? 0 : Math.atan2(this.w.alt(x - u * 2, y - v * 2) - this.w.alt(x + u * 2, y + v * 2), 4), Math.atan2(u, -v), 0, 'YXZ'); o.scale.set(1, 1, 1); o.updateMatrix(); this.cars.setMatrixAt(n, o.matrix); const c = paint[seed % 7]; C[3 * n] = c[0] * dim; C[3 * n + 1] = c[1] * dim; C[3 * n + 2] = c[2] * dim; n++; };
    for (const { l, two } of this.links) { const q = s.lane[l.id]; for (let k = 0; k < q.length; k++) { const [x, y, u, v, , up] = s.along(l, s.carAt(l.id, k, now)), side = two ? 1.7 + 3 * (k % l.lanes) : (k % l.lanes - (l.lanes - 1) / 2) * 3; if (this.inStage(x, y)) put(x + v * side, y - u * side, u, v, s.seedOf(l.id, k), 1, up); } }
    for (const [x, y, u, v, seed, up, across] of s.wrecks) if (this.inStage(x, y)) { const a = (seed % 9 - 4) * .12 + (across ? 1.45 : 0), c = Math.cos(a), d = Math.sin(a), side = across ? .3 : 1.2 + seed % 4 * .7; put(x + v * side, y - u * side, u * c - v * d, u * d + v * c, seed, .75, up); }
    this.cars.count = n; this.cars.instanceMatrix.needsUpdate = true; this.cars.instanceColor.needsUpdate = true; n = 0;
    for (const T of s.trucks) { const [x, y, u, v] = this.w.onWay(T, now); if (n < 60 && this.inStage(x, y)) { o.position.set(x + v * 1.6, .05 + this.w.alt(x, y), -(y - u * 1.6)); o.rotation.set(Math.atan2(this.w.alt(x - u * 3, y - v * 3) - this.w.alt(x + u * 3, y + v * 3), 6), Math.atan2(u, -v), 0, 'YXZ'); o.scale.set(1, 1, 1); o.updateMatrix(); this.engines.setMatrixAt(n++, o.matrix); } } this.engines.count = n; this.engines.instanceMatrix.needsUpdate = true; n = 0;
    let nt = 0; const wash = (M, k, sick) => { M.instanceColor.array.set(sick ? [1, .35, .3] : [1, 1, 1], 3 * k); };
    this.sail(s, now);
    for (const v of s.trams) {         // trams of five cars, trains of eight, or of two on the small line; red with zombies on board
      if (this.w.lines[v[0]].kind > 1) continue; const l = this.w.lines[v[0]], big = l.kind, cars = !big ? 5 : l.name === 'Pine cone train' ? 2 : 8, gap = big ? 18 : 8.8, M = big ? this.train : this.trams, max = big ? 96 : 200, head = this.w.runs(v, now) + (big ? cars * gap / 2 : 22);
      const [x, y] = this.w.onLine(l, head); if (!this.inStage(x, y) && !this.inStage(...this.w.onLine(l, head - cars * gap))) continue;
      for (let k = 0; k < cars; k++) {
        const d = head - (k + .5) * gap; if (d < 0 || d > l.len || this.w.below(l, d) || (big ? n : nt) >= max) continue;
        const a = this.w.onLine(l, d - gap * .4), b = this.w.onLine(l, d + gap * .4), X = (a[0] + b[0]) / 2, Y = (a[1] + b[1]) / 2; if (!this.inStage(X, Y)) continue;
        const ga = this.w.alt(a[0], a[1]) + a[4], gb = this.w.alt(b[0], b[1]) + b[4]; o.position.set(X, .1 + (ga + gb) / 2, -Y); o.rotation.set(Math.atan2(ga - gb, gap * .8), Math.atan2(b[0] - a[0], -(b[1] - a[1])), 0, 'YXZ'); o.scale.set(1, 1, 1); o.updateMatrix(); const q = big ? n++ : nt++; M.setMatrixAt(q, o.matrix); wash(M, q, v[6]);
      }
    }
    this.trams.count = nt; this.trams.instanceMatrix.needsUpdate = this.trams.instanceColor.needsUpdate = this.train.instanceColor.needsUpdate = true;
    this.train.count = n; this.train.instanceMatrix.needsUpdate = true;
  }
  sail(s, now) {                       // boats at sea, yachts still in port, the rescue
    const w = this.w, o = this.dummy, n = [0, 0, 0, 0, 0], put = (kind, x, y, u, v, sick) => { const M = this.boats[kind]; if (n[kind] >= M.instanceMatrix.count) return; o.position.set(x, .1 + Math.max(0, w.alt(x, y)) + Math.sin(now / 2 + x) * .12, -y); o.rotation.set(0, Math.atan2(u, -v), 0, 'YXZ'); o.scale.set(1, 1, 1); o.updateMatrix(); M.setMatrixAt(n[kind], o.matrix); M.instanceColor.array.set(sick ? [1, .35, .3] : [1, 1, 1], 3 * n[kind]++); };
    for (const v of s.trams) { const l = w.lines[v[0]]; if (l.kind < 2) continue; const at = w.runs(v, now), a = w.onLine(l, Math.max(0, at - 5)), b = w.onLine(l, Math.min(l.len, at + 5)), x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2; if (this.inStage(x, y)) put(l.kind, x, y, b[0] - a[0], b[1] - a[1], v[6]); }
    for (const q of s.stations) if (q.port === 1) { const m = this.moored(q.name); for (let k = 0; k < Math.min(m.length, Math.ceil(q.boats * 100 / s.o.density / 2)); k++) if (this.inStage(m[k][0], m[k][1])) put(3, m[k][0], m[k][1], m[k][2], m[k][3], false); }
    for (let k = 2; k < 5; k++) { this.boats[k].count = n[k]; this.boats[k].instanceMatrix.needsUpdate = this.boats[k].instanceColor.needsUpdate = true; }
    const M = s.sums.measures, on = !!(M && M.saving); if (this.rescued !== on || this.rescueAt !== w.stage) {
      this.rescued = on; this.rescueAt = w.stage; this.rescue.clear(); if (on) for (const b of w.beaches) { const a = Math.atan2(b.u, -b.v); const D = Math.hypot(w.nx[b.node] - b.x, w.ny[b.node] - b.y) + 4; for (const [g, x, y, r] of [...Array.from({ length: Math.ceil((88 + D) / 8) }, (_, k) => [this.jetty, b.x + b.u * (k * 8 - D), b.y + b.v * (k * 8 - D), a]), [this.big, b.ship[0], b.ship[1], a + Math.PI / 2]]) { if (!this.inStage(x, y)) continue; const m = new THREE.Mesh(g, this.trams.material); m.position.set(x, .1 + Math.max(0, w.alt(x, y)), -y); m.rotation.y = r; this.rescue.add(m); } }
    }
  }
  moored(name) {                       // berths: free water near the quay, the closest first
    const all = this.berths || (this.berths = new Map()); if (all.has(name)) return all.get(name); const w = this.w, p = w.quays.find(q => q.name === name), P = this.d.layers.sea.concat(this.d.layers.water), list = []; all.set(name, list); if (!p) return list;
    const near = P.filter(q => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let k = 0; k < q[0].length; k += 2) { a = Math.min(a, q[0][k]); b = Math.max(b, q[0][k]); c = Math.min(c, q[0][k + 1]); d = Math.max(d, q[0][k + 1]); } return a < p.x + 400 && b > p.x - 400 && c < p.y + 400 && d > p.y - 400; });
    const ins = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < (r[j] - r[i]) * (y - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; }, sea = (x, y) => near.some(q => ins(q[0], x, y) && !q.slice(1).some(h => ins(h, x, y)));
    const cand = []; for (let i = -38; i <= 38; i++) for (let j = -9; j <= 9; j++) { const x = p.x + i * 6.5, y = p.y + Math.floor(j / 2) * 46 + (j & 1 ? 17 : 0), d = Math.hypot(x - p.x, y - p.y); if (d > 30 && d < 260) cand.push([x, y, 0, j & 1 ? -1 : 1, d]); } cand.sort((a, b) => a[4] - b[4]);
    for (const c of cand) if (list.length < 220 && [[0, 9], [0, -9], [3, 0], [-3, 0]].every(([u, v]) => sea(c[0] + u, c[1] + v))) list.push(c); return list;
  }
  names(scale) {                       // name tags over tracked people
    const s = this.sim;
    for (const [i, t] of this.tags) if (!s.diaries.has(i) || t.sim !== s || t.said !== s.name[i]) { this.scene.remove(t); t.material.map.dispose(); t.material.dispose(); this.tags.delete(i); }
    for (const i of s.diaries.keys()) {
      let t = this.tags.get(i);
      if (!t) {
        const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
        g.font = '600 38px Barlow,system-ui,sans-serif'; const w = g.measureText(s.name[i]).width + 28; g.fillStyle = '#1c1422'; g.fillRect(128 - w / 2, 6, w, 52); g.fillStyle = '#f4ebe4'; g.textAlign = 'center'; g.fillText(s.name[i], 128, 45);
        t = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false })); t.sim = s; t.said = s.name[i]; t.renderOrder = 99; this.tags.set(i, t); this.scene.add(t);
      }
      t.visible = s.loc[i] !== ZSim.AWAY && this.inStage(s.x[i], s.y[i]);
      if (t.visible) { const d = this.cam.position.distanceTo(t.position); t.position.set(s.x[i], this.w.alt(s.x[i], s.y[i]) + (s.loc[i] === ZSim.INSIDE ? this.d.buildings[s.bld[i]].h + 5 : 2.6 * scale + 1 + s.up(i)), -s.y[i]); t.scale.set(d * .13, d * .0325, 1); }
    }
  }
  person(ex, ey) {                     // the person on screen closest to a click, within 18 px
    const b = this.canvas.getBoundingClientRect(), v = new THREE.Vector3(), s = this.sim; let best = -1, bd = 18;
    for (const i of s.street) {
      v.set(s.x[i], 1.2 + s.up(i) + this.w.alt(s.x[i], s.y[i]), -s.y[i]); if (v.distanceTo(this.cam.position) > 350) continue; v.project(this.cam); if (v.z > 1) continue;
      const d = Math.hypot((v.x + 1) / 2 * b.width + b.left - ex, (1 - v.y) / 2 * b.height + b.top - ey);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  spot(ex, ey) {                     // the place on the ground under a click
    const b = this.canvas.getBoundingClientRect(), r = this.ray, p = new THREE.Vector3(); r.setFromCamera(new THREE.Vector2((ex - b.left) / b.width * 2 - 1, 1 - (ey - b.top) / b.height * 2), this.cam);
    for (let d = 2; d < 2500; d += Math.max(1, d * .01)) { r.ray.at(d, p); if (p.y <= this.w.alt(p.x, -p.z)) return [p.x, -p.z]; } return null;
  }
  pick(ex, ey) {
    const b = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2((ex - b.left) / b.width * 2 - 1, 1 - (ey - b.top) / b.height * 2), this.cam);
    const hit = this.ray.intersectObject(this.bmesh)[0];
    return hit ? this.ids[this.bmesh.geometry.attributes.aB.getX(hit.face.a)] : -1;
  }
}
