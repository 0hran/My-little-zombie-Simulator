/* The other macro-regions, as counts only, and the change from one region to another.
   Detailed: one region, js/sim.js. All others: a handful of numbers that move every ten minutes. Their rates were fitted to what the detailed
   simulation does by itself in Nice (tests/regions.js compares the two); they are approximations, and nothing in them aims at an outcome. */
(function (root) {
'use strict';
const node = typeof module !== 'undefined' && module.exports, Z = node ? require('./sim.js') : root.ZSim, PLACES = Z.PLACES = node ? require('./places.js') : root.ZPlaces;
const { HUMAN, BITTEN, ZOMBIE, DEAD, INSIDE, STREET, AWAY, DAY, GATE, WANDER, LINGER, HIDE } = Z, H = 3600, TICK = 600;

/* bites an hour by one zombie while nobody knows, with everyone simulated; how that changes with the share simulated; hours until most people are inside; share of
   zombies at which they get in each other's way; bites an hour afterwards; zombies killed an hour in the first five hours after the alarm, and later */
const K = { bite: 43, dense: .11, hide: .485, crowd: .046, indoors: .143, hunt: .87, later: .104 };
function rng(a) { return Object.assign(() => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }, { get: () => a, set: v => { a = v | 0; } }); }

class Regions {
  constructor(sim) {
    this.here = sim.w.place.id; this.t = sim.t; this.r = rng(sim.o.seed * 7919 + 17); this.all = {}; this.road = []; this.o = sim.o;
    for (const id in PLACES) this.all[id] = this.fresh(id);
    this.fit(sim);
  }
  static from(o, sim) { const g = Object.create(Regions.prototype); Object.assign(g, o); g.r = rng(0); g.r.set(o.seed); g.o = sim.o; return g; }
  save() { const { here, t, all, road } = this; return { here, t, all, road, seed: this.r.get() }; }
  fresh(id) {      // S healthy, B bitten, Z zombies, K died of the bite for good, D zombies destroyed, F starved, L left for good
    const n = Math.round(PLACES[id].folk * this.o.density / 100); return { id, N: n, S: n, B: 0, Z: 0, K: 0, D: 0, F: 0, L: 0, bites: 0, first: Infinity, second: Infinity, alarmAt: Infinity, closed: false, p: this.o.lethal / 100, from: null, spots: null, hist: [], marks: [], told: 0, luck: 1, mem: null };
  }
  fit(sim) { const q = this.all[this.here], n = sim.onMap(); q.S += n - q.N; q.N = n; }
  get begun() { return Object.values(this.all).some(q => q.bites > 0); }
  get warned() { return Object.values(this.all).some(q => q.alarmAt < this.t); }

  /* ---------------- chance ---------------- */
  norm() { return Math.sqrt(-2 * Math.log(1 - this.r())) * Math.cos(6.2832 * this.r()); }
  some(n, p) {                        // how many of n, each with chance p
    if (n <= 0 || p <= 0) return 0; if (p >= 1) return n; if (n < 60) { let k = 0; for (let i = 0; i < n; i++) if (this.r() < p) k++; return k; }
    if (n * p < 20) return Math.min(n, this.count(n * p)); return Math.max(0, Math.min(n, Math.round(n * p + Math.sqrt(n * p * (1 - p)) * this.norm())));
  }
  count(m) { if (m > 30) return Math.max(0, Math.round(m + Math.sqrt(m) * this.norm())); let k = 0, p = this.r(); const l = Math.exp(-m); while (p > l) { p *= this.r(); k++; } return k; }

  /* ---------------- every ten minutes ---------------- */
  tick(sim) {
    const t = sim.t; if (t <= this.t && t !== 0) return; let k = 0; this.o = sim.o;
    while (this.t < t && k++ < 1000) { this.t = Math.min(t, this.t + TICK); for (const id in this.all) if (id !== this.here) this.step(this.all[id], sim); }
    this.watch(sim); this.travel(sim); sim.warnedBy = this.warned && !sim.panic;
  }
  step(q, sim) {
    const o = this.o, t = this.t, dt = TICK / H, part = o.density / 100, h = (t / H + 6) % 24, night = h >= 22 || h < 6, on = q.B + q.Z > 0;
    if (t % H === 0 && (q.bites || !q.hist.length)) q.hist.push(this.record(q));
    if (!on) return this.recover(q, t);
    const tau = (t - q.alarmAt) / H, known = tau >= 0, days = (t - q.first) / DAY, old = o.walkDays && days > o.walkDays ? .3 : 1;
    // how many people one zombie bites in an hour: many while nobody knows, few once most are indoors
    const v = o.runDays && days < Math.max(o.runDays, 1) * 3 ? o.runSpeed : o.zombieSpeed, how = Math.min(2.5, v / 4) * (o.blind === 0 ? 1.4 : 1) * old, wild = K.bite * part ** K.dense / (1 + q.Z / (K.crowd * q.N)), open = known ? wild * Math.exp(-tau / K.hide) + K.indoors : wild;
    const bites = Math.min(q.S, this.count(q.Z * open * how * (night ? .2 : 1) * (q.S / Math.max(1, q.N)) * dt));
    q.S -= bites; q.bites += bites; q.B += bites;
    // the bitten turn, or die for good; milder strains take over
    const turn = this.some(q.B, 1 - Math.exp(-dt * 60 / Math.max(.1, o.incubation))); q.p = o.lethal / 100 * Math.pow(Math.max(1, q.bites / part), -.4 * o.mutation); const gone = this.some(turn, q.p); q.B -= turn; q.K += gone; q.Z += turn - gone;
    // zombies killed: police and soldiers while there are many, later the ones that are found
    if (t % H === 0) q.luck = Math.exp(.7 * this.norm() - .245); const armed = !known || tau < .5 ? 0 : Math.min(1.5, (o.police + (q.closed ? o.soldiers : 0)) / 2600 * 2e4 * part / Math.max(2e4 * part, q.Z)), hit = o.kill / 100 * o.brain / 100;
    let lost = this.some(q.Z, 1 - Math.exp(-dt * hit * (.03 + armed * (tau < 5 ? K.hunt : K.later) * q.luck)));
    for (const life of [o.rot, o.starve]) if (life && days > life) lost += this.some(q.Z - lost, 1 - Math.exp(-dt / 24 / life * 2)); if (o.feud) lost += this.some(q.Z - lost, dt * (o.feud > 1 ? .02 : .002));
    q.Z -= lost; q.D += lost;
    this.events(q, sim); this.leave(q, dt, tau);
  }
  recover(q, t) { if (!q.bites) { q.S = q.N; return; } if (!q.over) { q.over = true; this.tell(q, 'No zombie is left. The survivors are counted.'); } }
  leave(q, dt, tau) {                 // people who get away for good, and the infected who reach a neighbour
    const o = this.o, share = tau > 0 && tau < 36 ? .005 * o.exodus / 20 * dt : 0; if (share) { const n = this.some(q.S, share); q.S -= n; q.L += n; if (q.S < q.N * (1 - o.exodus / 100)) q.L += 0; }
    const near = Object.keys(PLACES[q.id].near), one = () => near[this.r() * near.length | 0], sea = id => Z.PORTS[id] && Z.PORTS[q.id];
    if (o.rescue && sea(q.id) && q.alarmAt <= this.t && this.t >= q.first + o.rescue * DAY && q.Z) { const h = (this.t / H + 6) % 24; if (h >= 7 && h < 22) { const n = Math.min(this.some(q.S, .005 * dt), this.count(Z.PORTS[q.id].beaches.length * 900 * o.density / 100 * dt)); q.S -= n; q.L += n; if (!q.ships) { q.ships = true; this.tell(q, 'Ships start to rescue people from the beaches.'); } } }
    for (let n = this.some(q.Z, dt * .0004); n > 0; n--) { const to = one(); if (q.closed && !(o.swim && sea(to)) && this.r() > .1) continue; q.Z--; q.D++; this.road.push({ to, from: q.id, at: this.t + H * (2 + 6 * this.r()), by: 'foot' }); }
    if (o.incubation > 10 && q.B) for (let n = this.some(q.B, dt * .02 * (q.closed ? .3 : 1)); n > 0; n--) { const to = one(), k = this.r(); q.B--; q.K++; this.road.push({ to, from: q.id, at: this.t + H * (.5 + this.r()), by: sea(to) && k < .3 ? 'ferry' : k < .65 ? 'train' : 'car' }); }
  }
  /* What happens in the detailed region matters to its neighbours: zombies that walk off its edge, bitten people who got out. */
  watch(sim) {
    const near = PLACES[this.here].near, t = sim.t, wade = id => sim.o.swim && Z.PORTS[id] && Z.PORTS[this.here], side = (x, y) => { let best = null, bs = -Infinity; for (const id in near) { const [a, b] = near[id], d = (x * a + y * b) / Math.hypot(a, b) + 2500 * this.r(); if (d > bs) { bs = d; best = id; } } return best; };
    for (const [x, y, way, turnAt, sea] of sim.leavers.splice(0)) if (this.r() < .8) this.road.push({ to: sea || side(x, y), from: this.here, at: t + H * (way ? .4 + .8 * this.r() : 2 + 6 * this.r()), by: sea ? 'ferry' : way === 2 ? 'train' : way === 1 ? 'car' : 'foot' });
    if (t % H || !sim.count[ZOMBIE]) return;
    const E = sim.edges(), shut = sim.army ? .1 : 1;
    for (const i of sim.street.slice()) if (sim.state[i] === ZOMBIE) for (const id in near) { const [a, b] = near[id], l = Math.hypot(a, b), d = Math.max(0, E[id] - (sim.x[i] * a + sim.y[i] * b) / l); if (d < 8000 && this.r() < .01 * (wade(id) ? 1 : shut) * Math.exp(-d / 1000)) { sim.stray(i); this.road.push({ to: id, from: this.here, at: t + H * (2 + 6 * this.r()), by: 'foot' }); break; } }
  }
  travel(sim) {
    if (!this.road.length) return; const now = this.road.filter(a => a.at <= this.t); if (!now.length) return; this.road = this.road.filter(a => a.at > this.t);
    for (const a of now) {
      if (a.to === this.here) { sim.newcomer(a.from, a.by); continue; } const q = this.all[a.to]; q.from = q.from || a.from; q.by = q.by || a.by; q.over = false;
      if (a.by === 'foot' || a.by === 'adrift') q.Z++; else q.B++; q.N++; q.bites++; if (q.first === Infinity) { q.first = this.t; q.second = (Math.floor(this.t / DAY) + 1) * DAY; this.tell(q, a.by === 'train' || a.by === 'ferry' ? `A sick passenger has got off the ${a.by} from ${PLACES[a.from].title}.` : `A violent, injured person has come from the direction of ${PLACES[a.from].title}.`); }
    }
  }
  tell(q, text) { if (this.sim) this.sim.tweet('Other regions', `${PLACES[q.id].title}: ${text[0].toLowerCase() + text.slice(1)}`); }
  events(q) {
    const o = this.o, part = o.density / 100, n = q.bites, t = this.t;
    if (q.alarmAt === Infinity && n >= o.alarm * part * (this.warned ? .1 : 1) && n > 1) { q.alarmAt = t; this.tell(q, `The whole region is warned, ${n.toLocaleString('en')} people bitten. Everyone should stay at home.`); }
    if (o.army && !q.closed && n >= o.army * part) { q.closed = true; this.tell(q, 'The army closes every road out.'); }
    for (const m of [100, 1000, 1e4, 1e5]) if (n >= m && q.told < m) { q.told = m; if (m > 100) this.tell(q, `More than ${m.toLocaleString('en')} victims so far, about ${q.Z.toLocaleString('en')} zombies.`); }
    if (!q.S && !q.empty) { q.empty = true; this.tell(q, 'Nobody answers any more.'); } if (t % DAY === 0 && n) this.tell(q, `${this.victims(q).toLocaleString('en')} victims, ${q.Z.toLocaleString('en')} zombies.`);
  }
  record(q) { return { t: this.t, safe: q.S, street: 0, away: 0, bitten: q.B, zombies: q.Z, rotted: 0, wasted: 0, feuds: 0, dead: q.D, killed: q.K, lethal: q.p, starved: q.F, know: q.alarmAt <= this.t ? q.S : 0, hungry: 0, shelves: 0, police: 0, out: q.L }; }
  victims(q) { return q.bites + q.F; }
  list(sim) { return Object.values(this.all).map(q => q.id === this.here ? { id: q.id, victims: sim.bites + (sim.foreign ? 0 : sim.zero >= 0 ? 1 : 0) + sim.starved, zombies: sim.count[ZOMBIE], here: true } : { id: q.id, victims: this.victims(q), zombies: q.Z }); }
  attach(sim) { this.sim = sim; sim.reg = this; return this; }

  /* ---------------- from one region to another ---------------- */
  fold(sim) {                         // the detailed region becomes a few numbers, and what is needed to come back
    const q = this.all[this.here], h = sim.tally(); this.tick(sim);
    Object.assign(q, { S: h.safe + h.away, B: sim.count[BITTEN], Z: sim.count[ZOMBIE], K: sim.killed, D: h.dead, F: sim.starved, bites: sim.bites + (sim.foreign || sim.zero < 0 ? 0 : 1), second: sim.second, alarmAt: sim.panicAt, closed: !!sim.army, p: h.lethal, hist: sim.history.slice(), marks: [...sim.marks].filter(k => !k.startsWith('dz')), told: 1e6, over: !h.bitten && !h.zombies });
    q.first = q.bites ? Math.min(q.first, sim.firstAt === undefined ? sim.t : sim.firstAt) : Infinity;
    let left = 0; for (let i = 0; i < sim.people; i++) if (sim.state[i] === HUMAN && sim.loc[i] === AWAY && sim.aware[i] && sim.townOpen[sim.homeTown[i]]) left++; q.S -= left; q.L = left; q.N = q.S + q.B + q.Z + q.K + q.D + q.F + q.L;
    const W = sim.w, by = new Map(), at = i => { const z = W.zone[sim.loc[i] === INSIDE ? W.d.buildings[sim.bld[i]].d[0] : sim.node[i]]; by.set(z, (by.get(z) || 0) + 1); }; for (let i = 0; i < sim.N; i++) if (sim.state[i] === ZOMBIE || (sim.state[i] === BITTEN && sim.loc[i] !== AWAY)) at(i);
    q.spots = [...by].sort((a, b) => b[1] - a[1]).slice(0, 60).map(([z, n]) => [Math.round(W.mid[z][0]), Math.round(W.mid[z][1]), n]);      // where most of them were
    q.mem = { open: Array.from(sim.townOpen), fire: { ...sim.fire }, curfew: sim.curfew, noRail: sim.noRail, noTram: sim.noTram, noBoat: sim.noBoat, tramsKept: sim.tramsKept, police: sim.marks.has('police') };
  }
  move(sim) {                         // `sim` is the fresh engine of the region we go to
    const old = this.sim; this.here = sim.w.place.id; this.attach(sim); sim.takeOver(this, this.all[this.here], old); return this;
  }
}

Object.assign(Z.Sim.prototype, {
  onMap() { let n = 0; for (let i = 0; i < this.people; i++) if (this.townOpen[this.homeTown[i]]) n++; return n; },
  edges() {                           // how far the open part of the map reaches towards each neighbour
    const key = this.townOpen.join(''); if (this.w.reach && this.w.reach.key === key) return this.w.reach; const w = this.w, near = w.place.near, E = { key }; for (const id in near) E[id] = -Infinity;
    for (let v = 0; v < w.n; v++) if (this.townOpen[w.town[v]] && w.off[v + 1] > w.off[v] && w.doors[v].length) for (const id in near) { const [a, b] = near[id], d = (w.nx[v] * a + w.ny[v] * b) / Math.hypot(a, b); if (d > E[id]) E[id] = d; } return w.reach = E;
  },
  stray(i) { this.note(i, 'Wanders off to another region'); this.setState(i, DEAD); this.leave(i); this.loc[i] = AWAY; this.mode[i] = Z.DOWN; },
  /* The corner where someone from region `id` comes in: a station if by train, otherwise a street on that side. */
  doorTo(id, by) {
    const w = this.w, u = w.place.near[id] || [1, 0], l = Math.hypot(u[0], u[1]), side = (x, y) => (x * u[0] + y * u[1]) / l;
    if (by === 'train') { const s = this.stations.filter(s => s.main && !s.port && s.lines && !s.shut); if (s.length) return this.pick(s).node; }
    if (by === 'ferry' || by === 'adrift') { const s = this.stations.filter(s => s.port === 1 && !this.skips(s)); if (s.length) return this.pick(s).node; }
    const E = this.edges()[id] ?? 0, L = []; for (let k = 0; k < 400 && L.length < 12; k++) { const v = this.r() * w.n | 0; if (this.townOpen[w.town[v]] && w.doors[v].length && w.off[v + 1] > w.off[v] && side(w.nx[v], w.ny[v]) > E - 1500 - 20 * k) L.push(v); }
    return L.length ? this.pick(L) : w.nodeAt(0, 0);
  },
  rise(i, age = 0) {                  // person i is a zombie from now on, without having been bitten here
    this.setState(i, ZOMBIE); this.choice[i] = 0; this.errand[i] = 0; this.asleep[i] = 0; this.aware[i] = 0; this.plan[i] = null; this.leg[i] = null; this.way[i] = 0; this.packed[i] = 0; this.turnAt[i] = Infinity; this.mode[i] = WANDER; this.target[i] = -1; this.wait[i] = this.t + 2 + this.r() * 30; this.dest[i] = -1;
    this.step1[i] = this.next[i] = this.node[i]; this.born[i] = this.t - age; this.stim[i] = this.t - Math.min(age, 7200 * this.r()); this.fed[i] = this.t - age * this.r(); this.homely[i] = this.loc[i] === INSIDE ? 1 : 0;
  },
  mark0(i) { if (this.zero < 0) { this.zero = i; this.foreign = true; } if (this.firstAt === undefined) this.firstAt = this.t; if (this.second === Infinity) this.second = (Math.floor(this.t / DAY) + 1) * DAY; },
  newcomer(from, by) {                // someone infected arrives from another region
    let i = -1; for (let k = 0; k < 4000 && i < 0; k++) { const j = this.r() * this.people | 0; if (this.state[j] === HUMAN && this.loc[j] === AWAY && this.townOpen[this.homeTown[j]]) i = j; } if (i < 0) for (let j = 0; j < this.people && i < 0; j++) if (this.state[j] === HUMAN && this.loc[j] === AWAY && this.townOpen[this.homeTown[j]]) i = j; if (i < 0) return -1;
    const n = this.doorTo(from, by), w = this.w, name = Z.PLACES[from].title; this.goOut(i, n, w.nx[n], w.ny[n]); this.strain[i] = this.lethality(); this.arrivals = (this.arrivals || 0) + 1; this.bites++;
    if (by === 'foot' || by === 'adrift') this.rise(i); else { this.setState(i, BITTEN); this.aware[i] = 1; this.plan[i] = null; this.choice[i] = Z.HIDE; this.turnAt[i] = this.t + this.o.incubation * 60 * this.r(); this.mode[i] = LINGER; this.wait[i] = this.turnAt[i]; }
    this.mark0(i); if (this.arrivals < 4 || this.arrivals % 25 === 0) this.log('alert', by === 'foot' ? `A zombie comes in from ${name}` : by === 'adrift' ? `A boat from ${name} drifts into the port with a zombie on board` : `A bitten person arrives from ${name} by ${by}`, w.nx[n], w.ny[n]); return i;
  },
  /* A fresh engine is brought to the state the counts describe: the same clock, as many dead, bitten and zombies, put at random where they are likely to be. */
  takeOver(reg, q, old) {
    const t = reg.t, day = Math.floor(t / DAY), w = this.w, B = w.d.buildings, r = this.r, N = this.people, mem = q.mem; this.quiet = true;
    this.t = t; this.lastCoarse = t; this.night = this.darkness(); this.carT = 0; this.queue.clear();
    if (mem && mem.open.length === this.townOpen.length) { this.townOpen.set(mem.open); this.townOn.set(mem.open); this.asleepT = 0; mem.open.forEach((v, k) => { if (!v) this.asleepT += 2 ** k; else if (k) this.fortify(k); }); }
    const mine = []; for (let i = 0; i < N; i++) if (this.townOpen[this.homeTown[i]]) mine.push(i);
    if (!q.bites) { q.N = q.S = mine.length; } const known = q.alarmAt <= t, since = known ? (t - q.alarmAt) / DAY : 0;
    // where people are at this hour
    for (const i of mine) {
      if (known) { this.plan[i] = null; continue; } const p = this.plan[i] = this.makePlan(i, day); if (!p) continue; let at; while (p.length && p[0][0] <= t) at = p.shift()[1]; if (at === undefined || at === this.home[i] || at === -1) { this.enqueue(i); continue; }
      if (at === GATE) { this.leave(i); this.loc[i] = AWAY; } else if (at >= 0) this.enter(i, at, -1); else { const v = -10 - at; this.goOut(i, v, w.nx[v], w.ny[v]); this.dest[i] = at; this.mode[i] = LINGER; this.wait[i] = t + r() * 3600; } this.enqueue(i);
    }
    // the victims: those nearest to where it came in, more scattered the more there are
    const share = n => Math.min(mine.length, Math.max(0, Math.round(n))), gone = q.K + q.D + q.F, all = share(gone + q.B + q.Z), C = [];
    if (all) {
      if (q.spots && q.spots.length) for (const [x, y, n] of q.spots) C.push([x, y, 1 / Math.sqrt(n)]);
      else { const from = q.from || Object.keys(w.place.near)[0], ways = q.by === 'train' ? ['train', 'train', 'foot'] : ['foot', 'foot', 'train']; for (let k = 0; k < Math.min(3 + Math.sqrt(all) / 6, 14); k++) { const v = this.doorTo(from, ways[k % 3]); C.push([w.nx[v], w.ny[v], 1 + k * .3]); } }
      const spread = .35 + .65 * all / mine.length, score = new Float64Array(N), hit = new Uint8Array(N), at = i => { const h = this.home[i]; hit[i] = h >= 0 && r() < .7 ? 1 : 0; return hit[i] ? [B[h].x, B[h].y] : this.loc[i] === AWAY ? null : [this.x[i], this.y[i]]; };
      for (const i of mine) { const p = at(i); if (!p) { score[i] = 4000 + 4000 * r(); continue; } let d = Infinity; for (const [x, y, k] of C) d = Math.min(d, Math.hypot(p[0] - x, p[1] - y) * k + 150); score[i] = d * Math.exp(spread * 2.5 * (r() - .5) * 2); }
      const V = mine.slice().sort((a, b) => score[a] - score[b]).slice(0, all); for (let k = V.length - 1; k > 0; k--) { const j = r() * (k + 1) | 0; [V[k], V[j]] = [V[j], V[k]]; }
      const nz = Math.min(V.length, q.Z), nb = Math.min(V.length - nz, q.B), age = Math.max(600, t - Math.min(t, q.first));
      V.forEach((i, k) => {
        this.plan[i] = null; this.strain[i] = this.mutate(Math.min(.98, Math.max(.01, q.p)));
        if (k >= nz + nb) { this.setState(i, DEAD); this.leave(i); this.loc[i] = AWAY; this.mode[i] = Z.DOWN; return; }
        if (hit[i] && !(this.loc[i] === INSIDE && this.bld[i] === this.home[i])) this.enter(i, this.home[i], this.homeUnit[i]);      // bitten at home
        const inn = k < nz ? this.loc[i] === INSIDE && r() < (this.o.stay ? .1 : .05) : this.loc[i] === INSIDE;
        if (!inn && this.loc[i] !== STREET) { const h = this.loc[i] === INSIDE ? this.bld[i] : this.home[i]; let v = h >= 0 ? B[h].d[0] : (c => w.nodeAt(c[0] + (r() - .5) * 600, c[1] + (r() - .5) * 600))(this.pick(C)); for (let s = r() * 14 | 0; s > 0; s--) { const e = w.off[v], n = w.off[v + 1] - e; if (n) v = w.to[e + (r() * n | 0)]; } this.goOut(i, v, w.nx[v], w.ny[v]); }
        if (k < nz) this.rise(i, age * r()); else { this.setState(i, BITTEN); this.aware[i] = 1; this.choice[i] = HIDE; this.turnAt[i] = t + this.o.incubation * 60 * r(); if (this.loc[i] === STREET) { this.mode[i] = LINGER; this.wait[i] = this.turnAt[i]; } }
        if (this.zero < 0) this.zero = i;
      });
      this.foreign = true; this.firstAt = q.first;
    }
    const D = this.count[DEAD]; this.starved = Math.min(D, q.F); this.killed = Math.min(D - this.starved, q.K); this.bites = q.bites; this.second = q.second;
    // those who got away, and what the others know
    let left = q.L; if (left) { const order = mine.filter(i => this.state[i] === HUMAN), fam = i => this.grp[i] >= 0 ? this.gPeople[this.grp[i]] : [i]; for (let k = 0; k < order.length * 3 && left > 0; k++) for (const i of fam(this.pick(order))) if (left > 0 && this.state[i] === HUMAN && !(this.loc[i] === AWAY && this.aware[i])) { this.leave(i); this.loc[i] = AWAY; this.aware[i] = 1; this.plan[i] = null; left--; } }
    if (known) {
      this.panic = true; this.panicAt = q.alarmAt; this.busEnd = q.alarmAt + 2700; this.toldAt = t; const learnt = Math.min(.9, .3 + since * .3);
      for (const i of mine) { if (this.state[i] !== HUMAN) continue; this.aware[i] = 1; this.saw[i] = t - r() * Math.min(2, since) * DAY; if (this.home[i] < 0) { this.leave(i); this.loc[i] = AWAY; continue; } if (this.loc[i] === AWAY) continue; if (r() < learnt) this.know[i] |= Z.BITE; if (r() < learnt * .8) this.know[i] |= Z.SOUND; if (r() < learnt * .5) this.know[i] |= Z.CROWD; this.choice[i] = r() < .15 ? 3 : 1; }
      const eat = Math.exp(-since / 20); for (let g = 0; g < this.homes; g++) this.pantry[g] *= eat; for (const b of this.zoneB) { this.dry[b] *= Math.exp(-since / 15); this.fresh[b] *= Math.exp(-since / 3); }
    }
    for (const k of q.marks) this.marks.add(k); if (all) for (const k of ['turn', 'street', 'home']) this.marks.add(k); for (const m of [10, 100, 1000, 1e4, 1e5]) if (q.bites >= m) this.marks.add('z' + m); if (known) this.marks.add('seal'); this.marks.delete('police'); this.marks.delete('over');
    this.policeAt = known ? q.alarmAt + 900 : Infinity; if (known && t >= this.policeAt && this.cops) { this.backdropSpots(C); this.policeIn(); this.marks.add('police'); }
    if (mem) { Object.assign(this, { curfew: mem.curfew, noRail: mem.noRail, noTram: mem.noTram, noBoat: !!mem.noBoat, tramsKept: mem.tramsKept }); this.fire = { ...mem.fire }; }
    if (q.closed) { this.closeVar(); if (!this.teams) this.deploy(); if (this.count[DEAD] >= this.o.shootAt * this.o.density / 100) for (const k of ['police', 'army']) if (this.fire[k] === null) this.fire[k] = true; }
    this.quiet = false; this.history = q.hist.slice(); this.record(); this.noises.length = 0;
    if (old) { const bare = l => l.map(({ x, y, ...e }) => e); this.posts = bare(old.posts); this.postN = this.posts.length; this.events = bare(old.events); }
    this.log('mark', `The view moves to ${w.place.title}`); this.warnedBy = reg.warned && !this.panic; return this;
  },
  backdropSpots(C) { for (const [x, y] of C.slice(0, 20)) this.noises.push({ x, y, t: this.t }); },
});
Z.Regions = Regions; Regions.K = K;
if (node) module.exports = Z;
})(typeof self !== 'undefined' ? self : this);
