/* Who commands what: guns and the order to use them, soldiers sent to a place, dead neighbourhoods, zombies that lie down
   or stay in the house where they turned, the towns around Nice, and a run that can be saved and taken up again. */
(function (root) {
'use strict';
const node = typeof module !== 'undefined' && module.exports, Z = node ? require('./sim.js') : root.ZSim, W = node ? require('./world.js') : root.ZWorld;
const { INSIDE, STREET, AWAY, VEHICLE, HUMAN, BITTEN, ZOMBIE, DEAD, WANDER, PATROL, DAY } = Z, NONE = [], GROUND = Z.GROUND = 4;
const WEST = new Set(['Saint-Laurent-du-Var', 'La Gaude', 'Saint-Jeannet', 'Gattières', 'Carros']);      // towns on the other bank of the Var
const HAND = .015, POLICE = .09, ARMY = .12;      // chance per second to bring a zombie down: by hand, with a police gun, with a rifle

Object.assign(W.World.prototype, {
  /* Which town every street corner and building belongs to, and the ways that cross the Var. */
  setTowns() {
    const [names, runs] = this.d.towns || [['Nice'], [0, this.n]], T = this.town = new Uint8Array(this.n); this.towns = names;
    for (let k = 0, v = 0; k < runs.length; k += 2) { T.fill(runs[k], v, v + runs[k + 1]); v += runs[k + 1]; }
    this.townOf = Uint8Array.from(this.d.buildings, b => T[b.d[0]]); this.shutE = null; this.varShut = false;
    const west = names.map(n => WEST.has(n)), over = (a, b) => west[T[a]] !== west[T[b]]; this.varWays = [];
    for (let k = 0; k < this.ea.length; k++) { const c = this.ec[k] % 20; if (c <= 12 && over(this.ea[k], this.eb[k])) this.varWays.push([this.ea[k], this.eb[k], c]); }
    this.varLinks = this.links.filter(l => { for (let i = 1; i < l.nodes.length; i++) if (over(l.nodes[i - 1], l.nodes[i])) return true; return false; }).map(l => l.id);
    /* Every other way from Nice into another town: [corner in Nice, corner outside, type of street, name of the road]. */
    this.ring = []; for (let k = 0; k < this.ea.length; k++) { let a = this.ea[k], b = this.eb[k]; const c = this.ec[k] % 20; if (c > 12 || !T[a] === !T[b] || over(a, b)) continue; if (T[a]) [a, b] = [b, a]; const x = this.nx[a], y = this.ny[a], t = names[T[b]]; this.ring.push([a, b, c, c > 5 ? '' : c === 0 ? 'the A8 motorway' : t === 'Colomars' && x < -5300 ? 'the road to the Mercantour' : `the road to ${t}`]); }
    if (!this.varWays.length && !this.ring.length) return this.border();
    this.ringLinks = this.links.filter(l => { for (let i = 1; i < l.nodes.length; i++) { const a = l.nodes[i - 1], b = l.nodes[i]; if (!T[a] !== !T[b] && !over(a, b)) return true; } return false; }).map(l => l.id);
    this.townMid = names.map((_, t) => { let x = 0, y = 0, s = 0; this.d.buildings.forEach((b, i) => { if (this.townOf[i] === t && b.u) { x += b.x * b.u; y += b.y * b.u; s += b.u; } }); return [x / (s || 1), y / (s || 1)]; });
  },
  border() {                          // a region in one piece: its ways out are the streets that leave the map
    const G = this.isGate; for (let k = 0; k < this.ea.length; k++) { let a = this.ea[k], b = this.eb[k]; const c = this.ec[k] % 20; if (c > 12 || !G[a] === !G[b]) continue; if (G[a]) [a, b] = [b, a]; const n = this.areas.length ? this.nearest(this.nx[a], this.ny[a]) : ''; this.ring.push([a, b, c, c > 5 ? '' : c === 0 ? 'the A8 motorway' : `the road out at ${n}`]); }
    this.ringLinks = this.links.filter(l => l.nodes.some(v => G[v])).map(l => l.id); this.townMid = [[0, 0]];
  },
  ferries() {                         // the way of each boat, corner by corner: over the sea nothing branches off
    return this.boats.map(([a, b, c]) => { const l = [a, b], E = v => this.to.subarray(this.off[v], this.off[v + 1]); let v = b, p = a; for (let k = 0; k < 2000 && this.off[v + 1] - this.off[v] === 2; k++) { const n = E(v)[0] === p ? E(v)[1] : E(v)[0]; p = v; v = n; l.push(v); } return l; });
  },
  nearest(x, y) { let n = '', bd = Infinity; for (const [a, u, v] of this.named) { const d = (u - x) ** 2 + (v - y) ** 2; if (d < bd) { bd = d; n = a; } } return n; },
  /* A place across a street where it can be blocked, for streets without walls on both sides. */
  bar(a, b, wide) {
    const { nx, ny } = this, dx = nx[b] - nx[a], dy = ny[b] - ny[a], l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, x = (nx[a] + nx[b]) / 2, y = (ny[a] + ny[b]) / 2;
    return { x, y, ux, uy, from: a, to: b, ax: x - uy * wide, ay: y + ux * wide, bx: x + uy * wide, by: y - ux * wide, w: 2 * wide };
  },
  /* What is blocked when a town shuts itself off, as [site, corner to hold, way in or not]: first the ways in, then streets about 90 m apart in the whole town. */
  forts(t) {
    const all = this.fortAt || (this.fortAt = []); if (all[t]) return all[t]; const list = all[t] = [], taken = new Map(), D = 90;
    const free = s => { const a = Math.floor(s.x / D), b = Math.floor(s.y / D); for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) for (const q of taken.get((b + j) * 10000 + a + i) || NONE) if ((q.x - s.x) ** 2 + (q.y - s.y) ** 2 < D * D) return false; const k = b * 10000 + a, l = taken.get(k); l ? l.push(s) : taken.set(k, [s]); return true; };
    for (let v = 0; v < this.n; v++) if (this.town[v] === t) for (let e = this.off[v]; e < this.off[v + 1]; e++) { const u = this.to[e]; if (this.town[u] !== t) list.push([this.bar(u, v, Math.max(4, this.width[v] / 2 + 3)), v, true]); }
    for (const s of this.sites) if (this.town[s.from] === t && this.town[s.to] === t && free(s)) list.push([s, s.to, false]);
    return list;
  },
  shutVar(shut) {                     // nobody finds a way over the river or out of Nice any more, or everybody does again
    if (shut === this.varShut) return; this.varShut = shut; this.tables.clear(); this.full.clear(); this.locals.clear(); this.carTables.clear(); this.shutL = shut ? new Set([...this.varLinks, ...this.ringLinks]) : null; this.shutE = this.side = null; if (!shut) return;
    const E = this.shutE = new Uint8Array(this.to.length); for (const [a, b] of [...this.varWays, ...this.ring]) for (const [v, u] of [[a, b], [b, a]]) for (let e = this.off[v]; e < this.off[v + 1]; e++) if (this.to[e] === u) E[e] = 1;
    const S = this.side = new Int32Array(this.n).fill(-1), q = []; this.open2 = [];                // which corners can still reach each other, and which of these parts have a way out
    for (let s = 0, k = 0; s < this.n; s++) { if (S[s] >= 0 || this.off[s] === this.off[s + 1]) continue; S[s] = k; q.length = 0; q.push(s); let out = false; for (let h = 0; h < q.length; h++) { const v = q[h]; if (this.isGate[v]) out = true; for (let e = this.off[v]; e < this.off[v + 1]; e++) if (!E[e] && S[this.to[e]] < 0) { S[this.to[e]] = k; q.push(this.to[e]); } } this.open2[k++] = out; }
  },
  cutOff(v, dn) { const S = this.side; return S !== null && S !== undefined && S[v] >= 0 && (dn === W.GATE ? !this.open2[S[v]] : S[dn] >= 0 && S[dn] !== S[v]); },      // no way from this corner to that one since the roads are closed
});

Object.assign(Z.Sim.prototype, {
  setupCommand() {
    const w = this.w, B = w.d.buildings, n = w.towns.length;
    this.fire = { police: null, army: null };                      // null: they wait for the order, given when `shootAt` people are dead
    this.curfew = false; this.noRail = this.noTram = this.tramsKept = false; this.posts = []; this.postN = 0; this.fresh1 = 0; this.toldAt = 0; this.foodAt = -1e9; this.orders = []; this.orderId = 0; this.shots = []; this.lying = new Map(); this.lyN = 0; this.lyV = 0; this.lyAt = new Uint8Array(w.NX * w.NY); this.homely = new Uint8Array(this.N); this.rouseB = new Set(); this.heardAt = new Map(); this.blocked = new Map();
    this.townOn = new Uint8Array(n); this.townOn[0] = 1; this.asleepT = n > 1 ? 2 ** n - 2 : 0; this.homeTown = new Uint8Array(this.N); for (let i = 0; i < this.people; i++) if (this.home[i] >= 0) this.homeTown[i] = w.townOf[this.home[i]];
    this.townOpen = new Uint8Array(n); this.townOpen[0] = 1; this.townFort = new Uint8Array(n); this.townFolk = new Uint32Array(n); for (let i = 0; i < this.people; i++) this.townFolk[this.homeTown[i]]++; this.roomAt = -1e9;      // open: on the map; townFolk[0]: Nice at the start, commuters and visitors included
    const zn = w.zoneNodes.length; this.deadZ = new Uint8Array(zn); this.folk0 = new Uint32Array(zn); for (let g = 0; g < this.homes; g++) this.folk0[w.zone[B[this.gHome[g]].d[0]]] += this.gPeople[g].length;
    for (const [, a, b] of w.boats) this.addWall(Object.assign({ site: { from: a, to: b, x: 0, y: 0 }, s: 100, t: Infinity, done: true, safe: b, army: true, sealed: true, boat: true }, w.bar(a, b, 4)));      // the boats to the islands: only the living get on
    if (!w.nearTown) {                                             // squares of 192 m within about 500 m of the houses of each town, one bit per town
      const M = w.nearTown = new Uint32Array(w.SQN), s = b => [(b.x - w.x0) / 192 | 0, (b.y - w.y0) / 192 | 0]; B.forEach((b, k) => { const t = w.townOf[k]; if (!t || !b.u) return; const [i, j] = s(b); for (let v = Math.max(0, j - 3); v <= j + 3; v++) for (let u = Math.max(0, i - 3); u <= i + 3; u++) if (u < w.SQ) M[v * w.SQ + u] |= 1 << t; });
    }
  },
  asleepTown(i) { return this.townOn[this.homeTown[i]] === 0; },

  /* ---------------- guns ---------------- */
  gun(i) { return this.kind[i] === 4 ? i >= this.gar0 || this.fire.army === true : this.kind[i] === 3 && this.fire.police === true; },
  aim(i) { return this.gun(i) ? this.kind[i] === 4 ? ARMY : POLICE : HAND; },
  reach(i) { return this.gun(i) ? this.kind[i] === 4 ? 60 : 45 : 24; },
  shot(i, z) {                        // the bang carries far
    this.emit(this.x[i], this.y[i], 150, 30); if (this.fine[i]) { this.shots.push({ x: this.x[i], y: this.y[i], u: this.x[z], v: this.y[z], t: this.t }); if (this.shots.length > 40) this.shots.shift(); }
  },
  /* The nearest zombie an officer can shoot at. Outside the detailed area: in the squares around, half of those further off are out of sight. */
  mark1(i) {
    const x = this.x[i], y = this.y[i], R = this.reach(i); if (this.fine[i]) return this.gw ? this.find(this.hz, x, y, R) : -1; if (!this.cz || !this.zNear(x, y)) return -1;
    let best = -1, bd = R * R; for (let j = -2; j <= 2; j++) for (let k = -2; k <= 2; k++) { const z = this.cz[this.cell(x + k * 24, y + j * 24)]; if (z < 0 || this.state[z] !== ZOMBIE || this.loc[z] !== STREET || this.fine[z]) continue; const d = (this.x[z] - x) ** 2 + (this.y[z] - y) ** 2; if (d < bd && (d < 576 || this.r() < .5) && !this.apart(i, z)) { bd = d; best = z; } } return best;
  },
  threshold() {                       // once a minute: enough infected, the trams stop; enough dead, the order to shoot goes out
    if (this.o.tramEnd && !this.noTram && !this.tramsKept && this.bites >= this.o.tramEnd * this.o.density / 100) { this.noTram = true; this.log('alert', `${this.o.tramEnd.toLocaleString('en')} people infected: the trams stop running`); }
    if (this.count[DEAD] < this.o.shootAt * this.o.density / 100 || !this.count[DEAD]) return;
    for (const k of ['police', 'army']) if (this.fire[k] === null) { this.fire[k] = true; if (k === 'police') this.log('police', `${this.o.shootAt.toLocaleString('en')} dead: police and soldiers are ordered to shoot at zombies`); }
  },

  /* ---------------- orders of the person at the screen ---------------- */
  order(what, x, y) {
    const t = this.t;
    if (what === 'police-fire' || what === 'police-hold' || what === 'army-fire' || what === 'army-hold') { const [k, v] = what.split('-'); this.fire[k] = v === 'fire'; this.log('police', `Order: ${k === 'police' ? 'the police' : 'soldiers'} ${v === 'fire' ? 'may shoot at zombies' : 'must hold their fire'}`); return true; }
    if (what === 'police-call') { if (this.marks.has('police') || !this.cops) return false; this.policeAt = Math.min(this.policeAt, t); this.log('police', 'Order: the police are called in'); return true; }
    if (what === 'army-call') { if (this.teams || this.gar0 <= this.people + this.cops) return false; this.log('police', 'Order: the army is called in'); this.deploy(); return true; }
    if (what === 'alarm') { if (this.panic) return false; this.log('alert', 'Order: the whole city is warned, everyone should stay at home'); this.alarm(); return true; }
    if (what === 'close') { if (this.army) return false; this.closeVar(); return true; }
    if (what === 'curfew-on' || what === 'curfew-off') { const on = what === 'curfew-on'; if (this.curfew === on) return false; this.curfew = on; this.log('police', on ? 'Order: curfew, everyone must stay at home' : 'Order: the curfew ends'); if (on) this.goHome(); return true; }
    if (what === 'trains-stop' || what === 'trains-run') { const on = what === 'trains-stop'; if (this.noRail === on) return false; this.noRail = on; this.log('police', on ? 'Order: all trains stop' : 'Order: the trains run again'); return true; }
    if (what === 'boats-stop' || what === 'boats-run') { const on = what === 'boats-stop'; if (this.noBoat === on) return false; this.noBoat = on; this.log('police', on ? 'Order: ferries and yachts stay in port' : 'Order: ferries and yachts may leave again'); return true; }
    if (what === 'fire-stop' || what === 'fire-run') { const on = what === 'fire-stop'; if (this.noFire === on) return false; this.noFire = on; this.log('police', on ? 'Order: firefighters no longer go out to the sick' : 'Order: firefighters fetch the sick again'); return true; }
    if (what === 'rescue-on') { if (this.saving || !this.w.beaches.length) return false; this.startRescue(); return true; }
    if (what === 'rescue-off') { if (!this.saving) return false; this.endRescue(); this.log('police', 'Order: the rescue ships leave the beaches'); return true; }
    if (what === 'trams-stop' || what === 'trams-run') { const on = what === 'trams-stop'; if (this.noTram === on) return false; this.noTram = on; this.tramsKept = !on; this.log('police', on ? 'Order: the trams stop running' : 'Order: the trams run again'); return true; }
    if (what === 'open') return this.openTown(x);
    if (what === 'food') return this.airdrop(x, y);
    if (what === 'cancel') { const o = this.orders.find(o => o.id === x); if (!o) return false; this.orders.splice(this.orders.indexOf(o), 1); for (const T of this.teams || NONE) if (T.order === o.id) T.order = 0; return true; }
    if (what !== 'area' && what !== 'wall') return false;
    if (this.gar0 <= this.people + this.cops) return 'nobody'; const w = this.w, v = w.nodeAt(x, y); if (v < 0) return 'nowhere'; if (this.deadZ[w.zone[v]]) return 'dead';
    let list = [];                                                  // [site, corner to hold]
    if (what === 'wall') { let best = null, bd = 160 ** 2; for (const s of w.sites) { const d = (s.x - x) ** 2 + (s.y - y) ** 2; if (d < bd) { bd = d; best = s; } } if (!best) { let u = v; for (let e = w.off[v]; e < w.off[v + 1]; e++) u = w.to[e]; if (u !== v) best = w.bar(v, u, w.width[v] / 2 + 2); } if (best) list = [[best, this.crowdAt(w.nx[best.from], w.ny[best.from]) < this.crowdAt(w.nx[best.to], w.ny[best.to]) ? best.from : best.to]]; }
    else {
      const P = this.perimeter(null, u => (w.nx[u] - x) ** 2 + (w.ny[u] - y) ** 2 < 170 ** 2); let inn = 0, out = 0; for (const i of this.street) if (this.state[i] === ZOMBIE) { const d = (this.x[i] - x) ** 2 + (this.y[i] - y) ** 2; if (d < 220 ** 2) inn++; else if (d < 600 ** 2) out++; }
      const hold = inn > 5 && inn > out / 6; for (const [k, b] of P) { const s = w.sites[k]; list.push([s, hold ? b : s.from === b ? s.to : s.from]); }      // zombies inside: shut them in; otherwise keep the area safe
    }
    if (!list.length) return 'none'; if (!this.teams) { this.log('police', 'Order: the army is called in'); this.deploy(); }
    const o = { id: ++this.orderId, kind: what, x, y, r: what === 'wall' ? 0 : 200, sites: list.length }; let sent = 0;
    for (const [s, hold] of list.slice(0, 30)) {
      let best = null, bd = Infinity; for (const T of this.teams) { if (T.order) continue; T.men = T.men.filter(i => this.state[i] === HUMAN); if (!T.men.length) continue; const l = T.men[0], d = this.loc[l] === STREET ? Math.hypot(this.x[l] - s.x, this.y[l] - s.y) : 1500; if (d < bd) { bd = d; best = T; } }
      if (!best) break; best.order = o.id; this.post2(best, s, hold); sent++;
    }
    if (!sent) return 'busy'; this.orders.push(o); this.log('police', what === 'wall' ? `Order: soldiers block the street ${this.place2(w.sites.includes(list[0][0]) ? list[0][0] : { from: v, to: v, x, y })}` : `Order: ${sent} teams of soldiers secure an area ${this.place2({ from: v, to: v, x, y })}`, x, y); return true;
  },
  post2(T, s, hold) {                 // sends a team to block a street, by truck if it is far or if the way leads through a dead neighbourhood
    let c = this.wallsBy(s.x, s.y).find(q => q.site === s); if (!c) this.addWall(c = Object.assign({ site: s, s: 0, t: this.t, done: false, safe: hold }, s));
    if (!this.manning(c) || c.hold === undefined) c.hold = hold; c.army = true; c.t = this.t + 7200; T.post = c;
    const w = this.w, lead = T.men[0], here = this.loc[lead] === STREET, d = here ? Math.hypot(s.x - this.x[lead], s.y - this.y[lead]) : 0; let far = d > 500;
    if (here && !far) for (let v = this.node[lead], k = 0; k < 80 && v !== c.hold; k++) { const m = w.step(v, c.hold); if (m === v) { far = true; break; } if (this.deadZ[w.zone[m]]) { far = true; break; } v = m; }
    for (const i of T.men) { this.post[i] = c; this.calm[i] = 0; this.guards.add(i); if (far) { this.leave(i); this.loc[i] = AWAY; this.note(i, 'Gets on an army truck'); } }
    if (far || !here) T.at = Math.max(here ? 0 : T.at, this.t + 300 + d / 5);
  },

  /* ---------------- curfew, food from the air, roads closed ---------------- */
  obeys(i) { return this.curfew && this.kind[i] < 3 && this.fate[i] * 100 < 40 + this.trust[i] * .6; },      // trusting people follow the rules more often
  goHome() {                          // within half an hour those who know nothing go home; the others have their own reasons
    for (let i = 0; i < this.people; i++) if (this.state[i] <= BITTEN && !this.aware[i] && this.loc[i] !== AWAY && this.obeys(i) && !this.asleepTown(i) && !(this.loc[i] === INSIDE && this.home[i] >= 0 && this.bld[i] === this.home[i])) { this.plan[i] = [[this.t + 60 + this.r() * 1800, this.home[i] >= 0 ? this.home[i] : Z.GATE]]; this.enqueue(i); }
  },
  airdrop(x, y) {                     // a helicopter brings five days of food for everybody at home within 250 m, and a lot of noise
    if (this.t - this.foodAt < 6 * 3600) return 'busy'; let n = 0; const B = this.w.d.buildings;
    for (let g = 0; g < this.homes; g++) { const b = B[this.gHome[g]]; if ((b.x - x) ** 2 + (b.y - y) ** 2 > 62500) continue; const k = this.gPeople[g].filter(i => this.state[i] <= BITTEN && this.loc[i] === INSIDE && this.bld[i] === this.home[i]).length; if (k) { this.pantry[g] += 5 * k; n += k; } }
    if (!n) return 'none'; this.foodAt = this.t; this.emit(x, y, 190, 300); const v = this.w.nodeAt(x, y); this.log('police', `Order: a helicopter brings food for ${n.toLocaleString('en')} people ${this.place2({ from: v, to: v, x, y })}`, x, y); return true;
  },
  shutIn(i) { return this.army && this.w.cutOff(this.loc[i] === INSIDE ? this.w.d.buildings[this.bld[i]].d[0] : this.node[i], Z.GATE); },
  strand(i) {                         // hears on the way that the road is closed: stays on this side
    if (this.kind[i] >= 3 || this.state[i] > BITTEN || this.loc[i] === AWAY || this.loc[i] === VEHICLE) return; const inn = this.loc[i] === INSIDE;
    if (!this.aware[i]) { this.aware[i] = 1; this.plan[i] = null; this.saw[i] = this.t; } this.note(i, 'The army has closed the road, looks for shelter on this side'); this.way[i] = 0; this.packed[i] = 3; this.leg[i] = null; this.errand[i] = 0; this.back[i] = -1; this.forced[i] = 0; this.choice[i] = inn && this.home[i] === this.bld[i] ? Z.HIDE : this.home[i] >= 0 && !this.w.cutOff(this.node[i], this.destNode(this.home[i])) ? 1 : Z.HIDE;
    if (inn) return; const b = this.choice[i] === 1 ? this.home[i] : this.refuge(i);
    if (b < 0 || this.w.cutOff(this.node[i], this.destNode(b))) { this.mode[i] = Z.LINGER; this.wait[i] = this.t + 900; return; } this.dest[i] = b; this.mode[i] = Z.TRAVEL;
  },

  /* ---------------- dead neighbourhoods ---------------- */
  census() {                          // every ten minutes: districts where everybody is dead, gone or a zombie
    if (!this.count[ZOMBIE] && !this.count[DEAD]) return; const w = this.w, B = w.d.buildings, zn = w.zoneNodes.length, live = new Uint32Array(zn), zed = new Uint32Array(zn);
    for (const b of this.zoneB) { const z = w.zone[B[b].d[0]]; live[z] += this.hIn[b]; zed[z] += this.zIn[b]; }
    for (const i of this.street) if (this.state[i] === ZOMBIE) zed[w.zone[this.node[i]]]++; else if (this.state[i] <= BITTEN && this.kind[i] < 3) live[w.zone[this.node[i]]]++;
    for (const l of this.lying.values()) for (const i of l) zed[w.zone[this.node[i]]]++;
    const fell = this.fell || (this.fell = new Uint32Array(zn)); for (let z = 0; z < zn; z++) if (zed[z] > fell[z]) fell[z] = zed[z];
    for (let z = 0; z < zn; z++) {
      const was = this.deadZ[z]; this.deadZ[z] = !live[z] && this.folk0[z] >= 10 && fell[z] >= Math.max(3, this.folk0[z] * .1) ? 1 : 0; if (!this.deadZ[z] || was || this.marks.has('dz' + z)) continue;
      this.marks.add('dz' + z); this.deadFirst = (this.deadFirst || 0) + 1; const [x, y] = w.mid[z], n = this.pick(w.zoneNodes[z]); if (this.deadFirst <= 3 || this.deadFirst % 20 === 0) this.log('mark', `${this.deadFirst === 1 ? 'First dead neighbourhood' : this.deadFirst <= 3 ? 'Another dead neighbourhood' : this.deadFirst + ' dead neighbourhoods'}: nobody is left alive ${this.place2({ from: n, to: n, x, y })}`, x, y);
    }
    if (this.teams) for (const T of this.teams) if (T.post && T.post.s >= 0 && this.deadZ[w.zone[T.post.hold]]) { T.post = null; T.order = 0; }      // soldiers leave it
  },

  /* ---------------- zombies that lie down, zombies that stay indoors ---------------- */
  settleDown() {                      // every ten minutes: old zombies with nothing to hunt lie down in the street
    if (this.o.walkDays) for (const i of this.street.slice()) if (this.state[i] === ZOMBIE && this.fallen(i) && this.r() < .5) this.lay(i);
    if (!this.o.lie) return; for (const i of this.street.slice()) if (this.state[i] === ZOMBIE && this.t - this.born[i] > this.o.lie * DAY * (.6 + .8 * this.fate[i]) && this.t - this.stim[i] > 3600 && this.mode[i] !== Z.CHASE && this.r() < .15) this.lay(i);
  },
  lay(i) { const c = this.cell(this.x[i], this.y[i]), l = this.lying.get(c); this.leave(i); this.loc[i] = GROUND; this.px[i] = this.x[i]; this.py[i] = this.y[i]; l ? l.push(i) : this.lying.set(c, [i]); this.lyAt[c] = 1; this.lyN++; this.lyV++; this.note(i, 'Lies down and does not move any more'); },
  unlay(i) { const c = this.cell(this.x[i], this.y[i]), l = this.lying.get(c), k = l ? l.indexOf(i) : -1; if (k < 0) return; l.splice(k, 1); if (!l.length) { this.lying.delete(c); this.lyAt[c] = 0; } this.lyN--; this.lyV++; },
  tread(h, s) {                       // a living person passes: those lying close by get up, or are shot where they lie
    const c = this.cell(this.x[h], this.y[h]); if (!this.lyAt[c] || this.state[h] > BITTEN) return; const armed = this.gun(h);
    for (const z of this.lying.get(c).slice(0, 12)) {
      if (this.fine[h] ? (this.x[z] - this.x[h]) ** 2 + (this.y[z] - this.y[h]) ** 2 > 64 : !this.over(.03, s)) continue;
      if (armed && this.r() < .7) { this.shot(h, z); this.strike(z); continue; }
      if (this.fallen(z)) {                                                       // cannot get up, but still bites who steps next to it
        if (this.wait[z] > this.t || (this.fine[h] ? (this.x[z] - this.x[h]) ** 2 + (this.y[z] - this.y[h]) ** 2 > 2.3 || this.r() > .3 : this.r() > (this.aware[h] ? .1 : .2))) continue;
        if (!this.attack(z, h, false) && this.state[h] <= Z.BITTEN && this.loc[h] === STREET && this.kind[h] < 3) { this.aware[h] = 1; this.plan[h] = null; this.act2(h); } return true;
      }
      const n = this.node[z], x = this.x[z], y = this.y[z]; this.goOut(z, n, x, y); this.mode[z] = WANDER; this.target[z] = -1; this.wait[z] = this.t + 2; this.stim[z] = this.t; this.note(z, 'Gets up: someone is near');
    }
  },
  wither() {                          // every hour: zombies that fall apart, and those that have not bitten anybody for too long
    const { rot, starve } = this.o; if ((!rot && !starve) || !this.count[ZOMBIE]) return;
    for (let i = 0; i < this.N; i++) if (this.state[i] === ZOMBIE) {
      if (rot && this.t - this.born[i] > rot * DAY * (.75 + this.speed[i] * .19)) { this.rotted++; this.destroy(i, 'Falls apart'); }
      else if (starve && this.t - Math.max(this.fed[i], this.born[i]) > starve * DAY * (.8 + .4 * this.fate[i])) { this.wasted++; this.once('zstarve', 'mark', 'First zombie starves', this.x[i], this.y[i]); this.destroy(i, 'Starves, with nobody left to bite'); }
    }
  },
  brawl(min) {                        // zombies with nobody to hunt turn on each other
    const p = m => 1 - Math.pow(1 - (this.o.feud > 1 ? .008 : .0007), m), one = p(min), last = new Map(), up = (a, b) => {
      const [w, l] = this.r() < .5 ? [a, b] : [b, a]; this.emit(this.x[l], this.y[l], 35, 20); this.fed[w] = this.t; if (!this.strike(l)) return w;
      this.feuds++; this.once('feud', 'mark', 'Zombies attack each other', this.x[l], this.y[l]); this.note(w, 'Tears another zombie apart'); return w; };
    for (const i of this.street.slice()) if (this.state[i] === ZOMBIE && this.mode[i] === WANDER) { const c = this.cell(this.x[i], this.y[i]), o = last.get(c); last.set(c, o !== undefined && this.r() < one && (!this.fine[i] || (this.x[i] - this.x[o]) ** 2 + (this.y[i] - this.y[o]) ** 2 < 25) ? up(i, o) : i); }
    if (!this.zInAll || this.t % 600) return; const ten = p(Math.max(10, min));
    for (const b of this.zoneB) if (this.zIn[b] > 1 && !this.hIn[b]) { let o = -1; for (const i of this.inside[b].slice()) if (this.state[i] === ZOMBIE) o = o >= 0 && this.r() < ten ? up(i, o) : i; }
  },
  callOut(x, y, r) {                  // a loud noise in the street: zombies in the houses around come out
    if (!this.zInAll || !this.o.stay) return; const w = this.w, k = Math.floor((y - w.y0) / 96) * 1000 + Math.floor((x - w.x0) / 96); if (this.t - (this.heardAt.get(k) ?? -1e9) < 60) return; this.heardAt.set(k, this.t);
    const R = r * .7, a0 = Math.floor((x - R - w.x0) / 48), a1 = Math.floor((x + R - w.x0) / 48), b0 = Math.floor((y - R - w.y0) / 48), b1 = Math.floor((y + R - w.y0) / 48);
    for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) for (const v of w.bucket.get(b * 4096 + a) || NONE) if (w.doors[v].length && (w.nx[v] - x) ** 2 + (w.ny[v] - y) ** 2 < R * R) for (const q of w.doors[v]) if (this.zIn[q]) this.rouseB.add(q);
  },
  comeOut() { for (const b of this.rouseB) for (const z of this.inside[b].slice()) if (this.state[z] === ZOMBIE && this.r() < .4) { this.stim[z] = this.t; this.zOut(z); } this.rouseB.clear(); if (this.heardAt.size > 4000) this.heardAt.clear(); },

  /* ---------------- the towns around Nice ---------------- */
  /* Only Nice is on the map at first. From the second day the viewer can add the towns one by one, as people and zombies disappear: the map never holds
     more of them than Nice did at the start. The army is there at once: every street is blocked and guarded. Life in the town starts when someone infected comes near. */
  spare() {                           // how many people there is room for
    let n = this.townFolk[0]; for (let i = 0; i < this.people; i++) if (this.townOpen[this.homeTown[i]] && this.state[i] !== DEAD && !(this.loc[i] === AWAY && this.aware[i])) n--;      // away but unaware: they come back in the evening
    this.roomAt = this.t; return this.free = Math.max(0, n);
  },
  openTown(t) {
    if (!(t > 0 && t < this.townOpen.length) || this.townOpen[t]) return false; if (this.t < this.second) return 'early'; if (this.townFolk[t] > this.spare()) return 'full';
    this.townOpen[t] = 1; this.gone = undefined; this.log('mark', `The map now covers ${this.w.towns[t]}: ${this.townFolk[t].toLocaleString('en')} people`, ...this.w.townMid[t]); this.fortify(t); this.spare(); return true;
  },
  frontier() {
    let open = 0; if (this.asleepT) for (let t = 1; t < this.townOpen.length; t++) if (this.townOpen[t]) open |= 1 << t; if (!(open &= this.asleepT)) return; const w = this.w, M = w.nearTown; let bits = 0; const at = i => { bits |= M[((this.y[i] - w.y0) / 192 | 0) * w.SQ + ((this.x[i] - w.x0) / 192 | 0)]; };
    for (const i of this.bitten) if (this.state[i] === BITTEN && this.loc[i] !== AWAY) at(i); for (const i of this.street) if (this.state[i] === ZOMBIE) at(i); for (const v of this.trams) if (v.zeds.length) for (const z of v.zeds) at(z);
    bits &= open; for (let t = 1; bits && t < w.towns.length; t++) if (bits & 1 << t) this.unlock(t);
  },
  unlock(t) {                         // the infection is near: its people start to live
    this.fortify(t); this.townOn[t] = 1; this.asleepT &= ~(1 << t); this.due.fill(0);
    for (let i = 0; i < this.residents; i++) if (this.homeTown[i] === t && this.state[i] <= BITTEN && this.loc[i] === INSIDE) this.learn(i);
    this.log('alert', `The infection comes close to ${this.w.towns[t]}`, ...this.w.townMid[t]);
  },
  fortify(t) {                        // every street blocked, soldiers at each barricade
    if (this.townFort[t]) return; this.townFort[t] = 1; const w = this.w, name = w.towns[t], [mx, my] = w.townMid[t], folk = this.townFolk[t];
    const list = w.forts(t);
    const men = []; let there = 0; for (let i = this.gar0; i < this.N; i++) if (this.townGar[i - this.gar0] === t) men.push(i); let built = 0; const walls = [];
    for (const [s, hold, entry] of list) { if (this.wallsBy(s.x, s.y).some(b => b.site === s || (b.x - s.x) ** 2 + (b.y - s.y) ** 2 < 9)) { there++; continue; } const b = Object.assign({ site: s, s: 100, t: this.t + 400 * DAY, done: true, safe: hold, hold, army: true, fort: t, entry }, s); this.addWall(b); walls.push(b); built++; }
    const E = walls.filter(b => b.entry), I = walls.filter(b => !b.entry).sort((a, b) => Math.hypot(a.x - mx, a.y - my) - Math.hypot(b.x - mx, b.y - my)), order = [...E, ...I]; if (order.length) men.forEach((i, k) => {
      const b = order[k % order.length], n = b.hold; this.goOut(i, n, w.nx[n], w.ny[n]); this.aware[i] = 1; this.mode[i] = PATROL; this.dest[i] = n; this.post[i] = b; this.guards.add(i); this.place(i);
    });
    this.due.fill(0); this.log('alert', `${name} shuts itself off: ${(built + there).toLocaleString('en')} streets blocked, ${men.length.toLocaleString('en')} soldiers, ${folk.toLocaleString('en')} people`, mx, my);
  },

  /* ---------------- a barricade where the viewer wants it ---------------- */
  build(i, x, y) {                    // this person goes there and blocks the street
    const w = this.w; if (this.state[i] > BITTEN || this.kind[i] >= 3 || this.loc[i] === AWAY || this.loc[i] === VEHICLE) return 'away'; const v = w.nodeAt(x, y); if (v < 0) return 'nowhere';
    let s = null, bd = 80 ** 2; for (const q of w.sites) { const d = (q.x - x) ** 2 + (q.y - y) ** 2; if (d < bd) { bd = d; s = q; } }
    if (!s) { let u = -1, ud = Infinity; for (let e = w.off[v]; e < w.off[v + 1]; e++) { const q = w.to[e], d = Math.hypot((w.nx[v] + w.nx[q]) / 2 - x, (w.ny[v] + w.ny[q]) / 2 - y); if (d < ud) { ud = d; u = q; } } if (u < 0) return 'nowhere'; s = w.bar(v, u, w.width[v] / 2 + 2); }
    const at = this.loc[i] === INSIDE ? w.d.buildings[this.bld[i]].d[0] : this.node[i], far = Math.hypot(w.nx[at] - s.x, w.ny[at] - s.y); if (far > 4000) return 'far'; if (this.army && w.cutOff(at, s.from)) return 'far';
    const near = c => (w.nx[c] - w.nx[at]) ** 2 + (w.ny[c] - w.ny[at]) ** 2, safe = near(s.from) < near(s.to) ? s.from : s.to; let b = this.wallsBy(s.x, s.y).find(q => q.site === s || Math.hypot(q.x - s.x, q.y - s.y) < 3);
    if (b && b.done && b.s >= 100) return 'stands'; if (!b) this.addWall(b = Object.assign({ site: s, s: 0, t: this.t, done: false, safe }, s)); b.t = Math.max(b.t, this.t + 7200 + far);
    if (!this.aware[i]) this.saw[i] = this.t; this.aware[i] = 1; this.plan[i] = null; this.choice[i] = Z.BLOCK; this.errand[i] = 0; this.forced[i] = 1; this.leg[i] = null; this.post[i] = b; this.asleep[i] = 0;
    this.note(i, `You choose: Block the street ${this.place2(b)}`); this.act(i); return true;
  },

  /* ---------------- the news feed ---------------- */
  /* What people in the city could read: invented accounts, made from what really happens in the run. Nobody posts what nobody can know. */
  tweet(who, text, x, y) { this.posts.push({ t: this.t, who, text, x, y }); this.postN++; if (this.posts.length > 400) this.posts.shift(); },
  news1(type, text, x, y) {
    if (/patient zero|given the virus|has the virus|^The map now|^Patient|Gets|^Tracking/i.test(text) && type !== 'turn') return; const low = s => s[0].toLowerCase() + s.slice(1), at = x === undefined ? '' : ' ' + this.place2((v => ({ from: v, to: v, x, y }))(this.w.nodeAt(x, y))).replace('in a side street', 'near ' + this.zoneName(x, y));
    if (type === 'turn') return this.tweet('Witness', `Someone is attacking people${at}! What is going on?`, x, y);
    if (/^First bite/.test(text)) return this.tweet('Witness', `A person has just bitten someone${at}. Stay away from there!`, x, y);
    if (/^First person learns: /.test(text)) return this.tweet('Witness', `Please share: ${text.slice(21)}. I have seen it${at}.`, x, y);
    if (/^First person who dies/.test(text)) return this.tweet('Witness', `Not everybody who is bitten gets up again. I saw it${at}.`, x, y);
    if (/firefighter|fire engine/i.test(text)) return this.tweet('Firefighters', text.replace(/^Order: ./, s => s.slice(-1).toUpperCase()) + (x === undefined || /hospital/.test(text) ? '' : at) + '.', x, y);
    if (/^Street blocked/.test(text)) return;                                                            // every barricade has its own post, see setUp
    if (/^[\d,]+ zombies$/.test(text)) { if (this.panic) this.tweet('City hall', `There are now about ${text} in the city. Stay at home and keep quiet.`); return; }
    if (/^No zombie left/.test(text)) { if (this.panic) this.tweet('City hall', 'No infected person has been seen for a while. Stay careful.'); return; }
    if (/people bitten: now the whole city/.test(text)) return this.tweet('City hall', `OUTBREAK: ${low(text.split(':')[0])}. This is not an exercise. Go home, lock your door, do not go near the injured.`);
    const o = text.replace(/^Order: /, ''), T = o[0].toUpperCase() + o.slice(1) + '.';
    this.tweet(/rescue/i.test(o) ? 'Army' : /train|tram|track|station|ferr|yacht|boat/i.test(o) ? 'Transport' : /soldier|army|bridge|every road|streets blocked/i.test(o) ? 'Army' : /police|officer|shoot/i.test(o) ? 'Police' : type === 'alert' || type === 'police' ? 'City hall' : 'Witness', T, x, y);
  },
  zoneName(x, y) { const w = this.w, t = w.town[w.nodeAt(x, y)]; return t ? w.towns[t] : w.nearest(x, y); },
  setUp(b) {                          // a barricade stands: neighbours say so, the army counts them
    if (b.army) { this.fresh1++; return; } if (this.t - (this.saidAt || -1e9) < 1200) { this.others = (this.others || 0) + 1; return; }      // one message in twenty minutes speaks for all
    const more = this.others ? ` Since our last message residents have also blocked ${this.others} other street${this.others > 1 ? 's' : ''}.` : ''; this.saidAt = this.t; this.others = 0; const n = this.place2(b).replace('in a side street', 'near ' + this.zoneName(b.x, b.y)); this.tweet('Neighbours', (b.hold === undefined ? `We have blocked the street ${n}. Take another way.` : `Our barricade ${n} stands and we man it. Knock before you climb over.`) + more, b.x, b.y);
  },
  bulletin() {                        // the army every hour, the city every two hours and later every day
    const t = this.t; if (t % 3600 === 0 && this.fresh1) { this.tweet('Army', `${this.fresh1} new barricades in the last hours. ${this.walls.filter(b => b.army && b.done).length.toLocaleString('en')} are now held by the army.`); this.fresh1 = 0; }
    if (!this.panic || t - this.panicAt < 3600 || t - this.toldAt < (t - this.panicAt < DAY ? 7200 : DAY)) return; this.toldAt = t; const h = this.tally(), f = this.facts(), all = Math.max(1, h.safe), p = n => Math.round(100 * n / all) + '%', k = 100 / this.o.density, r = n => (Math.round(n * k / 10) * 10).toLocaleString('en');
    this.tweet('City hall', `Update: about ${r(this.bites)} people infected so far, ${r(h.zombies)} still dangerous. ${p(f[0])} of you know that it is happening.${this.curfew ? ' The curfew stays in force.' : ''}`);
    this.tweet('City hall', `What we know: bites turn people (known to ${p(f[1])} of you), they hunt by ear (${p(f[2])}), crowds attract them (${p(f[3])}). Tell the others.`);
  },

  /* ---------------- settings changed during a run ---------------- */
  apply(o) {                          // returns the names of those that only count from the next run on
    const late = []; for (const k in o) {
      const was = this.o[k]; if (JSON.stringify(was) === JSON.stringify(o[k])) continue; if (NEXT.includes(k)) { late.push(k); continue; } this.o[k] = o[k];
      const list = { cardio: this.cardio, trust: this.trust, bravery: this.brave }[k]; if (list) for (let i = 0; i < this.people; i++) list[i] = this.clamp(list[i] + o[k] - was);
      if (k === 'days') this.end = o.days * DAY; if (k === 'exodus') this.gFlee.fill(0); if (k === 'alert' && this.panic) this.alertAt = this.sealAt = o.alert ? this.t : Infinity;
    }
    return late;
  },
  measures() {                        // for the page: what is in force
    return { alarm: this.panic, curfew: this.curfew, closed: !!this.army, rail: !this.noRail, boat: !this.noBoat, sea: this.w.quays.length > 0, firemen: !this.noFire, care: this.careFacts(), saving: this.saving, rescue: this.o.rescue, saved: this.out.rescued, yachts: this.stations.reduce((n, s) => n + (s.port === 1 ? s.boats : 0), 0), tram: !this.noTram, tramEnd: this.o.tramEnd, police: this.marks.has('police') ? 2 : this.policeAt < Infinity ? 1 : 0, army: !!this.teams, soldiers: this.gar0 > this.people + this.cops, cops: this.cops, fireP: this.fire.police, fireA: this.fire.army, shootAt: this.o.shootAt, food: Math.max(0, this.foodAt + 21600 - this.t),
      free: this.teams ? this.teams.filter(T => !T.order && T.men.length).length : 0, orders: this.orders.map(o => ({ id: o.id, kind: o.kind, x: o.x, y: o.y, r: o.r, teams: this.teams ? this.teams.filter(T => T.order === o.id).length : 0, done: this.teams ? this.teams.filter(T => T.order === o.id && T.post && T.post.done).length : 0 })),
      blocked: [...this.blocked.keys()], dead: Array.from(this.deadZ.keys()).filter(z => this.deadZ[z]), towns: Array.from(this.townFort), open: Array.from(this.townOpen), folk: Array.from(this.townFolk), room: this.t - this.roomAt >= 600 || this.t < this.roomAt ? this.spare() : this.free, day2: this.t >= this.second };
  },

  /* ---------------- saving ---------------- */
  /* Everything that changes during a run, as plain data; what follows from the map and the settings is made again. */
  save() {
    this.finish(); const o = { rng: this.r.get(), o0: this.o0 }; for (const k of Object.keys(this)) if (!SKIP.has(k) && typeof this[k] !== 'function') o[k] = this[k]; o.varShut = this.w.varShut; o.regions = this.reg && this.reg.save(); return o;
  },
  load(o) {
    if (o.N !== this.N || o.homes !== this.homes) return false; const w = this.w, all = this.o; for (const k in o) if (!['rng', 'o0', 'varShut', 'regions'].includes(k)) this[k] = o[k]; this.o = { ...all, ...o.o }; if (!o.townOpen) { if (o.wide) this.townOpen.fill(1); this.townFort = this.townOn.map((v, t) => t && v); } delete this.wide; this.r.set(o.rng); w.shutVar(!!o.varShut); this.focus = null; this.job1 = null; this.exitT = null; this.gw = 0;
    const key = s => s.from + ',' + s.to, at = new Map(w.sites.map(s => [key(s), s])); for (const b of this.walls) { const s = at.get(key(b.site)); if (s && Math.abs(s.x - b.x) + Math.abs(s.y - b.y) < .1) b.site = s; }
    for (const i of this.street) this.fine[i] = 0; this.close = []; this.cz = this.linked = undefined; this.near = null; this.swept = false; if (o.regions) this.reg = Z.Regions.from(o.regions, this); this.mendSea(); this.mendCare(); return true;
  },
});
const NEXT = Z.NEXT = ['density', 'seed', 'police', 'soldiers', 'garrison', 'pantry', 'cars'];
const SKIP = new Set(['reg', 'quiet', 'w', 'r', 'job1', 'gHome', 'gUnit', 'gPeople', 'flats', 'name', 'life', 'larders', 'larderBy', 'sun', 'zoneB', 'zoneSites', 'exitT', 'bigOf', 'mark', 'hz', 'hp', 'link', 'gw', 'o0', 'kind', 'home', 'homeUnit', 'grp', 'shelfMax', 'ox', 'oy', 'homeTown', 'folk0', 'townGar', 'cz', 'cp', 'clink', 'linked', 'close', 'closeS', 'near']);
if (node) module.exports = Z;
})(typeof self !== 'undefined' ? self : this);
