/* Soldiers. They come once enough people are infected (option `army`), when the bridges over the Var are closed. Their
   work is to build barricades around the areas known to be contaminated, and to keep them up. They do not hunt. */
(function (root) {
const node = typeof module !== 'undefined' && module.exports, Z = node ? require('./sim.js') : root.ZSim;
const { STREET, BITTEN, HUMAN, ZOMBIE, PATROL, AWAY } = Z, TEAM = 6, NONE = [];

Object.assign(Z.Sim.prototype, {
  /* Squares of 192 m where zombies are known to be: enough of them in the street or in houses. */
  contaminated() {
    const w = this.w, n = new Uint16Array(8192), min = Math.max(2, 20 * this.o.density / 100), bad = new Uint8Array(8192);
    for (const i of this.street) if (this.state[i] === ZOMBIE) n[((this.y[i] - w.y0) / 192 | 0) * 64 + ((this.x[i] - w.x0) / 192 | 0)]++;
    for (let b = 0; b < this.zIn.length; b++) if (this.zIn[b]) n[this.bigOf[b]] += this.zIn[b];
    for (let k = 0; k < 8192; k++) if (n[k] >= min) bad[k] = 1;
    return bad;
  },
  /* The first streets that can be blocked on every way out of those squares, up to about 300 m further. */
  perimeter(bad) {
    const w = this.w, near = new Float32Array(w.nx.length).fill(-1), q = [], sites = new Map(), at = v => bad[((w.ny[v] - w.y0) / 192 | 0) * 64 + ((w.nx[v] - w.x0) / 192 | 0)];
    for (let v = 0; v < w.nx.length; v++) if (w.off[v + 1] > w.off[v] && at(v)) { near[v] = 0; q.push(v); }
    for (let h = 0; h < q.length; h++) {
      const a = q[h]; for (let e = w.off[a]; e < w.off[a + 1]; e++) {
        const b = w.to[e]; if (near[b] >= 0) continue; const d = near[a] + Math.hypot(w.nx[b] - w.nx[a], w.ny[b] - w.ny[a]); if (d > 300) continue;
        const k = (w.sitesAt.get(a) || NONE).find(k => w.sites[k].from === b || w.sites[k].to === b);
        if (k !== undefined && d > 20) { sites.set(k, b); continue; }
        near[b] = d; q.push(b);
      }
    }
    for (const [k, b] of sites) if (near[b] >= 0) sites.delete(k);                          // reached from both sides: closes nothing off
    return sites;                                                                            // site -> the corner on the clean side
  },
  deploy() {                          // they arrive by truck over the next half hour
    const first = this.people + this.cops, n = this.N - first; this.teams = []; if (!n) return;
    for (let i = first; i < this.N; i += TEAM) { const men = []; for (let k = i; k < Math.min(this.N, i + TEAM); k++) { men.push(k); this.aware[k] = 1; } this.teams.push({ men, post: null, at: this.t + 600 + this.r() * 1800 }); }
    this.log('police', `${n.toLocaleString('en')} soldiers come to block the streets around the contaminated areas`);
  },
  /* Every ten minutes: which barricades the perimeter needs, and who goes where. */
  headquarters() {
    const w = this.w, bad = this.contaminated(), P = this.perimeter(bad), todo = [], on = new Map();
    for (const T of this.teams) if (T.post) on.set(T.post.site, (on.get(T.post.site) || 0) + 1);
    for (const [k, out] of P) {
      const s = w.sites[k], old = this.wallsBy(s.x, s.y).find(b => b.site === s); if (!old && this.wallsBy(s.x, s.y).some(b => (b.x - s.x) ** 2 + (b.y - s.y) ** 2 < 225)) continue;
      const folk = this.folkBy ? this.folkBy[w.zone[out]] || 0 : 0, z = this.crowdAt(s.x, s.y), need = !old || !old.done ? 3 : (100 - old.s) / 25 + (this.losing(old) ? 4 : 0) + Math.min(2, z / 5);
      todo.push({ s, old, out, need: need + Math.min(2, folk * 100 / this.o.density / 2000) });
    }
    const ring = new Set(todo.map(q => q.s)); this.cordon = { need: todo.length, done: todo.filter(q => q.old && q.old.done).length };
    for (const T of this.teams) {
      T.men = T.men.filter(i => this.state[i] === HUMAN); if (!T.men.length) continue; const b = T.post;
      if (T.at > this.t) continue;
      if (b && b.s >= 0 && ring.has(b.site) && (!b.done || b.s < 100 || this.losing(b) || this.foe(b) >= 0)) { b.t = this.t + 3600; continue; }      // still work to do here
      const lead = T.men[0], here = this.loc[lead] === STREET, x = this.x[lead], y = this.y[lead]; let best = null, bs = b && b.s >= 0 && ring.has(b.site) ? 1.5 : 0;
      for (const q of todo) { const v = q.need - (on.get(q.s) || 0) * 3 - (here ? Math.hypot(q.s.x - x, q.s.y - y) / 1000 : 0) + this.r() * .5; if (v > bs) { bs = v; best = q; } }
      if (!best || (b && best.s === b.site)) continue;
      if (b) on.set(b.site, on.get(b.site) - 1); on.set(best.s, (on.get(best.s) || 0) + 1);
      let c = this.wallsBy(best.s.x, best.s.y).find(q => q.site === best.s); if (!c) this.addWall(c = Object.assign({ site: best.s, s: 0, t: this.t, done: false, safe: best.out }, best.s));
      if (!this.manning(c)) c.hold = best.out; else if (c.hold === undefined) c.hold = best.out; c.army = true; c.t = this.t + 7200; T.post = c;
      const far = here && Math.hypot(best.s.x - x, best.s.y - y) > 500;
      for (const i of T.men) { this.post[i] = c; this.calm[i] = 0; this.guards.add(i); if (far) { this.leave(i); this.loc[i] = AWAY; this.note(i, 'Gets on an army truck'); } }
      if (far || !here) T.at = this.t + 300 + (here ? Math.hypot(best.s.x - x, best.s.y - y) / 5 : 0);
    }
  },
  army1() {                           // once a minute
    if (this.t % 600 === 0) this.headquarters();
    const w = this.w; for (const T of this.teams) {
      if (!T.post || T.at > this.t) continue; if (T.post.s < 0) { T.post = null; continue; }
      const n = T.post.hold; for (const i of T.men) if (this.loc[i] === AWAY && this.state[i] === HUMAN) { this.goOut(i, n, w.nx[n], w.ny[n]); this.next[i] = this.step1[i] = n; this.mode[i] = PATROL; this.dest[i] = n; this.place(i); this.note(i, `Gets off the truck ${this.place2(T.post)}, to block the street`); }
    }
  },
});
if (node) module.exports = Z;
})(typeof self !== 'undefined' ? self : this);
