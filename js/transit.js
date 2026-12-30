/* Trams and trains: they follow their real tracks, stop, let people off and on. If someone turns on board nobody can get away before
   the next stop; there everybody comes out at once, the living and the zombies. */
(function (root) {
const node = typeof module !== 'undefined' && module.exports, Z = node ? require('./sim.js') : root.ZSim, W = node ? require('./world.js') : root.ZWorld;
const { STREET, INSIDE, AWAY, VEHICLE, HUMAN, BITTEN, ZOMBIE, TRAVEL, LINGER, DOWN, WANDER, PLATFORM, GATE, ESCAPE, BYTRAIN, ONFOOT } = Z;
const TRAM = 0, OUT = 99, WALK = 750, EVERY = { 'Tram 1': 6, 'Tram 2': 6, 'Tram 3': 9, 'Tram B': 12 };      // minutes between trams by day

Object.assign(W.World.prototype, {
  /* The lines, one per direction: P the track [x, y, height above the ground, ...], S metres from its start. */
  setLines() {
    const high = []; for (const t of [...this.d.rail, ...this.d.tram]) if (t.z) for (let k = 0; k + 1 < t.z.length; k++) if (t.z[k] > .1 || t.z[k + 1] > .1) high.push([t.p[2 * k], t.p[2 * k + 1], t.p[2 * k + 2], t.p[2 * k + 3], t.z[k], t.z[k + 1]]);
    const lift = (x, y) => { let z = 0, bd = 5; for (const [ax, ay, bx, by, a, b] of high) { const l = (bx - ax) ** 2 + (by - ay) ** 2 || .01, u = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l)), d = Math.hypot(ax + (bx - ax) * u - x, ay + (by - ay) * u - y); if (d < bd) { bd = d; z = a + (b - a) * u; } } return z; };
    this.lines = (this.d.lines || []).map(([name, kind, stops, p, under], id) => {
      const P = [], S = [0]; let x = 0, y = 0; for (let k = 0; k < p.length; k += 2) { x += p[k]; y += p[k + 1]; P.push(x / 10, y / 10, 0); }
      const n = P.length / 3; for (let k = 1; k < n; k++) S.push(S[k - 1] + Math.hypot(P[3 * k] - P[3 * k - 3], P[3 * k + 1] - P[3 * k - 2]));
      const l = { id, name, kind, P, S, len: S[n - 1], under }; for (let k = 0; k < n; k++) if (!this.below(l, S[k])) P[3 * k + 2] = lift(P[3 * k], P[3 * k + 1]);
      l.stops = stops.map(([name, s]) => { const [x, y] = this.onLine(l, s); return { name: name.replace(/^Nice - CP$/, 'Nice CP'), s, x, y, node: this.nodeAt(x, y) }; });
      l.in = l.stops[0].s > 200; l.out = l.len - l.stops[l.stops.length - 1].s > 200; return l;      // comes from, goes on to other places
    });
  },
  below(l, s) { for (let k = 0; k < l.under.length; k += 2) if (s >= l.under[k] - 1 && s <= l.under[k + 1] + 1) return true; return false; },
  onLine(l, s) {                      // point, heading and height s metres along a line
    const { P, S } = l; let a = 0, b = S.length - 1; s = Math.max(0, Math.min(l.len, s)); while (b - a > 1) { const m = (a + b) >> 1; S[m] <= s ? a = m : b = m; }
    const d = S[b] - S[a] || .01, u = (s - S[a]) / d; return [P[3 * a] + (P[3 * b] - P[3 * a]) * u, P[3 * a + 1] + (P[3 * b + 1] - P[3 * a + 1]) * u, (P[3 * b] - P[3 * a]) / d, (P[3 * b + 1] - P[3 * a + 1]) / d, P[3 * a + 2] + (P[3 * b + 2] - P[3 * a + 2]) * u];
  },
  /* Where a vehicle [line, s0, s1, t0, t1, ...] is: it gathers speed and brakes. */
  runs(v, t) { const u = v[4] > v[3] ? Math.max(0, Math.min(1, (t - v[3]) / (v[4] - v[3]))) : 1; return v[1] + (v[2] - v[1]) * (u * u * (3 - 2 * u) * .5 + u * .5); },
});

