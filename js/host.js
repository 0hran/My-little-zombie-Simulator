/* Runs the simulation and tells the page what to draw. Lives in a worker (js/worker.js), on another core than the page;
   where workers are not available the same code runs inside the page (js/link.js). */
'use strict';
(function (root) {
const Z = root.ZSim, now = () => performance.now();

/* The run is kept in the browser (IndexedDB), so that it goes on after the page was closed or updated. */
const base = f => new Promise(ok => {
  try {
    const q = indexedDB.open('zombies-nice', 1); q.onupgradeneeded = () => q.result.createObjectStore('runs'); q.onerror = q.onblocked = () => ok(null);
    q.onsuccess = () => { const db = q.result; try { const T = db.transaction('runs', 'readwrite'), r = f(T.objectStore('runs')); T.oncomplete = () => { db.close(); ok(r.result); }; T.onabort = () => { console.warn('Run not kept: ' + (T.error && T.error.message)); db.close(); ok(null); }; } catch (e) { console.warn('Run not kept: ' + e.message); db.close(); ok(null); } };
  } catch (e) { ok(null); }
}), KEEP = 1;

class Host {
  constructor(post, local) { this.post = post; this.local = local; this.pool = new Map(); this.s = null; }
  on(m) {
    if (m.back) for (const b of m.back) { const l = this.pool.get(b.byteLength); l ? l.length < 6 && l.push(b) : this.pool.set(b.byteLength, [b]); }
    if (m.ids) { this.ids = m.ids; this.sel = m.sel; this.sound = m.sound; }
    if (m.k === 'world') this.w = m.world || new Z.World(JSON.parse(new TextDecoder().decode(m.data)));
    else if (m.k === 'new') { if (m.resume) this.resume(m); else this.begin(m); }
    else if (m.k === 'step') this.step(m);
    else if (m.k === 'do') { this.s.finish(); const value = this['do_' + m.f](...m.a); this.reply({ k: 'done', id: m.id, value }, true); }
  }
  sign() { return [KEEP, this.w.n, this.w.d.buildings.length, this.w.d.edges ? this.w.d.edges.length : 0].join(); }      // another map cannot go on with it
  async resume(m) {                   // takes up the run left behind, if there is one
    const q = await base(o => o.get('last')); if (q && q.sign === this.sign()) { try { for (let k = 0; k < (q.parts || 0); k++) Object.assign(q.run, await base(o => o.get('last.' + k))); return this.begin({ ...m, opts: q.run.o0 }, q.run); } catch (e) { console.error(e); } } this.begin(m);
  }
  keep() {                            // now and then, and when the page asks
    const s = this.s; if (!s || !this.begun() || s.t === this.keptT) return; this.keptT = s.t; this.keptAt = now(); const run = s.save(), parts = []; let size = Infinity;
    for (const k in run) if (ArrayBuffer.isView(run[k])) { if (size + run[k].byteLength > 5e7) { parts.push({}); size = 0; } size += run[k].byteLength; parts[parts.length - 1][k] = run[k]; delete run[k]; }      // browsers refuse more than 133 MB in one piece, and the whole city takes twice that. Only plain arrays of numbers go apart: other things point at each other
    base(o => { o.put(this.w.place.id, 'where'); parts.forEach((q, k) => o.put(q, 'last.' + k)); return o.put({ sign: this.sign(), region: this.w.place.id, run, parts: parts.length }, 'last'); });
  }
  begun() { return this.s.zero >= 0 || this.s.reg.begun; }
  do_keep() { this.keep(); }
  do_rename(i, name) { return this.s.rename(i, name); }
  do_add(x, y, b, n, name) { const s = this.s, q = s.addPeople(x, y, b, n, name); s.roomAt = -1e9; return q; }
  do_order(what, x, y) { return this.s.order(what, x, y); }
  do_build(i, x, y) { return this.s.build(i, x, y); }
  do_apply(o) { return this.s.apply(o); }
  begin(m, old) {
    if (this.w.stage.x || this.w.stage.y !== 40) this.w.setStage(0, 40);
    const reg = m.move && this.s ? this.s.reg : null, was = this.s; if (reg) { was.finish(); reg.fold(was); }      // another region: the one left behind becomes a few numbers
    const s = this.s = new Z.Sim(this.w, { ...m.opts, ...this.w.place.opts, ...(reg ? { density: was.o.density, seed: was.o.seed } : null) }); const resumed = !!old && s.load(old), nB = this.w.d.buildings.length;
    this.run = m.run; this.acc = 0; this.sent = 0; this.told = 0; this.nh = this.ne = this.np = 0; this.lastT = -1; this.carsAt = -1e9; this.coarse = -1; this.noise = this.wreck = this.army = this.lyV = undefined; this.keptT = resumed ? s.t : -1; this.keptAt = now();
    if (reg) reg.move(s); else if (!s.reg) new Z.Regions(s).attach(s); else s.reg.sim = s;
    this.lived = null; this.live = new Float32Array(nB); this.ill = new Float32Array(nB);
    this.post({ k: 'ready', run: this.run, st: { resumed, moved: !!reg, N: s.N, people: s.people, residents: s.residents, end: s.end, o: s.o, name: s.name, hospitals: this.w.hospitals.map(q => q.b), kind: s.kind.slice(), home: s.home.slice(), homeUnit: s.homeUnit.slice(), shelfMax: s.shelfMax.slice(), larders: s.larders, caps: s.caps, jamGap: s.jamGap,
      stations: s.stations.map(q => ({ name: q.name, x: q.x, y: q.y, main: q.main, port: q.port || 0 })) } }, []);
    this.reply({ k: 'step' }, true);
  }
  /* ---- orders from the page ---- */
  do_sync() {}
  do_set(k, v) { this.s.o[k] = v; }
  do_stage(x, y) { this.s.setStage(x, y); this.acc = 0; }
  do_track(i, on) { this.s.track(i, on); }
  do_choose(i, c) { this.s.way[i] = 0; this.s.choose(i, c, true); }
  do_begin(where) { return this.s.begin(where) ? this.first() : false; }
  do_infect(i) { const s = this.s, first = !this.begun(); if (!s.infect(i)) return false; s.track(i, true); return first ? this.first() : 'more'; }
  first() {                            // the outbreak has a patient zero: track them, and three people nearby to start with
    const s = this.s, z = s.zero, near = []; s.track(z, true);
    for (let i = 0; i < s.residents; i++) if (i !== z && s.kind[i] === 0 && s.state[i] === 0 && s.loc[i] !== Z.AWAY && Math.hypot(s.x[i] - s.x[z], s.y[i] - s.y[z]) < 400) near.push(i);
    for (let k = 0; k < 3 && near.length; k++) s.track(near[(k * .31 + .17) * near.length | 0], true);
    return 'first';
  }
  /* ---- time ---- */
  step(m) {
    const s = this.s, far = !this.local && m.jump, end = now() + (far ? 300 : !this.local ? 40 : m.jump ? 30 : m.speed > 300 ? 24 : 13), due = () => now() > end || (!far && now() - this.sent > 120);      // due: time to show something. When time jumps, few pictures and much work: the page may be slow to draw
    let busy = false;
    if (m.jump) {
      s.focus = null;
      while (s.t < m.jump) {
        const q = s.partly(end); if (q === undefined) { busy = true; break; } if (!q) break;
        if (due()) break;
      }
      this.acc = 0;
    } else if (m.play) {
      if (!s.job1) s.focus = m.focus; this.acc += m.dt * m.speed;
      while (s.job1 || this.acc >= (s.focus ? 1 : s.coarseDt)) {
        const t = s.t, q = s.partly(end); if (q === undefined) { busy = true; break; } if (!q) { this.acc = 0; break; }
        this.acc -= s.t - t; if (due()) break;
      }
      this.acc = Math.max(0, Math.min(this.acc, s.coarseDt));      // too much for this computer: let time slip
    }
    const still = !m.play && !!m.jump && s.t >= m.jump;      // time stops here: the page needs everything, nothing more will come
    if (busy) this.post({ k: 'step', run: this.run, busy }, []);     // in the middle of a step: the page goes on with what it has
    else if (now() - this.keptAt > 150000 && !s.job1) { this.reply({ k: 'step', more: false }, still); this.keep(); }
    else this.reply({ k: 'step', more: m.play && this.acc >= (s.focus ? 1 : s.coarseDt) }, still);
  }
  /* ---- what the page gets ---- */
  take(A, n, round) {                 // an array to send away; the page sends them back to be used again
    const size = (round ? 2 ** Math.ceil(Math.log2(Math.max(256, n))) : n) * A.BYTES_PER_ELEMENT, l = this.pool.get(size), b = l && l.length ? l.pop() : new ArrayBuffer(size); this.move.push(b); return new A(b);
  }
  copy(a) { const c = this.take(a.constructor, a.length); c.set(a); return c; }
  reply(m, all) {
    const s = this.s, T = now(), move = this.move = [];
    m.run = this.run; m.t = s.t; m.acc = this.acc; m.focus = s.focus !== null; m.lastCoarse = s.lastCoarse; m.coarseDt = s.coarseDt;
    const whole = all || T - this.told > (s.street.length > 20000 ? 700 : 250) && s.t !== this.toldT, fresh = whole || s.t !== this.lastT;
    if (fresh) { this.lastT = s.t; this.sent = T; this.people(m); }
    if (whole) { this.whole(m); this.told = now(); this.toldT = s.t; }
    this.post(m, move);
  }
  people(m) {                         // everyone in the street, and those the page watches
    const s = this.s, S = s.street, n = S.length, I = this.take(Int32Array, n, true), P = this.take(Float32Array, n * 6, true), U = this.take(Uint8Array, n * 4, true), g = this.w.stage;
    for (let q = 0, a = 0, b = 0; q < n; q++) {
      const i = S[q], x = s.x[i], y = s.y[i]; I[q] = i;
      P[a++] = x; P[a++] = y; P[a++] = s.px[i]; P[a++] = s.py[i]; P[a++] = x > g.x0 && x < g.x1 && y > g.y0 && y < g.y1 ? s.up(i) : 0; P[a++] = s.head[i];
      U[b++] = s.state[i]; U[b++] = s.mode[i]; U[b++] = s.brigade && s.brigade.has(i) || s.rig.has(i) ? 3 : s.aware[i]; U[b++] = s.fine[i];
    }
    m.street = { n, I, P, U };
    const w = new Set([...this.ids, ...s.diaries.keys()]); if (s.zero >= 0) w.add(s.zero); w.delete(-1); this.watch = w;
    m.watch = [...w].map(i => [i, s.x[i], s.y[i], s.px[i], s.py[i], s.loc[i] === Z.STREET ? s.up(i) : 0, s.head[i], s.state[i], s.loc[i], s.bld[i], s.fine[i]]);
    m.shots = s.shots.filter(q => s.t - q.t < 3).map(q => ({ ...q }));
    m.trams = s.trams.map(v => [v.l, v.s0, v.s1, v.t0, v.t1, v.riders.length, v.sick ? 1 : 0]);
    m.trucks = s.engines(); m.riding = s.riding ? s.riding(w) : [];
    m.begun = this.begun(); m.foreign = s.foreign; m.zero = s.zero; m.night = s.night;
    const last = s.noises[s.noises.length - 1]; if (last !== this.noise) { this.noise = last; m.noises = s.noises.slice(); }
    if (s.t >= this.carsAt + 4 || s.lastCoarse !== this.coarse || s.t < this.carsAt) {
      this.carsAt = s.t; this.coarse = s.lastCoarse; const on = s.onRoad.filter(l => s.lane[l].length); let c = 0; for (const l of on) c += s.lane[l].length;
      const L = this.take(Int32Array, on.length * 2, true), R = this.take(Float64Array, c, true), D = this.take(Int32Array, c, true); let k = 0;
      on.forEach((l, j) => { L[2 * j] = l; L[2 * j + 1] = s.lane[l].length; for (const v of s.lane[l]) { R[k] = v.ready; D[k++] = v.seed; } });
      m.cars = { n: on.length, L, R, D };
    }
  }
  whole(m) {                          // figures, buildings and everybody's state: a few times a second
    const s = this.s, B = this.w.d.buildings, { live, ill } = this;
    for (let i = 0; i < B.length; i++) { const n = s.zIn[i] + s.hIn[i]; ill[i] = n ? s.zIn[i] / n : ill[i] * .98; }
    for (const i of this.w.stage.buildings) {
      const l = s.inside[i]; let on = 0, inf = 0;
      for (const k of l) { if (s.state[k] !== Z.HUMAN) inf++; if (s.lightOn(k)) on++; }      // on: awake with the light on
      live[i] = Math.min(1, on / Math.max(4, (B[i].u || 8) * 1.1)); if (l.length) ill[i] = inf / l.length;
    }
    const bare = this.take(Uint8Array, B.length), all = s.o.density >= 100;      // 2: someone alive inside, 1: nobody, dead or alive; with fewer people simulated, homes without any of them are left out
    if (!this.lived) { this.lived = new Uint8Array(B.length); for (const b of s.gHome) this.lived[b] = 1; } for (let i = 0; i < B.length; i++) bare[i] = s.hIn[i] ? 2 : s.zIn[i] === 0 && (all || !B[i].u || this.lived[i]) ? 1 : 0;
    const shelf = this.take(Float32Array, B.length); for (let i = 0; i < B.length; i++) shelf[i] = s.dry[i] + s.fresh[i];
    const w = m.whole = { x: this.copy(s.x), y: this.copy(s.y), state: this.copy(s.state), loc: this.copy(s.loc), bld: this.copy(s.bld), bar: this.copy(s.bar), live: this.copy(live), ill: this.copy(ill), bare, shelf };
    m.sums = { tally: s.tally(), facts: s.facts(), deciding: s.deciding(), byHeight: s.byHeight(), traffic: s.traffic(), measures: s.measures(), regions: s.reg.list(s) };
    if (s.lyV !== this.lyV) { this.lyV = s.lyV; const l = []; for (const q of s.lying.values()) l.push(...q); m.lying = l; }
    m.out = s.out; m.food = s.food; m.bodies = s.bodies.slice();
    m.walls = s.walls.filter(b => !b.boat).map(b => ({ x: b.x, y: b.y, ax: b.ax, ay: b.ay, bx: b.bx, by: b.by, h: b.h, s: b.s, z: b.z, d: b.d, hit: b.hit, done: b.done, army: b.army ? 1 : 0 }));
    if (s.army !== this.army) { this.army = s.army; m.army = s.army; }
    const last = s.wrecks[s.wrecks.length - 1]; if (last !== this.wreck || s.wrecks.length !== this.nw) { this.wreck = last; this.nw = s.wrecks.length; m.wrecks = s.wrecks.slice(); }
    m.stations = s.stations.map(q => [q.last, q.shut, q.wait.length, q.boats || 0]);
    if (s.history.length > this.nh) { m.history = s.history.slice(this.nh); this.nh = s.history.length; }
    if (s.events.length > this.ne) { m.events = s.events.slice(this.ne); this.ne = s.events.length; }
    if (s.postN > this.np) { m.posts = s.posts.slice(-Math.min(s.posts.length, s.postN - this.np)); this.np = s.postN; }
    m.diaries = [...s.diaries].map(([i, l]) => [i, l.slice()]); m.cards = [...this.watch].map(i => [i, this.card(i)]);
    if (this.sel >= 0) { const f = s.flats[this.sel]; m.sel = { i: this.sel, food: f.length ? f.reduce((a, g) => a + s.pantry[g], 0) : -1 }; }
    if (this.sound) m.loud = this.copy(s.soundscape());
  }
  card(i) {                           // what the page shows about one person
    const s = this.s, g = s.grp[i];
    return { state: s.state[i], loc: s.loc[i], bld: s.bld[i], age: s.age[i], aware: s.aware[i], know: s.know[i], choice: s.choice[i], energy: s.energy[i], cardio: s.cardio[i], trust: s.trust[i], brave: s.brave[i], hunger: s.hunger[i], limit: s.limit[i],
      food: s.home[i] >= 0 ? s.pantry[g] / s.gPeople[g].length : s.stock(i), blind: s.state[i] === Z.ZOMBIE && s.isBlind(i), doing: this.doing(i), stance: this.stance(i), where: s.where(i) };
  }
  stance(i) { const s = this.s; if (s.choice[i] === 7) return 'Everyone knows about the bite and keeps away'; if (s.choice[i] === 8) return 'Acts friendly so nobody notices the bite'; const v = s.open(i); return v === 0 ? 'Distrustful: keeps away from others and does not cooperate' : v === 1 ? 'Trusting: joins others, helps and opens the door' : 'Wary: sometimes cooperates'; }
  doing(i) {
    const sim = this.s;
    if (sim.state[i] === Z.ZOMBIE) return (sim.fallen(i) ? 'Cannot stand any more' : sim.t - sim.born[i] < sim.o.runDays * Z.DAY ? 'Can run' : 'Slow') + (sim.isBlind(i) ? ', blind' : ', can see');
    if (sim.asleep[i]) return 'Asleep'; if (sim.rig.has(i)) return sim.rideOf(i, true);
    if (sim.kind[i] === 4) return sim.loc[i] === Z.AWAY ? (sim.teams ? 'In an army truck' : 'Not called yet') : sim.posted(i) ? (sim.post[i].ring ? 'Holding a road out of the city' : 'Building or holding a barricade') : 'On the way to a barricade';
    if (sim.kind[i] === 3) return sim.loc[i] === Z.AWAY ? 'Not called yet' : sim.defend && sim.post[i] ? (sim.posted(i) ? 'Holding a barricade' : 'On the way to a barricade') : 'Hunting zombies';
    if (sim.mode[i] === Z.MAN && sim.loc[i] === Z.STREET) return 'Militia: holding a barricade';
    if (sim.choice[i] === Z.GUARD) return sim.loc[i] === Z.STREET ? 'Militia: on the way' : 'Militia: resting';
    if (sim.mode[i] === Z.PLATFORM && sim.loc[i] === Z.STREET) { const q = sim.stations.find(s => s.node === sim.node[i] && s.port); return sim.leg[i] ? 'Waiting for a ' + sim.kindOf(sim.w.lines[sim.leg[i].l]) : q && sim.way[i] === Z.BYBOAT ? q.port === 2 ? 'Waiting for the rescue boat' : 'Waiting for a boat' : 'Waiting for a train'; }
    if (sim.mode[i] === Z.LOOK && sim.loc[i] === Z.STREET) return 'Watching something strange';
    if (sim.mode[i] === Z.FLEE && sim.loc[i] === Z.STREET) return sim.sneak[i] ? 'Sneaking away' : 'Running away';
    if (sim.errand[i]) return sim.errand[i] === 1 ? 'Out looking for food' : 'Carrying food back';
    if (sim.aware[i] && !sim.choice[i] && sim.loc[i] === Z.AWAY) return 'Heard the news, staying away';
    return Z.CHOICES[sim.choice[i]];
  }
}
Host.base = base; root.ZHost = Host;
})(self);
