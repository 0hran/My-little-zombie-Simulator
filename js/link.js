/* The page's side of the simulation: sends orders to the engine (js/host.js) and keeps a copy of what the views draw. */
'use strict';
{
const Z = ZSim, NONE = { length: 0, at: 0 };

class Mirror {                         // looks like the engine to the views, but only holds what is drawn
  constructor(world, st) {
    Object.assign(this, st); this.w = world; const N = this.N, f = () => new Float32Array(N), u = () => new Uint8Array(N);
    this.x = f(); this.y = f(); this.px = f(); this.py = f(); this.ups = f(); this.head = f(); this.state = u(); this.mode = u(); this.aware = u(); this.fine = u(); this.loc = u().fill(Z.AWAY); this.bld = new Int32Array(N).fill(-1);
    this.street = []; this.lane = new Array(world.links.length).fill(NONE); this.onRoad = []; this.wrecks = []; this.walls = []; this.army = null; this.noises = []; this.trams = []; this.trucks = []; this.riding = []; this.bodies = []; this.lying = []; this.shots = []; this.posts = []; this.history = []; this.events = [];
    this.diaries = new Map(); this.cards = new Map(); this.zero = -1; this.t = 0; this.acc = 0; this.lastCoarse = 0; this.coarseDt = 60; this.focus = false; this.night = 0; this.got = 0; this.fresh = false; this.sel = { i: -1 };
    for (const s of this.stations) { s.last = -1e9; s.shut = false; s.wait = NONE; }
  }
  /* Takes a message in; returns the arrays no longer needed. */
  take(m) {
    const back = []; this.t = m.t; this.acc = m.acc; this.focus = m.focus; this.lastCoarse = m.lastCoarse; this.coarseDt = m.coarseDt; this.got = performance.now();
    if (m.whole) { for (const k in m.whole) { if (this[k] && this[k].buffer.byteLength === m.whole[k].buffer.byteLength) back.push(this[k].buffer); this[k] = m.whole[k]; } this.fresh = true; }
    if (m.street) {
      const { n, I, P, U } = m.street, S = this.street, { x, y, px, py, ups, head, state, mode, aware, fine, loc } = this; S.length = n;
      for (let q = 0, a = 0, b = 0; q < n; q++) { const i = S[q] = I[q]; x[i] = P[a++]; y[i] = P[a++]; px[i] = P[a++]; py[i] = P[a++]; ups[i] = P[a++]; head[i] = P[a++]; state[i] = U[b++]; mode[i] = U[b++]; aware[i] = U[b++]; fine[i] = U[b++]; loc[i] = Z.STREET; }
      back.push(I.buffer, P.buffer, U.buffer);
      for (const [i, a, b, c, d, e, h, s, l, k, g] of m.watch) { x[i] = a; y[i] = b; px[i] = c; py[i] = d; ups[i] = e; head[i] = h; state[i] = s; loc[i] = l; this.bld[i] = k; fine[i] = g; }
      this.begun = m.begun; this.foreign = m.foreign; this.zero = m.zero; this.night = m.night;
    }
    if (m.cars) {
      for (const l of this.onRoad) this.lane[l] = NONE; this.onRoad = []; let at = 0; const { n, L, R, D } = m.cars;
      for (let j = 0; j < n; j++) { const l = L[2 * j], length = L[2 * j + 1]; this.onRoad.push(l); this.lane[l] = { length, at }; at += length; }
      if (this.ready) back.push(this.ready.buffer, this.seed.buffer); this.ready = R; this.seed = D; back.push(L.buffer);
    }
    for (const k of ['noises', 'trams', 'trucks', 'riding', 'lying', 'shots', 'out', 'food', 'bodies', 'walls', 'army', 'wrecks', 'sums', 'sel']) if (m[k]) this[k] = m[k];
    if (m.stations) m.stations.forEach(([last, shut, length, boats], k) => this.stations[k] && Object.assign(this.stations[k], { last, shut, boats, wait: { length } }));
    if (m.history) this.history.push(...m.history); if (m.events) this.events.push(...m.events); if (m.posts) { this.posts.push(...m.posts); this.posts = this.posts.slice(-400); }
    if (m.diaries) { this.diaries = new Map(m.diaries); this.cards = new Map(m.cards); }
    if (m.loud) this.heard = m.loud;
    return back;
  }
  carAt(l, k, now) { const L = this.w.links[l], q = this.lane[l], room = q.length > this.caps[l] ? L.len * L.lanes / q.length : this.jamGap; return Math.max(0, Math.min(L.len - (k / L.lanes | 0) * room - 2, (now - this.ready[q.at + k]) * L.speed + L.len)); }
  seedOf(l, k) { return this.seed[this.lane[l].at + k]; }
  along(L, s) { return Z.Sim.prototype.along.call(this, L, s); }
  sight(m) { return Z.Sim.prototype.sight.call(this, m); }
  up(i) { return this.ups[i]; }
  isBlind(i) { const c = this.cards.get(i); return !!c && c.blind; }
  soundscape() { return this.heard || new Float32Array(this.w.NX * this.w.NY); }
}

class Link {
  /* `on.ready(mirror)`: a new run stands ready. `on.step(message)`: time went on. `asks()`: whom the page watches. */
  constructor(world, on, asks) { this.world = world; this.on = on; this.asks = asks; this.run = 0; this.id = 0; this.wait = new Map(); this.back = []; this.pending = false; this.sim = null; this.hold = null; }
  async open(data) {
    this.worker = location.hash === '#one-core' ? null : await new Promise(ok => {      // the hash is there to compare and to test
      let w; const no = e => { if (e && e.preventDefault) e.preventDefault(); console.warn('No worker, the simulation shares a core with the page'); if (w) w.terminate(); ok(null); };
      try { w = new Worker('js/worker.js'); } catch (e) { return no(e); }
      const late = setTimeout(no, 15000); w.onerror = e => { clearTimeout(late); no(e); }; w.onmessage = () => { clearTimeout(late); ok(w); };
    });
    if (this.worker) { this.worker.onmessage = e => this.hear(e.data); this.worker.onerror = e => { console.error('Simulation: ' + e.message); this.pending = false; if (!this.sim || this.first) { this.worker.terminate(); this.worker = null; this.host = new ZHost(m => this.hear(m), true); this.host.on({ k: 'world', world: this.world }); this.back = []; if (this.last) this.start(...this.last); } else this.on.fault(e.message); }; this.worker.postMessage({ k: 'world', data }, [data]); }
    else { this.host = new ZHost(m => this.hear(m), true); this.host.on({ k: 'world', world: this.world }); }
  }
  /* Another region: its map goes to the engine, which then either starts afresh or takes the outbreak along. */
  go(world, data, opts, move) { this.world = world; if (this.worker) this.worker.postMessage({ k: 'world', data }, [data]); else this.host.on({ k: 'world', world }); this.start(opts, false, move); }
  send(m) { const move = this.back; this.back = []; if (move.length) m.back = move; if (this.worker) this.worker.postMessage(m, move); else this.host.on(m); }
  start(opts, resume, move) { this.last = [opts, resume, move]; this.run++; this.pending = false; this.wait.clear(); this.send({ k: 'new', run: this.run, opts, resume, move, ...this.asks() }); }
  step(m) { this.pending = true; this.send({ k: 'step', ...m, ...this.asks() }); }
  call(f, ...a) { return new Promise(ok => { this.wait.set(++this.id, ok); this.send({ k: 'do', id: this.id, f, a, ...this.asks() }); }); }
  hear(m) {
    if (m.run !== this.run) return;                                    // about a run already left behind
    if (m.k === 'ready') { this.sim = new Mirror(this.world, m.st); this.first = true; return; }
    if (m.t !== undefined) this.back.push(...this.sim.take(m));
    if (this.first) { this.first = false; this.on.ready(this.sim); return; }
    if (m.k === 'done') { const ok = this.wait.get(m.id); this.wait.delete(m.id); if (ok) ok(m.value); }
    else { this.pending = false; this.on.step(m); }
  }
}
self.ZLink = Link;
}
