/* The sea: ferries between the big towns, yachts that leave the ports, and the rescue from the beaches. They are lines like those of the trains
   (js/transit.js): people wait, get on, and a bitten passenger can turn on board. Line kinds: 0 tram, 1 train, 2 ferry, 3 yacht, 4 rescue boat. */
(function (root) {
const node = typeof module !== 'undefined' && module.exports, Z = node ? require('./sim.js') : root.ZSim, W = node ? require('./world.js') : root.ZWorld, PORTS = node ? require('./ports.js') : root.ZPorts;
const { HUMAN, BITTEN, ZOMBIE, DEAD, INSIDE, STREET, AWAY, TRAVEL, PLATFORM, ESCAPE, HIDE, GUARD, DAY } = Z, HOME = 1, ISOLATE = 7;
const BYBOAT = 4, RESCUED = 5, CREW = 8, PONTOON = 90, SHIP = 420, WARY = 40, NAMES = ['tram', 'train', 'ferry', 'boat', 'rescue boat'];      // WARY: with less trust than this nobody comes to the beach
/* Ferry lines from west to east; "<" and ">" are the neighbours they come from and go on to. */
const FERRIES = { nice: ['<cannes', 'Port of Nice', '>menton'], cannes: ['Port of Cannes', 'Port of Antibes', '>nice'], menton: ['<nice', 'Port of Monaco', 'Port of Menton'] };
const TOWN = { nice: 'Nice', cannes: 'Cannes', menton: 'Monaco' };

Object.assign(W.World.prototype, {
  setSea() {                          // adds the lines over the sea; `wet` marks the corners of the way to the islands
    const D = PORTS[this.place.id]; this.wet = new Uint8Array(this.n); if (this.boats.length) for (const l of this.ferries()) l.slice(2, -1).forEach(v => { this.wet[v] = 1; }); this.quays = []; this.beaches = []; if (!D) return;
    const land = (x, y) => { let best = -1, bd = Infinity; for (let v = 0; v < this.n; v++) { const d = (this.nx[v] - x) ** 2 + (this.ny[v] - y) ** 2; if (d < bd && !this.wet[v] && !this.nz[v] && this.off[v + 1] > this.off[v] && this.full1(v)) { bd = d; best = v; } } return best; };
    const way = (a, b) => { const w = D.ways.find(w => (w[0] === a && w[1] === b) || (w[0] === b && w[1] === a)), P = []; for (let k = 0; k < w[2].length; k += 2) P.push([w[2][k], w[2][k + 1]]); return w[0] === a ? P : P.reverse(); };
    const add = (name, kind, pts, stops, to) => {      // stops: [name, index of the point, corner on land]
      const P = [], S = [0]; pts.forEach(([x, y], k) => { P.push(x, y, 0); if (k) S.push(S[k - 1] + Math.hypot(x - pts[k - 1][0], y - pts[k - 1][1])); });
      const l = { id: this.lines.length, name, kind, P, S, len: S[S.length - 1], under: [], to }; l.stops = stops.map(([name, k, v]) => ({ name, s: S[k], x: this.nx[v], y: this.ny[v], node: v })); l.in = l.stops[0].s > 200; l.out = l.len - l.stops[l.stops.length - 1].s > 200; this.lines.push(l);
    };
    for (const [name, x, y, berths] of D.ports) this.quays.push({ name, x, y, berths, node: land(x, y) }); const at = n => this.quays.find(q => q.name === n);
    const legs = FERRIES[this.place.id]; for (const L of [legs, legs.slice().reverse()]) {
      const pts = [], stops = []; L.forEach((s, k) => { const n = s.replace(/^[<>]/, ''); if (k) { const p = way(L[k - 1].replace(/^[<>]/, ''), n); pts.push(...(pts.length ? p.slice(1) : p)); } if (n === s) stops.push([n, Math.max(0, pts.length - 1), at(n).node]); });
      const end = L[L.length - 1].replace(/^[<>]/, ''); add(`Ferry to ${TOWN[end] || end.replace('Port of ', '')}`, 2, pts, stops, TOWN[end] ? end : null);
    }
    for (const q of this.quays) {
      for (const p of this.quays) if (p !== q) { const w = way(q.name, p.name); add(`Boat to ${p.name.replace('Port of ', '')}`, 3, w, [[q.name, 0, q.node], [p.name, w.length - 1, p.node]], null); }
      for (const id in this.place.near) if (PORTS[id]) add(`Boat to ${TOWN[id]}`, 3, way(q.name, id), [[q.name, 0, q.node]], id);
    }
    for (const [name, x, y, u, v] of D.beaches) { const o = d => [x + u * d, y + v * d], b = { name, x, y, u, v, node: land(x, y), end: o(PONTOON), ship: o(SHIP) }; this.beaches.push(b); add(`Rescue boats, ${name}`, 4, [b.ship, b.end, b.ship], [[name, 1, b.node]], null); }
  },
  full1(v) {                          // a corner of the main network, not of a stray path: 40 corners can be reached
    const seen = new Set([v]), q = [v]; for (let h = 0; h < q.length && q.length < 40; h++) for (let e = this.off[q[h]]; e < this.off[q[h] + 1]; e++) if (!seen.has(this.to[e])) { seen.add(this.to[e]); q.push(this.to[e]); } return q.length >= 40;
  },
});

Object.assign(Z.Sim.prototype, {
  setupBoats() {
    this.noBoat = false; this.saving = null; this.savedAt = Infinity;      // saving: the rescue from the beaches; null = not yet, false = stopped
    this.addPorts();
  },
  addPorts() {
    const part = this.o.density / 100, s0 = { wait: [], last: -1e9, shut: false, left: 0, lines: 0, main: true };
    for (const q of this.w.quays) this.stations.push({ ...s0, wait: [], name: q.name, x: this.w.nx[q.node], y: this.w.ny[q.node], node: q.node, port: 1, boats: Math.round(q.berths * part / 2) });      // half of the boats can put to sea: a guess
    for (const b of this.w.beaches) this.stations.push({ ...s0, wait: [], name: b.name, x: this.w.nx[b.node], y: this.w.ny[b.node], node: b.node, port: 2, boats: 0 });
  },
  mendSea() {                         // a run saved before there were boats
    if (!this.stations.some(s => s.port)) this.addPorts(); this.w.lines.forEach((l, k) => { if (!this.waits[k]) this.waits[k] = l.stops.map(() => []); if (!this.inbound[k]) this.inbound[k] = []; if (this.nextRun[k] === undefined) this.nextRun[k] = this.t; });
    this.out.boat = this.out.boat || 0; this.out.rescued = this.out.rescued || 0; if (this.firstAt === undefined && this.second < Infinity) this.firstAt = this.second - DAY;
  },
  kindOf(l) { return NAMES[l.kind]; },
  hour() { return (this.t / 3600 + 6) % 24; },
  sails(l) {
    if (this.noBoat && l.kind < 4) return false; if (l.kind === 4) return this.saving === true;
    if (l.kind === 3) { const p = this.stations.find(s => s.name === l.stops[0].name); return !!p && p.boats > 0; } return true;
  },
  seaGap(l) { const h = this.hour(); return l.kind === 3 || !this.sails(l) || h < 6 || h >= 22 ? 0 : l.kind === 4 ? 480 : this.army ? 7200 : 3600; },      // a ferry an hour each way by day, half as many once the roads are closed
  seaRoom(l) { return l.kind === 2 ? 400 : l.kind === 4 ? 120 : CREW; },
  /* Where someone who wants to get away by sea goes: a port with boats, or a beach where the rescue is under way. */
  portFor(i) { let best = null, bd = Infinity; for (const s of this.stations) { if (!s.port || s.shut || !s.lines || this.skips(s) || (this.army && this.w.cutOff(this.w.nodeAt(this.x[i], this.y[i]), s.node))) continue; const d = (s.x - this.x[i]) ** 2 + (s.y - this.y[i]) ** 2; if (d < bd) { bd = d; best = s; } } return best; },
  giveUp(i, s, why) {                 // stops waiting at a station, a port or a beach
    this.mode[i] = TRAVEL; if (why) this.note(i, why); if (s.port === 2) { this.way[i] = 0; this.packed[i] = 3; this.choice[i] = this.home[i] >= 0 ? HOME : HIDE; return this.act(i); }
    this.way[i] = 0; this.packed[i] = 2; this.act2(i);
  },
  launch(l, p) {                      // a boat casts off with whoever fits
    const T = Math.max(this.runsT, this.t), v = { l: l.id, k: 0, riders: [], zeds: [], sick: false, end: 0, room: CREW, s0: 0, s1: 0, t0: T, t1: T + 20, fresh: true }; this.trams.push(v); if (p) { this.flight(v, p); if (!v.riders.length) { v.end = T; return false; } } this.drive(v, l, 1, T); return true;
  },
  harbour() {                         // once a minute: yachts and small boats
    const L = this.w.lines, part = this.o.density / 100, h = this.hour(); if (!this.w.quays.length) return;
    for (const p of this.stations) if (p.port === 1 && !p.shut && p.boats > 0 && !this.noBoat && p.wait.length && !this.skips(p)) {
      const ways = L.filter(l => l.kind === 3 && l.stops[0].name === p.name && (l.out || !this.skips(l.stops[1]))); if (!ways.length) continue;
      let n = 3 * part; n = Math.floor(n) + (this.r() < n % 1 ? 1 : 0); while (n-- > 0 && p.boats > 0 && p.wait.length) { const out = ways.filter(l => l.out), l = this.pick(out.length && this.r() < .75 ? out : ways); if (!this.launch(l, p)) break; p.boats--; this.sailed = (this.sailed || 0) + 1; this.once('yacht', 'home', `Yachts leave the ${p.name.replace('Port', 'port')} with people on board`, p.x, p.y); }
    }
    if (h > 9 && h < 19 && !this.panic && !this.noBoat && this.r() < .12) { const w = L.filter(l => l.kind === 3); this.launch(this.pick(w), null); }      // a boat trip on an ordinary day; whoever sails it is not simulated
  },
  /* ---------------- the rescue from the beaches ---------------- */
  rescue() {                          // once a minute
    if (!this.w.beaches.length) return; const t = this.t, h = this.hour();
    if (this.saving === null && this.o.rescue && this.panic && this.firstAt !== undefined && t >= this.firstAt + this.o.rescue * DAY && h >= 7 && h < 19 && this.count[ZOMBIE] + this.count[BITTEN] > 0) this.startRescue();
    if (this.saving && t - this.savedAt > 2 * DAY) { this.endRescue(); this.log('police', 'The rescue ships leave: nobody has come to the beaches for two days'); }
  },
  startRescue() {
    this.saving = true; this.savedAt = this.t; const B = this.w.beaches.filter(b => !this.skips(b)); for (const s of this.stations) if (s.port === 2) { s.shut = false; s.lines = 1; } this.w.lines.forEach(l => { if (l.kind === 4) this.nextRun[l.id] = Math.max(this.runsT, this.t); });
    this.log('alert', `Rescue from the beaches: large ships are offshore, soldiers have laid floating pontoons at ${B.map(b => b.name).join(' and ')}. Come by day and on foot`, B[0] && B[0].x, B[0] && B[0].y);
    if (this.gar0 > this.people + this.cops) for (const b of B) this.order('area', this.w.nx[b.node], this.w.ny[b.node]);
  },
  endRescue() { this.saving = false; for (const s of this.stations) if (s.port === 2) { s.lines = 0; for (const i of s.wait.splice(0)) if (this.loc[i] === STREET && this.mode[i] === PLATFORM && this.state[i] <= BITTEN) this.giveUp(i, s, 'The rescue ships have gone'); } },
  toBeach(i) {                        // once an hour for everyone indoors: do they dare to go to the ships? The more they trust others the sooner; the distrustful stay at home
    const h = this.hour(), c = this.choice[i]; if (h < 7 || h > 19 || !this.aware[i] || this.trust[i] < WARY || this.forced[i] || this.errand[i] || c === ESCAPE || c === ISOLATE || c === GUARD || this.r() > .12 * (this.trust[i] - WARY + 5) / 60 * (1 + this.hunger[i] / 5)) return false;
    let s = null, bd = 9000; for (const q of this.stations) if (q.port === 2 && !q.shut && !this.skips(q)) { const d = Math.hypot(q.x - this.x[i], q.y - this.y[i]); if (d < bd) { bd = d; s = q; } } if (!s || this.r() > Math.exp(-bd / 4000)) return false;
    const fam = this.atHome(i) ? this.gPeople[this.grp[i]].filter(k => k === i || (this.state[k] <= BITTEN && this.aware[k] && this.atHome(k) && this.trust[k] >= WARY && !this.forced[k] && !this.errand[k] && this.choice[k] !== ISOLATE && this.mode[k] !== Z.DOWN)) : [i];
    for (const k of fam) { this.choice[k] = ESCAPE; this.way[k] = BYBOAT; this.packed[k] = 2; this.asleep[k] = 0; this.note(k, `Goes to the rescue ships at ${s.name}`); this.send(k, -10 - s.node); } return true;
  },
  /* A boat reaches the ship offshore or the next region; what is on board arrives with it. */
  landed(v, l, riders, t) {
    const zeds = v.zeds.filter(z => this.state[z] === ZOMBIE && this.on[z] === v); this.seaTo = l.to; v.zeds = []; v.riders = []; v.end = t;
    for (const i of riders) { this.on[i] = null; this.leg[i] = null; this.way[i] = l.kind === 4 ? RESCUED : BYBOAT; this.goAway(i); } this.seaTo = null; if (l.kind === 4 && riders.length) this.savedAt = this.t;
    for (const z of zeds) { this.on[z] = null; this.leg[z] = null; if (l.kind < 4 && this.reg && l.to) this.reg.road.push({ to: l.to, from: this.w.place.id, at: this.t + 600 + this.r() * 1800, by: 'adrift' }); this.setState(z, DEAD); this.loc[z] = AWAY; this.mode[z] = Z.DOWN; this.note(z, l.kind === 4 ? 'Is shot by the soldiers on the rescue ship' : 'Drifts away on a boat full of zombies'); }
    if (zeds.length) this.log('mark2', l.kind === 4 ? `Zombies on a rescue boat: the soldiers on the ship shoot ${zeds.length}` : `A ${this.kindOf(l)} with ${zeds.length} zombies on board drifts towards ${Z.PLACES[l.to].title}`);
  },
  /* Zombies that can walk under water: no closed bridge or missing boat holds them. */
  dives(i, b) { return this.o.swim && b.sealed && this.state[i] === ZOMBIE; },
  under(i) { return this.state[i] === ZOMBIE && this.w.wet[this.node[i]] === 1 && this.w.wet[this.next[i]] === 1; },
});
Object.assign(Z, { BYBOAT, RESCUED, PORTS });
if (node) module.exports = Z;
})(typeof self !== 'undefined' ? self : this);
