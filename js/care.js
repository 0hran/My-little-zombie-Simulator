/* The firefighters, who in France run the ambulances: they fetch the sick and take them to hospital. Also people the viewer adds, and names the viewer gives.
   A crew is three ordinary residents who live near their station. They cannot see from outside how ill someone is; a patient can turn on board or in the hospital. */
(function (root) {
const node = typeof module !== 'undefined' && module.exports, Z = node ? require('./sim.js') : root.ZSim, W = node ? require('./world.js') : root.ZWorld, SPOTS = node ? require('./spots.js') : root.ZSpots;
const { HUMAN, BITTEN, ZOMBIE, DEAD, INSIDE, STREET, AWAY, VEHICLE, TRAVEL, LINGER, DOWN, DAY } = Z;
const HIDE = 2, ESCAPE = 4, ISOLATE = 7, CONCEAL = 8, BLOCK = 9, GUARD = 10, CREW = 3, PACE = 11, LOAD = 180, CALLS = .35, STAFF = 80;      // PACE: metres a second with the siren on. CALLS: chance per minute that a sick person rings. All guesses

Object.assign(W.World.prototype, {
  setCare() {                         // the hospitals and fire stations of this region, each with its building and street corner
    const D = SPOTS[this.place.id], B = this.d.buildings, at = ([name, x, y]) => { let b = -1, bd = 120 ** 2; B.forEach((q, k) => { const d = (q.x - x) ** 2 + (q.y - y) ** 2 - Math.min(2500, q.big || 0); if (d < bd) { bd = d; b = k; } }); return { name, b, node: b >= 0 ? B[b].d[0] : this.nodeAt(x, y), x: b >= 0 ? B[b].d[1] : x, y: b >= 0 ? B[b].d[2] : y }; };
    this.hospitals = D.care.map(at).filter(q => q.b >= 0); this.firehouses = D.fire.map(at); this.wards = new Set(this.hospitals.map(q => q.b)); for (const q of this.hospitals) if (!B[q.b].n || B[q.b].n === B[q.b].a || /^\d/.test(B[q.b].n)) B[q.b].n = q.name; for (const b of this.wards) { const s = B[b].s || [0, 0, 0]; B[b].s = [s[0], s[1], s[2] + STAFF]; }      // about 400 people work in each by day: a guess
    const at2 = this.off.slice(), wide = this.wide = new Uint8Array(this.to.length); for (let k = 0; k < this.ea.length; k++) { const c = this.ec[k]; if (c > 1 && c <= 12) { wide[at2[this.ea[k]]++] = wide[at2[this.eb[k]]++] = c <= 8 ? 1 : 0; } }
  },
  onWay(T, t) {                       // where an engine drawn by the page is; T: [x, y, sick on board, when it is at the first corner, corners...]
    if (T.length < 6) return [T[0], T[1], 0, 1]; let s = Math.max(0, (t - T[3]) * PACE), k = 4, d = 1, a = T[4], b = T[5]; for (; k + 1 < T.length; k++) { a = T[k]; b = T[k + 1]; d = Math.hypot(this.nx[b] - this.nx[a], this.ny[b] - this.ny[a]) || .1; if (s <= d) break; s -= d; } const u = Math.min(1, s / d), X = (this.nx[b] - this.nx[a]) / d, Y = (this.ny[b] - this.ny[a]) / d;
    return [this.nx[a] + X * d * u, this.ny[a] + Y * d * u, X, Y];
  },
  /* The quickest way for a fire engine, or null. `shut(a, b)`: something stands across the street between two corners. It creeps along footways. */
  byRoad(a, b, shut) {
    const n = this.n, S = this.road1 || (this.road1 = { g: new Float32Array(n), from: new Int32Array(n), run: new Uint32Array(n), k: 0 }), run = ++S.k, { nx, ny } = this, h = v => Math.hypot(nx[v] - nx[b], ny[v] - ny[b]);
    const H = [[h(a), a]], push = q => { let i = H.length; H.push(q); while (i) { const p = (i - 1) >> 1; if (H[p][0] <= q[0]) break; H[i] = H[p]; i = p; } H[i] = q; };
    const pop = () => { const top = H[0], q = H.pop(); if (H.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= H.length) break; if (c + 1 < H.length && H[c + 1][0] < H[c][0]) c++; if (H[c][0] >= q[0]) break; H[i] = H[c]; i = c; } H[i] = q; } return top; };
    S.g[a] = 0; S.from[a] = -1; S.run[a] = run; let left = 2e6;
    while (H.length && left--) {
      const [f, v] = pop(); if (v === b) { const P = []; for (let u = b; u >= 0; u = S.from[u]) P.push(u); return P.reverse(); } if (f > S.g[v] + h(v) + .5) continue;
      for (let e = this.off[v]; e < this.off[v + 1]; e++) { const u = this.to[e]; if (this.wet && this.wet[u]) continue; const g = S.g[v] + Math.hypot(nx[u] - nx[v], ny[u] - ny[v]) * (this.wide[e] ? 1 : 5); if (S.run[u] === run && S.g[u] <= g) continue; if (shut(v, u)) continue; S.run[u] = run; S.g[u] = g; S.from[u] = v; push([g + h(u), u]); }
    }
    return null;
  },
});

