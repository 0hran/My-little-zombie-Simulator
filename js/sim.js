/* Zombie outbreak engine: no graphics, runs in the browser and in Node.
 * One step is one simulated second. Time t = 0 is 06:00, t = 86400 is 06:00 the next day. */
(function (root) {
'use strict';

const HUMAN = 0, BITTEN = 1, ZOMBIE = 2, DEAD = 3;
const INSIDE = 0, STREET = 1, AWAY = 2;
const TRAVEL = 0, LINGER = 1, FLEE = 2, DOWN = 3, WANDER = 4, CHASE = 5, PATROL = 6, ROAM = 7;
const DAY = 86400, GATE = -2;
/* What a person can decide once they know. 0 = still living their normal day. */
const ROUTINE = 0, HOME = 1, HIDE = 2, BARRICADE = 3, ESCAPE = 4, FIGHT = 5, WARN = 6, ISOLATE = 7, CONCEAL = 8;
const CHOICES = ['Normal day', 'Go home', 'Hide', 'Barricade', 'Leave the area', 'Fight', 'Warn others', 'Isolate, bitten', 'Hide the bite'];

const DEFAULTS = {
  seed: 9,
  origin: -1,           // building index of patient zero, -1 = a flat beside Place Masséna
  zombieSpeed: 2.5,     // m/s when chasing; people sprint at 2.6 to 3.4 and then tire
  incubation: 1,        // minutes from bite to turning (each person varies by about a quarter); can change mid-run
  alert: false,         // optional response: phone alert, cordon and police
  police: 60,
  choices: [0, 25, 20, 20, 20, 7, 8],  // how common each choice is, by index in CHOICES
  isolate: 35,          // % of bitten people who lock themselves away; the others hide the bite
  occupancy: 0.72,      // share of flats lived in (the rest: second homes, holiday lets, vacant)
  household: 1.9,       // people per occupied flat
  commuters: 2500,      // people who come in to work
  visitors: 1800,       // people who come in to shop or stroll
};

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---- the walkable world, shared by every run ---- */
class World {
  constructor(d) {
    this.d = d;
    const n = this.n = d.nodes.length / 2;
    this.nx = Float32Array.from({ length: n }, (_, i) => d.nodes[2 * i]);
    this.ny = Float32Array.from({ length: n }, (_, i) => d.nodes[2 * i + 1]);
    const deg = new Int32Array(n + 1);
    for (const [a, b] of d.edges) { deg[a + 1]++; deg[b + 1]++; }
    for (let i = 0; i < n; i++) deg[i + 1] += deg[i];
    this.off = deg.slice();
    this.to = new Uint16Array(deg[n]); this.cost = new Float32Array(deg[n]);
    this.width = new Float32Array(n).fill(2);
    const at = deg.slice();
    for (const [a, b, c, w] of d.edges) {
      this.to[at[a]] = b; this.cost[at[a]++] = c;
      this.to[at[b]] = a; this.cost[at[b]++] = c;
      this.width[a] = Math.max(this.width[a], w); this.width[b] = Math.max(this.width[b], w);
    }
    const g = d.grid, raw = atob(g.bits);
    [this.x0, this.y0, this.x1, this.y1] = d.zone;
    this.W = g.w; this.H = g.h; this.cell = g.cell;
    this.free = new Uint8Array(g.w * g.h);
    for (let i = 0; i < this.free.length; i++) this.free[i] = (raw.charCodeAt(i >> 3) >> (i & 7)) & 1;
    this.near = this.nearest();
    this.tables = new Map();
    this.doors = Array.from({ length: n }, () => []);
    d.buildings.forEach((b, i) => { if (b.d) this.doors[b.d[0]].push(i); });
    this.isGate = new Uint8Array(n);
    for (const i of d.gates) this.isGate[i] = 1;
  }
  cellAt(x, y) {
    const i = (x - this.x0) / this.cell | 0, j = (y - this.y0) / this.cell | 0;
    return i < 0 || j < 0 || i >= this.W || j >= this.H ? -1 : j * this.W + i;
  }
  open(x, y) { const c = this.cellAt(x, y); return c >= 0 && this.free[c] === 1; }
  sees(x, y, u, v) {
    const n = Math.ceil(Math.hypot(u - x, v - y) / 1.8);
    for (let k = 1; k < n; k++) if (!this.open(x + (u - x) * k / n, y + (v - y) * k / n)) return false;
    return true;
  }
  nearest() {                       // closest graph node for every walkable cell
    const near = new Int32Array(this.free.length).fill(-1), q = [];
    for (let i = 0; i < this.n; i++) {
      const c = this.cellAt(this.nx[i], this.ny[i]);
      if (c >= 0 && near[c] < 0) { near[c] = i; q.push(c); }
    }
    for (let h = 0; h < q.length; h++) {
      const c = q[h], x = c % this.W;
      for (const e of [x > 0 ? c - 1 : -1, x < this.W - 1 ? c + 1 : -1, c - this.W, c + this.W])
        if (e >= 0 && e < near.length && near[e] < 0 && this.free[e]) { near[e] = near[c]; q.push(e); }
    }
    return near;
  }
  nodeAt(x, y) {
    const c = this.cellAt(x, y);
    if (c >= 0 && this.near[c] >= 0) return this.near[c];
    let best = 0, bd = Infinity;
    for (let i = 0; i < this.n; i++) {
      const d = (this.nx[i] - x) ** 2 + (this.ny[i] - y) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  /* next step towards `dest` from every node (dest = GATE: towards the closest way out) */
  route(dest) {
    let t = this.tables.get(dest);
    if (t) return t;
    const n = this.n, dist = new Float32Array(n).fill(Infinity);
    t = new Uint16Array(n);
    const hk = [], hv = [];
    const push = (k, v) => {
      let i = hk.length; hk.push(k); hv.push(v);
      while (i) { const p = (i - 1) >> 1; if (hk[p] <= k) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; }
      hk[i] = k; hv[i] = v;
    };
    const pop = () => {
      const top = hv[0], k = hk.pop(), v = hv.pop(), m = hk.length;
      if (m) {
        let i = 0;
        for (;;) {
          let c = 2 * i + 1;
          if (c >= m) break;
          if (c + 1 < m && hk[c + 1] < hk[c]) c++;
          if (hk[c] >= k) break;
          hk[i] = hk[c]; hv[i] = hv[c]; i = c;
        }
        hk[i] = k; hv[i] = v;
      }
      return top;
    };
    const done = new Uint8Array(n);
    for (const s of dest === GATE ? this.d.gates : [dest]) { dist[s] = 0; t[s] = s; push(0, s); }
    while (hk.length) {
      const v = pop();
      if (done[v]) continue;
      done[v] = 1;
      for (let e = this.off[v]; e < this.off[v + 1]; e++) {
        const w = this.to[e], nd = dist[v] + this.cost[e];
        if (nd < dist[w]) { dist[w] = nd; t[w] = v; push(nd, w); }
      }
    }
    this.tables.set(dest, t);
    return t;
  }
}

class Sim {
  constructor(world, options) {
    this.w = world;
    this.o = Object.assign({}, DEFAULTS, options);
    this.r = rng(this.o.seed);
    this.t = 0;
    this.events = []; this.history = []; this.noises = []; this.bites = 0;
    this.alertAt = this.sealAt = this.policeAt = Infinity;
    this.count = [0, 0, 0, 0]; this.marks = new Set();
    this.populate();
    this.record();
  }
  pick(a) { return a[this.r() * a.length | 0]; }
  norm(m, s) { return m + s * Math.sqrt(-2 * Math.log(1 - this.r())) * Math.cos(6.2832 * this.r()); }
  weighted(list, f) {
    const cum = []; let s = 0;
    for (const i of list) cum.push(s += f(i));
    return () => {
      const v = this.r() * s;
      let a = 0, b = cum.length - 1;
      while (a < b) { const m = (a + b) >> 1; if (cum[m] < v) a = m + 1; else b = m; }
      return list[a];
    };
  }

  /* ---------------- who lives here and what they plan to do ---------------- */
  populate() {
    const { d } = this.w, o = this.o, B = d.buildings, people = [];
    const zone = B.map((_, i) => i).filter(i => B[i].z && B[i].d);
    const has = k => zone.filter(i => B[i].s && B[i].s[k]);
    const food = this.weighted(has(0), i => B[i].s[0]), shop = this.weighted(has(1), i => B[i].s[1]);
    const work = this.weighted(zone.filter(i => B[i].s), i => B[i].s[0] * 3 + B[i].s[1] * 3 + B[i].s[2]);
    const school = zone.find(i => /Lycée/.test(B[i].n || ''));
    const spots = [];
    for (const layer of ['massena', 'green', 'beach', 'paved']) for (const p of d.layers[layer]) {
      const c = p[0]; let x = 0, y = 0;
      for (let i = 0; i < c.length; i += 2) { x += c[i]; y += c[i + 1]; }
      x /= c.length / 2; y /= c.length / 2;
      let area = 0;
      for (let i = 0; i < c.length; i += 2) area += c[i] * c[(i + 3) % c.length] - c[(i + 2) % c.length] * c[i + 1];
      if (x > this.w.x0 && x < this.w.x1 && y > this.w.y0 && y < this.w.y1 && Math.abs(area) > 1800)
        for (let k = 0; k < (layer === 'massena' ? 14 : 3); k++) {
          const nx = x + this.norm(0, 22), ny = y + this.norm(0, 18);
          if (this.w.open(nx, ny)) spots.push(-10 - this.w.nodeAt(nx, ny));   // node destinations are encoded as -10 - node
        }
    }
    const spot = () => this.pick(spots), H = h => (h - 6) * 3600;
    const add = (home, unit, kind, plan, away) => people.push({ home, unit, kind, plan, away });
    const evening = (plan, home) => {
      if (this.r() < .32) plan.push([H(this.norm(19.8, .6)), this.r() < .65 ? food() : spot()], [H(this.norm(22.3, .8)), home]);
      return plan;
    };
    this.homes = 0;
    for (const i of zone) {
      const b = B[i];
      if (!b.u) continue;
      for (let u = 0; u < b.u; u++) {
        if (this.r() > (b.k === 'hotel' ? .65 : o.occupancy)) continue;
        this.homes++;
        const size = b.k === 'hotel' ? 1 + (this.r() < .7) : this.r() < .46 ? 1 : this.r() < .55 ? 2 : this.r() < .55 ? 3 : 4;
        for (let k = 0; k < size; k++) {
          const v = this.r();
          let plan = [];
          if (b.k === 'hotel') {
            let h = this.norm(9.8, 1);
            const end = this.norm(22.3, 1);
            while (h < end - 1) { plan.push([H(h), this.r() < .45 ? food() : this.r() < .3 ? shop() : spot()]); h += .7 + this.r() * 2; }
            plan.push([H(end), i]);
          } else if (v < .46) {
            const out = H(this.norm(8.2, .7)), at = this.r() < .4 ? work() : GATE;
            plan.push([out, at]);
            if (at !== GATE && this.r() < .5) { const l = this.norm(12.3, .4); plan.push([H(l), food()], [H(l + .9), at]); }
            plan.push([H(this.norm(18, .9)), i]);
            evening(plan, i);
          } else if (v < .6) {
            plan.push([H(this.norm(7.8, .2)), school !== undefined && this.r() < .4 ? school : GATE], [H(this.norm(17, .5)), i]);
          } else {
            const a = 9 + this.r() * 2.5, c = 14.3 + this.r() * 3;
            if (this.r() < .7) plan.push([H(a), this.r() < .55 ? shop() : spot()], [H(a + .5 + this.r()), i]);
            if (this.r() < .6) plan.push([H(c), this.r() < .5 ? shop() : spot()], [H(c + .5 + this.r()), i]);
            evening(plan, i);
          }
          add(i, u, b.k === 'hotel' ? 1 : 0, plan, false);
        }
      }
    }
    this.residents = people.length;
    for (let k = 0; k < o.commuters; k++) {
      const at = work(), plan = [[H(this.norm(8.4, .8)), at]];
      if (this.r() < .6) { const l = this.norm(12.4, .4); plan.push([H(l), this.r() < .7 ? food() : spot()], [H(l + .9), at]); }
      plan.push([H(this.norm(18, 1.1)), GATE]);
      add(-1, -1, 2, plan, true);
    }
    for (let k = 0; k < o.visitors; k++) {
      let h = Math.max(7, this.norm(13.5, 3));
      const plan = [], stops = 2 + (this.r() * 3 | 0);
      for (let s = 0; s < stops; s++) { plan.push([H(h), this.r() < .4 ? shop() : this.r() < .4 ? food() : spot()]); h += .4 + this.r() * 1.2; }
      plan.push([H(h), GATE]);
      add(-1, -1, 2, plan, true);
    }
    const n = people.length, N = this.N = n + o.police;
    this.people = n;
    const f = () => new Float32Array(N), I = () => new Int32Array(N), U = () => new Uint8Array(N);
    this.x = f(); this.y = f(); this.px = f(); this.py = f(); this.ox = f(); this.oy = f(); this.speed = f();
    this.state = U(); this.loc = U().fill(AWAY); this.mode = U(); this.aware = U(); this.stuck = U(); this.kind = U();
    this.home = I().fill(-1); this.homeUnit = I().fill(-1); this.bld = I().fill(-1); this.unit = I().fill(-1); this.slot = I();
    this.node = I(); this.next = I(); this.dest = I().fill(-1); this.target = I().fill(-1); this.step1 = I();
    this.turnAt = new Float64Array(N).fill(Infinity); this.wait = new Float64Array(N); this.calm = new Float64Array(N);
    this.wake = new Float64Array(N).fill(Infinity); this.stamina = f().fill(70);
    this.plan = new Array(N).fill(null);
    this.choice = U(); this.forced = U(); this.knocks = U();
    this.bar = new Float32Array(B.length);                       // strength of the street-door barricade, 0..100
    this.inside = B.map(() => []); this.street = []; this.bodies = []; this.zIn = new Uint16Array(B.length);
    this.queue = Array.from({ length: DAY / 60 + 1 }, () => []);  // whose plan moves on in which minute
    people.forEach((p, i) => {
      this.kind[i] = p.kind; this.home[i] = p.home; this.homeUnit[i] = p.unit;
      this.speed[i] = 1.1 + this.r() * .5;
      const a = this.r() * 6.283, rad = Math.sqrt(this.r());
      this.ox[i] = Math.cos(a) * rad; this.oy[i] = Math.sin(a) * rad;
      this.plan[i] = p.plan.filter(q => q[0] < DAY).sort((q, s) => q[0] - s[0]);
      if (!p.away) this.enter(i, p.home, p.unit);
      this.enqueue(i);
    });
    for (let i = n; i < N; i++) { this.kind[i] = 3; this.speed[i] = 1.6; this.ox[i] = this.r() - .5; this.oy[i] = this.r() - .5; }

    // patient zero: bitten before dawn, goes out on the square after breakfast
    let b0 = o.origin;
    if (b0 < 0 || !this.inside[b0] || !this.inside[b0].length) {
      let bd = Infinity;
      for (const i of zone) if (B[i].k === 'home' && this.inside[i].length) {
        const e = B[i].d[1] ** 2 + B[i].d[2] ** 2;
        if (e < bd) { bd = e; b0 = i; }
      }
    }
    const z = this.zero = this.inside[b0][0];
    this.zeroHome = b0;
    this.state[z] = BITTEN; this.turnAt[z] = H(8.4);
    let c = this.w.doors.length && this.w.nodeAt(0, 0);
    this.plan[z] = [[H(7.9), -10 - c], [H(20), b0]];
    this.enqueue(z);
    this.count = [N - 1, 1, 0, 0];
    const fl = Math.floor(this.homeUnit[z] / B[b0].uf) + 1 + (B[b0].f > B[b0].rf ? 1 : 0);
    this.log('zero', `Patient zero wakes up with a bite, ${B[b0].n ? 'at ' + B[b0].n : 'in a flat'}, floor ${fl}`, B[b0].d[1], B[b0].d[2]);
  }
  enqueue(i) {
    const p = this.plan[i];
    if (p && p.length) this.queue[Math.min(DAY / 60, Math.max(0, Math.max(p[0][0], this.t) / 60 | 0))].push(i);
  }
  log(type, text, x, y) { this.events.push({ t: this.t, type, text, x, y }); }
  once(key, type, text, x, y) { if (!this.marks.has(key)) { this.marks.add(key); this.log(type, text, x, y); } }

  /* ---------------- moving between street, buildings and elsewhere ---------------- */
  leave(i) {
    if (this.loc[i] === INSIDE && this.bld[i] >= 0) {
      const l = this.inside[this.bld[i]], s = this.slot[i], last = l.pop();
      if (last !== i) { l[s] = last; this.slot[last] = s; }
      if (this.state[i] === ZOMBIE) this.zIn[this.bld[i]]--;
      this.bld[i] = -1;
    } else if (this.loc[i] === STREET) {
      const s = this.slot[i], last = this.street.pop();
      if (last !== i) { this.street[s] = last; this.slot[last] = s; }
    }
  }
  enter(i, b, unit) {
    this.leave(i);
    this.loc[i] = INSIDE; this.bld[i] = b; this.unit[i] = unit;
    this.slot[i] = this.inside[b].length; this.inside[b].push(i);
    if (this.state[i] === ZOMBIE) this.zIn[b]++;
    const d = this.w.d.buildings[b].d;
    this.x[i] = this.px[i] = d[1]; this.y[i] = this.py[i] = d[2]; this.node[i] = d[0];
  }
  goOut(i, node, x, y) {
    this.leave(i);
    this.loc[i] = STREET; this.slot[i] = this.street.length; this.street.push(i);
    this.node[i] = this.next[i] = node; this.stuck[i] = 0;
    this.x[i] = this.px[i] = x; this.y[i] = this.py[i] = y;
  }
  outDoor(i) { const d = this.w.d.buildings[this.bld[i]].d; this.goOut(i, d[0], d[1], d[2]); }
  goAway(i) { this.leave(i); this.loc[i] = AWAY; }
  send(i, dest) {                    // calm trip to a building, a spot or the edge of the area
    this.dest[i] = dest; this.mode[i] = TRAVEL;
    if (this.loc[i] === INSIDE) { if (this.bld[i] === dest) return; this.outDoor(i); }
    else if (this.loc[i] === AWAY) {
      if (dest === GATE || this.t > this.sealAt || (this.t > this.alertAt && this.r() < .8)) return;
      const g = this.pick(this.w.d.gates);
      this.goOut(i, g, this.w.nx[g], this.w.ny[g]);
    }
  }
  destNode(dest) { return dest === GATE ? GATE : dest <= -10 ? -10 - dest : this.w.d.buildings[dest].d[0]; }
  arrive(i) {
    const d = this.dest[i];
    if (d === GATE) this.goAway(i);
    else if (d <= -10) { this.mode[i] = LINGER; this.wait[i] = this.t + 20 + this.r() * 90; }
    else if (this.bar[d] > 15 && d !== this.home[i] && this.r() < .6) {      // people inside will not open
      if (this.aware[i]) { this.dest[i] = GATE; this.mode[i] = TRAVEL; } else { this.mode[i] = LINGER; this.wait[i] = this.t + 30; }
    } else this.enter(i, d, d === this.home[i] ? this.homeUnit[i] : -1);
  }

  /* ---------------- infection ---------------- */
  setState(i, s) {
    const old = this.state[i];
    this.count[old]--; this.count[s]++;
    if (this.loc[i] === INSIDE && this.bld[i] >= 0) this.zIn[this.bld[i]] += (s === ZOMBIE) - (old === ZOMBIE);
    this.state[i] = s;
  }
  turn(i) {
    this.setState(i, ZOMBIE);
    const shut = this.choice[i] === ISOLATE && this.loc[i] === INSIDE;
    this.choice[i] = 0;
    this.turnAt[i] = Infinity; this.mode[i] = WANDER; this.target[i] = -1; this.wait[i] = this.t + (shut ? 3600 + this.r() * 10800 : 4);   // a locked room holds for a while
    this.step1[i] = this.node[i];
    if (this.loc[i] === AWAY) { this.setState(i, DEAD); return; }   // dealt with outside the cordon
    this.once('turn', 'turn', 'Patient zero turns', this.x[i], this.y[i]);
    const n = this.count[ZOMBIE];
    for (const m of [10, 100, 1000, 5000]) if (n === m) this.once('z' + m, 'mark', `${m.toLocaleString('en')} zombies`, this.x[i], this.y[i]);
  }
  destroy(i) {
    this.setState(i, DEAD);
    if (this.loc[i] === STREET) this.bodies.push(i);
    this.leave(i); this.loc[i] = AWAY; this.mode[i] = DOWN;
  }
  /* zombie z grabs person h. Returns true if h can no longer run. */
  attack(z, h, indoors) {
    const v = this.r(), x = this.x[h], y = this.y[h];
    if (v < .14) { this.wait[z] = this.t + 4; return false; }                    // shoved off
    if (v < (this.kind[h] === 3 ? .4 : this.choice[h] === FIGHT ? .3 : .2)) { this.destroy(z); return false; }  // fights back and wins
    this.bites++;
    this.setState(h, BITTEN);
    this.lastBite = { x, y, t: this.t };
    if (!indoors) {
      this.noises.push({ x, y, t: this.t }); if (this.noises.length > 24) this.noises.shift();
      if (this.bites) this.once('street', 'bite', 'First bite in the street', x, y);
    } else this.once('home', 'bite', `First bite indoors${this.where(this.bld[h])}`, x, y);
    if (this.bites >= 35 && this.o.alert && this.alertAt === Infinity) this.alertAt = this.t + 1200;
    this.turnAt[h] = this.t + this.o.incubation * 60 * Math.exp(this.norm(0, .25));
    this.aware[h] = 1; this.plan[h] = null;
    if (this.kind[h] !== 3) this.choice[h] = this.r() * 100 < this.o.isolate ? ISOLATE : CONCEAL;
    if (v < .45) {                                                               // brought down
      this.mode[h] = DOWN; this.wait[h] = this.t + 300; this.wait[z] = this.t + 15 + this.r() * 25;
      return true;
    }
    this.wait[z] = this.t + 6;
    return false;
  }
  /* ---------------- choices ---------------- */
  decide(i) {                         // weigh the options in this person's situation, pick one, act on it
    if (this.kind[i] === 3 || this.state[i] !== HUMAN) return;
    const w = this.o.choices.slice(), b = this.loc[i] === INSIDE ? this.bld[i] : -1, zeds = b >= 0 ? this.zIn[b] : 0;
    if (this.home[i] < 0 || b === this.home[i]) w[HOME] = 0;
    if (zeds) { w[HIDE] *= .6; w[BARRICADE] *= .3; w[ESCAPE] *= 1.5; w[HOME] *= 1.5; w[FIGHT] *= zeds > 3 ? .2 : 1.5; }
    if (this.knocks[i] > 14) w[WARN] = 0;                        // has done their round
    let s = 0; for (const v of w) s += v;
    let v = this.r() * s, c = HIDE;
    for (let k = 1; k < w.length; k++) if ((v -= w[k]) < 0) { c = k; break; }
    this.choose(i, s ? c : HIDE);
  }
  choose(i, c, forced) {
    this.aware[i] = 1; this.plan[i] = null; this.choice[i] = c; if (forced) this.forced[i] = 1;
    if (this.loc[i] !== AWAY) this.act(i);
  }
  act(i) {
    const c = this.choice[i], inn = this.loc[i] === INSIDE;
    if (inn && (c === HIDE || c === BARRICADE || c === FIGHT || c === ISOLATE || (c === CONCEAL && this.home[i] < 0))) return;
    if (c === ESCAPE) this.send(i, GATE);
    else if (c === FIGHT || c === WARN) {
      if (inn) this.outDoor(i);
      this.node[i] = this.next[i] = this.w.nodeAt(this.x[i], this.y[i]); this.mode[i] = ROAM; this.wait[i] = 0;
    } else {
      const dest = this.home[i] >= 0 && (c === HOME || c === CONCEAL || (c === BARRICADE && this.r() < .5)) ? this.home[i] : this.refuge(i);
      if (inn && dest === this.bld[i]) return;
      if (!inn) this.node[i] = this.next[i] = this.w.nodeAt(this.x[i], this.y[i]);
      this.send(i, dest);
    }
  }
  learn(i) { if (!this.aware[i] && this.state[i] === HUMAN) this.decide(i); }
  roam(i) {                           // fighters hunt, warners go door to door
    const c = this.choice[i], w = this.w;
    if (c === WARN && this.wait[i] > this.t) return;
    if (c === FIGHT) {
      const z = this.find(this.hz, this.x[i], this.y[i], 30);
      if (z >= 0) {
        this.node[i] = this.next[i] = w.nodeAt(this.x[i], this.y[i]);
        if ((this.x[z] - this.x[i]) ** 2 + (this.y[z] - this.y[i]) ** 2 > 3) this.move(i, this.x[z], this.y[z], 1.9);
        else if (this.r() < .025) this.destroy(z);
        return;
      }
    }
    if (!this.walk(i, c === WARN ? 1.9 : this.speed[i])) return;
    const n = this.node[i];
    if (c === WARN) {
      for (const b of w.doors[n]) { this.knocks[i] = Math.min(200, this.knocks[i] + 1); this.wait[i] = this.t + 40; for (const k of this.inside[b].slice()) if (this.r() < .08) this.learn(k); break; }   // most do not open, or do not believe it
      for (let k = this.hp[this.bucket(this.x[i], this.y[i])]; k >= 0; k = this.link[k]) if (k !== i && this.loc[k] === STREET && this.r() < .25) this.learn(k);
      if (this.knocks[i] > 14 && !this.forced[i]) return this.decide(i);
    }
    let best = this.anyNext(i);
    if (best === this.step1[i]) best = this.anyNext(i);
    if (c === FIGHT) {                                            // towards the nearest screams
      let g = null, gd = 200 * 200;
      for (const s of this.noises) if (this.t - s.t < 240) { const d = (s.x - this.x[i]) ** 2 + (s.y - this.y[i]) ** 2; if (d < gd && d > 64) { gd = d; g = s; } }
      if (g) { const t = w.nodeAt(g.x, g.y); if (t !== n) best = w.route(t)[n]; }
    }
    this.next[i] = best;
  }
  where(b) { const n = b >= 0 && this.w.d.buildings[b].n; return n ? ', ' + n : ''; }

  /* ---------------- one simulated second ---------------- */
  step() {
    if (this.t >= DAY) return false;
    const t = ++this.t, w = this.w;
    if (t % 3 === 0 && this.count[BITTEN]) for (let i = 0; i < this.N; i++) if (this.state[i] === BITTEN && this.turnAt[i] <= t) this.turn(i);
    if (t % 60 === 0) this.minute(t / 60);
    if (t % 15 === 0) this.indoors();
    this.buckets();
    for (let k = this.street.length - 1; k >= 0; k--) {
      const i = this.street[k];
      if (i === undefined) continue;
      this.px[i] = this.x[i]; this.py[i] = this.y[i];
      if (this.state[i] === ZOMBIE) this.zombie(i);
      else if (this.mode[i] === DOWN) { if (this.wait[i] < t) { this.mode[i] = LINGER; this.node[i] = this.next[i] = w.nodeAt(this.x[i], this.y[i]); } }   // gets up, heads for shelter
      else if (this.kind[i] === 3) this.officer(i);
      else this.person(i);
    }
    if (t % 300 === 0) this.record();
    return true;
  }
  minute(m) {
    const t = this.t, q = this.queue[m];
    for (let i = 0; i < this.N; i++) {
      if (this.wake[i] <= t) { this.wake[i] = Infinity; this.warned(i); }
    }
    if (q) for (const i of q) {
      const p = this.plan[i];
      if (!p || !p.length || this.state[i] > BITTEN || this.mode[i] === DOWN) continue;
      if (p[0][0] >= t + 60) continue;
      if (this.mode[i] === FLEE) { p[0][0] = t + 600; this.enqueue(i); continue; }
      const [, dest] = p.shift();
      if (this.aware[i]) continue;
      this.send(i, dest); this.enqueue(i);
    }
    if (t >= this.alertAt && !this.marks.has('alert')) {
      this.once('alert', 'alert', 'Phone alert: stay inside, lock your doors');
      this.sealAt = t + 2700; this.policeAt = t + 900;
      for (let i = 0; i < this.people; i++) if (this.state[i] < ZOMBIE && this.r() < .8) this.wake[i] = t + this.r() * 1800;
    }
    if (t >= this.sealAt) this.once('seal', 'alert', 'Cordon closed, nobody comes in');
    if (t >= this.policeAt && !this.marks.has('police') && this.o.police) {
      this.once('police', 'police', `${this.o.police} police officers go in`);
      const gates = Array.from({ length: Math.ceil(this.o.police / 6) }, () => this.pick(this.w.d.gates));
      for (let i = this.people; i < this.N; i++) {
        const g = gates[(i - this.people) / 6 | 0];
        this.goOut(i, g, this.w.nx[g], this.w.ny[g]); this.mode[i] = PATROL; this.aware[i] = 1;
      }
    }
  }
  warned(i) {                         // a person has read the alert
    if (this.state[i] > BITTEN) return;
    if (this.loc[i] === AWAY) { this.aware[i] = 1; this.plan[i] = null; return; }
    if (this.mode[i] !== FLEE && this.mode[i] !== DOWN) this.learn(i);
  }
  refuge(i) {                         // closest building with a door on the graph
    let v = this.node[i], seen = new Set([v]), q = [v];
    for (let h = 0; h < q.length && h < 200; h++) {
      v = q[h];
      if (this.w.doors[v].length) return this.pick(this.w.doors[v]);
      for (let e = this.w.off[v]; e < this.w.off[v + 1]; e++) if (!seen.has(this.w.to[e])) { seen.add(this.w.to[e]); q.push(this.w.to[e]); }
    }
    return GATE;
  }

  /* ---------------- inside buildings, every 15 s ---------------- */
  indoors() {
    const B = this.w.d.buildings;
    if (this.bites) for (let b = 0; b < B.length; b++) {           // furniture against the street door
      let k = 0; for (const i of this.inside[b]) if (this.choice[i] === BARRICADE && this.state[i] === HUMAN) k++;
      if (k) this.bar[b] = Math.min(100, this.bar[b] + Math.min(6, k) * (this.zIn[b] ? .3 : 1));
    }
    for (let b = 0; b < B.length; b++) {
      if (!this.zIn[b]) continue;
      const list = this.inside[b].slice(), prey = list.filter(i => this.state[i] === HUMAN);
      for (const z of list) {
        if (this.state[z] !== ZOMBIE || this.wait[z] > this.t) continue;
        const mates = this.unit[z] < 0 ? [] : prey.filter(h => this.unit[h] === this.unit[z] && this.state[h] === HUMAN && this.bld[h] === b);
        let h = -1;
        if (mates.length) { if (this.r() < .22) h = this.pick(mates); }
        else if (prey.length) {
          const c = this.pick(prey);                 // tries a door; shops and lobbies have none
          const p = this.unit[c] < 0 ? (this.aware[c] ? .03 : .07) : this.choice[c] === BARRICADE ? .002 : this.choice[c] === HIDE ? .003 : this.aware[c] ? .006 : .02;   // per zombie, per 15 s
          if (this.r() < p) h = c;
        }
        if (h >= 0 && this.state[h] === HUMAN && this.bld[h] === b) {
          this.unit[z] = this.unit[h];
          if (!this.attack(z, h, true) && this.choice[h] !== FIGHT && this.r() < .4) this.bolt(h);
        } else if (this.r() < (prey.length ? .008 : .05) * (this.bar[b] > 15 ? .2 : 1)) { this.outDoor(z); this.mode[z] = WANDER; this.step1[z] = this.node[z]; }
      }
      for (const h of prey) if (this.state[h] === HUMAN && this.bld[h] === b) {
        if (!this.aware[h]) { if (this.r() < (this.unit[h] < 0 ? .08 : .03)) this.decide(h); }
        else if (this.choice[h] === FIGHT) { const z = this.r() < .08 ? this.inside[b].find(k => this.state[k] === ZOMBIE) : undefined; if (z !== undefined) this.destroy(z); }
        else if (!this.forced[h] && this.r() < .004) this.decide(h);          // changes their mind
      }
    }
  }
  bolt(h) { this.aware[h] = 1; this.plan[h] = null; this.outDoor(h); this.mode[h] = FLEE; this.calm[h] = this.t + 25; this.target[h] = -1; }

  /* ---------------- people nearby ---------------- */
  buckets() {
    const S = 12, w = this.w;
    if (!this.gw) {
      this.gw = Math.ceil((w.x1 - w.x0) / S); this.gh = Math.ceil((w.y1 - w.y0) / S);
      this.hz = new Int32Array(this.gw * this.gh); this.hp = new Int32Array(this.gw * this.gh); this.link = new Int32Array(this.N);
    }
    this.hz.fill(-1); this.hp.fill(-1);
    for (const i of this.street) {
      const z = this.state[i] === ZOMBIE;
      if (!z && this.state[i] !== HUMAN) continue;
      const c = this.bucket(this.x[i], this.y[i]), head = z ? this.hz : this.hp;
      this.link[i] = head[c]; head[c] = i;
    }
  }
  bucket(x, y) {
    const i = Math.min(this.gw - 1, Math.max(0, (x - this.w.x0) / 12 | 0)), j = Math.min(this.gh - 1, Math.max(0, (y - this.w.y0) / 12 | 0));
    return j * this.gw + i;
  }
  find(head, x, y, radius) {
    const s = 12, i0 = Math.max(0, (x - radius - this.w.x0) / s | 0), i1 = Math.min(this.gw - 1, (x + radius - this.w.x0) / s | 0);
    const j0 = Math.max(0, (y - radius - this.w.y0) / s | 0), j1 = Math.min(this.gh - 1, (y + radius - this.w.y0) / s | 0);
    let best = -1, bd = radius * radius;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++)
      for (let k = head[j * this.gw + i]; k >= 0; k = this.link[k]) {
        const d = (this.x[k] - x) ** 2 + (this.y[k] - y) ** 2;
        if (d < bd && this.loc[k] === STREET) { bd = d; best = k; }
      }
    return best >= 0 && this.w.sees(x, y, this.x[best], this.y[best]) ? best : -1;
  }

  /* ---------------- walking ---------------- */
  move(i, tx, ty, v) {               // true once there
    const dx = tx - this.x[i], dy = ty - this.y[i], d = Math.hypot(dx, dy);
    if (d <= v + .3) { if (this.w.open(tx, ty)) { this.x[i] = tx; this.y[i] = ty; } this.stuck[i] = 0; return true; }
    const nx = this.x[i] + dx / d * v, ny = this.y[i] + dy / d * v;
    if (this.stuck[i] > 8 || this.w.open(nx, ny)) { this.x[i] = nx; this.y[i] = ny; if (this.stuck[i] && this.stuck[i] <= 8) this.stuck[i]--; }
    else {
      this.stuck[i]++;
      if (this.w.open(nx, this.y[i])) this.x[i] = nx;
      else if (this.w.open(this.x[i], ny)) this.y[i] = ny;
    }
    return false;
  }
  walk(i, v) {                       // towards node next[i], keeping to a personal line across the street
    const n = this.next[i], w = this.w, r = Math.min(6, w.width[n] * .42);
    let tx = w.nx[n] + this.ox[i] * r, ty = w.ny[n] + this.oy[i] * r;
    if (this.stuck[i] || !w.open(tx, ty)) { tx = w.nx[n]; ty = w.ny[n]; }
    if (!this.move(i, tx, ty, v)) return false;
    this.step1[i] = this.node[i]; this.node[i] = n; this.stuck[i] = 0;
    return true;
  }
  follow(i, dest) { this.next[i] = this.w.route(dest)[this.node[i]]; }

  person(i) {
    const t = this.t, w = this.w;
    if ((i + t) % 3 === 0 && this.state[i] === HUMAN && this.choice[i] !== FIGHT) {
      const z = this.find(this.hz, this.x[i], this.y[i], this.aware[i] ? 26 : 16);
      if (z >= 0 && this.r() < (this.aware[i] ? 1 : .6)) {
        if (!this.choice[i]) { this.decide(i); if (this.choice[i] === FIGHT || this.loc[i] !== STREET) return; }
        if (this.mode[i] !== FLEE) { this.mode[i] = FLEE; this.node[i] = w.nodeAt(this.x[i], this.y[i]); this.away(i, z); }
        this.aware[i] = 1; this.plan[i] = null; this.target[i] = z; this.calm[i] = t + 25;
      }
    }
    if (this.mode[i] === FLEE) {
      this.stamina[i] = Math.max(0, this.stamina[i] - 1);
      const v = (this.stamina[i] > 0 ? 2.1 : 1.35) + (this.speed[i] - 1.1) * 1.4 + (this.stamina[i] > 0 ? .5 : 0);
      if (this.walk(i, v)) {
        const n = this.node[i], z = this.target[i];
        if (w.isGate[n]) return this.goAway(i);
        const far = z < 0 || (this.x[z] - this.x[i]) ** 2 + (this.y[z] - this.y[i]) ** 2 > 100;
        if (far && w.doors[n].length && this.choice[i] !== ESCAPE && this.r() < .35) {       // ducks into the nearest doorway
          const b = this.pick(w.doors[n]);
          if (!this.zIn[b] && (this.bar[b] < 15 || this.r() < .4)) return this.enter(i, b, b === this.home[i] ? this.homeUnit[i] : -1);
        }
        this.away(i, z);
      }
      if (t > this.calm[i]) {
        this.stamina[i] = 40;
        this.mode[i] = TRAVEL;
        this.node[i] = this.next[i] = w.nodeAt(this.x[i], this.y[i]);
        if (this.state[i] === HUMAN && (!this.choice[i] || (!this.forced[i] && this.r() < .15))) this.decide(i); else this.act(i);
      }
      return;
    }
    if (this.mode[i] === ROAM) { if (this.state[i] === HUMAN) return this.roam(i); this.act(i); }
    if (this.state[i] === BITTEN && this.plan[i] === null && this.mode[i] === LINGER) this.act(i);
    if (this.mode[i] === LINGER) {
      if (t < this.wait[i]) return;
      if (this.next[i] === this.node[i]) this.next[i] = this.anyNext(i);
      if (this.walk(i, this.speed[i] * .6)) { this.wait[i] = t + 15 + this.r() * 100; this.next[i] = this.node[i]; }
      return;
    }
    if (this.walk(i, this.speed[i] * (this.state[i] === BITTEN ? .8 : 1))) {
      const dn = this.destNode(this.dest[i]);
      if (dn === GATE ? w.isGate[this.node[i]] : this.node[i] === dn) this.arrive(i);
      else this.follow(i, dn);
    }
  }
  anyNext(i) { const v = this.node[i], w = this.w, a = w.off[v]; return w.to[a + (this.r() * (w.off[v + 1] - a) | 0)]; }
  away(i, z) {
    const v = this.node[i], w = this.w;
    let best = v, bs = -Infinity;
    const zx = z >= 0 ? this.x[z] : this.x[i], zy = z >= 0 ? this.y[z] : this.y[i];
    for (let e = w.off[v]; e < w.off[v + 1]; e++) {
      const n = w.to[e], ax = w.nx[n] - this.x[i], ay = w.ny[n] - this.y[i], al = Math.hypot(ax, ay) || 1;
      const zl = Math.hypot(zx - this.x[i], zy - this.y[i]) || 1;
      const s = -(ax * (zx - this.x[i]) + ay * (zy - this.y[i])) / al / zl - (n === this.step1[i] ? .7 : 0) + this.r() * .4;
      if (s > bs) { bs = s; best = n; }
    }
    this.next[i] = best;
  }

  zombie(i) {
    const t = this.t, w = this.w;
    const busy = this.wait[i] > t;                     // feeding, stunned or standing still
    if (busy && this.mode[i] !== WANDER) return;
    if ((i + t) % 3 === 0) {
      const h = this.find(this.hp, this.x[i], this.y[i], 20);
      if (h >= 0) { this.target[i] = h; this.mode[i] = CHASE; this.wait[i] = 0; this.calm[i] = t + 12; }
      else if (busy) return;
    } else if (busy) return;
    if (this.mode[i] === CHASE) {
      const h = this.target[i];
      if (h < 0 || this.loc[h] !== STREET || this.state[h] !== HUMAN || t > this.calm[i] || this.stuck[i] > 6) {
        this.mode[i] = WANDER; this.target[i] = -1; this.stuck[i] = 0;
        this.node[i] = this.next[i] = this.step1[i] = w.nodeAt(this.x[i], this.y[i]);
        return;
      }
      this.move(i, this.x[h], this.y[h], this.o.zombieSpeed * (.85 + this.speed[i] * .11));
      if ((this.x[h] - this.x[i]) ** 2 + (this.y[h] - this.y[i]) ** 2 < 2.6 && this.r() < .4) {
        if (!this.attack(i, h, false) && this.state[i] === ZOMBIE && this.kind[h] !== 3 && !(this.choice[h] === FIGHT && this.state[h] === HUMAN)) {
          this.mode[h] = FLEE; this.aware[h] = 1; this.plan[h] = null; this.target[h] = i; this.calm[h] = t + 20;
          this.node[h] = w.nodeAt(this.x[h], this.y[h]); this.away(h, i);
        }
      }
      return;
    }
    if (this.walk(i, .55 + this.speed[i] * .3)) {
      const n = this.node[i];
      if (w.doors[n].length && this.r() < .05) {                 // tries a street door
        const b = this.pick(w.doors[n]);
        if (this.bar[b] > 0 && this.inside[b].length) {            // batters the barricade
          this.bar[b] = Math.max(0, this.bar[b] - 5); this.wait[i] = t + 10; this.next[i] = n;
          if (!this.bar[b]) this.once('bar', 'home', `First barricade broken${this.where(b)}`, this.x[i], this.y[i]);
          return;
        }
        if (this.inside[b].length && this.r() < (this.t > this.alertAt ? .25 : .7)) return this.enter(i, b, -1);
      }
      let goal = null, gd = 110 * 110;                           // drawn to screams
      for (const s of this.noises) if (t - s.t < 180) {
        const d = (s.x - this.x[i]) ** 2 + (s.y - this.y[i]) ** 2;
        if (d < gd && d > 64) { gd = d; goal = s; }
      }
      if (!goal && this.r() < .5) this.wait[i] = t + 15 + this.r() * 60;      // nothing to hunt: stands still
      let best = n, bs = -Infinity;
      for (let e = w.off[n]; e < w.off[n + 1]; e++) {
        const m = w.to[e];
        let s = this.r() - (m === this.step1[i] ? .8 : 0);
        if (goal) s -= Math.hypot(w.nx[m] - goal.x, w.ny[m] - goal.y) * .08;
        if (s > bs) { bs = s; best = m; }
      }
      this.next[i] = best;
    }
  }

  officer(i) {
    const t = this.t, w = this.w;
    if (this.state[i] === BITTEN) { if (this.walk(i, 1)) this.next[i] = this.anyNext(i); return; }
    if (this.wait[i] > t) return;
    const z = this.find(this.hz, this.x[i], this.y[i], 28);
    if (z >= 0) {
      this.target[i] = z;
      if (this.r() < .09) { this.destroy(z); this.shots = (this.shots || 0) + 1; }
      if ((this.x[z] - this.x[i]) ** 2 + (this.y[z] - this.y[i]) ** 2 < 49) {
        const ax = this.x[i] - this.x[z], ay = this.y[i] - this.y[z], l = Math.hypot(ax, ay) || 1;
        this.move(i, this.x[i] + ax / l * 5, this.y[i] + ay / l * 5, 1.9);       // backs off
        this.node[i] = this.next[i] = w.nodeAt(this.x[i], this.y[i]);
      }
      return;
    }
    if (this.walk(i, this.speed[i])) {
      if (this.calm[i] < t || this.dest[i] < 0 || this.node[i] === this.dest[i]) {
        this.calm[i] = t + 90;
        let goal = -1, gd = Infinity;
        for (let k = 0; k < 12; k++) {
          const s = this.pick(this.street);
          if (this.state[s] !== ZOMBIE) continue;
          const d = (this.x[s] - this.x[i]) ** 2 + (this.y[s] - this.y[i]) ** 2;
          if (d < gd) { gd = d; goal = s; }
        }
        this.dest[i] = goal >= 0 ? w.nodeAt(this.x[goal], this.y[goal]) : this.r() * w.n | 0;
      }
      this.follow(i, this.dest[i]);
    }
  }

  /* ---------------- figures ---------------- */
  tally() {
    let inZone = 0, gone = 0, out = 0, bitten = 0;
    for (let i = 0; i < this.people; i++) {
      if (this.state[i] === HUMAN) { if (this.loc[i] === AWAY) gone++; else { inZone++; if (this.loc[i] === STREET) out++; } }
    }
    let police = 0;
    for (let i = this.people; i < this.N; i++) if (this.state[i] === HUMAN && this.loc[i] === STREET) police++;
    return { t: this.t, safe: inZone, street: out, away: gone, bitten: this.count[BITTEN], zombies: this.count[ZOMBIE], dead: this.count[DEAD], police };
  }
  deciding() {                        // how many people in the area are doing what
    const n = CHOICES.map(() => 0);
    for (let i = 0; i < this.people; i++) if (this.state[i] <= BITTEN && this.loc[i] !== AWAY) n[this.choice[i]]++;
    return n;
  }
  record() {
    const h = this.tally();
    this.history.push(h);
    if (this.marks.has('police') && !h.police) this.once('nopolice', 'police', 'The last police officer is down');
    if (this.marks.has('turn') && !h.zombies && !h.bitten) this.once('over', 'mark', 'Outbreak over: no zombie left');
    if (h.zombies > h.safe && h.zombies > 50) this.once('major', 'mark', 'Zombies outnumber the living');
  }
}

const api = { World, Sim, DEFAULTS, DAY, HUMAN, BITTEN, ZOMBIE, DEAD, INSIDE, STREET, AWAY, TRAVEL, LINGER, FLEE, DOWN, WANDER, CHASE, PATROL, ROAM, CHOICES };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ZSim = api;
})(typeof self !== 'undefined' ? self : this);
