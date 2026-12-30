/* Cars, buses, trains and the flight from the city; methods added to ZSim.Sim.
   Cars: a queue model. Each road link holds a limited number of cars and lets a limited number out per second, and a
   car can only leave when the next link has room. Jams, and their spread backwards, follow from that. */
(function (root) {
'use strict';
const node = typeof module !== 'undefined' && module.exports, Z = node ? require('./sim.js') : root.ZSim;
const { INSIDE, STREET, AWAY, VEHICLE, HUMAN, BITTEN, ZOMBIE, TRAVEL, LINGER, DOWN, PLATFORM, GATE, ESCAPE, HIDE } = Z;
const DAY = Z.DAY, BYCAR = 1, BYTRAIN = 2, ONFOOT = 3, FAR = 1100, JAM = 7.5;

Object.assign(Z.Sim.prototype, {
  setupTraffic() {
    const w = this.w, n = w.links.length;
    this.lane = Array.from({ length: n }, () => []);                  // cars on each link, first in first out
    this.yard = Array.from({ length: n }, () => []);                  // cars waiting to pull out into it
    this.part = this.o.density / 100; this.caps = Float32Array.from(w.links, l => Math.max(2, w.cap[l.id] * this.part ** .75)); this.jamGap = JAM / this.part ** .75;      // fewer people simulated: roads shrink along, so that jams stay the same
    this.due = new Float64Array(n); this.seen = new Float64Array(n); this.carT = 0; this.stalled = new Map();      // due: when a road next needs a look; stalled: roads whose first car waits for room in this one
    this.credit = new Float32Array(n); this.wreck = new Uint16Array(n); this.onRoad = []; this.isOn = new Uint8Array(n);
    this.across = new Uint8Array(n); this.sealed = new Uint8Array(n); this.army = null; w.shutVar(false); this.barrier = new Uint8Array(n); this.crashes = 0;      // cars lying across the road; roads cut by a street barricade
    this.cars = 0; this.wrecks = []; this.veh = new Array(this.N).fill(null); this.way = new Uint8Array(this.N); this.packed = new Uint8Array(this.N);
    this.rides = new Map(); this.departs = new Map(); this.exitAt = -1e9; this.exitT = null;
    this.out = { car: 0, train: 0, foot: 0, bitten: 0, boat: 0, rescued: 0 }; this.gFlee = new Uint8Array(this.homes); this.gCar = new Uint8Array(this.homes);
    for (let g = 0; g < this.homes; g++) this.gCar[g] = this.r() * 100 < this.o.cars * (this.gPeople[g].length > 1 ? 1.2 : .8) ? 1 : 0;
    this.stations = w.d.stations.map(s => ({ name: s.name.replace(/^Nice - CP$/, 'Nice CP'), x: s.x, y: s.y, node: w.nodeAt(s.x, s.y), wait: [], last: -1e9, shut: false, left: 0, main: w.place.main.test(s.name) }));      // the others are on the small Chemins de fer de Provence line
  },
  hasCar(i) { return this.grp[i] >= 0 ? this.gCar[this.grp[i]] === 1 : this.fate[i] * 100 < this.o.cars; },

  /* ---------------- everyday trips ---------------- */
  /* Longer trips go by car or by bus and tram. Returns true if this one does. `x, y`: where it starts. */
  vehicle(i, dest, x, y) {
    if (this.choice[i] === ESCAPE && dest === GATE) return false;
    const w = this.w, n = this.destNode(dest);
    if (dest !== GATE && (w.nx[n] - x) ** 2 + (w.ny[n] - y) ** 2 < FAR * FAR) return false;
    if (this.hasCar(i) && this.way[i] !== BYTRAIN && (dest === GATE || this.loc[i] === AWAY || this.aware[i] || this.r() < .28) && (!this.aware[i] || this.loc[i] === INSIDE) && this.startCar([i], dest, w.nodeAt(x, y))) return true;
    if (this.byLine(i, dest, x, y)) return true; if (this.t > this.busEnd) return false; if (this.army && w.cutOff(w.nodeAt(x, y), n)) return false;
    this.ride(i, dest, x, y); return true;
  },
  ride(i, dest, x, y) {               // bus or tram: not drawn, people reappear at the other end
    if (this.army && this.w.cutOff(this.w.nodeAt(x, y), this.destNode(dest))) { if (this.loc[i] === STREET || this.loc[i] === INSIDE) this.strand(i); return; }
    const w = this.w, n = dest === GATE ? -1 : this.destNode(dest), d = n < 0 ? 4000 : Math.hypot(w.nx[n] - x, w.ny[n] - y), m = Math.floor(this.t / 60) + 5 + Math.ceil(d / 260);
    this.leave(i); this.loc[i] = VEHICLE; this.veh[i] = null; this.dest[i] = dest; this.mode[i] = TRAVEL; this.x[i] = this.px[i] = x; this.y[i] = this.py[i] = y;
    const q = this.rides.get(m); q ? q.push(i) : this.rides.set(m, [i]);
    if (this.diaries.has(i)) this.note(i, dest === GATE ? 'Takes the train out of the city' : 'Takes the bus');
  },
  alight(i) {
    if (this.loc[i] !== VEHICLE || this.veh[i] || this.state[i] > BITTEN) return;
    if (this.dest[i] === GATE || this.dest[i] === -1) return this.goAway(i);
    const n = this.destNode(this.dest[i]); this.goOut(i, n, this.w.nx[n], this.w.ny[n]); this.mode[i] = TRAVEL;
    if (this.aware[i] && !this.errand[i]) this.act2(i);
  },

  /* ---------------- cars ---------------- */
  roadsTo(z) {
    if (z !== GATE) return this.w.carTo(z);
    if (!this.exitT || (this.t - this.exitAt >= (this.panic && this.cars > 300 * this.part ? 300 : 7200) && this.cars)) {                  // drivers follow the news: jams count
      const goals = this.w.links.filter(l => l.exit && !this.sealed[l.id]).map(l => l.id);
      this.exitT = this.w.drive(goals, l => { const c = this.lane[l.id].length; return l.len / l.speed + 4 + (this.closed(l.id) ? 1e5 : 0) + (c > .35 * this.caps[l.id] ? .8 * c / this.flow(l) : 0); }); this.exitAt = this.t;
    }
    return this.exitT;
  },
  flow(l) { return l.flow * this.part * Math.max(.25, 1 - .4 * this.wreck[l.id] / l.lanes); },
  /* nothing gets through: enough crashed cars across the lanes, or a street barricade */
  closed(l) { return this.barrier[l] === 1 || this.sealed[l] === 1 || (this.across[l] > 0 && this.across[l] * 1.4 >= this.w.links[l].lanes); },
  room(l) { return Math.max(1.5, this.caps[l] - Math.min(this.wreck[l], this.caps[l] / 2)); },
  startCar(people, dest, from, entry = -1) {
    const w = this.w, to = dest === GATE ? GATE : w.zone[this.destNode(dest)], T = this.roadsTo(to); let l = entry, bt = Infinity;
    if (l < 0) for (const k of w.linkOf.get(w.carNode[from]) || []) if (T.time[k] < bt && !this.closed(k)) { bt = T.time[k]; l = k; }
    if (l < 0 || T.next[l] === -2) return false;
    const c = { people: people.slice(), dest, to, link: l, ready: 0, moved: this.t, seed: people[0] }, L = w.links[l];
    for (const p of people) { this.leave(p); this.loc[p] = VEHICLE; this.veh[p] = c; this.dest[p] = dest; this.mode[p] = TRAVEL; this.errand[p] = 0; this.x[p] = this.px[p] = L.x; this.y[p] = this.py[p] = L.y; if (this.diaries.has(p)) this.note(p, dest === GATE && this.aware[p] ? 'Drives off, trying to leave the city' : 'Drives off'); }
    this.cars++; this.yard[l].push(c); this.wakeLink(l); this.due[l] = 0; return true;
  },
  wakeLink(l) { if (!this.isOn[l]) { this.isOn[l] = 1; this.onRoad.push(l); } },
  onto(c, l, t) {
    const L = this.w.links[l]; c.link = l; c.ready = t + L.len / L.speed; c.moved = this.t; c.past = false; if (this.lane[l].push(c) === 1) this.due[l] = 0; this.wakeLink(l);
    for (const p of c.people) { this.x[p] = this.px[p] = L.x; this.y[p] = this.py[p] = L.y; }
  },
  freed(l) { this.due[l] = 0; const q = this.stalled.get(l); if (q) { this.stalled.delete(l); for (const k of q) this.due[k] = 0; } },      // a car left this road: those waiting for the room can go
  moveCars(h) {                       // h seconds of traffic
    this.rail(h);
    if (!this.cars) return;
    const links = this.w.links, on = this.onRoad, t = this.t, m = on.length, s0 = this.r() * m | 0, ct = this.carT += h, { due, seen, credit } = this;
    for (let k = 0; k < m; k++) {
      const l = on[(k + s0) % m]; if (due[l] > t) continue;                                          // nothing can move here yet
      const L = links[l], q = this.lane[l], f = this.flow(L), e = Math.min(60, ct - seen[l]); let next = 0; seen[l] = ct;
      credit[l] = Math.min(credit[l] + f * e, Math.max(1, f * h));
      while (q.length && credit[l] >= 1) {
        const c = q[0]; if (c.ready > t) { next = c.ready; break; }
        if (!c.past && this.closed(l)) {                                                            // the way ahead is cut: turns round, one car after the other
          const back = L.back; if (back < 0 || t - c.moved < 20 || this.lane[back].length >= this.room(back)) { next = t + 15; break; }
          q.shift(); this.freed(l); credit[l]--; this.onto(c, back, t); c.past = true; continue;
        }
        const T = L.exit && c.to === GATE ? null : this.roadsTo(c.to), held = t - c.moved; let go = T ? T.next[l] : -1;
        const cut = go >= 0 && this.closed(go);
        if (go >= 0 && (cut || (held > 45 && this.lane[go].length >= this.room(go)))) {                  // blocked: try another street that still leads there
          let bt = T.time[go] + (cut ? 1500 : 240); for (const k2 of this.w.linkFrom.get(L.b) || []) if (k2 !== go && links[k2].b !== L.a && !links[k2].exit && !this.closed(k2) && this.lane[k2].length < this.room(k2) * .8 && T.time[k2] < bt) { bt = T.time[k2]; go = k2; }
        }
        if (go >= 0 && this.closed(go)) { next = t + 20; break; }
        if (go >= 0 && this.lane[go].length >= this.room(go) && !(held > 420 && this.r() < .004 * e)) {      // no room ahead; after a long wait someone squeezes through
          const w = this.stalled.get(go); if (!w) this.stalled.set(go, [l]); else if (!w.includes(l)) w.push(l);
          next = held < 45 ? t + 46 - held : t + 20; break;
        }
        q.shift(); this.freed(l); credit[l]--;
        if (go >= 0) this.onto(c, go, c.ready > t - h ? c.ready : t); else this.park(c, L, go);
      }
      const y = this.yard[l];
      if (y.length) {
        let k2 = Math.ceil(h / 5); const shut = this.closed(l), room = this.room(l);
        while (y.length && k2-- > 0 && q.length < room && !shut) this.onto(y.shift(), l, t - this.r() * h);
        if (y.length && !shut && q.length < room) next = 0;
      }
      due[l] = next;
    }
    for (let k = on.length - 1; k >= 0; k--) { const l = on[k]; if (!this.lane[l].length && !this.yard[l].length) { this.isOn[l] = 0; on[k] = on[on.length - 1]; on.pop(); } }
  },
  park(c, L, go) {
    this.cars--; const w = this.w;
    for (const p of c.people) {
      this.veh[p] = null; if (this.loc[p] !== VEHICLE) continue;
      if (L.exit && c.to === GATE) { this.goAway(p); continue; }
      if (c.to === GATE && this.way[p] === BYCAR) { this.way[p] = 0; this.packed[p] = 2; }
      const n = this.off(L.b) ? L.b : w.nodeAt(w.nx[L.b], w.ny[L.b]);
      this.goOut(p, n, w.nx[n], w.ny[n]); this.mode[p] = TRAVEL; this.dest[p] = c.dest;
      if (this.aware[p]) this.act2(p);
    }
  },
  off(n) { return this.w.off[n + 1] > this.w.off[n]; },
  /* where the k-th car on a link stands: metres from the start of the link */
  carAt(l, k, now) { const L = this.w.links[l], c = this.lane[l][k], room = this.lane[l].length > this.caps[l] ? L.len * L.lanes / this.lane[l].length : this.jamGap; return Math.max(0, Math.min(L.len - (k / L.lanes | 0) * room - 2, (now - c.ready) * L.speed + L.len)); },
  along(L, s) {                       // point and heading s metres along a link
    const w = this.w, N = L.nodes;
    for (let k = 1; k < N.length; k++) {
      const ax = w.nx[N[k - 1]], ay = w.ny[N[k - 1]], dx = w.nx[N[k]] - ax, dy = w.ny[N[k]] - ay, d = Math.hypot(dx, dy) || .01;
      if (s <= d || k === N.length - 1) { const u = Math.min(1, s / d); return [ax + dx * u, ay + dy * u, dx / d, dy / d, N[k - 1], w.nz[N[k - 1]] + (w.nz[N[k]] - w.nz[N[k - 1]]) * u]; }
      s -= d;
    }
  },
  /* everyone out; the car stays where it is and blocks part of the road */
  bail(c, why, crash = 0) {
    const w = this.w, l = c.link, L = w.links[l], k = this.lane[l].indexOf(c), y = this.yard[l].indexOf(c); let p = [L.x, L.y, 1, 0, L.a, 0];
    if (k >= 0) { p = this.along(L, this.carAt(l, k, this.t)); this.lane[l].splice(k, 1); this.freed(l); this.wreck[l]++; this.wrecks.push([p[0], p[1], p[2], p[3], c.seed, p[5], crash]); if (this.wrecks.length > 6000) this.wrecks.shift(); this.once('wreck', 'mark', 'First car left standing in the road', p[0], p[1]); }
    else if (y >= 0) this.yard[l].splice(y, 1);
    this.cars--; const n = w.nodeAt(p[0], p[1]);
    for (const i of c.people) {
      this.veh[i] = null; if (this.loc[i] !== VEHICLE) continue;
      const down = this.mode[i] === DOWN; this.goOut(i, n, p[0], p[1]); this.note(i, why); this.dest[i] = c.dest;
      this.mode[i] = down ? DOWN : TRAVEL; if (this.way[i] === BYCAR) this.way[i] = 0; this.packed[i] = 2;                       // no car any more
    }
    return c.people;
  },
  crash(c, k) {                       // swerves for a zombie and ends up across the road
    const l = c.link, L = this.w.links[l], q = this.lane[l], s = this.carAt(l, k, this.t), p = this.along(L, s);
    for (let j = 0; j < k; j++) q[j].past = true;                                                // already beyond this point
    this.across[l]++; if (L.lanes === 1 && L.back >= 0) { this.across[L.back]++; const r = this.lane[L.back]; for (let j = 0; j < r.length; j++) if (this.carAt(L.back, j, this.t) > L.len - s) r[j].past = true; }      // a narrow road is cut both ways
    this.due.fill(0); this.crashes++; this.exitAt = Math.min(this.exitAt, this.t - 240); this.emit(p[0], p[1], 150, 120); this.once('crash', 'mark', 'First car crash, the car blocks the road', p[0], p[1]);
    return this.bail(c, 'Swerves for a zombie and crashes, leaves the car', 1);
  },
  barriers() {                        // once a minute: which roads are cut by a street barricade
    let cut = 0; this.barrier.fill(0);
    for (const b of this.walls) if (b.s >= 10) { if (!b.links) b.links = this.w.linksOver(b.from, b.to); for (const l of b.links) { this.barrier[l] = 1; cut += (l + 1) * 7919 % 1000003; } }
    if (cut !== this.cut) { this.cut = cut; this.due.fill(0); }
  },
  siege(dt) {                         // zombies in the road make drivers crash, and reach cars that cannot move
    if (!this.cars || !this.count[ZOMBIE]) return;
    for (const l of this.onRoad.slice()) {
      const L = this.w.links[l], q = this.lane[l]; if (!q.length || !this.zNear(L.x, L.y) || !this.beset(l)) continue;
      for (let k = q.length - 1; k >= 0; k--) {
        const c = q[k]; if (!c) continue; const still = this.t - c.moved >= 30 && c.ready <= this.t; if (!still && c.ready <= this.t) continue;
        const p = this.along(L, this.carAt(l, k, this.t)), cell = this.cell(p[0], p[1]), n = this.cn[cell];
        if (!n) continue;
        if (!still) {
          if (this.over(Math.min(.12, .015 * n / this.part), dt)) for (const i of this.crash(c, k)) if (this.loc[i] === STREET && this.state[i] <= BITTEN && this.mode[i] !== DOWN) { this.aware[i] = 1; this.plan[i] = null; this.saw[i] = this.t; this.act2(i); }
          continue;
        }
        if (!this.over(.012 * Math.min(8, n), dt / 15)) continue;
        let z = this.cz[cell]; while (z >= 0 && (this.state[z] !== ZOMBIE || this.loc[z] !== STREET)) z = this.clink[z];
        const h = this.pick(c.people);
        if (z >= 0) { this.once('siege', 'bite', 'Zombies break into a car stuck in traffic', p[0], p[1]); this.attack(z, h, true); }
        for (const i of this.bail(c, 'Zombies at the windows, abandons the car')) if (this.state[i] <= BITTEN && this.loc[i] === STREET && this.mode[i] !== DOWN) { this.aware[i] = 1; this.plan[i] = null; this.act2(i); }
      }
    }
  },
  /* How far the cars on a road are heard, in metres: 80 for one car, up to 140 for a busy road or a jam that sounds its
     horns. A calm queue only idles. Silent in tunnels. */
  rumble(l) {
    const q = this.lane[l]; if (!q.length) return 0;
    const n = q.length / this.part ** .75, jam = q[0].ready < this.t - 60 && !this.panic; return Math.min(140, (jam ? 25 : 70) + (jam ? 5 : 10) * Math.sqrt(n));
  },
  earshot(l) {                        // the points of a road its noise comes from, about every 30 m
    const w = this.w, L = w.links[l], o = []; for (const v of L.nodes) if (w.nz[v] > -2.5 && !o.some(u => (w.nx[u] - w.nx[v]) ** 2 + (w.ny[u] - w.ny[v]) ** 2 < 900)) o.push(v); return L.loud = o;
  },
  beset(l) {                          // any zombie in the squares this road runs through?
    const L = this.w.links[l]; if (!L.cells) { const s = new Set(); for (let d = 0; d <= L.len; d += 3) { const p = this.along(L, d); s.add(this.cell(p[0], p[1])); } L.cells = Int32Array.from(s); }
    for (const c of L.cells) if (this.cn[c]) return true; return false;
  },
  patience() {                        // once a minute: some give up after a long time without moving
    if (!this.panic && !this.crashes && !this.walls.length) return;
    for (const l of this.onRoad.slice()) {
      const q = this.lane[l], y = this.yard[l], walk = c => { for (const i of this.bail(c, 'Gives up on the jam and walks')) if (this.loc[i] === STREET && this.mode[i] !== DOWN) { if (this.aware[i]) this.way[i] = ONFOOT; this.act2w(i); } };
      if (y.length && this.closed(l)) for (const c of y.slice()) if (this.r() < .2) walk(c);
      if (!q.length) continue;
      for (let k = q.length - 1; k >= 0; k--) { const c = q[k]; if ((this.panic || this.closed(l)) && this.t - c.moved > 1800 && this.r() < .012) walk(c); }
    }
  },

  /* ---------------- leaving the city ---------------- */
  act2w(i) { if (this.aware[i]) this.act2(i); },                    // those who know nothing just walk on to where they were going
  later(i, minutes) { const m = Math.floor(this.t / 60) + Math.max(1, Math.round(minutes)), q = this.departs.get(m); q ? q.push(i) : this.departs.set(m, [i]); },
  escape(i) {                         // by car, by train or on foot
    if (this.loc[i] !== INSIDE && this.loc[i] !== STREET) return;
    if (this.shutIn(i)) { if (this.way[i] !== Z.BYBOAT || !this.portFor(i)) { const s = this.stationFor(i), p = this.portFor(i); if (!s && !p) return this.strand(i); this.way[i] = s && (!p || Math.hypot(s.x - this.x[i], s.y - this.y[i]) < Math.hypot(p.x - this.x[i], p.y - this.y[i])) ? BYTRAIN : Z.BYBOAT; } }      // trains and boats are all that is left
    const home = this.atHome(i), b = this.bld[i], g = this.grp[i], w = this.w, danger = this.loc[i] === INSIDE && this.zIn[b] > 0;
    if (!this.packed[i] && this.loc[i] === INSIDE && !danger) { this.packed[i] = 1; this.note(i, 'Packs to leave the city'); return this.later(i, (home ? 14 : 4) * Math.exp(this.norm(0, .7))); }
    if (this.packed[i] < 2 && !home && this.home[i] >= 0 && this.kind[i] === 0 && this.hasCar(i) && this.fate[i] < .8 && !danger && this.way[i] !== BYTRAIN && this.way[i] !== Z.BYBOAT) { if (this.dest[i] !== this.home[i] || this.loc[i] === INSIDE) this.note(i, 'Goes home first, for the family and the car'); return this.send(i, this.home[i]); }
    const party = home ? this.gPeople[g].filter(k => k === i || (this.state[k] <= BITTEN && this.atHome(k) && !this.forced[k] && this.mode[k] !== DOWN && !this.errand[k])) : [i];
    if (!this.way[i]) {
      const s = this.stationFor(i), sd = s ? Math.hypot(s.x - this.x[i], s.y - this.y[i]) : Infinity, p = this.portFor(i), pd = p ? Math.hypot(p.x - this.x[i], p.y - this.y[i]) : Infinity, d = Math.min(sd, pd);
      this.way[i] = this.packed[i] < 2 && this.hasCar(i) && (home || g < 0) ? BYCAR : d < 4500 && this.r() < .9 - d / 9000 ? pd < sd ? Z.BYBOAT : BYTRAIN : ONFOOT;
    }
    const way = this.way[i];
    for (const k of party) { if (!this.aware[k]) { this.aware[k] = 1; this.plan[k] = null; this.saw[k] = this.t; } this.choice[k] = ESCAPE; this.way[k] = way; this.packed[k] = Math.max(1, this.packed[k]); if (home) { const q = Math.min(3, this.stock(k)); this.add(k, -q); this.carry[k] += q; } }
    if (way === BYCAR) { if (this.startCar(party, GATE, this.loc[i] === INSIDE ? w.d.buildings[b].d[0] : this.node[i])) return; for (const k of party) this.way[k] = ONFOOT; }
    if (this.way[i] === BYTRAIN) { const s = this.stationFor(i); if (s) { for (const k of party) { this.note(k, `Heads for the station ${s.name}`); this.send(k, -10 - s.node); } return; } for (const k of party) this.way[k] = ONFOOT; }
    if (this.way[i] === Z.BYBOAT) { const s = this.portFor(i); if (s) { for (const k of party) { this.note(k, `Hopes for a boat, heads for ${s.name}`); this.send(k, -10 - s.node); } return; } for (const k of party) this.way[k] = ONFOOT; }
    for (const k of party) { this.note(k, 'Sets off on foot to leave the city'); this.send(k, GATE); }
  },
  stationFor(i) { let best = null, bd = Infinity; for (const s of this.stations) { if (s.port || s.shut || !s.lines || !this.o.trains || (this.army && this.w.cutOff(this.w.nodeAt(this.x[i], this.y[i]), s.node))) continue; const d = (s.main ? 1 : 6) * (s.x - this.x[i]) ** 2 + (s.y - this.y[i]) ** 2; if (d < bd) { bd = d; best = s; } } return best; },
  joinPlatform(i) {
    this.leg[i] = null; const sea = this.way[i] === Z.BYBOAT, s = this.stations.find(q => q.node === this.node[i] && q.lines && !!q.port === sea) || (sea ? this.portFor(i) : this.stationFor(i)); if (!s || s.shut) { this.way[i] = ONFOOT; return this.escape(i); }
    let a = this.r() * 6.283; const d = Math.sqrt(this.r()) * Math.min(60, 6 + Math.sqrt(s.wait.length) * (s.port ? 1.3 : .9)); if (s.port) { const q = (s.port === 1 ? this.w.quays : this.w.beaches).find(q => q.name === s.name), u = q.end ? q.u : q.x - s.x, v = q.end ? q.v : q.y - s.y; if (Math.cos(a) * u + Math.sin(a) * v > 0) a += Math.PI; }      // on the land side
    const x = this.w.nx[s.node] + Math.cos(a) * d, y = this.w.ny[s.node] + Math.sin(a) * d;
    if (this.w.open(x, y)) { this.x[i] = x; this.y[i] = y; }
    this.mode[i] = PLATFORM; this.wait[i] = this.t; s.wait.push(i); this.note(i, `Waits for a ${s.port ? 'boat' : 'train'} at ${s.name}`);
  },
  /* The army closes every way out of the region: nobody drives or walks across, in either direction. Who is already on a bridge gets over. The Var bridges are
     sealed for good; the barricades on land are held by soldiers and can fall to zombies like any other. */
  closeVar() {
    const w = this.w, named = []; w.shutVar(true); this.army = []; for (const l of w.shutL) { this.sealed[l] = 1; for (const c of this.lane[l]) c.past = true; }
    const known = [[-5700, -3672, 'Pont Napoléon III'], [-5950, -3258, 'the motorway bridge'], [-6690, 15, 'the M6202 bis bridge']], label = (s, n) => { if (!n || named.some(q => (q.n === n || !n) && Math.hypot(q.x - s.x, q.y - s.y) < 900)) return ''; named.push({ n, x: s.x, y: s.y }); return n; };
    const own = this.gar0 + this.townGar.lastIndexOf(0) + 1; let next = this.gar0;                       // the soldiers kept for these barricades
    for (const [a, b, c, road] of [...w.varWays, ...w.ring]) {
      const land = road !== undefined, s = w.bar(a, b, Math.max(3, Z.ROAD[c][0] / 2 + 1.5)), old = this.wallsBy(s.x, s.y).find(q => q.sealed === !land && Math.hypot(q.x - s.x, q.y - s.y) < 3); if (old) continue;
      const k = land ? null : known.find(q => Math.hypot(q[0] - s.x, q[1] - s.y) < 300), name = label(s, land ? road : k ? k[2] : 'a bridge over the Var'), h = (w.nz[a] + w.nz[b]) / 2;
      const q = Object.assign({ site: s, s: 100, h, t: this.t + 400 * DAY, done: true, safe: land ? b : a, sealed: !land, ring: land, army: true }, s); if (land) q.hold = b; this.addWall(q); if (!land || c <= 5) this.army.push({ ...s, s: 100, h, name });
      if (land) for (let m = c <= 5 ? 4 : 1; m > 0 && next < own; m--) { const i = next++; if (this.state[i] !== HUMAN) continue; this.goOut(i, b, w.nx[b], w.ny[b]); this.aware[i] = 1; this.mode[i] = Z.PATROL; this.dest[i] = b; this.post[i] = q; this.guards.add(i); this.place(i); }
    }
    this.exitT = null; this.due.fill(0); this.detour.clear();
    for (const i of this.street) if (this.state[i] <= BITTEN && this.dest[i] === GATE && this.diaries.has(i)) this.note(i, 'Hears that every road out of the city is closed');
    const b = this.army[0]; this.log('alert', `The army closes every road out ${w.place.closed ? 'of Nice: ' + w.place.closed : 'of the region'}`, b && b.x, b && b.y);
  },
  trains() {                          // once a minute
    const m = this.t / 60;
    this.stations.forEach((s, k) => {
      const zeds = this.cn ? this.crowdAt(s.x, s.y) : 0;
      if (s.wait.length > 20 && m % 2 === 0) this.emit(s.x, s.y, Math.min(110, 12 + 3 * Math.sqrt(s.wait.length)), 130);        // the crowd is loud
      const were = s.lines; s.lines = this.w.lines.filter(l => l.kind && this.leaves(l) && l.stops.some(q => q.name === s.name && !this.skips(q))).length;
      if (were && !s.lines && s.wait.length) { for (const i of s.wait) if (this.loc[i] === STREET && this.mode[i] === PLATFORM) this.giveUp(i, s, `No ${s.port ? 'boat' : 'train'} leaves from ${s.name} any more`); s.wait = []; }
      if (!s.shut && zeds > 6) { s.shut = true; this.log('mark', s.port ? s.port === 2 ? `Zombies at the pontoon of ${s.name}: the rescue is interrupted there` : `Zombies at the ${s.name.replace('Port', 'port')}: no boat leaves` : `Zombies at the station ${s.name}: trains no longer stop`, s.x, s.y); for (const i of s.wait) if (this.loc[i] === STREET && this.mode[i] === PLATFORM) this.giveUp(i, s, 'Zombies are here, gives up waiting'); s.wait = []; }
      else if (s.shut && !zeds && this.r() < .01) s.shut = false;
      for (const i of s.wait) if (this.mode[i] === PLATFORM && this.loc[i] === STREET && !this.leg[i] && this.t - this.wait[i] > 7200 && this.r() < .15) if (s.port) { if (s.port === 2 || !this.o.trains || this.r() < .5) this.giveUp(i, s, 'Gives up on the boats'); } else { this.way[i] = ONFOOT; this.mode[i] = TRAVEL; this.note(i, 'Gives up on the train'); this.act2(i); }
    });
  },
  transport() {                       // once a minute
    const m = this.t / 60, r = this.rides.get(m), d = this.departs.get(m);
    if (r) { this.rides.delete(m); for (const i of r) this.alight(i); }
    if (d) { this.departs.delete(m); for (const i of d) if (this.state[i] <= BITTEN && this.choice[i] === ESCAPE && this.loc[i] === INSIDE && this.mode[i] !== DOWN) this.escape(i); }
    this.barriers(); this.trains(); this.harbour(); this.rescue(); this.stopsCare(); this.patience();
  },
  traffic() {                         // figures for the panel
    let stuck = 0, waiting = 0; for (const l of this.onRoad) { for (const c of this.lane[l]) if (this.t - c.moved > 180) stuck++; waiting += this.yard[l].length; }
    return { cars: this.cars, stuck: stuck + waiting, platform: this.stations.map(s => [s.name, s.wait.length, s.shut]), out: this.out, aboard: this.aboard, infested: this.infested, wrecks: this.wrecks.length, crashes: this.crashes };
  },
});
Object.assign(Z, { BYCAR, BYTRAIN, ONFOOT });
if (node) module.exports = Z;
})(typeof self !== 'undefined' ? self : this);