Object.assign(Z.Sim.prototype, {
  setupCare() {
    this.noFire = false; this.trucks = []; this.calls = []; this.rang = new Set(); this.rig = new Map(); this.fetched = 0; this.lostH = new Set(); this.named = new Map(); this.settlers = []; this.added = 0; this.crewsLost = 0; this.brigade = new Set();      // brigade: everyone who ever served, they keep the uniform. rig: person -> the fire engine they are in
  },
  /* ---------------- the crews ---------------- */
  sharing() {                         // three engines a station, fewer when only a part of the population is simulated: spread evenly, first over the stations of the city itself. None on an island without a hospital
    const w = this.w, sends = w.sends || (w.sends = w.firehouses.map(q => w.hospitals.some(p => w.byRoad(q.node, p.node, () => false)))), H = w.firehouses.map((q, h) => h).filter(h => sends[h]).sort((a, b) => !!w.town[w.firehouses[a].node] - !!w.town[w.firehouses[b].node] || a - b), each = 3 * this.o.density / 100; let due = Math.max(0, .999 - each), gave = 0;
    return H.map(h => { due += each; const n = Math.floor(due + 1e-9) - gave; gave += n; return [h, n]; });
  },
  recruit() {                         // at the first call, then every morning: engines without a crew get residents from the neighbourhood
    const w = this.w, part = this.o.density / 100; if (!this.trucks.length) this.sharing().forEach(([h, n]) => { const q = w.firehouses[h]; for (let k = n; k > 0; k--) this.trucks.push({ id: this.trucks.length, h, crew: [], state: 'none', path: null, S: null, t0: 0, until: 0, patient: -1, sick: [], x: q.x, y: q.y, hosp: -1, tries: 0, n: 0 }); });
    const need = new Map(); for (const T of this.trucks) if (T.state === 'none' && this.townOn[w.town[w.firehouses[T.h].node]]) { const l = need.get(T.h); l ? l.push(T) : need.set(T.h, [T]); }
    for (const [h, L] of need) {
      const q = w.firehouses[h], B = w.d.buildings, near = []; for (let i = 0; i < this.residents; i++) if (this.kind[i] === 0 && this.state[i] === HUMAN && this.loc[i] === INSIDE && this.choice[i] < 3 && !this.errand[i] && this.age[i] >= 20 && this.age[i] < 56 && !this.diaries.has(i) && !this.rig.has(i)) { const b = B[this.home[i]], d = (b.x - q.x) ** 2 + (b.y - q.y) ** 2; if (d < 4e6) near.push([d, i]); }
      near.sort((a, b) => a[0] - b[0]); for (const T of L) { if (near.length < CREW) break; T.crew = near.splice(0, CREW).map(p => p[1]); Object.assign(T, { state: 'idle', x: q.x, y: q.y, path: null, patient: -1, sick: [], tries: 0 }); T.n++; T.lost = false; for (const i of T.crew) { this.seat(i, T); this.brigade.add(i); } }
    }
  },
  seat(i, T) { this.leave(i); this.loc[i] = VEHICLE; this.veh[i] = null; this.on[i] = null; this.leg[i] = null; this.plan[i] = null; this.errand[i] = 0; this.mode[i] = TRAVEL; this.dest[i] = -1; this.x[i] = this.px[i] = T.x; this.y[i] = this.py[i] = T.y; this.rig.set(i, T); },
  aboard1(i, T) { return this.rig.get(i) === T && this.loc[i] === VEHICLE && this.state[i] <= BITTEN; },
  truckAt(T, t) {                     // where an engine is: [x, y, heading, index of the last corner]
    const P = T.path, S = T.S, w = this.w; if (!P) return [T.x, T.y, 0, 1, 0]; const s = Math.max(0, Math.min(S[S.length - 1], (t - T.t0) * PACE)); let k = 0; while (k < S.length - 2 && S[k + 1] <= s) k++;
    const a = P[k], b = P[Math.min(P.length - 1, k + 1)], d = Math.hypot(w.nx[b] - w.nx[a], w.ny[b] - w.ny[a]) || 1, u = Math.min(1, (s - S[k]) / d); return [w.nx[a] + (w.nx[b] - w.nx[a]) * u, w.ny[a] + (w.ny[b] - w.ny[a]) * u, (w.nx[b] - w.nx[a]) / d, (w.ny[b] - w.ny[a]) / d, k];
  },
  blockedRoad(a, b) { return this.cutAt[a] > 0 && this.wallOn(this.w.nx[a], this.w.ny[a], this.w.nx[b], this.w.ny[b]) !== null; },
  drive1(T, state, to, from) {        // sets off for a street corner; false if every way is blocked
    const w = this.w, P = w.byRoad(from === undefined ? w.nodeAt(T.x, T.y) : from, to, (a, b) => this.blockedRoad(a, b)); if (!P) return false; const S = [0]; for (let k = 1; k < P.length; k++) S.push(S[k - 1] + Math.max(.1, Math.hypot(w.nx[P[k]] - w.nx[P[k - 1]], w.ny[P[k]] - w.ny[P[k - 1]])));
    Object.assign(T, { state, path: P, S, t0: this.t, until: this.t + S[S.length - 1] / PACE }); T.n++; return true;
  },
  stand(T, state, until) { [T.x, T.y] = this.truckAt(T, this.t); Object.assign(T, { state, path: null, S: null, until }); T.n++; },
  goBack1(T) { T.patient = -1; T.sick = []; if (!this.drive1(T, 'back', this.w.firehouses[T.h].node)) this.stand(T, 'stuck', this.t + 1800); },
  hospitalFor(x, y) { let best = -1, bd = Infinity; this.w.hospitals.forEach((q, k) => { if (!this.townOn[this.w.town[q.node]]) return; if (this.zIn[q.b] > 3) { if (!this.lostH.has(k)) { this.lostH.add(k); this.log('alert', `Zombies in the hospital ${q.name}: firefighters no longer take anyone there`, q.x, q.y); } return; } const d = (q.x - x) ** 2 + (q.y - y) ** 2; if (d < bd) { bd = d; best = k; } }); return best; },
  spill(T, why) {                     // everybody out into the street; the engine stays where it is
    this.stand(T, 'none', 0); T.lost = true; this.crewsLost++; const w = this.w, n = w.nodeAt(T.x, T.y), l = [...T.crew, ...T.sick].filter(i => this.rig.get(i) === T && this.loc[i] === VEHICLE); T.crew = []; T.sick = []; T.patient = -1;
    for (const i of l) { this.rig.delete(i); this.goOut(i, n, w.nx[n], w.ny[n]); this.plan[i] = null; this.mode[i] = LINGER; this.wait[i] = this.t + 2; if (why) this.note(i, why); } this.emit(T.x, T.y, 130, 120); return l;
  },
  crash1(i) {                         // called when someone turns inside an engine: returns the others
    const T = this.rig.get(i); this.once('back', 'mark2', `${this.name[i]} turns in the back of a fire engine`, ...this.truckAt(T, this.t).slice(0, 2)); return this.spill(T, `${this.name[i]} turns on board, everyone gets out`).filter(k => k !== i);
  },
  offRig(i) { const T = this.rig.get(i); this.rig.delete(i); T.crew = T.crew.filter(k => k !== i); T.sick = T.sick.filter(k => k !== i); if (this.loc[i] === VEHICLE) { const n = this.w.nodeAt(T.x, T.y); this.goOut(i, n, T.x, T.y); } },      // dies on board: the body stays by the road
  rideOf(i, does) { const T = this.rig.get(i), sick = T.sick.includes(i), q = this.w.firehouses[T.h].name; return sick ? 'In a fire engine, on the way to hospital' : does ? { idle: `Firefighter, waits for a call`, out: 'Firefighter, on the way to a patient', load: 'Firefighter, with a patient', ride: 'Firefighter, takes a patient to hospital' }[T.state] || 'Firefighter, on the way back' : T.state === 'idle' ? `At the fire station ${q}` : 'In a fire engine'; },
  outside() { return this.trucks.filter(T => T.lost || (T.state !== 'none' && T.state !== 'idle')); },      // engines in the streets, also those left without a crew
  riding(l) { const out = this.outside(), r = []; for (const i of l) if (this.loc[i] === VEHICLE && this.rig.has(i)) { const k = out.indexOf(this.rig.get(i)); if (k >= 0) r.push([i, k]); } return r; },      // of these people, who is in which of them
  engines() {                         // for the page: those that are out, with the next two minutes of their way
    return this.outside().map(T => {
      const sick = T.state === 'ride' ? 1 : 0; if (!T.path) return [T.x, T.y, sick, 0]; const S = T.S, s = (this.t - T.t0) * PACE; let a = 0; while (a < S.length - 2 && S[a + 1] < s - 700) a++; let b = a + 1; while (b < S.length - 1 && S[b] < s + 1400) b++;
      return [T.x, T.y, sick, T.t0 + S[a] / PACE, ...T.path.slice(a, b + 1)];
    });
  },
  careFacts() { const T = this.trucks, h = this.w.hospitals; return { trucks: T.length ? T.filter(q => q.state !== 'none').length : this.sharing().reduce((n, q) => n + (this.townOn[this.w.town[this.w.firehouses[q[0]].node]] ? q[1] : 0), 0), out: T.filter(q => q.state === 'out' || q.state === 'load' || q.state === 'ride').length, calls: this.rang.size, waiting: this.calls.length, fetched: this.fetched, lost: this.crewsLost, hospitals: h.length, overrun: h.filter(q => this.zIn[q.b] > 3).length, added: this.added, places: this.places1() }; },
  places1() { if (this.placesAt === undefined || this.t - this.placesAt >= 600 || this.t < this.placesAt) { this.placesAt = this.t; let a = 0, b = 0; for (let k = this.residents; k < this.people; k++) if (this.kind[k] === 2 && this.state[k] === HUMAN && this.loc[k] === AWAY && this.townOpen[this.homeTown[k]]) this.aware[k] ? b++ : a++; this.placesN = a + Math.min(b, this.spare()); } return this.placesN; },      // how many can still be added
  /* ---------------- once a minute ---------------- */
  care() {
    const t = this.t; if (!this.w.firehouses.length || this.o.firemen === false) return;
    if (this.trucks.length && t % DAY === 3600) this.recruit();
    if (!this.noFire) for (const i of this.bitten) {
      const c = this.choice[i]; if (this.state[i] !== BITTEN || this.rang.has(i) || this.rig.has(i) || this.kind[i] >= 3 || (this.loc[i] !== INSIDE && this.loc[i] !== STREET) || c === CONCEAL || c === ESCAPE || c === BLOCK || c === GUARD || this.asleep[i] || this.asleepTown(i) || this.r() > CALLS) continue;      // whoever hides the bite does not ring
      if (!this.trucks.length) this.recruit(); this.rang.add(i); this.calls.push({ i, t }); this.plan[i] = null;      // stays and waits
      this.note(i, 'Feels ill and calls the firefighters'); this.once('sos', 'mark', 'First call to the firefighters: someone bitten is very ill', this.x[i], this.y[i]);
    }
    if (this.calls.length) this.calls = this.calls.filter(q => {
      const i = q.i; if (this.noFire || this.state[i] !== BITTEN || t - q.t > 10800 || this.loc[i] === AWAY || this.loc[i] === VEHICLE) { if (this.state[i] === BITTEN) this.rang.delete(i); return false; }
      const ready = this.trucks.filter(T => T.state === 'idle' && T.until <= t).sort((a, b) => Math.hypot(a.x - this.x[i], a.y - this.y[i]) - Math.hypot(b.x - this.x[i], b.y - this.y[i])).slice(0, 2);
      for (const T of ready) { T.tries = 0; if (this.drive1(T, 'out', this.node[i])) { T.patient = i; this.note(i, `Firefighters set off from ${this.w.firehouses[T.h].name}`); return false; } T.until = t + 600; if ((q.no = (q.no || 0) + 1) > 1) { this.note(i, 'The firefighters find no way through'); return false; } } return true;
    });
    for (const T of this.trucks) if (T.state !== 'none') this.truck1(T);
  },
  truck1(T) {
    const t = this.t, w = this.w;
    if (T.path) {
      const [x, y, , , k] = this.truckAt(T, t); T.x = x; T.y = y; for (const i of [...T.crew, ...T.sick]) if (this.rig.get(i) === T) { this.x[i] = this.px[i] = x; this.y[i] = this.py[i] = y; }
      if (T.state !== 'back') this.emit(x, y, 130, 60);      // the siren
      if (T.until > t) { for (let j = k + 1; j + 1 < T.path.length; j++) if (this.blockedRoad(T.path[j], T.path[j + 1])) { if (!this.drive1(T, T.state, T.path[T.path.length - 1], T.path[k])) { if (T.state === 'ride') this.spill(T, 'The street is blocked, everyone gets out'); else if (T.state === 'out') this.goBack1(T); else this.stand(T, 'stuck', t + 1800); } break; } return; }      // a barricade has gone up on the way
    } else if (T.until > t) return;
    if (T.state === 'idle') { if (t % 3600 === 0) for (const i of T.crew) { this.hunger[i] = 0; this.energy[i] = 85; } }      // they eat and sleep at the station
    else if (T.state === 'stuck') this.goBack1(T);
    else if (T.state === 'back') { this.stand(T, 'idle', t + 300); const q = w.firehouses[T.h]; T.x = q.x; T.y = q.y; if (!T.crew.length) T.state = 'none'; }
    else if (T.state === 'out') this.atPatient(T);
    else if (T.state === 'load') this.loadUp(T);
    else if (T.state === 'ride') this.atHospital(T);
  },
  atPatient(T) {
    const p = T.patient, w = this.w, t = this.t, gone = this.loc[p] === AWAY || this.loc[p] === VEHICLE || this.state[p] === DEAD; if (gone) return this.goBack1(T);
    if (Math.hypot(this.x[p] - T.x, this.y[p] - T.y) > 90 && T.tries++ < 3 && this.state[p] === BITTEN) { if (!this.drive1(T, 'out', this.node[p])) this.goBack1(T); return; }
    this.stand(T, 'load', t + LOAD); const n = w.nodeAt(T.x, T.y), out = T.crew.filter(i => this.aboard1(i, T));      // they get out and walk up to the patient
    for (const i of out) { this.goOut(i, n, w.nx[n] + (this.r() - .5) * 4, w.ny[n] + (this.r() - .5) * 4); this.mode[i] = LINGER; this.wait[i] = t + LOAD; }
    if (this.state[p] === BITTEN && this.loc[p] === STREET && this.mode[p] !== DOWN) { this.mode[p] = LINGER; this.wait[p] = t + LOAD; }
    const there = this.loc[p] === INSIDE ? this.inside[this.bld[p]].filter(z => this.state[z] === ZOMBIE).slice(0, 3) : this.state[p] === ZOMBIE && Math.hypot(this.x[p] - T.x, this.y[p] - T.y) < 90 ? [p] : [];      // too late: it is a zombie that waits for them
    if (there.length) { this.once('late', 'mark', 'Firefighters reach a patient who has already turned', T.x, T.y); for (const z of there) { const l = out.filter(i => this.state[i] === HUMAN); if (l.length) this.attack(z, this.pick(l), false, 2); } }
  },
  loadUp(T) {                         // whoever of the crew is still fit and near gets back in; so does the patient
    const p = T.patient, t = this.t, by = i => this.loc[i] === STREET && this.mode[i] !== DOWN && Math.hypot(this.x[i] - T.x, this.y[i] - T.y) < 150, fit = T.crew.filter(i => this.state[i] === HUMAN && by(i)), hurt = T.crew.filter(i => this.state[i] === BITTEN && by(i));
    for (const i of T.crew) this.rig.delete(i); T.crew = fit; if (!fit.length) { this.once('left', 'mark2', 'A fire engine is left behind, its crew is gone', T.x, T.y); this.crewsLost++; T.crew = []; T.sick = []; T.patient = -1; T.state = 'none'; T.lost = true; T.n++; return; }
    for (const i of fit) this.seat(i, T); const sick = this.state[p] === BITTEN && (this.loc[p] === INSIDE || this.loc[p] === STREET) && Math.hypot(this.x[p] - T.x, this.y[p] - T.y) < 150 ? [p, ...hurt] : hurt;
    if (!sick.length) return this.goBack1(T); const h = this.hospitalFor(T.x, T.y); if (h < 0 || !this.drive1(T, 'ride', this.w.hospitals[h].node)) return this.goBack1(T);
    T.hosp = h; T.sick = sick; for (const i of sick) { this.seat(i, T); this.note(i, `Firefighters take them to the hospital ${this.w.hospitals[h].name}`); }
  },
  atHospital(T) {
    const q = this.w.hospitals[T.hosp]; if (this.zIn[q.b] > 3) { const h = this.hospitalFor(T.x, T.y); if (h >= 0 && h !== T.hosp && this.drive1(T, 'ride', this.w.hospitals[h].node)) { T.hosp = h; return; } this.spill(T, 'The hospital is full of zombies'); return; }
    for (const i of T.sick) if (this.aboard1(i, T)) { this.rig.delete(i); this.fetched++; this.enter(i, q.b, -1); this.unit[i] = -1; this.choice[i] = ISOLATE; this.forced[i] = 1; this.mode[i] = LINGER; this.wait[i] = this.turnAt[i] + 1; this.note(i, `Is in the hospital ${q.name}`); }
    if (this.fetched) this.once('fetched', 'mark', `Firefighters bring the first bitten patient to the hospital ${q.name}`, q.x, q.y); T.sick = []; this.goBack1(T);
  },
  /* ---------------- the viewer's people ---------------- */
  rename(i, name) { name = String(name).replace(/\s+/g, ' ').trim().slice(0, 40); if (!name || !(i >= 0 && i < this.N)) return false; this.name[i] = name; this.named.set(i, name); return name; },
  /* Adds `n` healthy people at a place, or in building b. They move in with households nearby. They take the places of commuters and visitors who are not in
     the city, so that there are never more people than at the start. Returns who they are, or why not. */
  addPeople(x, y, b, n, name) {
    const w = this.w, B = w.d.buildings, v0 = b >= 0 ? B[b].d[0] : w.nodeAt(x, y); if (v0 < 0 || (w.wet && w.wet[v0]) || Math.hypot(w.nx[v0] - x, w.ny[v0] - y) > 150 && b < 0) return 'nowhere'; const town = w.town[v0]; if (town && !this.townOpen[town]) return 'closed'; if (town && this.townOn[town] === 0 && this.townFort[town]) return 'closed';
    n = Math.max(1, Math.min(1000, n | 0)); const free = [], take = (known, m) => { for (let k = this.residents; k < this.people && free.length < m; k++) if (this.kind[k] === 2 && this.state[k] === HUMAN && this.loc[k] === AWAY && this.townOpen[this.homeTown[k]] && !!this.aware[k] === known && !this.diaries.has(k)) free.push(k); }; take(false, n); if (free.length < n) take(true, Math.min(n, free.length + this.spare())); if (!free.length) return 'full';      // those who would have come back count as there already
    const homes = b >= 0 && this.flats[b].length ? this.flats[b].slice() : []; if (!homes.length) { const L = []; B.forEach((q, k) => { if (this.flats[k].length && w.town[q.d[0]] === town) L.push([(q.x - x) ** 2 + (q.y - y) ** 2, k]); }); L.sort((p, q) => p[0] - q[0]); for (const [, k] of L) { homes.push(...this.flats[k]); if (homes.length >= Math.max(3, free.length / 2)) break; } } if (!homes.length) return 'nowhere';
    const S = [v0], seen = new Set(S); for (let h = 0; h < S.length && S.length < free.length / 3; h++) for (let e = w.off[S[h]]; e < w.off[S[h] + 1]; e++) if (!seen.has(w.to[e]) && !(w.wet && w.wet[w.to[e]]) && !this.blockedRoad(S[h], w.to[e])) { seen.add(w.to[e]); S.push(w.to[e]); }
    free.forEach((i, k) => {
      const g = homes[k % homes.length]; this.settlers.push([i, g]); this.settle1(i, g); this.pantry[g] += this.o.pantry; this.rang.delete(i); this.packed[i] = 0; this.way[i] = 0;
      this.aware[i] = 0; this.know[i] = 0; this.choice[i] = 0; this.forced[i] = 0; this.hunger[i] = 0; this.energy[i] = 85; this.carry[i] = 0; this.errand[i] = 0; this.asleep[i] = 0; this.knocks[i] = 0; this.trust[i] = this.trust0[i]; this.wake[i] = Infinity;
      if (b >= 0) this.enter(i, b, b === this.home[i] ? this.homeUnit[i] : -1); else { const v = S[k % S.length], a = this.r() * 6.283, d = free.length > 1 ? this.r() * Math.min(5, w.width[v] * .4) : 0; this.goOut(i, v, w.nx[v] + Math.cos(a) * d, w.ny[v] + Math.sin(a) * d); this.dest[i] = -10 - v; this.mode[i] = LINGER; this.wait[i] = this.t + 120 + this.r() * 900; }
      this.plan[i] = [[this.t + 900 + this.r() * 5400, this.home[i]]]; this.enqueue(i); this.note(i, 'Arrives in the city'); if (this.panic) this.warned(i);
    });
    if (name && free.length === 1) this.rename(free[0], name); this.added += free.length; this.placesAt = undefined; if (free.length <= 5) for (const i of free) this.track(i, true);
    return free.map(i => [i, this.home[i], this.homeUnit[i]]);
  },
  settle1(i, g) { this.kind[i] = 0; this.home[i] = this.gHome[g]; this.homeUnit[i] = this.gUnit[g]; this.grp[i] = g; this.life[i] = 'home'; this.job[i] = -1; this.gPeople[g].push(i); this.homeTown[i] = this.w.townOf[this.home[i]]; },
  mendCare() { for (const [i, name] of this.named) this.name[i] = name; for (const [i, g] of this.settlers) this.settle1(i, g); },      // after loading: names and homes are made again from the seed
});
if (node) module.exports = Z;
})(typeof self !== 'undefined' ? self : this);