Object.assign(Z.Sim.prototype, {
  setupLines() {
    this.setupBoats();
    const w = this.w, L = w.lines; this.runsT = 0; this.trams = []; this.nextRun = L.map((l, k) => 60 * (l.kind ? 3 + 4 * k % 11 : k % 5)); this.waits = L.map(l => l.stops.map(() => [])); this.inbound = L.map(() => []);
    this.leg = new Array(this.N).fill(null); this.on = new Array(this.N).fill(null); this.infested = 0; this.aboard = 0; this.avoid = new Map();      // avoid: stop -> until when nothing stops there
    for (const s of this.stations) s.lines = L.filter(l => l.kind && l.kind < 4 && l.out && l.stops.some(q => q.name === s.name)).length;
  },
  westShut(l) { return this.army && l.name === 'Coast train' && this.w.varWays.length ? (l.stops.findIndex(s => s.name === 'Nice Saint-Augustin') < l.stops.length / 2 ? 'in' : 'out') : ''; },
  first(l) { return this.westShut(l) === 'in' ? l.stops.findIndex(s => s.name === 'Nice Saint-Augustin') : 0; },
  final(l) { return this.westShut(l) === 'out' ? l.stops.findIndex(s => s.name === 'Nice Saint-Augustin') : l.stops.length - 1; },      // no train crosses the Var once the bridges are closed
  leaves(l) { return l.kind > 1 ? l.out && this.sails(l) : l.out && !this.noRail && !this.blocked.has(l.name) && this.westShut(l) !== 'out'; },
  gap(l) {                            // seconds between two of them, 0 = none now
    if (l.kind > 1) return this.seaGap(l); if (l.kind ? this.blocked.has(l.name) || this.noRail : this.noTram) return 0; const h = (this.t / 3600 + 6) % 24;
    if (!l.kind) return h > .5 && h < 4.8 ? 0 : EVERY[l.name] * 60 * (h > 21 || h < 6 ? 2.5 : 1);
    if (!this.o.trains || (h < 5 && !this.panic)) return 0;
    return 3600 / this.o.trains * (l.name === 'Coast train' ? (this.army ? 4 : 2) : 4);
  },
  /* ---------------- passengers ---------------- */
  /* Goes by tram or train if a line runs near both ends. The person walks to the stop first. */
  byLine(i, dest, x, y) {
    const L = this.w.lines, n = dest === GATE ? -1 : this.destNode(dest), X = n < 0 ? 0 : this.w.nx[n], Y = n < 0 ? 0 : this.w.ny[n]; let best = null, bt = n < 0 ? 2400 : Math.min(300 + Math.hypot(X - x, Y - y) / 4.3 + 420, Math.hypot(X - x, Y - y) * .95);
    for (const l of L) {
      if (l.kind > 2) continue; const g = this.gap(l); if (!g || (n < 0 && !this.leaves(l))) continue; let a = -1, da = WALK * 1.4, b = -1, db = WALK;
      l.stops.forEach((s, k) => { const d = Math.hypot(s.x - x, s.y - y); if (d < da && !this.skips(s)) { da = d; a = k; } if (n >= 0) { const e = Math.hypot(s.x - X, s.y - Y); if (e < db && !this.skips(s)) { db = e; b = k; } } });
      if (a < 0 || (n >= 0 && b <= a)) continue; if (n < 0) { b = OUT; db = 0; }
      const t = da * 1.05 + g / 3 + ((n < 0 ? l.len : l.stops[b].s) - l.stops[a].s) / (l.kind ? 12 : 6.5) + db * 1.05; if (t < bt) { bt = t; best = { l: l.id, a, b, dest }; }
    }
    if (!best) return false; const s = L[best.l].stops[best.a];
    if (this.loc[i] === INSIDE) this.outDoor(i); this.leg[i] = best; this.dest[i] = -10 - s.node; this.mode[i] = TRAVEL; this.note(i, `Walks to the ${['tram stop ', 'station ', ''][L[best.l].kind]}${s.name}`); return true;
  },
  skips(s) { const T = this.w.town[s.node]; if ((T && this.townOn[T]) || (this.army && s.name === 'Saint-Laurent-du-Var')) return true; const u = this.avoid.get(s.name); return u !== undefined && u > this.t; },
  comesIn(i, dest) {                  // from outside, on the next train
    const L = this.w.lines.filter(l => l.kind && l.kind < 3 && l.in && this.westShut(l) !== 'in' && this.gap(l)); if (this.leg[i] && this.leg[i].b !== OUT) return true; if (!L.length || this.r() > .75) return false;
    const c = L.filter(l => l.name === 'Coast train'), l = this.pick(c.length && this.r() < .8 ? c : L), n = this.destNode(dest); let b = 0, bd = Infinity;
    l.stops.forEach((s, k) => { const d = Math.hypot(s.x - this.w.nx[n], s.y - this.w.ny[n]); if (d < bd && !this.skips(s)) { bd = d; b = k; } });
    if (bd === Infinity) return false; this.leg[i] = { l: l.id, a: -1, b, dest }; this.dest[i] = dest; this.inbound[l.id].push(i); return true;
  },
  atStop(i) {                         // has walked to the stop
    const g = this.leg[i], l = this.w.lines[g.l], s = l.stops[g.a]; if (!this.gap(l) || this.skips(s)) return this.unboard(i);
    const a = this.r() * 6.283, d = Math.sqrt(this.r()) * 7, x = s.x + Math.cos(a) * d, y = s.y + Math.sin(a) * d; if (this.w.open(x, y)) { this.x[i] = x; this.y[i] = y; }
    this.mode[i] = PLATFORM; this.wait[i] = this.t; this.waits[g.l][g.a].push(i); this.note(i, `Waits for the ${this.kindOf(l)} at ${s.name}`);
  },
  unboard(i) { const d = this.leg[i].dest; this.leg[i] = null; this.mode[i] = TRAVEL; this.dest[i] = d; if (!this.aware[i] && (d === GATE || this.t < this.busEnd)) this.ride(i, d, this.x[i], this.y[i]); },      // gives up on it
  waiting(l, k) { return [...new Set(this.waits[l][k])].filter(i => { const g = this.leg[i]; return g && g.l === l && g.a === k && this.loc[i] === STREET && this.mode[i] === PLATFORM && this.state[i] <= BITTEN; }); },
  board(i, v, b) {
    const dest = b === OUT ? GATE : this.leg[i] ? this.leg[i].dest : this.dest[i]; this.leave(i); this.loc[i] = VEHICLE; this.veh[i] = null; this.on[i] = v; this.leg[i] = { l: v.l, a: v.k, b, dest }; this.dest[i] = dest; this.mode[i] = TRAVEL; v.riders.push(i);
  },
  getOff(i, s) {
    const by = this.on[i] ? this.w.lines[this.on[i].l].kind : 0, dest = this.dest[i], down = this.mode[i] === DOWN; this.on[i] = null; this.leg[i] = null; this.goOut(i, s.node, this.w.nx[s.node], this.w.ny[s.node]); if (down) return; this.mode[i] = TRAVEL;
    if (by === 3 && this.aware[i]) { this.way[i] = 0; this.packed[i] = 3; this.choice[i] = Z.HIDE; this.note(i, `Gets off at ${s.name}, looks for shelter there`); return this.act(i); }
    if (this.aware[i]) return this.act2(i); this.dest[i] = dest; if (dest === GATE) return this.ride(i, GATE, s.x, s.y);
    if (dest !== -1) { const n = this.destNode(dest); if (Math.hypot(this.w.nx[n] - s.x, this.w.ny[n] - s.y) > 1000) this.vehicle(i, dest, s.x, s.y); }      // changes to another line, or a bus
  },
  /* ---------------- the vehicles ---------------- */
  rail(h) {                           // h seconds of trams and trains
    const L = this.w.lines; if (!L.length) return; if (this.runsT < this.t) this.runsT = this.t; const T = this.runsT += h;
    for (const l of L) if (T >= this.nextRun[l.id]) {
      const g = this.gap(l); this.nextRun[l.id] = T + (g || 300); if (!g) { for (const i of this.inbound[l.id].splice(0)) this.leg[i] = null; continue; }
      const part = this.o.density / 100, v = { l: l.id, k: -1, riders: [], zeds: [], sick: false, end: 0, room: Math.max(1, Math.round(part * (l.kind > 1 ? this.seaRoom(l) : !l.kind ? 280 : this.o.seats * (l.name === 'Coast train' ? 1 : .3)))), s0: 0, s1: 0, t0: T, t1: T }; this.trams.push(v);
      const from = l.in && this.westShut(l) !== 'in'; for (const i of this.inbound[l.id].splice(0)) { const g = this.leg[i]; if (from && this.loc[i] === AWAY && this.state[i] <= BITTEN && !this.aware[i] && g) this.board(i, v, g.b); else if (this.loc[i] === AWAY) this.leg[i] = null; }
      if (!from) v.s0 = v.s1 = l.stops[this.first(l)].s;
      this.drive(v, l, this.first(l), T);
    }
    let n = 0; for (const v of this.trams) {
      if (v.end) continue; if (v.zeds.length) this.maul(v, T);
      while (!v.end && T >= v.t1) { if (v.s0 !== v.s1 || v.fresh) { v.fresh = false; this.halt(v, L[v.l], v.t1); } else this.drive(v, L[v.l], v.k + 1, v.t1); } n += v.riders.length;
    }
    this.aboard = n; if (this.trams.some(v => v.end && T >= v.end)) this.trams = this.trams.filter(v => !v.end || T < v.end);
  },
  drive(v, l, k, t) {                 // sets off for stop k, or out of the city
    const s = k < l.stops.length ? l.stops[k].s : l.len; v.k = k; v.s0 = v.s1; v.s1 = s; v.t0 = t; v.t1 = t + Math.abs(s - v.s0) / [8, 14, 10, 9, 5][l.kind]; v.fresh = v.s0 === v.s1;
  },
  halt(v, l, t) {
    const riders = v.riders.filter(i => this.on[i] === v && this.loc[i] === VEHICLE && this.state[i] <= BITTEN), kind = this.kindOf(l); v.riders = riders; if (v.k >= l.stops.length && l.kind > 1) return this.landed(v, l, riders, t);
    if (v.k >= l.stops.length && v.sick) {                       // on its way out: it is stopped where it is
      const p = this.w.onLine(l, v.s1), n = this.w.nodeAt(p[0], p[1]); v.s0 = v.s1; v.t0 = v.t1 = t; return this.burst(v, l, { x: p[0], y: p[1], node: n, name: 'the track out of the city' }, t);
    }
    if (v.k >= l.stops.length) { for (const i of riders) { this.on[i] = null; this.leg[i] = null; this.x[i] = this.px[i] = l.P[l.P.length - 3]; this.y[i] = this.py[i] = l.P[l.P.length - 2]; this.goAway(i); } v.riders = []; v.end = t; return; }
    const s = l.stops[v.k], last = v.k >= this.final(l), ends = (last && !this.leaves(l)) || this.blocked.has(l.name), zeds = this.crowdAt(s.x, s.y); v.s0 = v.s1; v.t0 = t; v.t1 = t + [25, 60, 300, 60, 240][l.kind];
    if (v.sick) return this.burst(v, l, s, t);
    if (l.kind < 2 && (zeds > 2 || this.skips(s))) this.avoid.set(s.name, Math.max(this.avoid.get(s.name) || 0, this.t + (zeds > 2 ? 600 : 0)));
    if (this.skips(s) && !last) { for (const i of riders) if (this.leg[i].b === v.k) { this.leg[i].b++; this.note(i, `The ${kind} does not stop at ${s.name}`); } v.t1 = t; return; }
    const stay = []; for (const i of riders) if (ends || this.leg[i].b === v.k) this.getOff(i, s); else stay.push(i); v.riders = stay;
    if (ends) { v.end = t + 60; this.waits[l.id][v.k] = []; return; }
    const wait = this.waiting(l.id, v.k), left = []; for (const i of wait) if (v.riders.length < v.room) { this.note(i, `Gets on the ${kind} at ${s.name}`); this.board(i, v, this.leg[i].b); } else if (this.t - this.wait[i] > 1500) this.unboard(i); else left.push(i);
    this.waits[l.id][v.k] = left;
    if (l.kind < 4 && !last && (zeds || this.count[BITTEN])) for (const i of this.peopleNear(s.x, s.y, 45)) {      // whoever is running for their life, bitten or not, jumps on
      if (v.riders.length >= v.room || !this.aware[i] || this.state[i] > BITTEN || this.kind[i] >= 3 || this.loc[i] !== STREET || this.mode[i] === DOWN || !(this.state[i] === BITTEN || this.mode[i] === Z.FLEE || this.zNear(this.x[i], this.y[i])) || this.r() > .6) continue;
      this.leg[i] = null; this.note(i, `Jumps on a ${kind} at ${s.name}`); this.board(i, v, Math.min(l.stops.length - 1, v.k + 2 + (this.r() * 3 | 0)));
    }
    if (l.kind && this.leaves(l)) { const q = this.stations.find(q => q.name === s.name); if (q && !q.shut) this.flight(v, q); }
  },
  flight(v, s) {                      // people leaving the city get on
    const stay = [], k = this.stations.indexOf(s); s.last = this.t;
    for (const i of s.wait) if (this.loc[i] === STREET && this.mode[i] === PLATFORM && this.state[i] <= BITTEN && !this.leg[i]) { if (s.port === 2 && this.choice[i] === 7) this.giveUp(i, s, 'The soldiers let nobody with a bite on board'); else if (v.riders.length < v.room) { this.note(i, `Gets on a ${this.kindOf(this.w.lines[v.l])} at ${s.name}`); this.board(i, v, OUT); } else stay.push(i); }
    s.wait = stay; s.left = stay.length; if (stay.length > 50 && this.w.lines[v.l].kind !== 3) this.once('full' + k, 'mark', `${s.port ? s.port === 2 ? 'Rescue boat' : 'Ferry' : 'Train'} full at ${s.name}, ${stay.length.toLocaleString('en')} people left waiting`, s.x, s.y);
  },
  /* ---------------- zombies on board ---------------- */
  turnsAboard(i) {                    // called when passenger i has just turned
    const v = this.on[i], l = this.w.lines[v.l], kind = this.kindOf(l), s = l.stops[Math.min(v.k, l.stops.length - 1)]; v.riders = v.riders.filter(k => k !== i && this.on[k] === v && this.loc[k] === VEHICLE); v.zeds.push(i); this.loc[i] = VEHICLE; this.wait[i] = this.runsT + 3;
    if (!v.sick && l.kind === 1 && v.k >= l.stops.length) { const T = Math.max(this.runsT, v.t0); v.s1 = Math.min(v.s1, this.w.runs([0, v.s0, v.s1, v.t0, v.t1], T) + 150); v.s0 = v.s1; v.t0 = T; v.t1 = T + 40; v.fresh = false; v.s0 -= .01; }      // the driver brakes
    if (!v.sick) { v.sick = true; this.infested++; if (v.riders.length) this.log(this.infested > 1 ? 'mark2' : 'alert', `${this.name[i]} turns on ${l.kind ? 'a ' + kind : l.name.replace('Tram', 'tram')} with ${v.riders.length} people on board, next stop ${s.name}`, s.x, s.y); }
    for (const k of v.riders) { this.aware[k] = 1; this.plan[k] = null; this.saw[k] = this.t; if (this.r() < .7) this.discover(k, Z.BITE, `Sees ${this.name[i]} turn on the ${kind}`); }
  },
  maul(v, T) {                        // no way out before the next stop: everybody on board is within reach
    v.zeds = v.zeds.filter(z => this.state[z] === ZOMBIE && this.on[z] === v);
    for (const z of v.zeds) {
      if (this.wait[z] > T) continue; const R = v.riders.filter(i => this.on[i] === v && this.loc[i] === VEHICLE && this.state[i] <= BITTEN), fresh = R.filter(i => this.state[i] === HUMAN); if (!R.length) return;
      const h = this.pick(fresh.length ? fresh : R); this.attack(z, h, v, Math.min(3, R.length / 10)); if (this.state[z] === ZOMBIE) this.wait[z] = T + Math.min(12, Math.max(5, this.wait[z] - this.t));
    }
  },
  burst(v, l, s, t) {                 // the doors open: the living run, the zombies come after them, and this stop is no longer safe
    const kind = this.kindOf(l), n = this.w.nodeAt(s.x, s.y), zeds = v.zeds.filter(z => this.state[z] === ZOMBIE && this.on[z] === v), R = v.riders; v.zeds = []; v.riders = []; v.end = t + 1800;
    this.emit(s.x, s.y, 130, 120); this.avoid.set(s.name, this.t + 1800); const first = l.kind ? this.stations.find(q => q.name === s.name) : null; if (first && zeds.length) first.shut = true;
    if (l.kind === 1 && l.out && zeds.length && !this.blocked.has(l.name)) { this.blocked.set(l.name, { x: s.x, y: s.y, t: this.t }); this.log('alert', `${l.name}: zombies on board, the train is stopped and blocks the line. No train gets out that way`, s.x, s.y); }
    for (const z of zeds) { this.on[z] = null; this.leg[z] = null; this.goOut(z, n, this.w.nx[n], this.w.ny[n]); this.mode[z] = WANDER; this.target[z] = -1; this.wait[z] = this.t + 2; this.stim[z] = this.t; }
    for (const i of R) { this.on[i] = null; this.leg[i] = null; const down = this.mode[i] === DOWN; this.goOut(i, n, this.w.nx[n], this.w.ny[n]); this.aware[i] = 1; this.plan[i] = null; if (!down) { this.mode[i] = TRAVEL; this.note(i, `Runs out of the ${kind} at ${s.name}`); this.act2(i); } }
    if (zeds.length) { this.noises.push({ x: s.x, y: s.y, t: this.t }); if (this.noises.length > 160) this.noises.shift(); this.log('mark2', `${zeds.length === 1 ? 'A zombie comes' : zeds.length + ' zombies come'} out of a ${kind} at ${s.name}`, s.x, s.y); }
  },
  stopsCare() {                       // once a minute: those who have waited too long, or whose line has stopped
    for (const [name, q] of this.blocked) if (this.t - q.t > 43200 && this.t % 3600 === 0 && !this.zNear(q.x, q.y)) { this.blocked.delete(name); this.log('mark', `${name}: the track is clear again`, q.x, q.y); }
    for (const l of this.w.lines) { const g = this.gap(l); l.stops.forEach((s, k) => { if (!this.waits[l.id][k].length) return; const list = this.waiting(l.id, k), stay = []; for (const i of list) if (!g || this.skips(s) || this.t - this.wait[i] > 2400 + g) this.unboard(i); else stay.push(i); this.waits[l.id][k] = stay; }); }
  },
});
})(typeof self !== 'undefined' ? self : this);
