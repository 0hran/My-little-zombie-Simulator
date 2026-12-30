/* Zombie outbreak engine: no graphics, runs in the browser and in Node.
 * t is in seconds; t = 0 is 06:00 on day 1.
 *
 * Two levels of detail share the same people, buildings and rules:
 *   detailed  people within `focus` (what the 3D camera shows): one-second steps, real positions, collisions
 *   coarse    everyone else: hops along the street graph in steps of 10 to 60 seconds
 * tests/compare.js checks that both give similar outbreaks. */
(function (root) {
'use strict';

const HUMAN = 0, BITTEN = 1, ZOMBIE = 2, DEAD = 3;
const INSIDE = 0, STREET = 1, AWAY = 2, VEHICLE = 3;
const TRAVEL = 0, LINGER = 1, FLEE = 2, DOWN = 3, WANDER = 4, CHASE = 5, PATROL = 6, ROAM = 7, LOOK = 8, WORK = 9, PLATFORM = 10, MAN = 11;
const DAY = 86400, GATE = -2, GROUND = 4, SQ = 192, SQN = SQ * 200;      // GROUND: a zombie lying in the street, see command.js; SQ: squares of 192 m side by side
/* What a person can decide once they know. 0 = still living their normal day. */
const ROUTINE = 0, HOME = 1, HIDE = 2, BARRICADE = 3, ESCAPE = 4, FIGHT = 5, WARN = 6, ISOLATE = 7, CONCEAL = 8, BLOCK = 9, GUARD = 10, HILL = 11;
const CHOICES = ['Normal day', 'Hide at home', 'Hide nearby', 'Barricade at home', 'Flee the city', 'Fight', 'Warn others', 'Reveal the bite, hide alone', 'Hide the bite among people', 'Block a street', 'Join the militia', 'Take refuge on a hill'];
/* What a person can do when the cupboard is empty. */
const SHOP = 0, BARGAIN = 1, STEAL = 2, ENDURE = 3;
const FOODWAYS = ['Go to a shop', 'Bargain with neighbours', 'Steal or scavenge', 'Hold out'];
/* What people can find out, beyond the first thing: that some people are violent (`aware`). */
const BITE = 1, SOUND = 2, CROWD = 4;
const FACTS = { 0: 'Some people are violent', 1: 'The bitten become zombies', 2: 'Zombies hunt by sound', 4: 'Crowded buildings attract zombies' };
const NAMES = 'Camille,Louis,Inès,Hugo,Léa,Karim,Chloé,Antoine,Nadia,Julien,Sofia,Marc,Élise,Paolo,Jeanne,Mehdi,Lucie,Théo,Amina,Pierre,Giulia,Nicolas,Sarah,Vincent,Manon,Rachid,Claire,Bruno,Yasmine,Étienne,Rosa,Gabriel,Fatou,Olivier,Anna,Tom,Hélène,Samir,Margot,Luc,Irina,Simon,Colette,Adam,Zoé,Marcel,Nora,Félix,Agathe,Enzo'.split(',');

const DEFAULTS = {
  seed: 9,
  days: 365,
  density: 100,         // % of the population to simulate, for slower computers
  alarm: 300,           // bitten people before the whole city knows
  exodus: 20,           // % of households that then try to leave the city
  cars: 60,             // % of households with a car (a little more for families, less for people alone)
  trains: 6,            // trains an hour at each main station
  seats: 800,           // free places on each
  start: 'massena',     // where it begins: 'massena', 'station', 'airport', 'building' (someone in building `origin`) or 'none' (wait for `infect`)
  startAt: 8100,        // when, in seconds after 06:00
  origin: -1,           // building index, for start 'building'
  zombieSpeed: 2.5,     // m/s when chasing
  runDays: 1,           // days after turning during which a zombie can run, 0 = never
  runSpeed: 4,          // m/s when chasing while it can still run
  incubation: 1,        // minutes from bite to turning (varies by about a quarter); can change mid-run
  lethal: 50,           // % of bitten people who die of it for good and never rise, for the strain it starts with; each strain then goes its own way
  mutation: .25,        // how much a strain changes from one bite to the next (standard deviation, in log odds)
  rot: 0,               // days before a zombie falls apart, 0 = never
  walkDays: 0,          // days before a decomposing zombie can no longer stand; slower and slower until then, afterwards it lies in the street and grabs who comes too close. 0 = never
  brain: 100,           // % of hits that would stop a person which also stop a zombie; below 100 only those that destroy the brain count
  starve: 0,            // days a zombie lasts without biting anybody, 0 = for ever
  feud: 0,              // do zombies attack each other? 0 = never, 1 = sometimes, 2 = often
  alert: false,         // optional: nobody gets into the city any more
  army: 10000,          // people infected, for the whole population, before the army closes the bridges over the Var; 0 = never
  soldiers: 2000,       // who then come to block the streets around the contaminated areas
  police: 600,          // officers who go in once the whole city knows
  outnumber: 3,         // zombies per officer before the police stop hunting and protect areas instead
  bravery: 45,          // average, 0..100: the brave go out from the second day, the others stay hidden
  choices: [0, 60, 6, 14, 10, 3, 4, 0, 0, 6, 12, 5],  // how common each choice is, by index in CHOICES
  foodways: [45, 25, 15, 15],          // how common each answer to hunger is, by index in FOODWAYS
  shootAt: 5000,        // dead, for the whole population, before police and soldiers are ordered to use their guns
  tramEnd: 10000,       // infected, for the whole population, before the trams stop running, 0 = never
  garrison: 2,          // soldiers in each town around Nice once it shuts itself off, in % of its people, and at least one at every barricade
  firemen: true,        // firefighters fetch people who are ill and take them to hospital, see care.js
  swim: false,          // zombies walk under water: closed bridges, islands and the sea between two regions do not stop them
  rescue: 3,            // days after the first zombie when ships come to rescue people from the beaches, 0 = never
  lie: 3,               // days after turning when zombies with nothing to hunt lie down in the street, 0 = never
  stay: true,           // people who turn in a house stay in it until there is a loud noise outside
  blind: 1,             // 0 = all zombies see, 1 = all are blind, 2 = some are blind, 3 = some are blind and the others go blind after blindDays
  blindP: 50,           // % chance of being blind, for 2 and 3
  blindDays: 7,
  flee: 92,             // % chance that someone who knows about zombies runs when they see one
  curious: 75,          // % chance that someone who does not know goes closer to look
  isolate: 35,          // % of bitten people who reveal it and hide alone (more if trusting); the others hide it among people
  climb: 1.5,           // how much wandering zombies avoid going uphill, 0 = not at all; a sound still draws them up
  kill: 100,            // how easily people kill zombies, in % of the standard chance
  cardio: 50,           // average fitness, 0..100
  trust: 50,            // average trust in strangers, 0..100
  pantry: 6,            // average days of food in a home at the start
  occupancy: 0.72,      // share of flats lived in (the rest: second homes, holiday lets, vacant)
  commuters: 30000,      // people who come in to work
  visitors: 15000,       // people who come in to shop or stroll
};

function rng(seed) {
  let a = seed >>> 0;
  return Object.assign(() => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }, { get: () => a, set: v => { a = v | 0; } });
}

/* ---- the walkable world, shared by every run ---- */
const NOBODY = Object.freeze([]), Z5 = 5;      // Z5: rescued from a beach, see boats.js
class Sim {
  constructor(world, options) {
    this.w = world;
    this.o = Object.assign({}, DEFAULTS, options); this.o0 = Object.assign({}, this.o);
    this.r = rng(this.o.seed);
    this.t = 0; this.end = this.o.days * DAY;
    this.events = []; this.history = []; this.noises = []; this.bites = 0; this.starved = 0; this.rotted = 0; this.wasted = 0; this.feuds = 0; this.killed = 0;      // killed: bitten, and did not rise
    this.zero = -1; this.second = Infinity; this.guards = new Set(); this.defend = false; this.squads = [];      // second: when the second day of the outbreak begins
    this.alertAt = this.sealAt = this.policeAt = Infinity;
    this.count = [0, 0, 0, 0]; this.marks = new Set();
    this.focus = null;               // {x, y, r}: where to simulate in detail
    this.night = this.darkness(); this.fieldAt = 0;
    for (const k of ['sR', 'sX', 'sY', 'sEnd', 'aV', 'aX', 'aY', 'bV', 'bX', 'bY', 'lV', 'lX', 'lY']) this[k] = new Float32Array(world.NX * world.NY);
    this.close = []; this.closeS = new Uint32Array(this.N || 0); this.closeN = 0;      // who is simulated in detail right now
    this.sList = []; this.big = null; this.loudAt = []; this.baseAt = []; this.loudF = new Uint8Array(world.NX * world.NY); this.baseF = new Uint8Array(world.NX * world.NY); this.used = []; this.bigOf = Int32Array.from(world.d.buildings, b => ((b.y - world.y0) / 192 | 0) * SQ + ((b.x - world.x0) / 192 | 0)); this.busEnd = Infinity; this.panic = false; this.panicAt = Infinity;
    this.lastCoarse = 0; this.coarseDt = 60; this.witnesses = 0;
    this.diaries = new Map();        // person -> [{t, text}], for tracked people
    this.walls = []; this.cutAt = new Uint8Array(this.w.n); this.wallNear = new Uint8Array(512 * 512); this.wallMap = new Map(); // street barricades: a site from the map plus strength s, 0..100
    this.zInAll = 0; this.lastZ = 0;
    this.food = { trips: 0, bargains: 0, thefts: 0, caught: 0 };
    this.reg = null; this.leavers = []; this.foreign = false;      // reg: the other regions, see regions.js; leavers: bitten people who got out
    this.populate();
    this.record();
  }
  /* ---------------- how it begins ---------------- */
  places() { return Object.fromEntries(this.w.starts.map(q => [q.id, [q.x, q.y, q.at]])); }
  begin(where) {                      // the person nearest to the place falls ill there
    const at = this.places()[where]; let best = -1, bd = Infinity;
    if (!at) { const b = this.o.origin, l = b >= 0 ? this.inside[b].filter(i => this.state[i] === HUMAN) : [], m = b >= 0 ? this.flats[b].flatMap(g => this.gPeople[g]).filter(i => this.state[i] === HUMAN && this.loc[i] !== AWAY) : []; return l.length ? this.infect(l[0]) : m.length ? this.infect(m[0]) : this.begin(this.w.starts[0].id); }
    for (let i = 0; i < this.people; i++) if (this.state[i] === HUMAN && (this.loc[i] === STREET || this.loc[i] === INSIDE)) { const d = (this.x[i] - at[0]) ** 2 + (this.y[i] - at[1]) ** 2 + (this.loc[i] === INSIDE ? 22500 : 0) + (this.loc[i] === STREET && this.w.nz[this.node[i]] ? 40000 : 0); if (d < bd) { bd = d; best = i; } }
    if (bd > 9e4) for (let i = this.people - 1; i >= 0; i--) if (this.state[i] === HUMAN && this.loc[i] === AWAY) { best = i; break; }      // nobody about: someone arrives
    if (this.loc[best] !== STREET) { const n = this.w.nodeAt(at[0], at[1]); this.goOut(best, n, this.w.nx[n], this.w.ny[n]); }
    if (!this.infect(best, at[2])) return false;
    this.plan[best] = null; this.mode[best] = LINGER; this.wait[best] = this.turnAt[best] + 1; return true;                              // stays there, unwell
  }
  infect(i, where) {                  // gives someone the virus; true if that was possible
    if (this.state[i] !== HUMAN || this.loc[i] === AWAY) return false;
    this.setState(i, BITTEN); this.turnAt[i] = this.t + this.o.incubation * 60 * Math.exp(this.norm(0, .25)); const first = this.zero < 0; if (first) this.zero = i; this.strain[i] = first ? this.o.lethal / 100 : this.lethality();
    if (!where) where = this.loc[i] === INSIDE ? 'inside ' + this.bname(this.bld[i]) : this.loc[i] === VEHICLE ? this.where(i).toLowerCase() : 'in the street';
    this.log('zero', first ? `${this.name[i]}, patient zero, has the virus, ${where}` : `${this.name[i]} is given the virus, ${where}`, this.x[i], this.y[i]); this.note(i, 'Has the virus and does not know it');
    return true;
  }
  /* metres above the street: on a bridge or its ramp, below zero in a tunnel */
  up(i) {                            // height above or below the ground; -9 = out of sight on or under the sea
    const w = this.w, n = this.node[i], m = this.next[i], a = w.nz[n], b = w.nz[m]; if (w.wet[n] && w.wet[m] && this.loc[i] === STREET) return -9; if ((!a && !b) || this.loc[i] !== STREET) return 0; if (n === m) return a;
    const p = Math.hypot(this.x[i] - w.nx[n], this.y[i] - w.ny[n]), q = Math.hypot(this.x[i] - w.nx[m], this.y[i] - w.ny[m]); return a + (b - a) * (p / (p + q || 1));
  }
  apart(i, k) { if (this.under(i) !== this.under(k)) return true; const z = this.w.nz; return (z[this.node[i]] !== 0 || z[this.node[k]] !== 0) && Math.abs(this.up(i) - this.up(k)) > 3; }      // one on the bridge, one under it
  here(i) { const w = this.w, n = this.node[i], m = this.next[i]; if (!w.nz[n] && !w.nz[m]) return w.nodeAt(this.x[i], this.y[i]); return Math.hypot(this.x[i] - w.nx[n], this.y[i] - w.ny[n]) <= Math.hypot(this.x[i] - w.nx[m], this.y[i] - w.ny[m]) ? n : m; }
  pick(a) { return a[this.r() * a.length | 0]; }
  norm(m, s) { return m + s * Math.sqrt(-2 * Math.log(1 - this.r())) * Math.cos(6.2832 * this.r()); }
  clamp(v) { return v < 0 ? 0 : v > 100 ? 100 : v; }
  over(p, k) { return this.r() < 1 - Math.pow(1 - p, k); }          // chance p per unit, k units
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

  /* ---------------- who lives here ---------------- */
  populate() {
    const { d } = this.w, o = this.o, B = d.buildings, people = [];
    const zone = this.zoneB = B.map((_, i) => i).filter(i => B[i].z && B[i].d);
    const zn = this.w.zoneNodes.length, zoneOf = i => this.w.zone[B[i].d[0]], by = ok => { const l = Array.from({ length: zn }, () => []); for (const i of zone) if (ok(i)) l[zoneOf(i)].push(i); return l; };
    // eating out, shopping and sitting in the sun mostly happen near where people already are
    const nearby = lists => { const all = lists.map(l => l.length); return b => { const a = this.w.around[b >= 0 ? zoneOf(b) : this.w.zone[-10 - b]]; let s = 0; for (let k = 0; k < a.length; k++) s += all[a[k]] / (1 + k); let v = this.r() * s; for (let k = 0; k < a.length; k++) if ((v -= all[a[k]] / (1 + k)) < 0) return this.pick(lists[a[k]]); return lists.anywhere[this.r() * lists.anywhere.length | 0]; }; };
    const eat = by(i => B[i].s && B[i].s[0]), shop = by(i => B[i].s && B[i].s[1]), sun = Array.from({ length: zn }, () => []);
    for (const v of d.spots) sun[this.w.zone[v]].push(-10 - v);                                    // -10 - node = a spot outdoors
    for (const l of [eat, shop, sun]) l.anywhere = l.flat(); this.eatery = nearby(eat); this.anyShop = nearby(shop); this.spotNear = nearby(sun); this.sun = sun;
    const work = this.weighted(zone.filter(i => B[i].s), i => B[i].s[0] * 3 + B[i].s[1] * 3 + B[i].s[2]);
    this.workplace = h => { if (h === undefined) { let j = work(); for (let k = 0; k < 20 && this.w.townOf[j]; k++) j = work(); return j; } let best = -1, bs = -Infinity; for (let k = 0; k < 5; k++) { const j = work(), q = -Math.hypot(B[j].x - B[h].x, B[j].y - B[h].y) / 2500 - Math.log(-Math.log(1 - this.r())); if (q > bs) { bs = q; best = j; } } return best; };
    this.school = h => this.pick(d.schools);
    // food: shops from OpenStreetMap, plus a little in every restaurant kitchen
    const nB = B.length;
    this.shelfMax = new Float32Array(nB); this.dry = new Float32Array(nB); this.fresh = new Float32Array(nB);
    this.larders = []; this.larderBy = Array.from({ length: zn }, () => []);
    for (const i of zone) {
      this.shelfMax[i] = (B[i].food || []).reduce((s, f) => s + f[2], 0) + (B[i].s ? B[i].s[0] * 25 : 0);
      this.shelfMax[i] *= o.density / 100;
      if (this.shelfMax[i] >= o.density / 2) { this.larders.push(i); this.larderBy[zoneOf(i)].push(i); }
      this.restock(i);
    }
    // households
    this.gHome = []; this.gUnit = []; this.gPeople = []; this.flats = B.map(() => []);
    for (const i of zone) {
      const b = B[i];
      if (!b.u) continue;
      for (let u = 0; u < b.u; u++) {
        if (this.r() > (b.k === 'hotel' ? .65 : o.occupancy) * o.density / 100) continue;
        const size = b.k === 'hotel' ? 1 + (this.r() < .7) : this.r() < .46 ? 1 : this.r() < .55 ? 2 : this.r() < .55 ? 3 : 4;
        const g = this.gHome.length; this.gHome.push(i); this.gUnit.push(u); this.gPeople.push([]); this.flats[i].push(g);
        for (let k = 0; k < size; k++) {
          const v = this.r();
          this.gPeople[g].push(people.length);
          people.push({ home: i, unit: u, g, kind: b.k === 'hotel' ? 1 : 0, life: b.k === 'hotel' ? 'guest' : v < .46 ? 'worker' : v < .6 ? 'student' : 'home', job: v < .46 ? (this.r() < .8 ? this.workplace(i) : GATE) : v < .6 ? (this.r() < .9 ? this.school(i) : GATE) : -1 });
        }
      }
    }
    this.homes = this.gHome.length; this.residents = people.length;
    this.pantry = Float32Array.from(this.gHome, (h, g) => (B[h].k === 'hotel' ? .3 : Math.max(.5, this.norm(1, .45)) * o.pantry) * this.gPeople[g].length);
    for (let k = 0; k < o.commuters * o.density / 100; k++) people.push({ home: -1, unit: -1, g: -1, kind: 2, life: 'commuter', job: this.workplace() });
    for (let k = 0; k < o.visitors * o.density / 100; k++) people.push({ home: -1, unit: -1, g: -1, kind: 2, life: 'visitor', job: this.workplace() });

    const n = people.length, cops = this.cops = Math.round(o.police * o.density / 100), gar0 = this.gar0 = n + cops + Math.round(o.soldiers * o.density / 100), towns = new Uint32Array(this.w.towns.length); for (const p of people) if (p.home >= 0) towns[this.w.townOf[p.home]]++;
    this.townGar = []; if (o.garrison && o.army) for (const q of this.w.ring) for (let k = q[2] <= 5 ? 4 : 1; k > 0; k--) this.townGar.push(0);      // those who close the roads out of Nice
    towns.forEach((c, t) => { if (t && c) for (let k = o.garrison ? Math.max(this.w.forts(t).length, Math.round(c * o.garrison / 100)) : 0; k > 0; k--) this.townGar.push(t); }); const N = this.N = gar0 + this.townGar.length;
    this.people = n;
    const f = () => new Float32Array(N), I = () => new Int32Array(N), U = () => new Uint8Array(N), F = () => new Float64Array(N);
    this.x = f(); this.y = f(); this.px = f(); this.py = f(); this.ox = f(); this.oy = f(); this.speed = f(); this.debt = f();
    this.state = U(); this.loc = U().fill(AWAY); this.mode = U(); this.aware = U(); this.stuck = U(); this.kind = U(); this.fine = U();
    this.choice = U(); this.forced = U(); this.knocks = U(); this.asleep = U(); this.age = U(); this.life = new Array(N).fill('');
    this.home = I().fill(-1); this.homeUnit = I().fill(-1); this.grp = I().fill(-1); this.job = I().fill(-1);
    this.bld = I().fill(-1); this.unit = I().fill(-1); this.slot = I();
    this.node = I(); this.next = I(); this.dest = I().fill(-1); this.target = I().fill(-1); this.step1 = I();
    this.turnAt = F().fill(Infinity); this.wait = F(); this.calm = F(); this.wake = F().fill(Infinity); this.born = F(); this.fed = F(); this.saw = F(); this.stim = F();
    this.cardio = f(); this.cardio0 = f(); this.energy = f().fill(85); this.lapT = new Float64Array(this.N).fill(-1); this.outer = new Float32Array(this.N); this.flockOf = new Int32Array(this.N).fill(-1); this.paceT = new Float64Array(this.N); this.leadBy = new Int32Array(this.N).fill(-1); this.packs = new Map(); this.detour = new Map(); this.refT = new Float64Array(this.N).fill(-1e9); this.refN = new Uint8Array(this.N); this.refusals = 0; this.trust = f(); this.trust0 = f(); this.brave = f(); this.stamina = f(); this.head = f(); this.nerve = F(); this.fate = f(); this.know = U(); this.sneak = U(); this.post = new Array(N).fill(null); this.bNoise = new Float32Array(nB); this.lit = new Uint16Array(nB);
    this.strain = f(); this.hunger = f(); this.limit = f(); this.carry = f(); this.goods = U();
    this.errand = U(); this.back = I().fill(-1); this.tried = new Array(N).fill(null); this.shoppers = [];
    this.plan = new Array(N).fill(null); this.name = new Array(N);
    this.bar = new Float32Array(nB);                             // strength of the street-door barricade, 0..100
    this.inside = B.map(() => []); this.zIn = new Uint16Array(nB); this.hIn = new Uint16Array(nB);
    this.street = []; this.bodies = []; this.bitten = [];
    this.queue = new Map();                                      // minute -> people whose plan moves on
    for (let i = 0; i < N; i++) {
      const p = people[i] || { home: -1, unit: -1, g: -1, kind: i < n + cops ? 3 : 4, life: i < n + cops ? 'police' : 'army', job: -1 };
      this.kind[i] = p.kind; this.home[i] = p.home; this.homeUnit[i] = p.unit; this.grp[i] = p.g; this.life[i] = p.life; this.job[i] = p.job;
      this.age[i] = p.life === 'student' ? 18 + this.r() * 5 : p.life === 'home' ? 30 + this.r() * 58 : 20 + this.r() * 45;
      this.name[i] = this.pick(NAMES); this.fate[i] = this.r();
      this.speed[i] = p.kind >= 3 ? 1.6 : 1.1 + this.r() * .5;
      this.cardio[i] = this.cardio0[i] = p.kind >= 3 ? 75 : this.clamp(this.norm(o.cardio + (45 - this.age[i]) * .45, 14));
      this.trust[i] = this.trust0[i] = this.clamp(this.norm(o.trust, 18));
      this.brave[i] = this.clamp(this.norm(o.bravery, 18));
      this.stamina[i] = this.wind(i); this.limit[i] = Math.max(20, this.norm(42, 7)); this.goods[i] = this.r() * 5;
      const a = this.r() * 6.283, rad = Math.sqrt(this.r());
      this.ox[i] = Math.cos(a) * rad; this.oy[i] = Math.sin(a) * rad; this.outer[i] = rad * rad;           // 0 in the middle of a crowd, 1 at its edge
    }
    this.count = [N, 0, 0, 0]; this.setupTraffic(); this.setupLines(); this.setupCommand(); this.setupCare();
    for (let i = 0; i < n; i++) if (this.home[i] >= 0) this.enter(i, this.home[i], this.homeUnit[i]);
    this.daily();
  }
  chaseSpeed(z) {
    const o = this.o, d = (this.t - this.born[z]) / DAY; if (d < o.runDays) return Math.max(o.runSpeed, o.zombieSpeed); if (!o.walkDays) return o.zombieSpeed;
    return o.zombieSpeed - (o.zombieSpeed - .8) * Math.min(1, Math.max(0, d - o.runDays) / Math.max(.1, o.walkDays - o.runDays));      // decomposing: slower every day
  }
  fallen(z) { return this.o.walkDays > 0 && this.t - this.born[z] > this.o.walkDays * DAY * (.8 + .4 * this.fate[z]); }      // too far gone to stand
  strike(z) {                         // a hit that would stop a person. Returns true if it stops the zombie as well
    if (this.o.brain >= 100 || this.r() * 100 < this.o.brain) { this.destroy(z); return true; }
    this.wait[z] = Math.max(this.wait[z], this.t + 3); return false;
  }
  wind(i) { return (20 + this.cardio[i]) * (.4 + .006 * this.energy[i]); }                        // seconds of sprint
  sprint(i) { return (2.3 + this.cardio[i] * .012) * (.7 + .003 * this.energy[i]); }              // m/s
  log(type, text, x, y) { if (this.quiet) return; this.events.push({ t: this.t, type, text, x, y }); if (this.posts) this.news1(type, text, x, y); }
  once(key, type, text, x, y) { if (!this.marks.has(key)) { this.marks.add(key); this.log(type, text, x, y); } }
  track(i, on) { if (on) { if (!this.diaries.has(i)) { this.diaries.set(i, []); this.note(i, `Tracking starts. ${this.where(i)}`); } } else this.diaries.delete(i); }
  note(i, text) { const d = this.diaries.get(i); if (d) { d.push({ t: this.t, text }); if (d.length > 300) d.splice(1, 1); } }
  bname(b) { return b >= 0 && this.w.d.buildings[b].n || 'an unnamed building'; }
  shopName(b) { const f = this.w.d.buildings[b].food; return f && f[0][1] || (f ? 'a ' + f[0][0] : 'a restaurant kitchen at ' + this.bname(b)); }
  where(i) { return this.loc[i] === GROUND ? 'Lying in the street' : this.loc[i] === AWAY ? 'Out of the city' : this.loc[i] === VEHICLE ? (this.rig.has(i) ? this.rideOf(i) : this.veh[i] ? 'In a car' : this.on[i] ? this.w.lines[this.on[i].l].kind ? 'On a ' + this.kindOf(this.w.lines[this.on[i].l]) : 'On ' + this.w.lines[this.on[i].l].name.replace('T', 't') : 'On the bus') : this.loc[i] === STREET ? 'In the street' : this.bld[i] === this.home[i] ? 'At home' : 'Inside ' + this.bname(this.bld[i]); }

  /* ---------------- the ordinary day ---------------- */
  makePlan(i, day) {
    const H = h => day * DAY + (h - 6) * 3600, home = this.home[i], plan = [], r = this.r, base = home >= 0 ? home : this.job[i], spot = () => this.spotNear(base);
    const weekend = day % 7 > 4; let life = this.life[i];
    if (weekend && (life === 'worker' || life === 'student')) life = 'home';
    if (weekend && life === 'commuter' && r() < .6) return null;
    const evening = () => { if (r() < .32) plan.push([H(this.norm(19.8, .6)), r() < .65 ? this.eatery(base) : spot()], [H(this.norm(22.3, .8)), home]); };
    if (life === 'guest') {
      let h = this.norm(9.8, 1); const end = this.norm(22.3, 1);
      while (h < end - 1) { plan.push([H(h), r() < .45 ? this.eatery(base) : r() < .3 ? this.anyShop(base) : spot()]); h += .7 + r() * 2; }
      plan.push([H(end), home]);
    } else if (life === 'worker') {
      const at = this.job[i];
      plan.push([H(this.norm(8.2, .7)), at]);
      if (at !== GATE && r() < .5) { const l = this.norm(12.3, .4); plan.push([H(l), this.eatery(at)], [H(l + .9), at]); }
      plan.push([H(this.norm(18, .9)), home]); evening();
    } else if (life === 'student') plan.push([H(this.norm(7.8, .2)), this.job[i]], [H(this.norm(17, .5)), home]);
    else if (life === 'home') {
      const a = 9 + r() * 2.5, c = 14.3 + r() * 3;
      if (r() < .7) plan.push([H(a), r() < .55 ? this.anyShop(base) : spot()], [H(a + .5 + r()), home]);
      if (r() < .6) plan.push([H(c), r() < .5 ? this.anyShop(base) : spot()], [H(c + .5 + r()), home]);
      evening();
    } else if (life === 'commuter') {
      const at = this.job[i];
      plan.push([H(this.norm(8.4, .8)), at]);
      if (r() < .6) { const l = this.norm(12.4, .4); plan.push([H(l), r() < .7 ? this.eatery(at) : spot()], [H(l + .9), at]); }
      plan.push([H(this.norm(18, 1.1)), GATE]);
    } else if (life === 'visitor') {
      let h = Math.max(7, this.norm(13.5, 3));
      for (let s = 2 + (r() * 3 | 0); s > 0; s--) { plan.push([H(h), r() < .4 ? this.anyShop(base) : r() < .4 ? this.eatery(base) : spot()]); h += .4 + r() * 1.2; }
      plan.push([H(h), GATE]);
    }
    return plan.sort((a, b) => a[0] - b[0]);
  }
  enqueue(i) {
    const p = this.plan[i];
    if (!p || !p.length) return;
    const m = Math.floor(Math.max(p[0][0], this.t + 60) / 60), q = this.queue.get(m);
    q ? q.push(i) : this.queue.set(m, [i]);
  }
  larderFor(b) { const a = this.w.around[this.w.zone[this.w.d.buildings[b].d[0]]]; for (let k = 0; k < 12; k++) { const l = this.larderBy[a[Math.min(a.length - 1, this.r() * this.r() * 9 | 0)]]; if (l.length) return this.pick(l); } return this.pick(this.larders); }
  restock(b) { this.dry[b] = this.shelfMax[b] * .6; this.fresh[b] = this.shelfMax[b] * .4; }
  shelf(b) { return this.dry[b] + this.fresh[b]; }
  take(b, want) {
    const a = Math.min(want, this.shelf(b)), f = Math.min(a, this.fresh[b]);
    this.fresh[b] -= f; this.dry[b] = Math.max(0, this.dry[b] - (a - f)); return a;
  }
  daily() {                           // 06:00: deliveries, shopping, spoiled food, new plans
    const day = Math.round(this.t / DAY), Z = this.count[ZOMBIE];
    const near = b => { const [, x, y] = this.w.d.buildings[b].d; return this.crowdAt(x, y) > 0 || this.zNear(x, y); };
    for (const b of this.zoneB) {
      if (!this.shelfMax[b]) continue;
      this.fresh[b] *= .8;
      if (day && !this.zIn[b] && this.r() < Math.exp(-Z / 3000) && (!Z || !near(b))) this.restock(b);   // lorries come only if the way is clear
      else if (day && Z) this.once('nodelivery', 'mark', 'Food deliveries start to fail');
    }
    if (day) for (let g = 0; g < this.homes; g++) {                                        // ordinary shopping
      const m = this.gPeople[g]; let c = 0;
      for (const i of m) if (this.state[i] === HUMAN && !this.aware[i]) c++;
      if (!c || !this.townOn[this.w.townOf[this.gHome[g]]]) continue;
      this.pantry[g] = Math.max(0, this.pantry[g] - c * .8);
      if (this.pantry[g] < 2 * c) this.pantry[g] += this.take(this.larderFor(this.gHome[g]), c * this.o.pantry);
    }
    if (!Z && !this.count[BITTEN]) this.witnesses *= .85;                                 // the danger is over, word gets round
    const news = this.news();
    for (let i = 0; i < this.people; i++) {
      if (this.state[i] !== HUMAN || this.asleepTown(i)) continue;
      if (this.aware[i]) {
        if ((this.choice[i] || this.loc[i] === AWAY) && !this.forced[i] && this.loc[i] !== STREET && this.t - this.saw[i] > 7 * DAY) { this.aware[i] = 0; this.choice[i] = 0; this.note(i, 'No zombie seen for a week, goes back to normal life'); }
        else continue;
      }
      if (this.loc[i] === AWAY && this.r() < news) { this.aware[i] = 1; this.saw[i] = this.t; this.plan[i] = null; continue; }   // heard the news outside
      this.plan[i] = this.makePlan(i, day); this.enqueue(i);
    }
    this.wither();
  }

  /* ---------------- moving between street, buildings and elsewhere ---------------- */
  tallyIn(b, s, k) { if (s === ZOMBIE) { this.zIn[b] += k; this.zInAll += k; } else if (s <= BITTEN) this.hIn[b] += k; }
  leave(i) {
    if (this.loc[i] === INSIDE && this.bld[i] >= 0) {
      const l = this.inside[this.bld[i]], s = this.slot[i], last = l.pop();
      if (last !== i) { l[s] = last; this.slot[last] = s; }
      this.tallyIn(this.bld[i], this.state[i], -1);
      this.bld[i] = -1;
    } else if (this.loc[i] === STREET) {
      if (this.linked) this.unlink(i);
      const s = this.slot[i], last = this.street.pop();
      if (last !== i) { this.street[s] = last; this.slot[last] = s; }
    } else if (this.loc[i] === GROUND) this.unlay(i);
    this.fine[i] = 0; this.asleep[i] = 0;
  }
  enter(i, b, unit) {
    this.leave(i);
    this.loc[i] = INSIDE; this.bld[i] = b; this.unit[i] = unit;
    this.slot[i] = this.inside[b].length; this.inside[b].push(i);
    this.tallyIn(b, this.state[i], 1);
    const d = this.w.d.buildings[b].d;
    this.x[i] = this.px[i] = d[1]; this.y[i] = this.py[i] = d[2]; this.node[i] = d[0];
    if (b === this.home[i] && this.carry[i] > 0 && this.state[i] <= BITTEN) { this.pantry[this.grp[i]] += this.carry[i]; this.carry[i] = 0; }
    if (unit < 0 && this.aware[i] && this.state[i] <= BITTEN && this.errand[i] !== 1 && this.kind[i] < 3) this.settle(i, b);
    if (this.diaries.has(i)) this.note(i, this.state[i] === ZOMBIE ? `Gets into ${this.bname(b)}` : b === this.home[i] ? 'Gets home' : `Goes into ${this.bname(b)}`);
  }
  goOut(i, node, x, y) {
    this.leave(i);
    this.loc[i] = STREET; this.slot[i] = this.street.length; this.street.push(i);
    this.node[i] = this.next[i] = this.step1[i] = node; this.stuck[i] = 0; this.debt[i] = 0;
    this.x[i] = this.px[i] = x; this.y[i] = this.py[i] = y;
    this.fine[i] = this.inFocus(x, y) ? 1 : 0; if (this.swept || this.resting) this.newOut.push(i); if (this.fine[i]) this.close.push(i);
  }
  outDoor(i) { const d = this.w.d.buildings[this.bld[i]].d; this.goOut(i, d[0], d[1], d[2]); }
  goAway(i) {
    this.leave(i); this.loc[i] = AWAY; this.leg[i] = null;
    if (this.aware[i] && this.state[i] <= BITTEN) {
      if (this.state[i] === BITTEN && this.kind[i] < 3) { if (this.way[i] !== Z5) this.leavers.push([this.x[i], this.y[i], this.way[i], this.turnAt[i], this.seaTo]); }
      this.witnesses++; const w = this.way[i]; this.out[w === 1 ? 'car' : w === 2 ? 'train' : w === 4 ? 'boat' : w === Z5 ? 'rescued' : 'foot']++;
      if (this.state[i] === BITTEN) { this.out.bitten++; this.once('leak', 'alert', 'A bitten person gets out of the city'); }
    }
    const w0 = this.way[i]; this.way[i] = 0; this.packed[i] = 0;
    this.note(i, w0 === Z5 ? 'Is safe on board a rescue ship' : this.aware[i] ? 'Gets out of the city' : 'Leaves the city for the day');
  }
  send(i, dest) {                    // calm trip to a building, a spot or the edge of the area
    if (this.army && this.kind[i] < 3 && this.loc[i] === INSIDE && this.w.cutOff(this.w.d.buildings[this.bld[i]].d[0], this.destNode(dest))) { const d = this.w.d.buildings[this.bld[i]].d; if (!this.byLine(i, dest, d[1], d[2])) this.strand(i); return; }
    if (this.army && this.loc[i] === AWAY && this.w.towns.length > 1 && !this.comesIn(i, dest)) return;      // no road leads in either
    else if (this.army && this.loc[i] === AWAY) return;
    if (this.loc[i] === INSIDE) { this.dest[i] = dest; this.mode[i] = TRAVEL; if (this.bld[i] === dest) return; const d = this.w.d.buildings[this.bld[i]].d; if (this.vehicle(i, dest, d[1], d[2])) return; this.outDoor(i); }
    else if (this.loc[i] === VEHICLE) { if (!this.veh[i]) this.dest[i] = dest; return; }
    else if (this.loc[i] === AWAY) {
      if (dest === GATE || this.t > this.sealAt || (this.t > this.alertAt && this.r() < .8)) return;
      if (this.r() < this.news()) { this.aware[i] = 1; this.saw[i] = this.t; this.plan[i] = null; this.note(i, 'Hears the news outside and stays away'); return; }
      if (this.hasCar(i)) { const e = this.pick(this.army ? this.w.entries.filter(l => !this.sealed[l]) : this.w.entries); if (this.startCar([i], dest, 0, e)) return; }
      if (this.comesIn(i, dest)) return;
      const s = this.pick(this.stations.filter(q => !q.port)); this.goOut(i, s.node, s.x, s.y); this.node[i] = this.next[i] = this.step1[i] = s.node;
      if (this.vehicle(i, dest, s.x, s.y)) return;
    }
    else if (this.aware[i] && dest !== GATE && !this.errand[i] && this.r() < .5 && !this.zNear(this.x[i], this.y[i]) && this.vehicle(i, dest, this.x[i], this.y[i])) return;
    if (this.army && this.loc[i] === STREET && this.w.cutOff(this.node[i], this.destNode(dest))) return this.strand(i);
    this.dest[i] = dest; this.mode[i] = TRAVEL;
  }
  news() { return 1 - Math.exp(-this.witnesses / 200); }          // how likely someone outside has heard, from the people who got out
  destNode(dest) { return dest === GATE ? GATE : dest <= -10 ? -10 - dest : dest >= 0 ? this.w.d.buildings[dest].d[0] : this.w.exits[0]; }
  arrive(i) {
    const d = this.dest[i], g = this.leg[i];
    if (g) { if (g.a >= 0 && d === -10 - this.w.lines[g.l].stops[g.a].node) return this.atStop(i); this.leg[i] = null; }
    if (d === GATE || d === -1) return this.goAway(i);
    if (d <= -10 && this.choice[i] === BLOCK && this.post[i]) { this.mode[i] = WORK; return; }
    if (d <= -10 && this.choice[i] === GUARD && this.post[i]) { this.mode[i] = MAN; return; }
    if (d <= -10 && this.choice[i] === ESCAPE && (this.way[i] === 2 || this.way[i] === 4)) return this.joinPlatform(i);
    if (d <= -10) { this.mode[i] = LINGER; this.wait[i] = this.t + 20 + this.r() * 90; return; }
    const mine = d === this.home[i] || (this.errand[i] === 2 && d === this.back[i]);
    if (this.bar[d] > 15 && !mine && !this.admitted(d, i)) {
      this.note(i, `Turned away from ${this.bname(d)}, the door is barricaded`);
      this.trust[i] = this.clamp(this.trust[i] - 2);
      if (this.errand[i] === 1) this.goBack(i);
      else if (this.aware[i]) { this.dest[i] = this.home[i] >= 0 && d !== this.home[i] ? this.home[i] : GATE; this.mode[i] = TRAVEL; }
      else { this.mode[i] = LINGER; this.wait[i] = this.t + 30; }
      return;
    }
    this.enter(i, d, d === this.home[i] ? this.homeUnit[i] : -1);
    if (this.choice[i] === ESCAPE && this.state[i] <= BITTEN && !this.errand[i]) { if (this.packed[i] === 1) this.packed[i] = 0; return this.escape(i); }
    if (this.errand[i] === 1) this.wait[i] = this.t + 480 + this.r() * 480;     // filling a bag
    else if (this.errand[i] === 2) { this.errand[i] = 0; this.back[i] = -1; }
  }
  admitted(b, i = -1) {                       // do the people behind the barricade open? depends on their trust
    const l = this.inside[b], k = l.length ? l[this.r() * l.length | 0] : -1;
    if (k >= 0 && this.state[k] <= BITTEN && ((i >= 0 && this.choice[i] === ISOLATE && this.know[k] & BITE) || (this.know[k] & CROWD && this.hIn[b] > 6 && this.r() < .7))) return false;     // a visible bite, or already too many
    return k < 0 || this.state[k] > BITTEN || this.r() < this.open(k);
  }

  /* ---------------- infection ---------------- */
  /* Each infected carries a strain: the chance that who they bite dies for good. It passes on with the bite, slightly changed. What kills
     most of its victims leaves few zombies to spread it, so milder strains take over by themselves; nothing here pushes the average down. */
  mutate(p) { if (p <= 0) return 0; if (p >= 1) return 1; const q = Math.log(p / (1 - p)) + this.norm(0, this.o.mutation); return 1 / (1 + Math.exp(-q)); }
  lethality() { let s = 0, n = 0; for (let i = 0; i < this.N; i++) if (this.state[i] === ZOMBIE) { s += this.strain[i]; n++; } return n ? this.meanStrain = s / n : this.meanStrain === undefined ? this.o.lethal / 100 : this.meanStrain; }
  dies(i) {                           // of the bite, without rising
    this.killed++; this.note(i, 'Dies of the bite and does not rise'); this.once('dies', 'mark', 'First person who dies of a bite and does not rise', this.x[i], this.y[i]);
    if (this.loc[i] === VEHICLE && this.veh[i]) this.bail(this.veh[i], `${this.name[i]} dies in the car, everyone gets out`); else if (this.rig.has(i)) this.offRig(i); this.turnAt[i] = Infinity; this.choice[i] = 0; this.errand[i] = 0; this.destroy(i);
  }
  setState(i, s) {
    const old = this.state[i];
    this.count[old]--; this.count[s]++;
    if (this.loc[i] === INSIDE && this.bld[i] >= 0) { this.tallyIn(this.bld[i], old, -1); this.tallyIn(this.bld[i], s, 1); }
    this.state[i] = s;
    if (s === BITTEN) this.bitten.push(i);
  }
  turn(i) {
    if (i !== this.zero && this.r() < this.strain[i]) return this.dies(i);
    let ride = null, aboard = false;                                                             // in a car or on a bus: whoever sits next to them is in trouble
    if (this.loc[i] === VEHICLE) {
      const c = this.veh[i]; if (this.on[i]) aboard = true; else if (this.rig.has(i)) ride = this.crash1(i); else if (c) ride = this.bail(c, `${this.name[i]} turns in the car, everyone gets out`).filter(k => k !== i);
      else { const n = this.w.nodeAt(this.x[i], this.y[i]); this.goOut(i, n, this.w.nx[n], this.w.ny[n]); }
    }
    const shut = this.choice[i] === ISOLATE && this.loc[i] === INSIDE && !this.w.wards.has(this.bld[i]);
    if (this.loc[i] === INSIDE && this.unit[i] >= 0) for (const k of this.inside[this.bld[i]]) if (k !== i && this.unit[k] === this.unit[i] && this.state[k] <= BITTEN) {
      this.trust[k] = this.clamp(this.trust[k] - 20); this.note(k, `${this.name[i]} turns beside them. Trusts people less`);
    }
    if (i !== this.zero) {                                                       // whoever sees it understands
      if (this.loc[i] === INSIDE) { for (const k of this.inside[this.bld[i]].slice()) if (k !== i && !this.asleep[k] && this.r() < (this.unit[k] !== this.unit[i] ? .1 : this.unit[i] < 0 ? .5 : 1)) this.discover(k, BITE, `Sees ${this.name[i]} turn`); }
      else if (this.loc[i] === STREET) { for (const k of this.peopleNear(this.x[i], this.y[i], this.sight(30))) if (k !== i && this.r() < .6 && this.w.sees(this.x[k], this.y[k], this.x[i], this.y[i])) this.discover(k, BITE, `Sees ${this.name[i]} turn`); }
      if (this.state[i] !== BITTEN) return;
    }
    this.setState(i, ZOMBIE);
    this.choice[i] = 0; this.errand[i] = 0; this.asleep[i] = 0;
    this.turnAt[i] = Infinity; this.mode[i] = WANDER; this.target[i] = -1; this.wait[i] = this.t + (shut ? 3600 + this.r() * 10800 : 4);
    this.step1[i] = this.next[i] = this.node[i]; this.born[i] = this.stim[i] = this.fed[i] = this.t; this.homely[i] = this.loc[i] === INSIDE ? 1 : 0;
    if (this.fine[i]) this.node[i] = this.next[i] = this.nodeNear(i);
    if (aboard) this.turnsAboard(i);
    if (this.loc[i] === AWAY) { this.setState(i, DEAD); this.note(i, 'Turns outside the city'); return; }
    this.note(i, 'Turns into a zombie');
    if (ride) for (const k of ride) if (this.loc[k] === STREET && this.state[k] <= BITTEN) { if (this.r() < .5) this.attack(i, k, false); if (this.state[k] <= BITTEN && this.loc[k] === STREET && this.mode[k] !== DOWN) { this.aware[k] = 1; this.plan[k] = null; this.act2(k); } }
    if (this.firstAt === undefined) this.firstAt = this.t; if (this.second === Infinity) this.second = (Math.floor(this.t / DAY) + 1) * DAY;
    this.once('turn', 'turn', 'Patient zero turns', this.x[i], this.y[i]);
    const n = this.count[ZOMBIE];
    for (const m of [10, 100, 1000, 10000, 100000]) if (n === m) this.once('z' + m, 'mark', `${m.toLocaleString('en')} zombies`, this.x[i], this.y[i]);
  }
  peopleNear(x, y, R) {               // living people in the street within a square of R
    const l = [], heads = this.cp ? [[this.cp, this.clink]] : []; if (!heads.length) return l;
    for (let b = y - R; b <= y + R + 23; b += 24) for (let a = x - R; a <= x + R + 23; a += 24) for (let k = this.cp[this.cell(Math.min(a, x + R), Math.min(b, y + R))], n = 0; k >= 0 && n < 400; k = this.clink[k], n++) l.push(k);
    if (this.gw && this.w.cellAt(x, y) >= 0 && this.focus) for (let b = y - R; b <= y + R + 11; b += 12) for (let a = x - R; a <= x + R + 11; a += 12) for (let k = this.hp[this.bucket(Math.min(a, x + R), Math.min(b, y + R))], n = 0; k >= 0 && n < 400; k = this.link[k], n++) l.push(k);
    return [...new Set(l)].filter(k => this.state[k] <= BITTEN && this.loc[k] === STREET && Math.abs(this.x[k] - x) < R && Math.abs(this.y[k] - y) < R);
  }
  destroy(i, why = 'Is killed as a zombie') {
    if (this.state[i] === ZOMBIE) this.note(i, why);
    if (this.loc[i] === STREET || this.loc[i] === GROUND) { this.bodies.push(i); if (this.bodies.length > 2500) this.bodies.shift(); }
    this.setState(i, DEAD);
    this.leave(i); this.loc[i] = AWAY; this.mode[i] = DOWN;
  }
  prey(i) { return this.state[i] <= BITTEN && !(this.state[i] === BITTEN && this.mode[i] === DOWN); }     // bitten or not, unless already brought down
  /* zombie z grabs person h. Returns true if h can no longer run. */
  attack(z, h, indoors, help = 0) {
    const v = this.r(), x = this.x[h], y = this.y[h], fit = .5 + .005 * this.energy[h];
    this.saw[h] = this.t; this.stim[z] = this.t; this.emit(x, y, 35, 20);
    if (this.asleep[h]) this.asleep[h] = 0;
    else if (v < .14 * fit) { this.wait[z] = this.t + 4; this.note(h, 'Shoves a zombie off'); return false; }
    else if (v < (this.kind[h] >= 3 ? .4 : .14 + ((this.bold(h) ? .16 : .06) + Math.min(.2, help * .06)) * this.o.kill / 100) * fit) { if (this.strike(z)) this.note(h, 'Kills a zombie'); else { this.wait[z] = this.t + 4; this.note(h, 'Hits a zombie, which gets up again'); } return false; }
    const down = this.r() < .33;
    if (this.state[h] === BITTEN) {                                              // bitten again: turns sooner
      this.turnAt[h] = this.t + (this.turnAt[h] - this.t) / 2; this.note(h, 'Is bitten again'); this.fed[z] = this.t;
      if (down) { this.mode[h] = DOWN; this.wait[h] = this.t + 300; this.wait[z] = this.t + 15 + this.r() * 25; } else this.wait[z] = this.t + 6;
      return down;
    }
    this.bites++; this.fed[z] = this.t;
    this.setState(h, BITTEN); this.strain[h] = this.mutate(this.strain[z]);
    if (!indoors) {
      this.noises.push({ x, y, t: this.t }); if (this.noises.length > 160) this.noises.shift();
      this.once('street', 'bite', 'First bite in the street', x, y);
      this.emit(x, y, 110, 180);
    } else if (indoors !== true) { this.emit(x, y, 45, 60); this.once('ride', 'bite', `First bite on a ${this.kindOf(this.w.lines[indoors.l])}`, x, y); }
    else { this.emit(x, y, 45, 60); this.once('home', 'bite', `First bite indoors, ${this.bname(this.bld[h])}`, x, y); }
    this.turnAt[h] = this.t + this.o.incubation * 60 * Math.exp(this.norm(0, .25));
    this.aware[h] = 1; this.plan[h] = null;
    if (this.kind[h] < 3) {
      if (this.know[h] & BITE) { if (this.choice[h] !== ESCAPE || !this.panic) this.choice[h] = this.bitePlan(h); this.errand[h] = 0; }
      else if (!this.choice[h]) this.choice[h] = this.weigh(h);                  // has no idea what the bite means
    }
    this.note(h, `Bitten ${indoors ? indoors === true ? 'indoors' : 'on board' : 'in the street'}. ${this.kind[h] >= 3 ? '' : 'Choice: ' + CHOICES[this.choice[h]]}`);
    if (down) {                                                               // brought down
      this.mode[h] = DOWN; this.wait[h] = this.t + 300; this.wait[z] = this.t + 15 + this.r() * 25;
      return true;
    }
    this.wait[z] = this.t + 6;
    return false;
  }

  /* ---------------- choices ---------------- */
  draw(w) { let s = 0; for (const v of w) s += v; let v = this.r() * s; if (!s) return -1; for (let k = 0; k < w.length; k++) if ((v -= w[k]) < 0) return k; return -1; }
  decide(i) {                         // weigh the options in this person's situation, pick one, act on it
    if (this.kind[i] >= 3 || this.state[i] > BITTEN) return;
    this.choose(i, this.state[i] === HUMAN || !(this.know[i] & BITE) ? this.weigh(i) : this.bitePlan(i));
  }
  bitePlan(i) { return this.panic && this.wantsOut(i) ? ESCAPE : this.reveals(i) ? ISOLATE : CONCEAL; }      // the bitten want to get away as much as anyone
  wantsOut(i) {                       // once everyone knows, households decide together whether to leave the city
    const g = this.grp[i]; if (this.packed[i] === 3 || (this.army && this.shutIn(i) && !this.stationFor(i))) return false;
    if (g < 0 && this.home[i] < 0) return true;                                 // lives outside the city
    if (!this.gFlee[g]) this.gFlee[g] = this.r() * 100 < this.o.exodus ? 1 : 2; return this.gFlee[g] === 1;
  }
  reveals(i) { this.choice[i] = 0; return this.r() * 100 < this.o.isolate * (.5 + this.open(i)); }
  dare(i) { return this.brave[i] <= 35 ? 0 : Math.min(2, (this.brave[i] - 35) / 25); }          // 0 = stays hidden
  bold(i) { return this.choice[i] === FIGHT || this.choice[i] === GUARD; }
  nerves(i) { return this.o.flee * (this.bold(i) ? .4 * (1.5 - this.brave[i] / 100) : 1); }      // % chance to run from a zombie
  spent(i) { return this.energy[i] < (this.loc[i] === INSIDE ? 70 : 25) || this.hunger[i] > 1.5; }
  rally(i) {                          // from the second day the brave leave their hiding place to join the militia
    if (this.t < this.second || !this.count[ZOMBIE] || this.state[i] !== HUMAN || this.forced[i] || this.errand[i] || this.spent(i) || this.t - this.saw[i] > 2 * DAY) return false;
    const c0 = this.choice[i], d = this.dare(i); if ((c0 !== HOME && c0 !== HIDE && c0 !== BARRICADE) || this.r() > .15 * d) return false;
    if (!this.o.choices[GUARD] || !this.findGuard(i)) return false;
    this.saw[i] = this.t; this.note(i, 'Has the courage to go out and defend the neighbourhood'); this.choose(i, GUARD);
    return true;
  }
  street2(w, i, o) { const d = this.dare(i); w[FIGHT] = o[FIGHT] * d * (this.cardio[i] + 30) / 80; w[BLOCK] = o[BLOCK] * d * 2 * this.open(i); w[GUARD] = o[GUARD] * d * 2 * this.open(i); }
  weigh(i) {
    if (this.panic && this.wantsOut(i)) return ESCAPE;
    const w = this.o.choices.slice(), late = this.t >= this.second, b = this.loc[i] === INSIDE ? this.bld[i] : -1, zeds = b >= 0 ? this.zIn[b] : 0;
    if (this.home[i] < 0) { w[ESCAPE] += w[HOME]; w[HOME] = 0; }              // their home is outside the city: tries to get back to it
    if (this.packed[i] === 3) w[ESCAPE] = 0;
    if (late) { this.street2(w, i, this.o.choices); w[WARN] *= Math.min(1, this.dare(i)); } else { w[FIGHT] = w[BLOCK] = w[GUARD] = 0; w[WARN] *= .3; }      // on the first day the priority is to get home and stay there
    if (this.atHome(i) || !this.hillFor(i)) w[HILL] = 0;                     // for those caught away from home
    if (zeds) { w[HIDE] *= .6; w[BARRICADE] *= .3; w[ESCAPE] *= 1.5; w[HOME] *= .5; w[FIGHT] *= zeds > 3 ? .2 : 1.5; }
    if (this.knocks[i] > 14) w[WARN] = 0;                                   // has done their round
    w[WARN] *= 2 * this.open(i); w[HIDE] *= 1.5 - this.open(i); if (this.know[i] & SOUND) { w[WARN] *= .4; w[FIGHT] *= .7; }
    if (this.energy[i] < 30) { w[HIDE] *= 2; w[FIGHT] *= .3; w[WARN] *= .3; w[ESCAPE] *= .5; }
    if (this.atHome(i)) { w[WARN] = w[BLOCK] = 0; if (!zeds) w[FIGHT] = 0; }              // from home people only go out for food, to leave the city or to join the militia
    let c = this.draw(w);
    if (c === BLOCK && !this.findPost(i)) { w[BLOCK] = 0; c = this.draw(w); }      // no street worth blocking
    if (c === GUARD && !this.findGuard(i)) { w[GUARD] = 0; c = this.draw(w); if (c === BLOCK && !this.findPost(i)) c = HOME; }
    return c < 0 ? HIDE : c;
  }
  choose(i, c, forced) {
    if (c === BLOCK && forced && !this.findPost(i, true)) { this.note(i, 'Finds no street nearby that can be blocked'); c = HIDE; }
    if (c === HILL && !this.hillFor(i)) { this.note(i, 'Finds no hill near enough'); c = HIDE; }
    if (c === GUARD && forced && !this.findGuard(i)) { this.note(i, 'Finds no barricade to man nearby, goes out to fight'); c = FIGHT; }
    if (!this.aware[i]) this.saw[i] = this.t;
    this.aware[i] = 1; this.plan[i] = null; this.choice[i] = c; this.errand[i] = 0; if (forced) this.forced[i] = 1;
    this.note(i, `${forced ? 'You choose' : 'Choice'}: ${CHOICES[c]}`);
    if (this.loc[i] !== AWAY) this.act(i);
  }
  act(i) {
    if (this.loc[i] === VEHICLE || this.loc[i] === AWAY) return;
    const c = this.choice[i], inn = this.loc[i] === INSIDE;
    if (this.errand[i] === 1 && !inn) { this.mode[i] = TRAVEL; this.node[i] = this.next[i] = this.here(i); return; }
    if (this.errand[i] === 2 && !inn) return this.goBack(i);
    if (inn && (c === HIDE || (c === HILL && this.w.high[this.node[i]] > this.slope0(i)) || c === FIGHT || (c === BARRICADE && (this.home[i] < 0 || this.bld[i] === this.home[i])))) return;
    if (inn && c === ISOLATE && this.atHome(i) && this.hIn[this.bld[i]] > 1 && !this.alone(i) && !this.shut(i, this.bld[i])) { if (this.unit[i] >= 0) { this.unit[i] = -1; this.note(i, 'Shuts themselves in the cellar, away from the others'); } return; }
    if (inn && c === ISOLATE && (this.alone(i) || this.shut(i, this.bld[i]) || this.hIn[this.bld[i]] < 2)) return;
    if (inn && c === CONCEAL && this.hIn[this.bld[i]] > 1) { if (this.unit[i] < 0) this.settle(i, this.bld[i]); return; }
    if (inn && c === CONCEAL && this.atHome(i)) return;
    if (!inn && this.fine[i]) this.node[i] = this.next[i] = this.here(i);
    if (c === BLOCK) {
      if (!this.post[i] || this.post[i].s < 0) { this.choice[i] = HIDE; return this.act(i); }
      this.send(i, -10 - this.post[i].safe);
    } else if (c === GUARD) {
      if (this.spent(i)) { if (inn) return; return this.send(i, this.home[i] >= 0 ? this.home[i] : this.refuge(i)); }      // rests between shifts
      if ((!this.post[i] || this.post[i].s < 0) && !this.findGuard(i)) { if (inn) { this.choice[i] = this.atHome(i) ? HOME : HIDE; return; } this.choice[i] = FIGHT; this.mode[i] = ROAM; this.wait[i] = 0; return; }
      this.guards.add(i); this.send(i, -10 - this.post[i].hold);
    } else if (c === ESCAPE) this.escape(i);
    else if (c === HILL) {
      const v = this.hillFor(i), b = v ? this.refuge(i, v) : GATE; if (b === GATE) { this.choice[i] = HIDE; return this.act(i); }
      if (!inn || b !== this.bld[i]) { this.note(i, `Heads for the hill, ${Math.round(this.w.high[v])} m above the sea`); this.send(i, b); }
    } else if (c === FIGHT || c === WARN) { if (inn) this.outDoor(i); this.mode[i] = ROAM; this.wait[i] = 0; }
    else {
      const dest = this.home[i] >= 0 && (c === HOME || c === BARRICADE || (c === CONCEAL && this.r() < .7) || (c === ISOLATE && !this.gPeople[this.grp[i]].some(k => k !== i && this.state[k] <= BITTEN && this.atHome(k)))) ? this.home[i] : this.refuge(i);
      if (inn && dest === this.bld[i]) return;
      this.send(i, dest);
    }
  }
  learn(i) { if (!this.aware[i] && this.state[i] <= BITTEN && this.loc[i] !== AWAY) this.decide(i); }
  hear(i, p, k) {
    if (this.r() >= p * this.trust[i] / 50) return;
    if (!this.aware[i]) { this.note(i, `Is warned by ${this.name[k]} and believes it`); this.learn(i); }
    this.teach(k, i);
  }
  warned(i) {                         // a person has read the alert
    if (this.state[i] > BITTEN) return;
    if (this.loc[i] === AWAY || this.loc[i] === VEHICLE) { this.saw[i] = this.t; this.aware[i] = 1; this.plan[i] = null; return; }
    if (this.aware[i] && this.panic && !this.forced[i] && !this.errand[i] && this.choice[i] !== ESCAPE && this.mode[i] !== FLEE && this.mode[i] !== DOWN && this.wantsOut(i)) { this.choose(i, ESCAPE); return; }
    if (this.mode[i] !== FLEE && this.mode[i] !== DOWN) this.learn(i);
  }
  /* 0 = keeps away from everyone (trust 35 or less), 1 = cooperates fully (65 or more). Hiding a bite means acting friendly; a revealed bite means staying away. */
  open(i) { if (this.choice[i] === ISOLATE) return 0; if (this.choice[i] === CONCEAL) return 1; const v = (this.trust[i] - 35) / 30; return v < 0 ? 0 : v > 1 ? 1 : v; }
  /* The hill worth climbing: 50 m of height gained is worth a kilometre more on foot. */
  hillFor(i) {
    const w = this.w, x = this.x[i], y = this.y[i], h = w.alt(x, y); let best = 0, bs = 0;
    for (const v of w.hills) { const d = Math.hypot(w.nx[v] - x, w.ny[v] - y), up = w.high[v] - h; if (up < 40 || d > 3000) continue; const s = Math.min(150, up) - d / 20; if (s > bs) { bs = s; best = v; } }
    return best;
  }
  slope0(i) { const v = this.hillFor(i); return v ? this.w.high[v] - 40 : -1; }      // already high enough
  refuge(i, from) {                         // a nearby building: trusting people look for company, or a small group once they know crowds are dangerous; the others for an empty one
    let v = from || this.node[i], seen = new Set([v]), q = [v], best = GATE, bs = -Infinity, n = 0; const like = this.open(i) * 2 - 1;
    for (let h = 0; h < q.length && h < 200 && n < 10; h++) {
      v = q[h];
      for (const b of this.w.doors[v]) { const s = (this.know[i] & CROWD && this.choice[i] !== CONCEAL ? -1.5 * Math.abs(Math.log((1 + this.hIn[b]) / (like > -1 ? 3 : 1))) : like * Math.log(1 + this.hIn[b])) - n++ * .25 + this.r(); if (s > bs) { bs = s; best = b; } }
      for (let e = this.w.off[v]; e < this.w.off[v + 1]; e++) if (!seen.has(this.w.to[e])) { seen.add(this.w.to[e]); q.push(this.w.to[e]); }
    }
    return best;
  }
  settle(i, b) {                      // someone who knows takes shelter away from home: with others, or alone
    const l = this.inside[b];
    if (this.r() < this.open(i)) for (let k = 0; k < 8; k++) {
      const h = this.pick(l);
      if (h === i || this.unit[h] < 0 || this.state[h] > BITTEN || !(this.r() < this.open(h))) continue;
      this.unit[i] = this.unit[h]; this.trust[i] = this.clamp(this.trust[i] + 2); this.trust[h] = this.clamp(this.trust[h] + 1);
      this.note(i, `Is taken in by ${this.name[h]}`); this.note(h, `Takes in ${this.name[i]}`); return;
    }
    else this.shut(i, b);
  }
  alone(i) { return this.unit[i] >= 0 && !this.inside[this.bld[i]].some(k => k !== i && this.unit[k] === this.unit[i] && this.state[k] <= BITTEN); }
  shut(i, b) {                        // into an empty flat, if there is one
    const l = this.inside[b], u = this.w.d.buildings[b].u || 0;
    for (let k = 0; k < 6 && u; k++) {
      const f = this.r() * u | 0;
      if (this.flats[b].some(g => this.gUnit[g] === f) || l.some(h => h !== i && this.unit[h] === f)) continue;
      this.unit[i] = f; this.note(i, 'Shuts themselves in an empty flat, alone'); return true;
    }
    return false;
  }
  seeks(i) { return this.aware[i] && this.mode[i] === TRAVEL && this.dest[i] >= 0 && !this.errand[i] && this.kind[i] < 3; }
  join(i, k) {                        // two people who know meet in the street: go on together if both are trusting
    if (k < 0 || k === i || this.loc[k] !== STREET || this.dest[k] === this.dest[i] || !this.seeks(k) || !(this.r() < this.open(i) * this.open(k))) return;
    this.dest[i] = this.dest[k]; this.note(i, `Joins ${this.name[k]}, they go on together`); this.note(k, `${this.name[i]} joins them`); this.teach(i, k); this.teach(k, i);
  }
  bolt(h) { this.aware[h] = 1; this.plan[h] = null; this.saw[h] = this.t; this.outDoor(h); this.mode[h] = FLEE; this.sneak[h] = 0; this.calm[h] = this.t + 25; this.target[h] = -1; this.stamina[h] = this.wind(h); }
  knockRound(i, n) {                  // a warner at someone's door
    for (const b of this.w.doors[n]) {
      this.knocks[i] = Math.min(200, this.knocks[i] + 1); this.wait[i] = this.t + 40; this.emit(this.x[i], this.y[i], 25, 40);
      for (const k of this.inside[b].slice()) this.hear(k, .08, i);
      return true;
    }
    return false;
  }

  /* ---------------- food, sleep, trust: every person once an hour ---------------- */
  hourly(i) {
    if (this.asleepTown(i) || this.state[i] > BITTEN || this.kind[i] >= 3 || this.loc[i] >= AWAY) return;
    if (this.mode[i] === DOWN && this.loc[i] === INSIDE) { this.mode[i] = TRAVEL; this.act(i); }          // back on their feet
    if (!this.aware[i]) { const h = (this.t / 3600 + 6) % 24; this.energy[i] = 85; this.asleep[i] = this.atHome(i) && (h >= 23 || h < 6.5) ? 1 : 0; return this.home[i] < 0 || this.pantry[this.grp[i]] > .2 || this.loc[i] !== INSIDE ? this.eat(i, true) : this.eat(i, false); }
    const h = (this.t / 3600 + 6) % 24, inn = this.loc[i] === INSIDE, night = h >= 22 || h < 7, b = this.bld[i];
    const top = 100 - Math.min(80, this.hunger[i] * 2);
    this.asleep[i] = inn && !this.zIn[b] && !this.errand[i] && (night || this.energy[i] < 25) && this.energy[i] < top ? 1 : 0;
    this.energy[i] = Math.min(top, Math.max(0, this.energy[i] + (this.asleep[i] ? 11 : inn ? -4 : -7)));
    this.cardio[i] += (this.cardio0[i] * (1 - Math.min(.7, this.hunger[i] / 50)) - this.cardio[i]) * .002;
    this.trust[i] += (this.trust0[i] - this.trust[i]) * .0015;
    this.eat(i, false);
    if (this.state[i] > BITTEN) return;
    if (inn && this.t - this.saw[i] > 3600 && this.zombiesAt(this.x[i], this.y[i])) this.saw[i] = this.t;      // looks out of the window
    if (inn && this.saving && !this.asleep[i] && !this.zIn[b] && this.toBeach(i)) return;
    if (inn && this.choice[i] === ESCAPE && this.packed[i] !== 1) { this.escape(i); return; }                       // sheltered on the way, sets off again
    if (inn && !this.asleep[i]) {
      const l = this.inside[b], fam = this.atHome(i) && this.r() < .5 ? this.gPeople[this.grp[i]] : l, k = this.pick(fam), near = this.zombiesAt(this.x[i], this.y[i]);
      if (k !== i && this.loc[k] === INSIDE && this.bld[k] === b) { this.teach(k, i); this.teach(i, k); }                    // people talk
      if (near && this.o.blind && this.r() < .04) this.discover(i, SOUND, 'Watches them from the window');
      if (this.hIn[b] > 8 && (near > 2 || this.zIn[b]) && (this.know[i] & SOUND || !this.o.blind) && this.r() < .08) this.discover(i, CROWD, 'Sees them gather outside');
      if (this.know[i] & CROWD && this.bld[i] === b && !this.atHome(i) && this.state[i] === HUMAN && this.hIn[b] > 8 && near < 3 && !this.forced[i] && !this.errand[i] && this.energy[i] > 40 && this.r() < .1) {
        const d = this.refuge(i);
        if (d >= 0 && d !== b && this.hIn[d] < this.hIn[b] / 2) {
          this.note(i, `Too many people here (${this.hIn[b]}), looks for a quieter place`); this.choice[i] = HIDE; this.send(i, d); return;
        }
      }
    }
    if (inn && this.loc[i] !== INSIDE) return;      // what they have just learnt made them leave
    if (this.choice[i] === GUARD && !this.forced[i] && this.t - this.saw[i] > DAY) { this.note(i, 'All quiet for a day, stands down'); this.choose(i, this.home[i] >= 0 ? HOME : HIDE); return; }
    if (this.choice[i] === GUARD && !this.errand[i]) {
      if (!inn && this.mode[i] === MAN && this.spent(i)) { this.note(i, 'Tired, leaves the barricade to rest'); this.act(i); return; }
      if (inn && !this.asleep[i] && !this.spent(i)) { this.note(i, 'Goes back to the barricade'); this.act(i); return; }
    }
    if (inn && !this.asleep[i] && this.rally(i)) return;
    if (!inn && this.mode[i] === ROAM && this.energy[i] < 15 && !this.forced[i]) { this.choose(i, this.home[i] >= 0 ? HOME : HIDE); return; }
    if (inn && !this.asleep[i] && !this.errand[i] && this.energy[i] > 20 && this.stock(i) < 1 && (this.hunger[i] > .4 || this.atHome(i))) this.seekFood(i);
  }
  atHome(i) { return this.home[i] >= 0 && this.loc[i] === INSIDE && this.bld[i] === this.home[i]; }
  sharers(i) { if (!this.atHome(i)) return 1; let c = 0; for (const k of this.gPeople[this.grp[i]]) if (this.state[k] <= BITTEN && this.atHome(k)) c++; return c || 1; }
  larder(i) { return this.atHome(i) ? this.pantry[this.grp[i]] : this.carry[i]; }
  stock(i) { return this.larder(i) / this.sharers(i); }                          // days of food per person
  add(i, q) { if (this.atHome(i)) this.pantry[this.grp[i]] = Math.max(0, this.pantry[this.grp[i]] + q); else this.carry[i] = Math.max(0, this.carry[i] + q); }
  eat(i, free) {
    if (free) { this.hunger[i] = Math.max(0, this.hunger[i] - .08); return; }
    const s = this.stock(i), ration = s < 3 ? .5 : 1, q = Math.min(this.larder(i), ration / 24);
    this.add(i, -q);
    this.hunger[i] = Math.max(0, this.hunger[i] + (1 / 24 - q) - (q >= 1 / 24 ? .06 : 0));   // in days of missed food
    if (this.hunger[i] > this.limit[i]) {
      this.starved++; this.once('starved', 'mark', 'First person starves', this.x[i], this.y[i]);
      this.note(i, 'Dies of hunger'); this.destroy(i);
    }
  }
  seekFood(i) {
    const b = this.bld[i], w = this.o.foodways.slice(), hungry = this.hunger[i], g = this.grp[i], home = this.atHome(i);
    if (home) for (const k of this.gPeople[g]) if (k !== i && this.errand[k] && this.state[k] <= BITTEN) return;      // someone is already out
    const [, dx, dy] = this.w.d.buildings[b].d, threat = this.zombiesAt(dx, dy);
    const others = this.inside[b].filter(k => this.state[k] <= BITTEN && k !== i && !(home && this.grp[k] === g) && this.stock(k) > 2);
    const empty = this.flats[b].filter(q => this.pantry[q] > .5 && !this.gPeople[q].some(k => this.state[k] <= BITTEN && this.atHome(k)));
    w[SHOP] *= Math.exp(-threat / 3) * (1 + hungry / 3);
    w[BARGAIN] *= others.length ? 2 * this.open(i) : 0;
    w[STEAL] *= (others.length || empty.length ? 1 : 0) * (empty.length ? 2 : (150 - this.trust[i]) / 100) * (1 + hungry / 5);
    w[ENDURE] /= 1 + hungry / 2;
    const k = this.draw(w);
    if (k === SHOP) return this.goShopping(i);
    if (k === BARGAIN) return this.bargain(i, this.pick(others));
    if (k === STEAL) return empty.length && (!others.length || this.r() < .8) ? this.scavenge(i, this.pick(empty)) : this.steal(i, this.pick(others));
  }
  goShopping(i) {
    const tried = this.tried[i] || (this.tried[i] = new Set()), b = this.bld[i], [, x, y] = this.w.d.buildings[b].d;
    const all = this.w.around[this.w.zone[this.w.d.buildings[b].d[0]]].flatMap(z => this.larderBy[z]), l = all.filter(s => !tried.has(s) && s !== b);
    if (!l.length || tried.size > 12) { tried.clear(); if (this.hunger[i] > 4 && !this.forced[i]) this.choose(i, ESCAPE); return; }
    const s = l[this.draw(l.map(q => { const d = this.w.d.buildings[q].d; return Math.sqrt(this.shelfMax[q]) / (900 + (d[1] - x) ** 2 + (d[2] - y) ** 2); }))];
    this.food.trips++; this.back[i] = b; this.shoppers.push(i);
    this.note(i, `Out of food, sets off for ${this.shopName(s)}`);
    this.send(i, s); this.errand[i] = 1;
  }
  fillBag(i) {                        // inside the shop, bag packed
    const b = this.bld[i], got = this.take(b, 14 - Math.min(14, this.carry[i]));
    this.carry[i] += got;
    if (got < 1) { this.tried[i].add(b); this.note(i, `The shelves at ${this.shopName(b)} are empty`); }
    else this.note(i, `Takes ${Math.round(got)} days of food from ${this.shopName(b)}`);
    this.goBack(i);
  }
  goBack(i) { this.errand[i] = 2; const b = this.back[i] >= 0 ? this.back[i] : this.home[i] >= 0 ? this.home[i] : this.refuge(i); this.back[i] = b; if (this.loc[i] === STREET && this.fine[i]) this.node[i] = this.next[i] = this.here(i); this.send(i, b); }
  bargain(i, k) {                     // food for goods; needs trust on both sides
    const q = Math.min(3 * this.sharers(i), this.larder(k) * .35), paid = this.goods[i] > 0;
    if (this.r() < this.open(k) * (paid ? 1 : .6)) {
      this.add(k, -q); this.add(i, q);
      if (paid) { this.goods[i]--; this.goods[k]++; }
      this.trust[i] = this.clamp(this.trust[i] + 4); this.trust[k] = this.clamp(this.trust[k] + 3); this.food.bargains++; this.teach(i, k); this.teach(k, i);
      this.note(i, `${paid ? 'Trades goods with' : 'Is given food by'} ${this.name[k]}: ${q.toFixed(1)} days of food`); this.note(k, `${paid ? 'Trades' : 'Gives'} ${q.toFixed(1)} days of food to ${this.name[i]}`);
    } else { this.trust[i] = this.clamp(this.trust[i] - 1); this.note(i, `${this.name[k]} refuses to share food`); this.note(k, `Refuses to share food with ${this.name[i]}`); }
  }
  scavenge(i, g) { const q = Math.min(14, this.pantry[g]); this.pantry[g] -= q; this.add(i, q); this.note(i, `Finds ${q.toFixed(1)} days of food in an abandoned flat`); }
  steal(i, k) {
    const q = Math.min(5, this.larder(k)); this.food.thefts++;
    if (this.r() < (this.asleep[k] ? .2 : .65)) {                                 // caught
      this.food.caught++; this.trust[k] = this.clamp(this.trust[k] - 15);
      for (const m of this.inside[this.bld[i]]) if (m !== k && m !== i) this.trust[m] = this.clamp(this.trust[m] - 2);
      this.note(k, `Catches ${this.name[i]} stealing food`); this.note(i, `Caught stealing from ${this.name[k]}`);
      if (!this.atHome(i) && this.r() < .6) { this.note(i, 'Thrown out of the building'); this.outDoor(i); this.mode[i] = TRAVEL; this.dest[i] = this.home[i] >= 0 ? this.home[i] : this.refuge(i); }
      return;
    }
    this.add(k, -q); this.add(i, q); this.trust[k] = this.clamp(this.trust[k] - 8);
    this.note(i, `Steals ${q.toFixed(1)} days of food from ${this.name[k]}`); this.note(k, 'Finds food missing');
  }

  /* ---------------- clock ---------------- */
  inFocus(x, y) { const f = this.focus; return f !== null && (x - f.x) ** 2 + (y - f.y) ** 2 < f.r * f.r && this.w.cellAt(x, y) >= 0; }
  setStage(x, y) {                    // move the detailed area; everyone who was in it goes on in 2D
    this.focus = null; for (const i of this.street) if (this.fine[i]) this.swap(i, 0);
    this.w.setStage(x, y);
  }
  /* With a focus: one second. Without: up to a minute at once. Returns false at the end of the run. */
  step() { return this.partly(Infinity); }
  /* One step, stopping when the clock passes `end`: returns undefined if there is more to do. Keeps the page smooth. */
  partly(end) {
    if (!this.job1) this.job1 = this.steps();
    for (;;) { const r = this.job1.next(); if (r.done) { this.job1 = null; return r.value; } if (end !== Infinity && performance.now() > end) return undefined; }
  }
  finish() { if (this.job1) this.step(); }      // before changing anything from outside
  hot() { return this.bitten.length > 0 && (this.t < this.panicAt + 21600 || this.bitten.length > this.N / 1000); }      // the outbreak moves fast: short steps needed
  *steps() {
    if (this.t >= this.end) return false;
    const slow = this.focus !== null, idle = !slow && this.t % 300 === 0 ? this.idle() : 0;
    if (idle) { yield* this.pass(idle); return true; }
    if (this.t % 60 === 0) this.minute();
    let dt = 1;
    const lap = slow ? 20 : this.hot() && this.o.incubation < 15 ? (this.o.incubation < .6 ? 10 : 20) : 60;
    if (this.t >= this.lastCoarse + this.coarseDt || this.t === 0) {
      dt = Math.min(lap, 60 - this.t % 60);
      this.coarseDt = dt; this.lastCoarse = this.t; yield* this.coarseBits(dt); this.assault(dt); yield* this.indoors(dt); this.siege(dt);
      if (!slow) for (let k = 0; k < dt; k += 5) this.moveCars(Math.min(5, dt - k));
    }
    if (!slow) dt = this.lastCoarse + this.coarseDt - this.t; else dt = 1;
    this.t += dt;
    if (slow) { this.detail(); if (this.t % 4 === 0) this.moveCars(4); }
    for (let k = this.bitten.length - 1; k >= 0; k--) {
      const i = this.bitten[k];
      if (this.state[i] === BITTEN && this.turnAt[i] > this.t) continue;
      this.bitten[k] = this.bitten[this.bitten.length - 1]; this.bitten.pop();
      if (this.state[i] === BITTEN) this.turn(i);
    }
    if (this.t % (this.t <= DAY ? 300 : 3600) === 0) this.record();
    return true;
  }
  /* Nothing left to happen? 2 = nobody alive in the city, 1 = no zombie and nobody bitten, 0 = the outbreak goes on. */
  idle() {
    if (this.zero < 0 || !this.panic && this.count[ZOMBIE] + this.count[BITTEN] || this.panic && this.t < this.panicAt + 2800) return 0;
    if (!this.count[ZOMBIE] && !this.count[BITTEN]) return 1;
    if (this.count[BITTEN] || this.cars) return 0;
    if (this.t % 3600 === 0 || this.gone === undefined) { this.gone = true; for (let i = 0; i < this.N; i++) if (this.state[i] === HUMAN && this.loc[i] !== AWAY && this.townOpen[this.homeTown[i]]) { this.gone = false; break; } }
    return this.gone ? 2 : 0;
  }
  *pass(idle) {                       // many minutes in one go; the clock, meals, shops and decay go on as usual
    const dt = idle === 2 && this.t % 3600 === 0 ? 3600 : 300;
    this.coarseDt = dt; this.lastCoarse = this.t;
    if (idle === 2) { if (this.reg && this.t % 600 === 0) this.reg.tick(this); if (this.t && this.t % DAY === 0) this.daily(); this.night = this.darkness(); if (this.t % 3600 === 0) { yield* this.coarseBits(600); if (this.o.feud) this.brawl(60); } this.t += dt; }
    else {
      for (let k = 0; k < 5; k++) { this.minute(); for (let c = 0; c < 12; c++) this.moveCars(5); this.t += 60; }
      this.t -= 300; yield* this.coarseBits(300); this.t += 300;
    }
    if (this.t % (this.t <= DAY ? 300 : 3600) === 0) this.record();
  }
  minute() {
    if (this.t === this.o.startAt && this.o.start !== 'none' && this.zero < 0) this.begin(this.o.start);
    if (this.guards.size) this.crews(); if (this.t % 600 === 0 && this.marks.has('police')) this.command();
    if (this.reg && this.t % 600 === 0) this.reg.tick(this);
    const t = this.t, m = t / 60, q = this.queue.get(m); this.night = this.darkness(); this.transport();
    if (t % 300 === 0 && this.count[ZOMBIE]) this.hum(); if (t % 300 === 0 || (this.cars && (this.focus || this.hot()))) this.backdrop();
    if (t % 3600 === 0) for (const b of this.walls.slice()) if (b.s < 10 && t - b.t >= 1800) { b.s = -1; this.dropWall(b); }
    if (t && t % DAY === 0) this.daily(); else if (t % 3600 === 0) this.wither(); if (this.o.feud && this.count[ZOMBIE] > 1) this.brawl(1);
    for (let i = m % 60; i < this.people; i += 60) this.hourly(i);
    if (q) {
      this.queue.delete(m);
      for (const i of q) {
        const p = this.plan[i];
        if (!p || !p.length || this.state[i] > BITTEN || this.mode[i] === DOWN || this.aware[i]) continue;
        if (p[0][0] >= t + 60) continue;
        const [, dest] = p.shift(), keep = this.curfew && dest !== this.home[i] && !(dest === GATE && this.home[i] < 0) && this.obeys(i);
        if (!keep) this.send(i, dest); this.enqueue(i);
      }
    }
    for (let k = this.shoppers.length - 1; k >= 0; k--) {
      const i = this.shoppers[k];
      if (this.errand[i] && this.state[i] <= BITTEN && this.loc[i] !== AWAY) { if (this.errand[i] === 1 && this.loc[i] === INSIDE && this.wait[i] <= t) this.fillBag(i); else continue; }
      if (this.errand[i] === 2 && this.loc[i] === STREET) continue;
      this.shoppers[k] = this.shoppers[this.shoppers.length - 1]; this.shoppers.pop();
    }
    if (!this.panic && this.bites >= this.o.alarm * (this.warnedBy ? .1 : 1) * this.o.density / 100 && this.bites) { this.log('alert', `${this.bites.toLocaleString('en')} people bitten: now the whole city knows`); this.alarm(); }
    if (this.o.army && !this.army && this.bites >= this.o.army * this.o.density / 100) { this.closeVar(); if (!this.teams) this.deploy(); }
    this.care(); if (this.teams) this.army1(); this.frontier(); this.threshold(); this.bulletin(); if (this.t % 600 === 0) { this.census(); this.settleDown(); }
    if (t < this.panicAt + 2800) for (let i = 0; i < this.people; i++) if (this.wake[i] <= t) { this.wake[i] = Infinity; this.warned(i); }
    if (t >= this.sealAt) this.once('seal', 'alert', 'Cordon closed, nobody comes in');
    if (t >= this.policeAt && !this.marks.has('police') && this.cops) this.policeIn();
  }
  policeIn() {
      const men = this.cops; this.once('police', 'police', `${men.toLocaleString('en')} police officers go in`);
      const gates = Array.from({ length: Math.ceil(men / 6) }, () => { const s = this.pick(this.noises) || { x: 0, y: 0 }, a = this.r() * 6.283, d = 250 + this.r() * 700; return this.w.nodeAt(s.x + Math.cos(a) * d, s.y + Math.sin(a) * d); });
      for (let i = this.people; i < this.people + this.cops; i++) {
        const g = gates[(i - this.people) / 6 | 0];
        this.goOut(i, g, this.w.nx[g], this.w.ny[g]); this.mode[i] = PATROL; this.aware[i] = 1; this.dest[i] = -1;
      }
  }

  alarm() {                           // everybody hears of it within 45 minutes; the police come after 15
    const t = this.t; this.panic = true; this.panicAt = t; this.busEnd = t + 2700; if (this.o.alert) { this.alertAt = t; this.sealAt = t + 2700; } this.policeAt = Math.min(this.policeAt, t + 900);
    for (let i = 0; i < this.people; i++) if (this.state[i] < ZOMBIE && !this.asleepTown(i)) this.wake[i] = t + this.r() * this.r() * 2700;
  }

  /* ---------------- inside buildings ---------------- */
  busy(rest, slot) {                  // buildings where something can happen now
    const l = [], { zIn, hIn } = this, n = hIn.length, bars = rest || this.t % 300 === 0, { townOn } = this, { townOf } = this.w;
    for (let b = rest ? (5 - slot % 5) % 5 : 0; b < n; b += rest ? 5 : 1) if (!townOn[townOf[b]]) continue; else if (hIn[b] ? zIn[b] || bars : zIn[b] && (b + slot) % 10 === 0) l.push(b);
    return l;
  }
  *indoors(dt) {
    const B = this.w.d.buildings, slot = this.t / 60 | 0, rest = !this.focus && !this.hot() && dt === 60, K = rest ? 20 : dt / 15; let n = 0; if (this.rouseB.size) this.comeOut();      // rest: nobody is about to turn, so each building gets five minutes at once
    if (this.count[ZOMBIE]) for (const b of this.busy(rest, slot)) {
      if (n++ % 64 === 63) yield;
      if (!this.hIn[b]) { if (this.zIn[b] && (b + slot) % 10 === 0 && this.t % 60 === 0) this.prowl(b, this.inside[b], 40); continue; }     // nobody left: only wanders out
      if (this.bar[b] < 100 && (rest || this.t % 300 === 0) && this.panicked(b)) {                                      // furniture against the street door
        let k = 0; for (const i of this.inside[b]) if (this.choice[i] === BARRICADE && this.state[i] <= BITTEN && (this.open(i) > 0 || this.forced[i])) k++;    // the distrustful only block their own door
        if (k) this.emit(B[b].d[1], B[b].d[2], 25, 300);
        if (k) this.bar[b] = Math.min(100, this.bar[b] + 5 * Math.min(6, k) * (this.zIn[b] ? 1.2 : 4));
      }
      if (!this.zIn[b]) continue;
      const list = this.inside[b].slice(), prey = list.filter(i => this.prey(i));
      for (const z of list) {
        if (this.state[z] !== ZOMBIE || this.wait[z] > this.t) continue;
        const mates = this.unit[z] < 0 ? [] : prey.filter(h => this.unit[h] === this.unit[z] && this.prey(h) && this.bld[h] === b);
        let h = -1;
        if (mates.length) { if (this.over(.22, K)) h = this.pick(mates); }
        else if (prey.length) {
          const c = this.pick(prey);                 // tries a door; shops and lobbies have none
          const p = this.unit[c] < 0 ? (this.aware[c] ? .03 : .07) : this.choice[c] === BARRICADE ? .002 : this.choice[c] === HIDE || this.choice[c] === HOME ? .003 : this.aware[c] ? .006 : .02;
          if (this.over(p * (this.asleep[c] ? .5 : 1) * (this.know[c] & SOUND ? .6 : 1), K)) h = c;       // quiet people are harder to find
        }
        if (h >= 0 && this.prey(h) && this.bld[h] === b) {
          this.unit[z] = this.unit[h];
          const help = this.helpers(h);
          if (!this.attack(z, h, true, help)) { if (this.choice[h] !== FIGHT && this.zIn[b] && this.r() < .4) this.bolt(h); else if (this.state[h] === BITTEN) this.act(h); }
        } else if (this.over((prey.length ? .008 : .05) * (this.bar[b] > 15 ? .2 : 1) * (this.o.stay && this.homely[z] ? .02 : 1), K)) this.zOut(z);
      }
      for (const h of list) if (this.state[h] <= BITTEN && this.bld[h] === b) {
        if (this.o.blind && this.aware[h] && !(this.know[h] & SOUND) && this.over(.003, K)) this.discover(h, SOUND, 'Keeps still and is not found');
        if (!this.aware[h]) { if (this.over(this.unit[h] < 0 ? .08 : .03, K)) this.decide(h); }
        else if (this.bold(h)) {                                              // goes for a zombie, which can bite back
          const z = !this.asleep[h] && this.over(.08 * (.5 + .005 * this.energy[h]), K) ? this.inside[b].find(k => this.state[k] === ZOMBIE) : undefined;
          if (z !== undefined) this.attack(z, h, true, 2 + this.helpers(h));
        }
        else if (!this.forced[h] && this.state[h] === HUMAN && this.over(.004, K)) this.decide(h);                   // changes their mind
      }
    }
  }
  panicked(b) { return this.hIn[b] > 0; }
  helpers(h) {                        // friends in the same flat pitch in
    if (this.unit[h] < 0 || this.open(h) < .5) return 0;
    let c = 0; for (const k of this.inside[this.bld[h]]) if (k !== h && this.unit[k] === this.unit[h] && this.state[k] <= BITTEN && this.open(k) >= .5) c++;
    return c;
  }
  zOut(z) { if (this.fallen(z)) return; this.homely[z] = 0; this.outDoor(z); this.mode[z] = WANDER; this.step1[z] = this.node[z]; }
  prowl(b, list, K) { const p = 1 - Math.pow(1 - .05 * (this.bar[b] > 15 ? .2 : 1), K) ; for (const z of list.slice()) if (this.state[z] === ZOMBIE && this.wait[z] <= this.t && this.r() < (this.o.stay && this.homely[z] ? .02 : 1) * p * Math.max(.03, Math.exp(-(this.t - this.stim[z]) / 7200))) this.zOut(z); }

  /* ---------------- street barricades ---------------- */
  findPost(i, any) {                  // a street nearby with many zombies on one side and few on the other, as far as they can tell
    const w = this.w; let v = this.loc[i] === INSIDE ? w.d.buildings[this.bld[i]].d[0] : this.node[i], q = [v], seen = new Set(q), best = null, bs = -Infinity, tried = new Set();
    for (let h = 0; h < q.length && h < 90 && tried.size < 30; h++) {
      v = q[h];
      for (const k of w.sitesAt.get(v) || NOBODY) {
        if (tried.has(k)) continue; tried.add(k);
        const s = w.sites[k], old = this.wallsBy(s.x, s.y).find(b => b.site === s);
        if (old ? old.s >= 60 : this.wallsBy(s.x, s.y).some(b => (b.x - s.x) ** 2 + (b.y - s.y) ** 2 < 225)) continue;
        let front = 0, back = 0;                                                     // zombies within about 110 m on either side
        for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
          const n = this.cn ? this.cn[this.cell(s.x + dx * 24, s.y + dy * 24)] : 0, a = (dx * s.ux + dy * s.uy) * 24;
          if (n && Math.abs(a) > 6 && Math.abs(dy * s.ux - dx * s.uy) * 24 < 70) a > 0 ? front += n : back += n;
        }
        front *= Math.exp(this.norm(0, .4)); back *= Math.exp(this.norm(0, .4));       // a feeling, not a count
        const many = Math.max(front, back), few = Math.min(front, back);
        if (!any && (many < 3 || few > many * .2)) continue;
        const sc = Math.log((many + 1) / (few + 1)) - Math.hypot(s.x - this.x[i], s.y - this.y[i]) / 50 - s.w / 20 + (old ? 3 : 0);
        if (sc > bs) { bs = sc; best = { s, old, safe: front > back ? s.from : s.to }; }
      }
      for (let e = w.off[v]; e < w.off[v + 1]; e++) if (!seen.has(w.to[e])) { seen.add(w.to[e]); q.push(w.to[e]); }
    }
    if (!best) return false;
    if (!best.old) this.addWall(best.old = Object.assign({ site: best.s, s: 0, t: this.t, done: false, safe: best.safe }, best.s));
    this.post[i] = best.old; return true;
  }
  place2(b) { let n = '', bd = 3600; for (const k of [b.from, b.to].flatMap(v => this.w.doors[v])) { const q = this.w.d.buildings[k]; if (!q.n || !/\d/.test(q.n)) continue; const d = (q.d[1] - b.x) ** 2 + (q.d[2] - b.y) ** 2; if (d < bd) { bd = d; n = q.n; } } return n ? 'near ' + n : 'in a side street'; }
  /* a street to hold near home, or near where they are: an existing barricade first */
  findGuard(i) {
    const w = this.w, B = w.d.buildings, h = this.home[i], v0 = h >= 0 ? B[h].d[0] : this.loc[i] === INSIDE ? B[this.bld[i]].d[0] : this.node[i];
    const q = [v0], seen = new Set(q), tried = new Set(); let best = null, bs = -Infinity;
    for (const e of this.ring(w.zone[v0])) { const s = w.sites[e], m = this.ringMid, c = this.rate(s, m[0], m[1], 400); if (!c) continue; const o = c.old, sc = c.score - (o ? 2.5 : 0) + (o && o.s < 100 && o.crew < 3 ? 2 : 0) - (o ? (o.crew || 0) * .7 : 0) + (o && o.z > 0 && this.losing(o) ? 3 : 0); if (sc > bs) { bs = sc; best = c; } }
    if (best) { this.post[i] = this.hold(best); this.guards.add(i); return true; }
    for (let k = 0; k < q.length && k < 120 && tried.size < 30; k++) {
      for (const e of w.sitesAt.get(q[k]) || NOBODY) if (!tried.has(e)) { tried.add(e); const c = this.rate(w.sites[e], w.nx[v0], w.ny[v0], 80); if (c && c.score > bs) { bs = c.score; best = c; } }
      for (let e = w.off[q[k]]; e < w.off[q[k] + 1]; e++) if (!seen.has(w.to[e])) { seen.add(w.to[e]); q.push(w.to[e]); }
    }
    if (!best) return false; this.post[i] = this.hold(best); this.guards.add(i); return true;
  }
  /* The streets to block so that a neighbourhood is closed off, as far as they are narrow enough: walking out from its middle, the first ones after 90 m. */
  ring(z) {
    const w = this.w; if (!this.rings) this.rings = new Map(); let R = this.rings.get(z);
    if (!R) {
      const [mx, my] = w.mid[z]; let v = w.zoneNodes[z][0], bd = Infinity; for (const n of w.zoneNodes[z]) { const d = (w.nx[n] - mx) ** 2 + (w.ny[n] - my) ** 2; if (d < bd) { bd = d; v = n; } }
      const q = [v], seen = new Set(q), l = new Set(), x = w.nx[v], y = w.ny[v];
      for (let h = 0; h < q.length && h < 3000; h++) { const a = q[h]; for (let e = w.off[a]; e < w.off[a + 1]; e++) {
        const b = w.to[e], d = Math.hypot(w.nx[b] - x, w.ny[b] - y); if (seen.has(b) || d > 260) continue;
        const s = d < 90 ? undefined : (w.sitesAt.get(a) || NOBODY).find(k => w.sites[k].from === b || w.sites[k].to === b); if (s !== undefined) { l.add(s); continue; }
        seen.add(b); q.push(b);
      } }
      this.rings.set(z, R = { l: [...l].filter(k => !(seen.has(w.sites[k].from) && seen.has(w.sites[k].to))), mid: [x, y] });
    }
    this.ringMid = R.mid; return R.l;
  }
  rate(s, x, y, reach) {              // how good a street is to hold, seen from (x, y) on the side to protect
    const old = this.wallsBy(s.x, s.y).find(b => b.site === s); if (old ? old.crew >= 6 : this.wallsBy(s.x, s.y).some(b => (b.x - s.x) ** 2 + (b.y - s.y) ** 2 < 225)) return null;
    const side = (x - s.x) * s.ux + (y - s.y) * s.uy > 0 ? 1 : -1; let out = 0, inn = 0;
    for (let k = 1; k <= 4; k++) { out += this.zombiesAt(s.x - s.ux * side * 24 * k, s.y - s.uy * side * 24 * k); inn += this.zombiesAt(s.x + s.ux * side * 24 * k, s.y + s.uy * side * 24 * k); }
    if (inn > out + 2) return null;
    return { s, old, hold: side > 0 ? s.to : s.from, score: Math.log((out + 1) / (inn + 1)) - Math.hypot(s.x - x, s.y - y) / reach - s.w / 20 + (old ? 2.5 : 0) + this.r() };
  }
  hold(c) { let b = c.old; if (!b) this.addWall(b = Object.assign({ site: c.s, s: 0, t: this.t, done: false, safe: c.hold }, c.s)); if (b.hold === undefined) b.hold = c.hold; b.t = Math.max(b.t, this.t + 1800); b.crew = (b.crew || 0) + 1; return b; }
  guard(i, dt) {                      // at the barricade: builds, repairs, strikes across it
    const b = this.post[i], cop = this.kind[i] >= 3;
    if (!b || b.s < 0) { this.post[i] = null; if (!cop) { this.note(i, 'The barricade has fallen'); this.mode[i] = TRAVEL; this.act(i); } return; }
    if (b.s < 100 && !this.losing(b)) {
      b.s = Math.min(100, b.s + .12 * dt * (.5 + .005 * this.energy[i])); this.energy[i] = Math.max(0, this.energy[i] - (cop ? 0 : dt * .002)); if (!b.done) this.emit(b.x, b.y, 45, 15);
      if (b.s >= 100 && !b.done) { b.done = true; this.wallsBuilt = (this.wallsBuilt || 0) + 1; this.setUp(b); if (this.wallsBuilt < 6) this.log('home', `Street blocked ${this.place2(b)}`, b.x, b.y); }
    }
    b.t = Math.max(b.t, this.t);
    for (let left = dt; left > 0 && this.loc[i] === STREET; left -= 5) {
      const h = Math.min(5, left), gun = cop && this.gun(i); let z = this.foe(b); if (z < 0 && gun) z = this.mark1(i); if (z < 0) return; this.saw[i] = this.t;
      if (gun) this.shot(i, z);
      if (this.over(cop ? this.aim(i) : .008 * this.o.kill / 100 * (.5 + this.brave[i] / 100), h)) { if (this.strike(z)) this.note(i, 'Kills a zombie over the barricade'); }
      else if (!cop && this.losing(b) && this.over(.0012, h)) { this.attack(z, i, false); if (this.state[i] === BITTEN && this.loc[i] === STREET && this.mode[i] !== DOWN) this.act2(i); return; }
    }
  }
  foe(b) {                            // a zombie right at the barricade
    if (!this.zNear(b.x, b.y)) return -1;
    const l = this.against(b, b.hold === b.to ? -1 : 1); return l.length ? this.pick(l) : -1;
  }
  losing(b) { return b.z > b.d && this.t - b.hit <= 90; }      // more zombies push against it than people hold it
  /* The zombies up against a barricade on one side: +1 = the side of `to`, -1 = the side of `from`. */
  against(b, side, H = this.cz, G = this.hz) {
    const l = [], n = side > 0 ? b.to : b.from, w = this.w, want = H === this.cz ? ZOMBIE : -1;
    const add = k => { if (this.loc[k] !== STREET || (want < 0 ? !this.prey(k) : this.state[k] !== ZOMBIE)) return; const dx = this.x[k] - b.x, dy = this.y[k] - b.y; if ((dx * b.ux + dy * b.uy) * side > 0 && ((this.node[k] === n && !this.fine[k]) || dx * dx + dy * dy < 196)) l.push(k); };
    if (H) { const i0 = this.cell(b.x - 14, b.y - 14), i1 = this.cell(b.x + 14, b.y + 14), a = i0 % w.NX, c = i1 % w.NX; for (let j = i0 / w.NX | 0; j <= (i1 / w.NX | 0); j++) for (let i = a; i <= c; i++) for (let k = H[j * w.NX + i]; k >= 0; k = this.clink[k]) if (!this.fine[k]) add(k); }
    if (this.focus && this.gw && G && w.cellAt(b.x, b.y) >= 0) { const i0 = this.bucket(b.x - 14, b.y - 14), i1 = this.bucket(b.x + 14, b.y + 14), a = i0 % this.gw, c = i1 % this.gw; for (let j = i0 / this.gw | 0; j <= (i1 / this.gw | 0); j++) for (let i = a; i <= c; i++) for (let k = G[j * this.gw + i]; k >= 0; k = this.link[k]) if (this.fine[k]) add(k); }
    return l;
  }
  manning(b) { let n = 0; for (const i of b.men || NOBODY) if (this.state[i] <= BITTEN && this.loc[i] === STREET && this.post[i] === b && (this.kind[i] >= 3 ? this.posted(i) : this.mode[i] === MAN)) n++; return n; }
  /* Zombies leave a barricade alone, one by one or as a horde, unless they notice someone behind it or follow someone across:
     then all of them push, for two minutes after the last sign. It holds while at least as many people man it as zombies push. */
  assault(dt) {
    if (!this.cz || !this.walls.length) return; const t = this.t;
    for (const b of this.walls.slice()) {
      if (b.s < 10) continue; b.z = 0; if (!this.zNear(b.x, b.y)) continue;
      for (const side of [1, -1]) {
        const l = this.against(b, side); if (!l.length) continue;
        const k = side > 0 ? 'lureTo' : 'lureFrom'; if (this.lured(b, side, l)) b[k] = t;
        if (!(t - b[k] <= 120)) continue;
        b.z += l.length; for (const z of l) if (!this.fine[z]) { this.next[z] = this.node[z]; if (this.wait[z] < t + dt) this.wait[z] = t + dt; this.stim[z] = t; }
      }
      if (!b.z) continue;
      b.d = this.manning(b); b.hit = t; if (b.z > b.d) this.batter(b, .2 * dt * (b.z - b.d)); else this.emit(b.x, b.y, 50, 30);
    }
  }
  lured(b, side, l) {                 // does any of them notice someone on the other side?
    for (const z of l) if (this.fine[z] && this.mode[z] === CHASE && this.target[z] >= 0 && this.wallOn(this.x[z], this.y[z], this.x[this.target[z]], this.y[this.target[z]]) === b) return true;
    const folk = this.against(b, -side, this.cp, this.hp), far = l.filter(z => !this.fine[z]).slice(0, 5); if (!far.length) return false;
    for (const h of folk) if (this.kind[h] >= 3 || this.r() < 1 - Math.pow(1 - this.noticed(h, far[0], this.aware[h] && !this.bold(h)), far.length)) return true;
    return false;
  }
  /* ---- who may climb over ---- */
  lets(i, b, x = this.x[i], y = this.y[i]) {
    if (b.boat) return !this.army && !(b.sick > this.t); if (b.sealed) return false; if (this.kind[i] >= 3) return true; if (b.ring && b.keep) return false; if (b.fort !== undefined && this.homeTown[i] === b.fort) return !(b.wise && this.choice[i] === ISOLATE); if (b.fort !== undefined && this.homeTown[i] !== b.fort && b.keep) return false;
    if (this.choice[i] === GUARD || b.hold === undefined || !b.keep) return true;
    if (((x - b.x) * b.ux + (y - b.y) * b.uy > 0) === (b.hold === b.to)) return true;                       // whoever is inside may leave
    return !b.shut && !(b.wise && this.choice[i] === ISOLATE);                          // low trust: nobody gets in; otherwise all but a visible bite
  }
  refuse(i, b) {                      // finds a way round, or shelter on this side
    const w = this.w, t = this.t, n = this.nodeNear(i), dn = this.destNode(this.dest[i]); this.node[i] = this.next[i] = n; this.detour.delete(i);
    if (t - this.refT[i] > 3600) this.refN[i] = 0; else if (t - this.refT[i] < 20 && this.mode[i] !== TRAVEL) return;
    this.refT[i] = t; this.refusals++; this.trust[i] = this.clamp(this.trust[i] - 2);
    this.note(i, b.boat ? 'The boats no longer run' : b.sealed ? 'The army lets nobody over the bridge' : b.ring ? 'The army lets nobody out of the city' : b.fort !== undefined ? 'The soldiers let nobody into the town' : b.shut ? 'Is not let over a barricade: the people there trust nobody' : 'Is not let over a barricade because of the bite'); this.once('refused', 'home', `People are turned away at a street barricade ${this.place2(b)}`, b.x, b.y);
    if (this.mode[i] !== TRAVEL) return;
    const on = new Set(); if (this.refN[i]++ < 3) for (let v = n, k = 0; k < 60; k++) { const m = w.step(v, dn); if (m === v || m < 0) break; if (k) on.add(m); v = m; if (dn === GATE ? w.isGate[v] : v === dn) break; }
    const from = new Map([[n, -1]]), q = [n]; let end = -1, door = -1;
    for (let h = 0; h < q.length && h < 400; h++) {
      const v = q[h]; if (on.has(v)) { end = v; break; }
      if (door < 0 && w.doors[v].length) { door = v; if (!on.size) break; }
      for (let e = w.off[v]; e < w.off[v + 1]; e++) { const m = w.to[e]; if (from.has(m)) continue; const c = this.wallOn(w.nx[v], w.ny[v], w.nx[m], w.ny[m]); if (c && !this.lets(i, c, w.nx[v], w.ny[v])) continue; from.set(m, v); q.push(m); }
    }
    if (end < 0) {
      if (door < 0) { this.mode[i] = LINGER; this.wait[i] = t + 300; return; }
      end = door; this.errand[i] = 0; this.back[i] = -1; this.forced[i] = 0; if (this.aware[i] && this.choice[i] !== ISOLATE && this.choice[i] !== CONCEAL) this.choice[i] = HIDE;
      this.dest[i] = this.pick(w.doors[door]); this.note(i, 'Looks for shelter on this side');
    }
    const p = []; for (let v = end; v >= 0; v = from.get(v)) p.unshift(v); if (p.length > 1) this.detour.set(i, { dest: this.dest[i], p }); this.next[i] = p[1] === undefined ? n : p[1];
  }
  onward(i, dn) {                     // the next corner on the way, round a barricade if need be
    const d = this.detour.size ? this.detour.get(i) : undefined, v = this.node[i];
    if (d) { const k = d.dest === this.dest[i] ? d.p.indexOf(v) : -1; if (k >= 0 && k < d.p.length - 1) return d.p[k + 1]; this.detour.delete(i); }
    return this.w.step(v, dn);
  }
  crews() {                           // once a minute: who is at which barricade
    for (const b of this.walls) { b.crew = 0; b.men = null; }
    for (const i of this.guards) { const b = this.post[i]; if (this.state[i] > BITTEN || !b || b.s < 0 || (this.kind[i] === 4 ? false : this.kind[i] === 3 ? !this.defend : this.choice[i] !== GUARD)) { this.guards.delete(i); continue; } if (this.kind[i] >= 3 || !this.spent(i)) { b.crew++; (b.men || (b.men = [])).push(i); } }
    for (const b of this.walls) { let n = 0, s = 0; b.wise = false; if (b.men) for (const i of b.men) if (this.loc[i] === STREET && (this.kind[i] >= 3 ? this.posted(i) : this.mode[i] === MAN)) { n++; s += this.trust[i]; if (this.know[i] & BITE) b.wise = true; } b.keep = n; b.shut = n > 0 && s / n < 40; }
    if (this.t % 600 === 0) for (const i of [...this.guards]) {       // enough people here and all quiet: some go on to the next open street of the neighbourhood, or help where it is failing
      const b = this.post[i]; if (this.kind[i] >= 3 || this.mode[i] !== MAN || !b.done || b.s < 100 || b.z || b.crew < 3 || this.r() > .4 || (this.zNear(b.x, b.y) && this.foe(b) >= 0)) continue;
      this.post[i] = null; if (this.findGuard(i) && this.post[i] !== b) { b.crew--; this.note(i, 'Goes on to block the next street of the neighbourhood'); this.act(i); } else this.post[i] = b;
    }
  }

  /* ---------------- police ---------------- */
  command() {                         // every ten minutes: hunt, or protect where many people are safe?
    const end = this.people + this.cops; let alive = 0; for (let i = this.people; i < end; i++) if (this.state[i] <= BITTEN && this.loc[i] === STREET) alive++;
    const Z = this.count[ZOMBIE]; if (!alive) return;
    const armed = this.fire.police === true; if (!this.defend && (Z > this.o.outnumber * alive || !armed)) { this.defend = true; this.log('police', armed ? 'Too many zombies: the police stop hunting and go to protect the areas with most people' : 'The police have no order to shoot: they go to protect the areas with most people'); }
    else if (this.defend && armed && Z < this.o.outnumber * alive / 2) { this.defend = false; this.squads.length = 0; for (let i = this.people; i < end; i++) { this.post[i] = null; this.calm[i] = 0; } this.log('police', 'The police go hunting again'); }
    if (!this.defend) return;
    const w = this.w, B = w.d.buildings, zn = w.zoneNodes.length, folk = new Float32Array(zn), bad = new Float32Array(zn), busy = new Uint8Array(zn); this.folkBy = folk;
    for (const b of this.zoneB) { const z = w.zone[B[b].d[0]]; folk[z] += this.hIn[b]; bad[z] += this.zIn[b]; }
    for (const i of this.street) if (this.state[i] === ZOMBIE) bad[w.zone[this.node[i]]]++;
    if (!this.zoneSites) { this.zoneSites = Array.from({ length: zn }, () => []); w.sites.forEach(s => this.zoneSites[w.zone[s.from]].push(s)); }
    for (const q of this.squads) if (q) busy[q.zone]++;
    for (let k = 0; this.people + k * 6 < end; k++) {
      const men = []; for (let i = this.people + k * 6; i < Math.min(end, this.people + k * 6 + 6); i++) if (this.state[i] === HUMAN && this.loc[i] === STREET) men.push(i);
      const q = this.squads[k]; if (!men.length) { if (q) { busy[q.zone]--; this.squads[k] = null; } continue; }
      if (q && q.post.s >= 0 && bad[q.zone] < folk[q.zone]) continue;
      if (q) busy[q.zone]--;
      const x = this.x[men[0]], y = this.y[men[0]]; let zone = -1, zs = 0;
      for (let z = 0; z < zn; z++) if (this.zoneSites[z].length) { const v = folk[z] * Math.exp(-4 * bad[z] / (folk[z] + 1) - Math.hypot(w.mid[z][0] - x, w.mid[z][1] - y) / 2500) / (1 + busy[z] * .4); if (v > zs) { zs = v; zone = z; } }
      this.squads[k] = null; if (zone < 0) { for (const i of men) this.post[i] = null; continue; }
      const [mx, my] = w.mid[zone]; let best = null; for (let n = 0; n < 50; n++) { const c = this.rate(this.pick(this.zoneSites[zone]), mx, my, -400); if (c && (!best || c.score > best.score)) best = c; }      // the outer streets of the area
      if (!best) continue;
      busy[zone]++; const post = this.hold(best); post.t = this.t + 3600; this.squads[k] = { zone, post }; for (const i of men) { this.post[i] = post; this.calm[i] = 0; this.guards.add(i); }
      this.once('protect', 'police', `Police protect the area ${this.place2(post).replace(/^on |^at |^near /, 'around ')}, ${Math.round(folk[zone]).toLocaleString('en')} people indoors`, post.x, post.y);
    }
  }
  work(i, dt) {                       // piling up cars, bins and furniture
    const b = this.post[i];
    if (!b || b.s < 0 || (this.energy[i] < 20 && !this.forced[i])) { this.post[i] = null; this.mode[i] = TRAVEL; this.choice[i] = HIDE; this.forced[i] = 0; return this.act(i); }
    b.s = Math.min(100, b.s + .12 * dt * (.5 + .005 * this.energy[i])); b.t = this.t;
    this.energy[i] = Math.max(0, this.energy[i] - dt * .004); this.emit(this.x[i], this.y[i], 45, 15);
    if (this.over(.03, dt)) {                                                          // calls for help from the houses next to it
      const l = this.w.doors[this.pick([b.from, b.to, this.node[i]])], h = l.length ? this.pick(this.inside[this.pick(l)].concat(-1)) : -1;
      if (h >= 0 && this.state[h] <= BITTEN && this.aware[h] && !this.asleep[h] && !this.forced[h] && !this.errand[h] && this.state[h] === HUMAN && this.t >= this.second && this.dare(h) > 0 && this.choice[h] !== GUARD && this.choice[h] !== ESCAPE && !this.spent(h) && this.r() < this.open(h) * this.open(i)) {
        if (b.hold === undefined) b.hold = b.safe; this.post[h] = b; this.guards.add(h); this.note(h, `Joins the militia: goes down to help ${this.name[i]} block the street`); this.note(i, `${this.name[h]} comes to help`); this.choice[h] = GUARD; this.act(h);
      }
    }
    if (b.s < 100) return;
    if (!b.done) { b.done = true; this.wallsBuilt = (this.wallsBuilt || 0) + 1; this.setUp(b); if (this.wallsBuilt < 6) this.log('home', `Street blocked ${this.place2(b)}`, b.x, b.y); }
    this.note(i, 'The street is blocked'); this.post[i] = null; this.mode[i] = TRAVEL; this.forced[i] = 0; this.choice[i] = 0; this.decide(i);
  }
  /* the street barricade, if any, on the straight line between two points */
  wallKey(x, y) { return Math.floor((y - this.w.y0) / 60) * 1000 + Math.floor((x - this.w.x0) / 60); }
  wallsBy(x, y) { return this.walls.length ? this.wallMap.get(this.wallKey(x, y)) || NOBODY : NOBODY; }
  wallSq(x, y) { return ((y - this.w.y0) / 60 & 511) * 512 + ((x - this.w.x0) / 60 & 511); }      // a quick answer for the many streets without one
  /* corners with a street that this barricade cuts: only there does anyone walking from corner to corner have to look */
  cuts(b) {
    const w = this.w, l = []; for (let j = Math.floor((b.y - w.y0 - 55) / 48); j <= Math.floor((b.y - w.y0 + 55) / 48); j++) for (let i = Math.floor((b.x - w.x0 - 55) / 48); i <= Math.floor((b.x - w.x0 + 55) / 48); i++) for (const n of w.bucket.get(j * 4096 + i) || NOBODY)
      for (let e = w.off[n]; e < w.off[n + 1]; e++) if (this.crosses(b, w.nx[n], w.ny[n], w.nx[w.to[e]], w.ny[w.to[e]])) { l.push(n); break; }
    return l;
  }
  addWall(b) { this.walls.push(b); b.cut = this.cuts(b); for (const n of b.cut) this.cutAt[n]++; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) this.wallNear[this.wallSq(b.x + i * 60, b.y + j * 60)]++; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const k = this.wallKey(b.x + i * 60, b.y + j * 60), l = this.wallMap.get(k); l ? l.push(b) : this.wallMap.set(k, [b]); } }
  dropWall(b) { this.walls.splice(this.walls.indexOf(b), 1); for (const n of b.cut) this.cutAt[n]--; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) this.wallNear[this.wallSq(b.x + i * 60, b.y + j * 60)]--; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const l = this.wallMap.get(this.wallKey(b.x + i * 60, b.y + j * 60)); l.splice(l.indexOf(b), 1); } }
  wallOn(x, y, u, v) {
    if (!this.wallNear[this.wallSq(x, y)]) return null;
    for (const b of this.wallsBy(x, y)) if (b.s >= 10 && this.crosses(b, x, y, u, v)) return b;
    return null;
  }
  crosses(b, x, y, u, v) {
    if (Math.abs(b.x - x) > 60 || Math.abs(b.y - y) > 60) return false;
    const p = (x - b.x) * b.ux + (y - b.y) * b.uy, q = (u - b.x) * b.ux + (v - b.y) * b.uy; if (p * q > 0 || p === q) return false;
    const k = p / (p - q), side = (x + (u - x) * k - b.x) * -b.uy + (y + (v - y) * k - b.y) * b.ux;
    return Math.abs(side) <= Math.hypot(b.ax - b.bx, b.ay - b.by) / 2 + 1.5 || (side > 0 ? side <= Math.hypot(b.ax - b.x, b.ay - b.y) : -side <= Math.hypot(b.bx - b.x, b.by - b.y));
  }
  batter(b, k) {
    if (b.sealed) return;
    b.s -= k; this.emit(b.x, b.y, 50, 30);
    if (b.s < 10 && b.done) { b.done = false; this.wallsLost = (this.wallsLost || 0) + 1; if (this.wallsLost < 6) this.log('home', `Street barricade broken ${this.place2(b)}`, b.x, b.y); }
    if (b.s <= 0) { b.s = -1; this.dropWall(b); }
  }
  nodeNear(i) {                       // the closest node on this side of any barricade
    const w = this.w, x = this.x[i], y = this.y[i], n = this.here(i);
    if (!this.walls.length || !this.wallOn(x, y, w.nx[n], w.ny[n])) return n;
    let best = n, bd = Infinity;
    for (let e = w.off[n]; e < w.off[n + 1]; e++) { const m = w.to[e], d = (w.nx[m] - x) ** 2 + (w.ny[m] - y) ** 2; if (d < bd && !this.wallOn(x, y, w.nx[m], w.ny[m])) { bd = d; best = m; } }
    return best;
  }

  /* ---------------- sound, light and darkness ---------------- */
  isBlind(z) { const m = this.o.blind; return m === 1 || (m > 1 && (this.fate[z] * 100 < this.o.blindP || (m === 3 && this.t - this.born[z] > this.o.blindDays * DAY))); }
  darkness() { const h = (this.t / 3600 + 6) % 24; return Math.min(1, Math.max(0, h > 12 ? (h - 19.6) / 1.4 : (7 - h) / .9)); }
  sight(m) { return m * (1 - .65 * this.night); }             // metres; a third of the daytime range at night, under street lamps
  din(i) {                            // how far away someone in the street can be heard, in metres
    const m = this.mode[i], quiet = this.know[i] & SOUND;
    return m === FLEE ? (this.sneak[i] ? 4 : 28) : m === ROAM ? (this.choice[i] === WARN ? 25 : 14) : m === DOWN ? 8 : m === WORK ? 20 : m === LOOK ? 5 : m === LINGER ? (quiet ? 2 : 6) : quiet ? 4 : 10;
  }
  lightOn(i) { const c = this.choice[i]; return this.state[i] <= BITTEN && !this.asleep[i] && !(this.aware[i] && (c === HOME || c === HIDE || c === BARRICADE || c === ISOLATE)); }
  emit(x, y, r, life) {               // a sound heard up to r metres away; each 24 m square keeps its loudest
    const c = this.cell(x, y); if (r >= 100) this.callOut(x, y, r);
    if (this.t > this.sEnd[c] || r >= this.sR[c]) { if (!this.sR[c]) this.sList.push(c); this.sR[c] = r; this.sX[c] = x; this.sY[c] = y; this.sEnd[c] = this.t + life; }
  }
  hum() {                             // every building near zombies: noise and lit windows of the people inside
    for (const b of this.humB || NOBODY) this.bNoise[b] = this.lit[b] = 0;
    const l = this.humB = [], { hIn, big, bigOf } = this, N = hIn.length; if (!big) return;
    for (let b = 0; b < N; b++) if (hIn[b] && big[bigOf[b]]) l.push(b);
    for (const b of l) {
      let n = 0, w = 0;
      for (const i of this.inside[b]) if (this.state[i] <= BITTEN) { n += (this.asleep[i] ? .15 : 1) * (this.know[i] & SOUND ? .3 : 1); if (this.lightOn(i)) w++; }
      this.bNoise[b] = Math.min(90, 6 * Math.sqrt(n)); this.lit[b] = w;
    }
  }
  splat(V, X, Y, x, y, r, list, seen) {
    const w = this.w, i0 = Math.max(0, (x - r - w.x0) / 24 | 0), i1 = Math.min(w.NX - 1, (x + r - w.x0) / 24 | 0), j0 = Math.max(0, (y - r - w.y0) / 24 | 0), j1 = Math.min(w.NY - 1, (y + r - w.y0) / 24 | 0);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = w.x0 + i * 24 + 12 - x, dy = w.y0 + j * 24 + 12 - y, v = r - Math.max(0, Math.sqrt(dx * dx + dy * dy) - 12), c = j * w.NX + i;
      if (v > V[c]) { if (!seen[c]) { seen[c] = 1; list.push(c); } V[c] = v; X[c] = x; Y[c] = y; }
    }
  }
  /* The sound map has two layers, and only covers the surroundings of zombies in the street. The backdrop (buildings,
     traffic) is drawn up once a minute, or every five when no car drives; sudden sounds are laid over it, and taken off again. */
  backdrop() {
    const w = this.w, B = w.d.buildings, { aV, bV, lV, baseAt, baseF } = this;
    for (const c of baseAt) aV[c] = bV[c] = lV[c] = baseF[c] = 0; baseAt.length = 0;
    if (this.count[ZOMBIE]) {
      for (const b of this.humB || NOBODY) {
        if (!this.hIn[b]) continue; const v = B[b].d[0];
        if (this.bNoise[b] > 4) this.splat(bV, this.bX, this.bY, w.nx[v], w.ny[v], this.bNoise[b], baseAt, baseF);
        if (this.night > .3 && this.lit[b]) this.splat(lV, this.lX, this.lY, w.nx[v], w.ny[v], Math.min(90, 15 + 10 * Math.sqrt(this.lit[b])), baseAt, baseF);
      }
      for (const l of this.onRoad) { const r = this.rumble(l); if (r) for (const v of this.w.links[l].loud || this.earshot(l)) if (this.zNear(w.nx[v], w.ny[v])) this.splat(bV, this.bX, this.bY, w.nx[v], w.ny[v], r, baseAt, baseF); }      // engines and horns
      for (const c of baseAt) { aV[c] = bV[c]; this.aX[c] = this.bX[c]; this.aY[c] = this.bY[c]; }
    }
  }
  /* The same for the whole city, for the eyes of the viewer: how many metres further each sound still carries. */
  soundscape() {
    const w = this.w, B = w.d.buildings, n = w.NX * w.NY, V = this.loudV || (this.loudV = new Float32Array(n)), F = this.loudS || (this.loudS = new Uint8Array(n)), D = this.loudD || (this.loudD = new Float32Array(n)), list = []; V.fill(0); F.fill(0);
    const put = (x, y, r) => this.splat(V, D, D, x, y, r, list, F), hush = this.night > .9 ? .35 : 1;
    for (const l of this.onRoad) { const r = this.rumble(l); if (r) for (const v of w.links[l].loud || this.earshot(l)) put(w.nx[v], w.ny[v], r); }
    for (const b of this.zoneB) if (this.hIn[b]) { const r = this.bNoise[b] || Math.min(90, 6 * Math.sqrt(this.hIn[b] * hush)); if (r > 4) { const d = B[b].d; put(d[1], d[2], r); } }
    for (const i of this.street) if (this.state[i] <= BITTEN) { const c = this.cell(this.x[i], this.y[i]), r = this.din(i); if (r > V[c]) V[c] = r; }
    for (const c of this.sList) if (this.sEnd[c] > this.t) put(this.sX[c], this.sY[c], this.sR[c]);
    return V;
  }
  field() {                           // what draws a zombie standing in each square: the backdrop, or a louder sudden sound
    const { aV, aX, aY, bV, bX, bY, sR, sEnd, sX, sY, sList, loudAt, loudF, t } = this;
    if (!sList.length && !loudAt.length) return;
    for (const c of loudAt) { aV[c] = bV[c]; aX[c] = bX[c]; aY[c] = bY[c]; loudF[c] = 0; } loudAt.length = 0;
    let n = 0; const on = this.count[ZOMBIE] > 0;
    for (const c of sList) if (sEnd[c] > t) { sList[n++] = c; if (on && this.zNear(sX[c], sY[c])) this.splat(aV, aX, aY, sX[c], sY[c], sR[c], loudAt, loudF); } else sR[c] = 0;
    sList.length = n;
  }

  /* ---------------- what people know, and how it spreads ---------------- */
  discover(i, bit, how) {
    if (this.state[i] > BITTEN || this.know[i] & bit || this.kind[i] >= 3) return;
    this.know[i] |= bit;
    this.note(i, `${how}: ${FACTS[bit].toLowerCase()}`);
    this.once('know' + bit, 'mark', `First person learns: ${FACTS[bit].toLowerCase()}`, this.x[i], this.y[i]);
    if (bit !== BITE) return;
    this.trust[i] = this.clamp(this.trust[i] - 15); this.trust0[i] = this.clamp(this.trust0[i] - 15);          // anyone could be bitten
    if (!this.aware[i]) this.learn(i);
    else if (this.state[i] === BITTEN && this.choice[i] !== ISOLATE && this.choice[i] !== CONCEAL && !this.forced[i] && this.loc[i] !== AWAY && this.mode[i] !== DOWN) this.decide(i);     // now understands their own bite
  }
  teach(k, i) {                       // k tells i what they know; it only works between people who trust each other
    if (k === i || this.state[k] > BITTEN || this.state[i] > BITTEN || !this.aware[k] || this.asleep[k] || this.asleep[i]) return;
    const p = this.grp[k] >= 0 && this.grp[k] === this.grp[i] ? .9 : this.open(k) * this.open(i);
    if (!this.aware[i] && this.r() < p * .5) { this.note(i, `${this.name[k]} tells them that some people are violent`); this.learn(i); }
    for (const bit of [BITE, SOUND, CROWD]) if (this.know[k] & bit && !(this.know[i] & bit) && !(bit === BITE && this.choice[k] === CONCEAL) && this.r() < p) this.discover(i, bit, `Learns from ${this.name[k]}`);
  }

  /* ---------------- zombies at a street corner, shared by both levels ---------------- */
  zNode(i, led) {                     // true if it goes in or stays to batter a door; led: the horde has seen to the doors
    const n = this.node[i], w = this.w, t = this.t, blind = this.isBlind(i), c = this.cell(w.nx[n], w.ny[n]);
    if (!led && w.doors[n].length) {
      const b = this.pick(w.doors[n]);                         // the louder the building, the likelier it tries the door
      if ((this.hIn[b] || this.zIn[b]) && this.r() < .01 + this.bNoise[b] / 150 + (!blind && this.night > .3 && this.lit[b] ? .05 : 0)) {
        if (this.bar[b] > 0) {
          this.bar[b] = Math.max(0, this.bar[b] - 5); this.wait[i] = t + 10; this.next[i] = n; this.emit(w.nx[n], w.ny[n], 50, 30);
          if (!this.bar[b]) this.once('bar', 'home', `First barricade broken, ${this.bname(b)}`, this.x[i], this.y[i]);
          return true;
        }
        if (this.r() < (t > this.alertAt ? .25 : .7)) { this.enter(i, b, -1); return true; }
      }
    }
    let goal = null;                                           // drawn to the loudest sound, or to lit windows if it can see
    if (!blind && this.lV[c] > this.aV[c]) goal = { x: this.lX[c], y: this.lY[c] }; else if (this.aV[c] > 0) goal = { x: this.aX[c], y: this.aY[c] };
    if (goal) {
      this.stim[i] = t;
      if ((goal.x - w.nx[n]) ** 2 + (goal.y - w.ny[n]) ** 2 < 64) { this.wait[i] = t + 5 + this.r() * 10; this.next[i] = n; return false; }      // right there: hangs around
    } else if (this.r() < .5) this.wait[i] = t + (15 + this.r() * 60) * Math.min(30, 1 + (t - this.stim[i]) / 5400);   // nothing to hunt: stands still, longer and longer
    let best = n, bs = -Infinity, cut = false;
    for (let e = w.off[n]; e < w.off[n + 1]; e++) {
      const m = w.to[e];
      const wl = this.cutAt[n] ? this.wallOn(w.nx[n], w.ny[n], w.nx[m], w.ny[m]) : null; if (wl && !this.dives(i, wl)) { cut = true; continue; }       // a street barricade: no way through
      let s = this.r() - (m === this.step1[i] ? .8 : 0);
      if (this.o.climb) { const h = w.high[m] - w.high[n]; if (h > .2) s -= this.o.climb * h / (Math.hypot(w.nx[m] - w.nx[n], w.ny[m] - w.ny[n]) + 1); }
      if (goal) { const dx = w.nx[m] - goal.x, dy = w.ny[m] - goal.y; s -= Math.sqrt(dx * dx + dy * dy) * .08; }
      if (s > bs) { bs = s; best = m; }
    }
    if (cut && goal && this.r() - Math.sqrt((w.nx[n] - goal.x) ** 2 + (w.ny[n] - goal.y) ** 2) * .08 > bs) { best = n; this.wait[i] = t + 10; }        // the sound comes from behind it: stays there
    this.next[i] = best;
    return false;
  }

  /* ================ coarse level: the 2D map ================ */
  cell(x, y) { const w = this.w, i = Math.min(w.NX - 1, Math.max(0, (x - w.x0) / 24 | 0)), j = Math.min(w.NY - 1, Math.max(0, (y - w.y0) / 24 | 0)); return j * w.NX + i; }
  crowdAt(x, y) { let n = 0; if (this.cn) for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) n += this.cn[this.cell(x + i * 24, y + j * 24)]; return n; }      // zombies within about 36 m
  zNear(x, y) { return this.big !== null && this.big[((y - this.w.y0) / 192 | 0) * SQ + ((x - this.w.x0) / 192 | 0)] > 0; }      // any zombie in the street within 200 m or so
  zombiesAt(x, y) { return this.cn ? this.cn[this.cell(x, y)] : 0; }
  grid() {                            // who stands in which square of 24 m; returns how many living people
    const S = this.street;
    if (!this.cz) { const m = this.w.NX * this.w.NY; this.cz = new Int32Array(m); this.cp = new Int32Array(m); this.cn = new Uint16Array(m); this.big = new Uint8Array(SQN); this.clink = new Int32Array(this.N); this.triedT = new Float64Array(m).fill(-1); this.sq = new Int32Array(this.N); this.linked = new Uint8Array(this.N); this.pass1 = new Float64Array(this.N).fill(-1); this.newOut = []; this.folk = []; this.usedP = []; this.moved = []; }
    this.linked.fill(0); this.usedP.length = 0;
    if (!this.near) { this.cz.fill(-1); this.cp.fill(-1); this.near = new Uint8Array(SQN); } for (const c of this.used) { this.cz[c] = this.cp[c] = -1; this.cn[c] = 0; } this.used.length = 0;
    let prey = 0; const { near, big, cz, cp, cn, sq, used } = this, { x0, y0, NX, NY } = this.w, f0 = this.focus !== null;      // sq: everyone's square, kept for the rest of the lap
    const mark = this.mark = (M, k) => { if (M[k] === 2) return; for (let a = k - SQ; a <= k + SQ; a += SQ) for (let e = a - 1; e < a + 2; e++) if (e >= 0 && e < SQN && !M[e]) M[e] = 1; M[k] = 2; };
    near.fill(0); big.fill(0);
    for (const i of S) {
      const X = this.x[i], Y = this.y[i], f = f0 && this.inFocus(X, Y) ? 1 : 0;
      if (f !== this.fine[i]) { this.swap(i, f); if (f) this.close.push(i); }
      if (!f) { this.px[i] = this.x[i]; this.py[i] = this.y[i]; }
      const a = (X - x0) / 24 | 0, b = (Y - y0) / 24 | 0, c = sq[i] = Math.min(NY - 1, Math.max(0, b)) * NX + Math.min(NX - 1, Math.max(0, a)), s = this.state[i];
      if (cz[c] < 0 && cp[c] < 0 && !cn[c]) used.push(c);
      if (s === ZOMBIE) { cn[c]++; mark(big, (b >> 3) * SQ + (a >> 3)); if (!f) { this.clink[i] = cz[c]; cz[c] = i; this.linked[i] = 1; } }
      else if (s <= BITTEN && !f) { if (cp[c] < 0) this.usedP.push(c); this.clink[i] = cp[c]; cp[c] = i; if (this.prey(i)) { prey++; mark(near, (b >> 3) * SQ + (a >> 3)); } }
    }
    return prey;
  }
  coarse(dt) { for (const _ of this.coarseBits(dt)); }
  *coarseBits(dt) {
    const S = this.street;
    if (S.length === this.count[ZOMBIE] - this.zInAll - this.lyN && !this.focus && this.t - this.lastZ + dt <= 600) return;   // only zombies outside: move them every ten minutes
    const zdt = this.focus ? dt : Math.max(dt, this.t + dt - this.lastZ); this.lastZ = this.t + dt;
    if (this.swept && this.t % 300 && dt === 60 && !this.focus && !this.hot()) return yield* this.lightBits(dt);
    this.swept = false; const calm = !this.focus && !this.hot(), rest = this.resting = calm && dt === 60, folk = rest ? this.folk = [] : null, prey = this.grid(); this.field(); this.newOut.length = 0; const minute = this.t / 60 | 0, x0 = this.w.x0, y0 = this.w.y0;
    yield;
    for (let k = S.length - 1; k >= 0; k--) {
      if ((k & 511) === 0) yield;
      const i = S[k];
      if (i === undefined || this.fine[i]) continue;
      this.px[i] = this.x[i]; this.py[i] = this.y[i];
      if (this.state[i] === ZOMBIE && this.wait[i] > this.t && !calm) {      // standing still: sleeps until its time comes, a sound rouses it or someone is within reach
        const c = this.cell(this.x[i], this.y[i]); if (!(this.wait[i] - this.t > 45 && this.aV[c] > 0) && (!prey || this.cp[c] < 0)) continue;
      }
      if (calm && this.state[i] === ZOMBIE && dt === 60 && !this.near[((this.y[i] - y0) / 192 | 0) * SQ + ((this.x[i] - x0) / 192 | 0)]) {      // nobody in the street: moves every few minutes, for that long
        const q = this.aV[this.cell(this.x[i], this.y[i])] > 0 ? 5 : 10;
        if (q === 5 || (i + minute / 5 | 0) % 2 === 0) { if (q === 5 && this.wait[i] - this.t > 45) this.wait[i] = this.t; if (this.wait[i] <= this.t) { this.cZombie(i, 60 * q, 0); this.relink(i); } } continue;
      }
      if (this.state[i] === ZOMBIE) { if (this.wait[i] - this.t > 45 && this.aV[this.cell(this.x[i], this.y[i])] > 0) this.wait[i] = this.t;      // roused by a sound
        if (this.wait[i] <= this.t || prey) { this.cZombie(i, zdt, prey); if (rest) this.relink(i); } }
      else { this.cAlive(i, dt); if (rest) folk.push(i); }
    }
    if (rest) { this.swept = true; this.resting = false; this.moved = S.slice(); }
  }
  cAlive(i, dt) {
    if (this.mode[i] === DOWN) { if (this.wait[i] < this.t) this.mode[i] = LINGER; }
    else if (this.kind[i] >= 3) this.cOfficer(i, dt);
    else this.cPerson(i, dt);
  }
  /* Between two full passes, five minutes apart, when the outbreak moves slowly: only the living in the street and the
     zombies within about 200 m of them take their turn. The others sleep, and stay on the books where they stand. */
  *lightBits(dt) {
    const t = this.t, { cp, cz, clink, near, sq, state, loc, pass1 } = this, { NX, NY } = this.w, folk = [];
    for (const i of this.moved) { this.px[i] = this.x[i]; this.py[i] = this.y[i]; } const moved = this.moved = [];
    for (const l of [this.folk, this.newOut]) for (const i of l) if (loc[i] === STREET && pass1[i] !== t) { pass1[i] = t; if (state[i] <= BITTEN) folk.push(i); else if (state[i] === ZOMBIE && !this.linked[i]) folk.push(i); }
    for (const c of this.usedP) cp[c] = -1; this.usedP.length = 0; near.fill(0); this.newOut = []; this.folk = []; let prey = 0;
    for (const i of folk) {
      if (state[i] === ZOMBIE) { this.link1(i); continue; }
      const c = sq[i] = this.cell(this.x[i], this.y[i]); if (cp[c] < 0) { this.usedP.push(c); this.used.push(c); } clink[i] = cp[c]; cp[c] = i; this.folk.push(i); if (this.prey(i)) { prey++; this.mark(near, ((c / NX | 0) >> 3) * SQ + (c % NX >> 3)); }
    }
    this.field(); this.lastZ = t + dt; yield;
    const turn = []; for (let k = 0; k < SQN; k++) if (near[k]) for (let b = (k / SQ | 0) * 8, b1 = Math.min(NY, b + 8); b < b1; b++) for (let a = k % SQ * 8, a1 = Math.min(NX, a + 8); a < a1; a++) for (let z = cz[b * NX + a]; z >= 0; z = clink[z]) turn.push(z);
    for (const l of [this.folk.slice(), turn]) for (let k = 0; k < l.length; k++) {
      if ((k & 511) === 511) yield;
      const i = l[k]; if (loc[i] !== STREET) continue; moved.push(i); this.px[i] = this.x[i]; this.py[i] = this.y[i];
      if (state[i] <= BITTEN) { this.cAlive(i, dt); continue; } if (state[i] !== ZOMBIE) continue;
      const c = this.cell(this.x[i], this.y[i]); if (this.wait[i] - t > 45 && this.aV[c] > 0) this.wait[i] = t;
      if (this.wait[i] <= t || cp[c] >= 0) { this.cZombie(i, dt, prey); this.relink(i); }
    }
  }
  link1(i) { const c = this.sq[i] = this.cell(this.x[i], this.y[i]), n = this.w.NX; this.used.push(c); this.clink[i] = this.cz[c]; this.cz[c] = i; this.cn[c]++; this.linked[i] = 1; this.mark(this.big, ((c / n | 0) >> 3) * SQ + (c % n >> 3)); }
  unlink(i) {
    if (!this.linked[i]) return; this.linked[i] = 0; const c = this.sq[i], { cz, clink } = this; this.cn[c]--;
    if (cz[c] === i) cz[c] = clink[i]; else { let k = cz[c]; while (k >= 0 && clink[k] !== i) k = clink[k]; if (k >= 0) clink[k] = clink[i]; }
  }
  relink(i) { if (this.loc[i] !== STREET || this.state[i] !== ZOMBIE) return; if (this.linked[i] && this.sq[i] === this.cell(this.x[i], this.y[i])) return; this.unlink(i); this.link1(i); }
  swap(i, f) {                        // crossing between the two levels
    this.fine[i] = f; this.stuck[i] = 0; this.debt[i] = 0;
    this.node[i] = this.next[i] = this.step1[i] = this.state[i] === ZOMBIE ? this.nodeNear(i) : this.here(i);
    this.px[i] = this.x[i]; this.py[i] = this.y[i];
    if (this.mode[i] === CHASE) { this.mode[i] = WANDER; this.target[i] = -1; }
    if (this.mode[i] === LOOK) this.mode[i] = TRAVEL;
    if (!f && this.mode[i] === FLEE) this.mode[i] = TRAVEL, this.act2(i);
  }
  act2(i) { if (this.state[i] <= BITTEN && !this.choice[i]) this.decide(i); else this.act(i); }
  place(i) { const n = this.node[i], w = this.w, r = Math.min(6, w.width[n] * .42); let x = w.nx[n] + this.ox[i] * r, y = w.ny[n] + this.oy[i] * r; if (!w.open(x, y) || (this.walls.length && this.wallOn(x, y, w.nx[n], w.ny[n]))) { x = w.nx[n]; y = w.ny[n]; } this.x[i] = x; this.y[i] = y; }
  hop(i, n) { const slow = this.w.wet[n] && this.state[i] === ZOMBIE ? 2 : 1, v = this.node[i], w = this.w, dx = w.nx[n] - w.nx[v], dy = w.ny[n] - w.ny[v]; this.step1[i] = v; this.node[i] = n; const d = Math.sqrt(dx * dx + dy * dy), up = w.high[n] - w.high[v]; if (up > .1 && this.state[i] <= BITTEN) this.effort(i, up); return slow * (up && d > 1 ? d / w.pace(up / d) : d); }      // metres on the flat that would take as long
  effort(i, up) { this.energy[i] = Math.max(0, this.energy[i] - up * .03); this.stamina[i] = Math.max(0, this.stamina[i] - up * .5); }      // climbing 100 m tires like half an hour in the street
  barred(i) { const w = this.w, a = this.node[i], b = this.next[i]; if (!this.cutAt[a]) return false; const q = this.wallOn(w.nx[a], w.ny[a], w.nx[b], w.ny[b]); return q !== null && !this.dives(i, q); }      // blocked since it set off
  /* ---- hordes ----
     Seven or more zombies in one square are a horde. Its outer ring, 3.5 times the square root of its size, is made of
     individuals; the core inside has one mind: one of them decides and the others go along. */
  horde(i, c, share, dt, prey) {
    if (this.triedT[c] === this.t) return false; this.triedT[c] = this.t;                  // one horde per square and turn
    const w = this.w, t = this.t, X = this.x[i], Y = this.y[i], pack = [i]; let p = NOBODY;
    for (let z = this.cz[c]; z >= 0; z = this.clink[z]) {
      if (this.outer[z] > share || z === i || this.state[z] !== ZOMBIE || this.loc[z] !== STREET || this.fine[z] || this.lapT[z] === t) continue;
      const rest = this.wait[z] - t; if (rest > 0 && rest <= 45) continue;                                        // feeding, or at a door
      if ((this.x[z] - X) ** 2 + (this.y[z] - Y) ** 2 > 1200 || this.apart(i, z) || (this.walls.length && this.wallOn(X, Y, this.x[z], this.y[z]))) continue;
      pack.push(z);
    }
    if (pack.length < 3) return false;
    for (const z of pack) this.lapT[z] = t;
    if (prey) {
      let h = this.cp[c]; while (h >= 0 && (!this.prey(h) || this.loc[h] !== STREET || this.apart(i, h) || (this.walls.length && this.wallOn(X, Y, this.x[h], this.y[h])))) h = this.clink[h];
      if (h >= 0 && this.r() < 1 - Math.pow(1 - this.noticed(h, i, this.aware[h] && !this.bold(h)), Math.min(8, pack.length))) { this.node[i] = this.next[i] = this.node[h]; this.wait[i] = 0; this.stim[i] = t; return this.together(pack, t); }
    }
    if (this.wait[i] > t) return this.together(pack, t);
    let left = dt - this.debt[i]; const v = .55 + this.speed[i] * .3;
    while (left > 0 && pack.length) {
      if (this.next[i] !== this.node[i] && !this.barred(i)) left -= this.hop(i, this.next[i]) / v; else left -= 2;
      const n = this.node[i], j = i; if (w.doors[n].length) { this.raid(n, pack); if (!pack.length) return true; if (pack[0] !== j) { i = pack[0]; this.node[i] = this.next[i] = n; this.step1[i] = this.step1[j]; this.stim[i] = this.stim[j]; this.wait[i] = 0; } }
      this.zNode(i, true);
      if (this.wait[i] > t) { const gap = this.wait[i] - t; if (gap < left) { left -= gap; this.wait[i] = 0; } else { this.wait[i] += dt - left; left = 0; } }
    }
    this.debt[i] = -left; return this.together(pack, t + dt);
  }
  together(pack, till) {              // the others stand where the first one stands, each a little aside
    const i = pack[0];
    const n = this.node[i]; for (const z of pack) { this.paceT[z] = till; if (z !== i && this.node[z] === n && this.next[i] === n && this.next[z] === n) { this.wait[z] = this.wait[i]; this.debt[z] = this.debt[i]; continue; }       // stays put
      if (z !== i) { this.node[z] = this.node[i]; this.next[z] = this.next[i]; this.step1[z] = this.step1[i]; this.wait[z] = this.wait[i]; this.debt[z] = this.debt[i]; this.stim[z] = this.stim[i]; } this.place(z); if (this.swept || this.resting) this.relink(z); }
    return true;
  }
  /* The horde passes a street door: each of them is as likely to try it as a zombie on its own. Those who do leave the pack. */
  raid(n, pack) {
    const w = this.w, t = this.t, b = this.pick(w.doors[n]); if (!this.hIn[b] && !this.zIn[b]) return;
    const blind = this.isBlind(pack[0]), p = .01 + this.bNoise[b] / 150 + (!blind && this.night > .3 && this.lit[b] ? .05 : 0); let m = 0;
    for (const z of pack) {
      if (this.r() >= p) { pack[m++] = z; continue; }
      this.node[z] = this.next[z] = n;
      if (this.bar[b] > 0) {
        this.bar[b] = Math.max(0, this.bar[b] - 5); this.wait[z] = t + 10; this.emit(w.nx[n], w.ny[n], 50, 30); if (!this.fine[z]) { this.place(z); if (this.swept || this.resting) this.relink(z); } else this.leadBy[z] = -1;
        if (!this.bar[b]) this.once('bar', 'home', `First barricade broken, ${this.bname(b)}`, w.nx[n], w.ny[n]);
      } else if (this.r() < (t > this.alertAt ? .25 : .7)) this.enter(z, b, -1); else pack[m++] = z;
    }
    pack.length = m;
  }
  /* The same in 3D: every ten seconds, who stands in the middle of a dense group and goes along with it. */
  flock() {
    const { hz, link, x, y, leadBy, packs } = this, S = this.flockS || (this.flockS = new Float64Array(this.N).fill(-1)), t = this.t; packs.clear();
    for (const i of this.close) leadBy[i] = this.flockOf[i] = -1;
    for (const i of this.close) {
      if (!this.fine[i] || this.state[i] !== ZOMBIE || S[i] === t) continue; S[i] = t;
      const l = [i], X = x[i], Y = y[i], a0 = this.bucket(X - 7, Y - 7), a1 = this.bucket(X + 7, Y + 7);
      for (let b = a0 / this.gw | 0; b <= (a1 / this.gw | 0); b++) for (let a = a0 % this.gw; a <= a1 % this.gw; a++) for (let z = hz[b * this.gw + a]; z >= 0; z = link[z]) if (S[z] !== t && this.loc[z] === STREET && (x[z] - X) ** 2 + (y[z] - Y) ** 2 < 49 && !this.apart(i, z) && !(this.walls.length && this.wallOn(X, Y, x[z], y[z]))) l.push(z);
      if (l.length < 7) continue;
      let mx = 0, my = 0; for (const z of l) { S[z] = t; mx += x[z] / l.length; my += y[z] / l.length; }
      const far = z => (x[z] - mx) ** 2 + (y[z] - my) ** 2, n = Math.round(core(l.length) * l.length); if (n < 3) continue;
      const hunter = l.find(z => this.mode[z] === CHASE && this.target[z] >= 0), pack = l.filter(z => !(this.wait[z] > t && (this.mode[z] !== WANDER || this.wait[z] - t < 11))).sort((a, b) => far(a) - far(b)).slice(0, n); if (pack.length < 3) continue;
      const L = pack[0]; if (hunter !== undefined && this.mode[L] !== CHASE) { this.mode[L] = CHASE; this.target[L] = this.target[hunter]; this.calm[L] = this.calm[hunter]; this.wait[L] = 0; }      // one of the outer ones has found somebody: all follow
      for (const z of l) this.flockOf[z] = L; for (const z of pack) if (z !== L) leadBy[z] = L; packs.set(L, pack);
    }
  }
  cZombie(i, dt, prey) {
    const w = this.w;
    if (this.lapT[i] === this.t) return;                                                 // has moved with its horde
    const c0 = this.cell(this.x[i], this.y[i]); if (this.paceT[i] > this.t && this.cp[c0] < 0) return;
    if (this.cn[c0] >= 7 && this.triedT[c0] !== this.t) { const q = core(this.cn[c0]); if (this.outer[i] <= q && this.horde(i, c0, q, dt, prey)) return; }
    if (prey) {                       // someone in reach? close in; the encounter is settled on the person's turn
      const x = this.x[i], y = this.y[i], c = this.cell(x, y);
      let h = this.cp[c];
      while (h >= 0 && (!this.prey(h) || this.loc[h] !== STREET || this.apart(i, h))) h = this.clink[h];
      if (h >= 0 && this.r() < this.noticed(h, i, this.aware[h] && !this.bold(h))) { this.stim[i] = this.t; if (this.wait[i] < this.t + 1 || this.mode[i] === WANDER) { this.wait[i] = 0; if (this.walls.length && this.wallOn(x, y, this.x[h], this.y[h])) return; if (this.r() < .6) { this.node[i] = this.next[i] = this.node[h]; this.place(i); } return; } }
    }
    if (this.wait[i] > this.t) return;
    let left = dt - this.debt[i], v = .55 + this.speed[i] * .3;
    while (left > 0) {
      if (this.next[i] !== this.node[i] && !this.barred(i)) left -= this.hop(i, this.next[i]) / v; else left -= 2;
      this.x[i] = w.nx[this.node[i]]; this.y[i] = w.ny[this.node[i]];
      if (this.zNode(i) && this.loc[i] !== STREET) return;
      if (this.wait[i] > this.t) { const gap = this.wait[i] - this.t; if (gap < left) { left -= gap; this.wait[i] = 0; } else { this.wait[i] += dt - left; left = 0; } }
    }
    this.debt[i] = -left; this.place(i);
  }
  noticed(h, z, run) {                // chance that zombie z notices person h in the same square
    const heard = Math.min(1, (run ? (this.know[h] & SOUND && this.isBlind(z) ? 4 : 28) : this.din(h)) / 16);
    return this.isBlind(z) ? heard : Math.max(heard, this.sight(1));
  }
  /* Is this person caught while `s` seconds in reach of zombies? Returns true when their move is over. */
  meet(i, s) {
    const c = this.cell(this.x[i], this.y[i]); if (this.lyAt[c] && this.tread(i, s)) return true;
    let z = this.cz[c], n = 0, first = -1;
    for (; z >= 0; z = this.clink[z]) if (this.state[z] === ZOMBIE && this.loc[z] === STREET && !this.apart(i, z) && !(this.walls.length && this.wallOn(this.x[i], this.y[i], this.x[z], this.y[z]))) { n++; if (first < 0 || this.r() < 1 / n) first = z; if (n > 7) break; }
    if (!n) return false;
    this.saw[i] = this.t;
    if (!this.aware[i] && this.over(this.sight(.12), s)) {                      // stops to look, and usually understands
      if (this.r() * 100 < this.o.curious) { s += 14; this.note(i, 'Sees something strange, goes closer to look'); }
      if (this.r() < .6) { this.note(i, 'Now knows'); this.decide(i); if (this.loc[i] !== STREET) return true; }
    }
    const c5 = this.bold(i), run = this.aware[i] && this.r() * 100 < this.nerves(i), pace = run ? .85 * Math.sqrt(this.chaseSpeed(first) / this.sprint(i)) : 2;
    if (c5 && !run && this.over(.005 * this.o.kill / 100, s)) { if (this.strike(first)) this.note(i, 'Kills a zombie'); return false; }
    if (this.aware[i] && this.isBlind(first) && this.over(.004, s)) this.discover(i, SOUND, 'Notices that a zombie cannot see them');
    if (run && !(this.know[i] & SOUND && this.isBlind(first))) { this.energy[i] = Math.max(0, this.energy[i] - s * .02); this.emit(this.x[i], this.y[i], 30, 10); }
    if (this.r() < 1 - Math.exp(-CATCH * n * s * pace * this.noticed(i, first, run))) {
      if (this.attack(first, i, false)) return true;
      if (this.loc[i] !== STREET) return true;
      this.aware[i] = 1; this.plan[i] = null; this.act2(i); if (this.loc[i] === STREET) { this.debt[i] = LOSE; return true; }
    }
    if (run && this.w.doors[this.node[i]].length && this.choice[i] !== ESCAPE && this.over(.03, s)) {   // ducks into a doorway
      const b = this.pick(this.w.doors[this.node[i]]);
      if (!this.zIn[b] && (this.bar[b] < 15 || this.admitted(b, i))) { this.enter(i, b, b === this.home[i] ? this.homeUnit[i] : -1); if (this.errand[i]) { this.errand[i] = 0; this.back[i] = -1; } return true; }
    }
    return false;
  }
  cPerson(i, dt) {
    const w = this.w;
    if (this.mode[i] === FLEE) { this.mode[i] = TRAVEL; this.act2(i); if (this.loc[i] !== STREET) return; }
    if (this.mode[i] === LINGER && this.aware[i]) { this.act2(i); if (this.loc[i] !== STREET) return; }
    if (this.mode[i] === LINGER) {
      if (this.meet(i, dt)) return;
      if (this.loc[i] === STREET && this.mode[i] === LINGER && this.t >= this.wait[i]) this.stroll(i);
      return;
    }
    if (this.mode[i] === PLATFORM) { if (this.zombiesAt(this.x[i], this.y[i])) this.meet(i, dt); return; }
    if (this.mode[i] === WORK) { if (!this.meet(i, dt) && this.loc[i] === STREET && this.mode[i] === WORK) this.work(i, dt); return; }
    if (this.mode[i] === MAN) { if (!this.meet(i, dt) && this.loc[i] === STREET && this.mode[i] === MAN) this.guard(i, dt); return; }
    if (this.mode[i] === ROAM) return this.cRoam(i, dt);
    let left = dt - this.debt[i];
    if (left <= 0) { this.debt[i] = -left; this.meet(i, dt); return; }                  // still shaking off a zombie
    if (this.army && this.kind[i] < 3 && this.mode[i] === TRAVEL && w.cutOff(this.node[i], this.destNode(this.dest[i]))) this.strand(i);
    while (left > 0) {
      const dn = this.destNode(this.dest[i]);
      if (dn === GATE ? w.isGate[this.node[i]] : this.node[i] === dn) { const d0 = this.dest[i]; this.arrive(i); if (this.loc[i] !== STREET || this.mode[i] !== TRAVEL || this.dest[i] === d0) break; continue; }
      if (this.seeks(i) && this.choice[i] !== HOME && this.r() < .15) this.join(i, this.cp[this.cell(this.x[i], this.y[i])]);
      const threat = this.cn[this.cell(this.x[i], this.y[i])] > 0, v = threat && this.aware[i] && !(this.know[i] & SOUND && this.o.blind) ? this.sprint(i) : this.speed[i] * (.75 + .0025 * this.energy[i]);
      const lost = threat && this.aware[i] && this.r() < DETOUR;            // runs from zombies instead of towards the goal
      const from = this.node[i], to = lost ? this.anyNext(i) : this.onward(i, dn), wall = this.cutAt[from] ? this.wallOn(w.nx[from], w.ny[from], w.nx[to], w.ny[to]) : null;
      if (wall && !this.lets(i, wall, w.nx[from], w.ny[from])) { left -= 10; if (!lost) this.refuse(i, wall); if (this.meet(i, 10) || this.mode[i] !== TRAVEL) break; continue; }
      const s = Math.max(.5, this.hop(i, to) / v); left -= s; if (wall) left -= 8;       // climbs over
      this.x[i] = w.nx[this.node[i]]; this.y[i] = w.ny[this.node[i]];
      if (this.meet(i, s)) break;
      if (this.mode[i] !== TRAVEL) break;
    }
    if (this.loc[i] === STREET) { this.debt[i] = Math.max(this.debt[i] === LOSE ? LOSE : 0, -left); if (this.mode[i] !== PLATFORM) this.place(i); }
  }
  cRoam(i, dt) {
    const w = this.w;
    if (this.wait[i] > this.t) { this.meet(i, dt); return; }
    let left = dt - this.debt[i];
    while (left > 0) {
      left -= Math.max(.5, this.hop(i, this.roamNext(i)) / (this.choice[i] === WARN ? 1.9 : this.speed[i]));
      this.x[i] = w.nx[this.node[i]]; this.y[i] = w.ny[this.node[i]];
      if (this.meet(i, 5) || this.loc[i] !== STREET || this.mode[i] !== ROAM) break;
      if (this.choice[i] === WARN) {
        for (let k = this.cp[this.cell(this.x[i], this.y[i])]; k >= 0; k = this.clink[k]) if (k !== i && this.loc[k] === STREET) this.hear(k, .1, i);
        if (this.knockRound(i, this.node[i])) left -= 40;
        if (this.knocks[i] > 14 && !this.forced[i]) { this.decide(i); break; }
      }
    }
    if (this.loc[i] === STREET) { this.wait[i] = 0; this.debt[i] = Math.max(0, -left); this.place(i); }
  }
  roamNext(i) {
    const n = this.node[i], w = this.w;
    let best = this.anyNext(i);
    if (best === this.step1[i]) best = this.anyNext(i);
    const kept = m => { const b = this.cutAt[n] ? this.wallOn(w.nx[n], w.ny[n], w.nx[m], w.ny[m]) : null; return b && !this.lets(i, b, w.nx[n], w.ny[n]) ? n : m; };
    if (this.choice[i] === FIGHT) {                               // towards the nearest screams
      let g = null, gd = 200 * 200;
      if (this.recentT !== this.t) { this.recentT = this.t; this.recent = this.noises.filter(s => this.t - s.t < 240); }
      for (const s of this.recent) { const d = (s.x - this.x[i]) ** 2 + (s.y - this.y[i]) ** 2; if (d < gd && d > 64) { gd = d; g = s; } }
      if (g) { const t = w.nodeAt(g.x, g.y); if (t !== n) best = w.step(n, t); }
    }
    return kept(best);
  }
  hunt(i) {                           // where an officer heads next
    if (this.kind[i] === 4) { const b = this.post[i]; this.dest[i] = b && b.s >= 0 ? b.hold : this.node[i]; return; }
    if (this.defend && this.post[i] && this.post[i].s >= 0) { this.dest[i] = this.post[i].hold; return; }
    if (this.calm[i] >= this.t && this.dest[i] >= 0 && this.node[i] !== this.dest[i]) return;
    this.calm[i] = this.t + 90;
    let goal = -1, gd = Infinity;
    for (let k = 0; k < 60 && this.street.length; k++) {
      const s = this.pick(this.street);
      if (this.state[s] !== ZOMBIE) continue;
      const d = (this.x[s] - this.x[i]) ** 2 + (this.y[s] - this.y[i]) ** 2;
      if (d < gd) { gd = d; goal = s; }
    }
    this.dest[i] = goal >= 0 ? this.w.nodeAt(this.x[goal], this.y[goal]) : this.pick(this.w.zoneNodes[this.w.zone[this.node[i]]]);
  }
  posted(i) { const b = (this.defend || this.kind[i] === 4) && this.post[i]; return b && b.s >= 0 && this.node[i] === b.hold; }
  cOfficer(i, dt) {
    const w = this.w; let left = dt;
    while (left > 0) {
      if (this.lyN && this.tread(i, 5) && (this.loc[i] !== STREET || this.mode[i] === DOWN || this.state[i] > BITTEN)) return; const c = this.cell(this.x[i], this.y[i]), z = this.mark1(i); let n = 0;
      if (z >= 0) { const safe = this.walls.length && this.wallOn(this.x[i], this.y[i], this.x[z], this.y[z]);                      // stands and shoots
        for (let k = this.cz[c]; k >= 0; k = this.clink[k]) if (this.state[k] === ZOMBIE && this.loc[k] === STREET) n++;
        left -= 5;
        if (this.gun(i)) this.shot(i, z);
        if (this.over(this.aim(i), 5)) this.strike(z);
        else if (n && !safe && this.r() < 1 - Math.exp(-CATCH * .6 * Math.min(8, n) * 5)) { if (this.attack(z, i, false)) return; }
        continue;
      }
      this.hunt(i); if (this.posted(i)) { this.guard(i, left); break; } if (this.dest[i] === this.node[i]) break;
      left -= Math.max(.5, this.hop(i, w.step(this.node[i], this.dest[i])) / this.speed[i]);
      this.x[i] = w.nx[this.node[i]]; this.y[i] = w.ny[this.node[i]];
    }
    this.place(i);
  }

  /* ================ detailed level: what the 3D camera shows ================ */
  detail() {
    this.buckets(); if (this.t % 10 === 0) this.field(); if (this.t % 10 === 0) this.flock();
    for (let k = this.close.length - 1; k >= 0; k--) {
      const i = this.close[k];
      if (!this.fine[i]) continue;
      if (this.leadBy[i] >= 0 && this.carried(i)) continue;                 // moves when the first of its horde does
      this.px[i] = this.x[i]; this.py[i] = this.y[i];
      if (this.lyN && (i + this.t) % 3 === 0 && this.state[i] <= BITTEN && this.tread(i, 3) && this.loc[i] !== STREET) continue;
      const looking = this.mode[i] === LOOK;
      if (this.state[i] === ZOMBIE) this.zombie(i);
      else if (this.mode[i] === DOWN) { if (this.wait[i] < this.t) { this.mode[i] = LINGER; this.node[i] = this.next[i] = this.here(i); } }   // gets up, heads for shelter
      else if (this.kind[i] >= 3) this.officer(i);
      else this.person(i);
      if (!looking && (this.x[i] !== this.px[i] || this.y[i] !== this.py[i])) this.head[i] = Math.atan2(this.y[i] - this.py[i], this.x[i] - this.px[i]);
      if (this.packs.size && this.state[i] === ZOMBIE && this.packs.has(i)) this.carry1(i);
    }
  }
  carried(i) { const L = this.leadBy[i]; return this.mode[L] !== CHASE && this.mode[i] !== CHASE && this.state[L] === ZOMBIE && this.state[i] === ZOMBIE && this.loc[L] === STREET && this.loc[i] === STREET && this.fine[L] === 1; }
  carry1(L) {                         // the core of a horde shifts as one body, by the step its first member took
    if (this.mode[L] === CHASE || this.loc[L] !== STREET) return;
    const { x, y, px, py, node, next, step1, wait, head, leadBy } = this, dx = x[L] - px[L], dy = y[L] - py[L], still = !dx && !dy, w = this.w, wl = this.walls.length > 0;
    for (const i of this.packs.get(L)) {
      if (i === L || leadBy[i] !== L || !this.fine[i] || !this.carried(i)) continue;
      const X = px[i] = x[i], Y = py[i] = y[i]; node[i] = node[L]; next[i] = next[L]; step1[i] = step1[L]; wait[i] = wait[L]; if (still) continue;
      if (w.open(X + dx, Y + dy) && !(wl && this.wallOn(X, Y, X + dx * 1.5, Y + dy * 1.5))) { x[i] = X + dx; y[i] = Y + dy; head[i] = head[L]; }
      else { this.stuck[i] = 0; this.walk(i, Math.sqrt(dx * dx + dy * dy)); node[i] = node[L]; }               // round a corner
    }
  }
  buckets() {
    const S = 12, w = this.w;
    if (!this.gw) {
      this.gw = this.gh = 85;
      this.hz = new Int32Array(this.gw * this.gh); this.hp = new Int32Array(this.gw * this.gh); this.link = new Int32Array(this.N);
    }
    this.hz.fill(-1); this.hp.fill(-1); if (this.closeS.length < this.N) this.closeS = new Uint32Array(this.N);
    const l = this.close, S1 = this.closeS, k1 = ++this.closeN; let m = 0;
    for (const i of l) {
      if (!this.fine[i] || S1[i] === k1) continue; S1[i] = k1; l[m++] = i;
      const z = this.state[i] === ZOMBIE;
      if (!z && this.state[i] > BITTEN) continue;
      const c = this.bucket(this.x[i], this.y[i]), head = z ? this.hz : this.hp;
      this.link[i] = head[c]; head[c] = i;
    }
    l.length = m;
  }
  bucket(x, y) {
    const i = Math.min(this.gw - 1, Math.max(0, (x - this.w.stage.x0) / 12 | 0)), j = Math.min(this.gh - 1, Math.max(0, (y - this.w.stage.y0) / 12 | 0));
    return j * this.gw + i;
  }
  find(head, x, y, radius) {
    const s = 12, i0 = Math.max(0, (x - radius - this.w.stage.x0) / s | 0), i1 = Math.min(this.gw - 1, (x + radius - this.w.stage.x0) / s | 0);
    const j0 = Math.max(0, (y - radius - this.w.stage.y0) / s | 0), j1 = Math.min(this.gh - 1, (y + radius - this.w.stage.y0) / s | 0);
    let best = -1, bd = radius * radius;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++)
      for (let k = head[j * this.gw + i]; k >= 0; k = this.link[k]) {
        const d = (this.x[k] - x) ** 2 + (this.y[k] - y) ** 2;
        if (d < bd && this.loc[k] === STREET) { bd = d; best = k; }
      }
    return best >= 0 && this.w.sees(x, y, this.x[best], this.y[best]) ? best : -1;
  }
  move(i, tx, ty, v) {               // true once there
    const dx = tx - this.x[i], dy = ty - this.y[i], d = Math.hypot(dx, dy);
    if (this.w.R && d > .3 && !this.up(i)) { const s = Math.min(1, 8 / d), h = this.w.alt(this.x[i] + dx * s, this.y[i] + dy * s) - this.w.alt(this.x[i], this.y[i]), g = h / (d * s); v *= this.w.pace(g); if (g > .02 && this.state[i] <= BITTEN) this.effort(i, v * g); }
    if (this.walls.length && d > .01) {
      const q = this.state[i] === ZOMBIE ? (v + .6) / d : Math.min(1, v / d), b = this.wallOn(this.x[i], this.y[i], this.x[i] + dx * q, this.y[i] + dy * q);
      if (b && this.dives(i, b)) { /* walks through the water */ } else if (b && this.state[i] === ZOMBIE) { this.stuck[i] = Math.min(8, this.stuck[i] + 1); return false; }
      else if (b && !this.lets(i, b)) { this.refuse(i, b); return false; }
      else if (b && this.r() > .12) return false;                     // climbing over takes about eight seconds
    }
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
  person(i) {
    const t = this.t, w = this.w;
    if ((i + t) % 2 === 0) {
      const z = this.see(i, this.hz, this.sight(45), 5);
      if (z >= 0) {
        if (this.aware[i]) { if (!this.walls.length || !this.wallOn(this.x[i], this.y[i], this.x[z], this.y[z]) || ((this.x[z] - this.x[i]) ** 2 + (this.y[z] - this.y[i]) ** 2 < 25 && this.mode[i] !== MAN)) if ((this.mode[i] !== WORK && this.mode[i] !== MAN) || (this.x[z] - this.x[i]) ** 2 + (this.y[z] - this.y[i]) ** 2 < 400) this.alarmed(i, z); }      // calm behind a barricade
        else if (this.mode[i] !== LOOK && this.nerve[i] < t) {
          this.nerve[i] = t + 40;
          if (this.r() * 100 < this.o.curious) { this.mode[i] = LOOK; this.target[i] = z; this.calm[i] = t + 25 + this.r() * 25; this.note(i, 'Sees something strange, goes closer to look'); }
        }
      }
      if (this.loc[i] !== STREET) return;
    }
    if (this.mode[i] === LOOK) return this.look(i);
    if (this.mode[i] === FLEE && this.sneak[i]) { const z = this.target[i]; if (z >= 0 && this.mode[z] === CHASE && this.target[z] === i) this.sneak[i] = 0; }      // heard: run
    if (this.mode[i] === FLEE) {
      if (!this.sneak[i] && (i + t) % 5 === 0) this.emit(this.x[i], this.y[i], 30, 10);
      if (!this.sneak[i]) this.stamina[i] = Math.max(0, this.stamina[i] - 1); this.energy[i] = Math.max(0, this.energy[i] - .02); this.cardio[i] = Math.min(100, this.cardio[i] + .004);
      if (this.walk(i, this.sneak[i] ? 1.1 : this.stamina[i] > 0 ? this.sprint(i) : 1.4 + this.cardio[i] * .006)) {
        const n = this.node[i], z = this.target[i];
        if (w.isGate[n]) return this.goAway(i);
        const far = z < 0 || (this.x[z] - this.x[i]) ** 2 + (this.y[z] - this.y[i]) ** 2 > 100;
        if (far && w.doors[n].length && this.choice[i] !== ESCAPE && this.r() < .35) {       // ducks into the nearest doorway
          const b = this.pick(w.doors[n]);
          if (!this.zIn[b] && (this.bar[b] < 15 || this.admitted(b, i))) { this.errand[i] = 0; return this.enter(i, b, b === this.home[i] ? this.homeUnit[i] : -1); }
        }
        this.away(i, z);
      }
      if (t > this.calm[i]) {
        this.mode[i] = TRAVEL;
        this.node[i] = this.next[i] = this.here(i);
        if (!this.choice[i] || (!this.forced[i] && !this.errand[i] && this.state[i] === HUMAN && this.r() < .15)) this.decide(i); else this.act(i);
      }
      return;
    }
    if (this.mode[i] === PLATFORM) return;
    if (this.mode[i] === WORK) return this.work(i, 1);
    if (this.mode[i] === MAN) return this.guard(i, 1);
    if (this.mode[i] === ROAM) return this.roam(i);
    if (this.aware[i] && this.mode[i] === LINGER) this.act2(i);
    if (this.loc[i] !== STREET) return;
    if (this.mode[i] === LINGER) {
      if (t < this.wait[i]) return;
      this.stroll(i); return;
    }
    if ((i + t) % 4 === 0 && this.aware[i]) {
      if (this.seeks(i) && this.choice[i] !== HOME && this.open(i) > 0) this.join(i, this.see(i, this.hp, 18, 5));
      else {                                                     // gives others, or a revealed bite, a wide berth
        const k = this.see(i, this.hp, 6, 5);
        if (k >= 0 && (this.open(i) === 0 || (this.choice[k] === ISOLATE && this.know[i] & BITE))) { const dx = this.x[i] - this.x[k], dy = this.y[i] - this.y[k], d = Math.hypot(dx, dy) || 1, nx = this.x[i] + dx / d, ny = this.y[i] + dy / d; if (w.open(nx, ny)) { this.x[i] = nx; this.y[i] = ny; } }
      }
    }
    if (this.walk(i, this.speed[i] * (.75 + .0025 * this.energy[i]))) {
      const dn = this.destNode(this.dest[i]);
      if (dn === GATE ? w.isGate[this.node[i]] : this.node[i] === dn) this.arrive(i);
      else if (this.army && this.kind[i] < 3 && w.cutOff(this.node[i], dn)) this.strand(i);
      else this.next[i] = this.onward(i, dn);
    }
  }
  /* What is in front of someone: a 130 degree view up to `range` metres that walls block, plus hearing close by. */
  see(i, head, range, ear) {
    const hunts = this.state[i] === ZOMBIE, x = this.x[i], y = this.y[i], S = 12, hx = Math.cos(this.head[i]), hy = Math.sin(this.head[i]);
    const i0 = Math.max(0, (x - range - this.w.stage.x0) / S | 0), i1 = Math.min(this.gw - 1, (x + range - this.w.stage.x0) / S | 0), j0 = Math.max(0, (y - range - this.w.stage.y0) / S | 0), j1 = Math.min(this.gh - 1, (y + range - this.w.stage.y0) / S | 0);
    let best = -1, bd = range * range;
    for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) for (let o = head[j * this.gw + k]; o >= 0; o = this.link[o]) {
      const dx = this.x[o] - x, dy = this.y[o] - y, d = dx * dx + dy * dy;
      if (d >= bd || this.loc[o] !== STREET || o === i || this.apart(i, o) || (hunts && !this.prey(o))) continue;
      if (d > ear * ear && dx * hx + dy * hy < .42 * Math.sqrt(d)) continue;
      if (this.w.sees(x, y, this.x[o], this.y[o])) { bd = d; best = o; }
    }
    return best;
  }
  sense(i) {                          // the person a zombie goes for: seen ahead, or heard anywhere around
    if (!this.isBlind(i)) { const h = this.see(i, this.hp, this.sight(25), 0); if (h >= 0) return h; }
    const x = this.x[i], y = this.y[i], S = 12, R = 28, i0 = Math.max(0, (x - R - this.w.stage.x0) / S | 0), i1 = Math.min(this.gw - 1, (x + R - this.w.stage.x0) / S | 0), j0 = Math.max(0, (y - R - this.w.stage.y0) / S | 0), j1 = Math.min(this.gh - 1, (y + R - this.w.stage.y0) / S | 0);
    let best = -1, bd = R * R;
    for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) for (let o = this.hp[j * this.gw + k]; o >= 0; o = this.link[o]) {
      const d = (this.x[o] - x) ** 2 + (this.y[o] - y) ** 2;
      if (d >= bd || this.loc[o] !== STREET || !this.prey(o)) continue;
      const r = this.din(o);
      if (d < r * r && (d < r * r / 4 || this.w.sees(x, y, this.x[o], this.y[o]))) { bd = d; best = o; }            // walls halve it
    }
    return best;
  }
  alarmed(i, z) {                     // someone who knows sees a zombie
    const t = this.t; this.saw[i] = t;
    if (!(this.know[i] & SOUND) && this.isBlind(z) && this.r() < .008) this.discover(i, SOUND, 'Notices that a zombie cannot see them');
    if (!this.choice[i]) { this.decide(i); if (this.loc[i] !== STREET) return; }
    if (this.mode[i] === FLEE) { this.target[i] = z; this.calm[i] = t + 20; return; }
    if (this.nerve[i] > t) return;                                // already decided to stand their ground
    if (this.r() * 100 < this.nerves(i)) {
      this.mode[i] = FLEE; this.target[i] = z; this.calm[i] = t + 20; this.stamina[i] = this.wind(i);
      this.sneak[i] = this.know[i] & SOUND && this.isBlind(z) ? 1 : 0;                 // slips away instead of running
      this.node[i] = this.here(i); this.away(i, z);
    } else this.nerve[i] = t + 12;
  }
  realise(i, z, why) { this.note(i, why); this.nerve[i] = 0; this.mode[i] = TRAVEL; this.node[i] = this.next[i] = this.here(i); this.decide(i); if (this.loc[i] === STREET) this.alarmed(i, z); }
  look(i) {                           // does not know: watches from what seems a safe distance
    const z = this.target[i], t = this.t, gone = z < 0 || this.state[z] !== ZOMBIE || this.loc[z] !== STREET;
    if (!gone) {
      const dx = this.x[z] - this.x[i], dy = this.y[z] - this.y[i], d = Math.hypot(dx, dy) || 1, scream = this.noises.slice(-30).find(n => t - n.t < 4 && Math.hypot(n.x - this.x[i], n.y - this.y[i]) < 40);
      this.head[i] = Math.atan2(dy, dx);
      if (scream) return this.realise(i, z, 'Sees someone bitten. Now knows');
      if (d < 5 || (this.mode[z] === CHASE && this.target[z] === i && d < 9)) return this.realise(i, z, 'It comes straight at them. Now knows');
      if (this.r() < .015) return this.realise(i, z, 'Understands what it is. Now knows');
      if (t < this.calm[i]) {
        if (d > 12) this.move(i, this.x[z], this.y[z], this.speed[i]); else if (d < 9) this.move(i, this.x[i] - dx / d * 4, this.y[i] - dy / d * 4, this.speed[i]);
        this.head[i] = Math.atan2(dy, dx); return;
      }
    }
    this.mode[i] = TRAVEL; this.nerve[i] = t + 60; this.node[i] = this.next[i] = this.here(i);      // shrugs and walks on
  }
  roam(i) {                           // fighters hunt, warners go door to door
    const c = this.choice[i], w = this.w;
    if (c === WARN && this.wait[i] > this.t) return;
    if (c === FIGHT) {
      const z = this.find(this.hz, this.x[i], this.y[i], 30);
      if (z >= 0) {
        this.saw[i] = this.t; this.node[i] = this.next[i] = this.here(i);
        if ((this.x[z] - this.x[i]) ** 2 + (this.y[z] - this.y[i]) ** 2 > 3) this.move(i, this.x[z], this.y[z], 1.9);
        else if (this.r() < .025 * this.o.kill / 100) { if (this.strike(z)) this.note(i, 'Kills a zombie'); }
        return;
      }
    }
    if (!this.walk(i, c === WARN ? 1.9 : this.speed[i])) return;
    if (c === WARN) {
      this.knockRound(i, this.node[i]);
      for (let k = this.hp[this.bucket(this.x[i], this.y[i])]; k >= 0; k = this.link[k]) if (k !== i && this.loc[k] === STREET) this.hear(k, .25, i);
      if (this.knocks[i] > 14 && !this.forced[i]) return this.decide(i);
    }
    this.next[i] = this.roamNext(i);
  }
  stroll(i) {                         // on to another nearby bench, view or shop window
    let best = -1, bd = Infinity;
    for (let k = 0; k < 6; k++) { const l = this.sun[this.w.zone[this.node[i]]]; if (!l.length) break; const s = this.pick(l), n = -10 - s, d = (this.w.nx[n] - this.x[i]) ** 2 + (this.w.ny[n] - this.y[i]) ** 2; if (n !== this.node[i] && d < bd) { bd = d; best = s; } }
    if (bd < 150 * 150) { this.dest[i] = best; this.mode[i] = TRAVEL; } else this.wait[i] = this.t + 60 + this.r() * 120;
  }
  anyNext(i) { const v = this.node[i], w = this.w, a = w.off[v]; return w.to[a + (this.r() * (w.off[v + 1] - a) | 0)]; }
  away(i, z) {                        // runs from every zombie nearby, preferably towards where they want to be
    const v = this.node[i], w = this.w, near = [], X = this.x[i], Y = this.y[i];
    const a0 = Math.max(0, (X - 36 - w.stage.x0) / 12 | 0), a1 = Math.min(this.gw - 1, (X + 36 - w.stage.x0) / 12 | 0), b0 = Math.max(0, (Y - 36 - w.stage.y0) / 12 | 0), b1 = Math.min(this.gh - 1, (Y + 36 - w.stage.y0) / 12 | 0);
    for (let b = b0; b <= b1 && near.length < 12; b++) for (let a = a0; a <= a1 && near.length < 12; a++) for (let o = this.hz[b * this.gw + a]; o >= 0 && near.length < 12; o = this.link[o]) near.push(o);
    if (z >= 0 && !near.includes(z)) near.push(z);
    const gap = n => { let m = 45; for (const o of near) m = Math.min(m, Math.hypot(w.nx[n] - this.x[o], w.ny[n] - this.y[o])); return m; };
    const c = this.choice[i], goal = c === ESCAPE ? GATE : this.errand[i] === 2 && this.back[i] >= 0 ? this.destNode(this.back[i]) : this.home[i] >= 0 && c !== HIDE ? this.destNode(this.home[i]) : null;
    const via = goal === null ? -1 : w.step(v, goal);
    let best = v, bs = -Infinity;
    for (let e = w.off[v]; e < w.off[v + 1]; e++) {
      const n = w.to[e]; let on = 0;
      for (let f = w.off[n]; f < w.off[n + 1]; f++) if (w.to[f] !== v) on = Math.max(on, gap(w.to[f]));
      const mx = (w.nx[n] + X) / 2, my = (w.ny[n] + Y) / 2;
      const bar = this.walls.length ? this.wallOn(X, Y, w.nx[n], w.ny[n]) : null;
      let sc = (bar ? this.lets(i, bar) ? 10 : -60 : 0) + gap(n) + .7 * on + (n === via ? 8 : 0) - (n === this.step1[i] ? 3 : 0) + this.r() * 2;
      for (const o of near) if (Math.hypot(mx - this.x[o], my - this.y[o]) < 4) { sc -= 30; break; }
      if (sc > bs) { bs = sc; best = n; }
    }
    this.next[i] = best;
  }
  zombie(i) {
    const t = this.t, w = this.w;
    const busy = this.wait[i] > t;                     // feeding, stunned or standing still
    if (busy && this.mode[i] !== WANDER) return;
    const L = this.leadBy[i], led = L >= 0 && this.state[L] === ZOMBIE && this.loc[L] === STREET && this.fine[L] === 1 && this.stuck[i] < 6;
    if (led) {                                         // inside a horde: goes along with it
      if (this.mode[L] === CHASE) { this.mode[i] = CHASE; this.target[i] = this.target[L]; this.calm[i] = this.calm[L]; this.wait[i] = 0; this.stim[i] = t; }
      else { this.mode[i] = WANDER; this.target[i] = -1; this.wait[i] = this.wait[L]; return; }
    } else if ((i + t) % 3 === 0) {
      const h = this.sense(i);
      if (h >= 0) { this.target[i] = h; this.mode[i] = CHASE; this.wait[i] = 0; this.calm[i] = t + (this.isBlind(i) ? 5 : 12); this.stim[i] = t; const F = this.flockOf[i]; if (F >= 0 && F !== i && this.mode[F] !== CHASE && this.packs.has(F) && this.state[F] === ZOMBIE && this.loc[F] === STREET && !(this.walls.length && this.wallOn(this.x[F], this.y[F], this.x[h], this.y[h]))) { this.mode[F] = CHASE; this.target[F] = h; this.calm[F] = this.calm[i]; this.wait[F] = 0; } }      // one on the outside has found somebody: the horde follows
      else if (busy) { if (this.wait[i] - t > 45 && this.aV[this.cell(this.x[i], this.y[i])] > 0) this.wait[i] = t; return; }
    } else if (busy) return;
    if (this.mode[i] === CHASE) {
      const h = this.target[i];
      if (h < 0 || this.loc[h] !== STREET || !this.prey(h) || t > this.calm[i] || this.stuck[i] > 6) {
        this.mode[i] = WANDER; this.target[i] = -1; this.stuck[i] = 0;
        this.node[i] = this.next[i] = this.step1[i] = this.nodeNear(i);
        return;
      }
      this.move(i, this.x[h], this.y[h], this.chaseSpeed(i) * (.85 + this.speed[i] * .11));
      if ((this.x[h] - this.x[i]) ** 2 + (this.y[h] - this.y[i]) ** 2 < 2.6 && this.r() < .4 && !(this.walls.length && this.wallOn(this.x[i], this.y[i], this.x[h], this.y[h]))) {
        if (!this.attack(i, h, false) && this.state[i] === ZOMBIE && this.kind[h] < 3) {
          if (this.bold(h)) { if (this.mode[h] !== MAN) this.act(h); return; }
          this.mode[h] = FLEE; this.sneak[h] = 0; this.aware[h] = 1; this.plan[h] = null; this.target[h] = i; this.calm[h] = t + 20;
          this.node[h] = this.here(h); this.away(h, i);
        }
      }
      return;
    }
    if (this.walk(i, .55 + this.speed[i] * .3)) {
      const P = this.packs.size ? this.packs.get(i) : undefined, pack = P && P.filter(z => z === i || (this.leadBy[z] === i && this.state[z] === ZOMBIE && this.loc[z] === STREET && this.fine[z]));
      if (!pack || pack.length < 3) { this.zNode(i); return; }
      const n = this.node[i]; if (w.doors[n].length) { this.raid(n, pack); if (pack[0] !== i) return; } this.zNode(i, true);
    }
    else if (this.stuck[i] >= 8 && this.walls.length && this.wallOn(this.x[i], this.y[i], w.nx[this.next[i]], w.ny[this.next[i]])) { this.node[i] = this.next[i] = this.step1[i] = this.nodeNear(i); this.stuck[i] = 0; }
  }
  officer(i) {
    const t = this.t, w = this.w;
    if (this.wait[i] > t) return;
    const gun = this.gun(i), z = this.mark1(i), near = z >= 0 ? (this.x[z] - this.x[i]) ** 2 + (this.y[z] - this.y[i]) ** 2 : 1e9;
    if (z >= 0 && (gun || near < 49)) {
      if (gun) this.shot(i, z);
      if ((gun || near < 9) && this.r() < this.aim(i)) this.strike(z);
      if ((this.x[z] - this.x[i]) ** 2 + (this.y[z] - this.y[i]) ** 2 < 49 && !(this.walls.length && this.wallOn(this.x[i], this.y[i], this.x[z], this.y[z]))) {
        const ax = this.x[i] - this.x[z], ay = this.y[i] - this.y[z], l = Math.hypot(ax, ay) || 1;
        this.move(i, this.x[i] + ax / l * 5, this.y[i] + ay / l * 5, 1.9);       // backs off
        this.node[i] = this.next[i] = this.here(i);
      }
      return;
    }
    if (this.posted(i)) return this.guard(i, 1);
    if (this.walk(i, this.speed[i])) { this.hunt(i); this.next[i] = w.step(this.node[i], this.dest[i]); }
  }

  /* ---------------- figures ---------------- */
  tally() {
    let know = 0, inZone = 0, gone = 0, out = 0, hungry = 0, police = 0;
    for (let i = 0; i < this.people; i++) if (this.state[i] === HUMAN && this.townOpen[this.homeTown[i]]) {      // only what is on the map
      if (this.loc[i] === AWAY) gone++; else { inZone++; if (this.loc[i] === STREET) out++; if (this.hunger[i] > 2) hungry++; if (this.aware[i]) know++; }
    }
    if (this.marks.has('police')) for (let i = this.people; i < this.people + this.cops; i++) if (this.state[i] <= BITTEN && this.loc[i] === STREET) police++;
    let shelves = 0; for (const b of this.larders) shelves += this.shelf(b);
    return { t: this.t, safe: inZone, street: out, away: gone, bitten: this.count[BITTEN], zombies: this.count[ZOMBIE], rotted: this.rotted, wasted: this.wasted, feuds: this.feuds, dead: this.count[DEAD] - this.starved - this.killed, killed: this.killed, lethal: this.lethality(), starved: this.starved, know, hungry, shelves: Math.round(shelves), police, out: this.out.car + this.out.train + this.out.foot };
  }
  facts() {                           // how many healthy people in the area know each thing
    const n = [0, 0, 0, 0];
    for (let i = 0; i < this.people; i++) if (this.state[i] === HUMAN && this.loc[i] !== AWAY) { if (this.aware[i]) n[0]++; if (this.know[i] & BITE) n[1]++; if (this.know[i] & SOUND) n[2]++; if (this.know[i] & CROWD) n[3]++; }
    return n;
  }
  byHeight() {                        // residents still healthy in the city, by the height of their home: [name, healthy, all]
    const T = [['Below 20 m', 20], ['20 to 60 m', 60], ['60 to 150 m', 150], ['Above 150 m', 1e9]].map(([n, h]) => [n, 0, 0, h]), B = this.w.d.buildings;
    if (!this.floor) this.floor = Uint8Array.from(B, b => { const h = this.w.alt(b.d[1], b.d[2]); return T.findIndex(t => h < t[3]); });
    for (let i = 0; i < this.residents; i++) if (this.home[i] >= 0 && this.townOpen[this.homeTown[i]]) { const t = T[this.floor[this.home[i]]]; t[2]++; if (this.state[i] === HUMAN && this.loc[i] !== AWAY) t[1]++; }
    return T;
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
    if (this.marks.has('turn') && !h.zombies && !h.bitten) this.once('over', 'mark', 'No zombie left in the city');
    if (h.zombies > h.safe && h.zombies > 50) this.once('major', 'mark', 'Zombies outnumber the living');
    if (h.zombies && !h.safe) this.once('empty', 'mark', 'Nobody alive is left in the city');
    if (h.zombies && h.shelves < 300) this.once('shelves', 'mark', 'Shop shelves are empty');
  }
}
const core = n => Math.max(0, 1 - (3.46 * Math.sqrt(n) - 3) / n);            // share of a crowd of n that is not on its outside
const DETOUR = .4, LOSE = 12;            // coarse level: share of moves spent running away, seconds lost after a struggle
const CATCH = .03;                     // coarse level: chance per second and zombie of being caught, fitted to the detailed level (tests/compare.js)

const World = (typeof module !== 'undefined' && module.exports ? require('./world.js') : root.ZWorld).World;
const api = { World, Sim, DEFAULTS, DAY, HUMAN, BITTEN, ZOMBIE, DEAD, INSIDE, STREET, AWAY, TRAVEL, LINGER, FLEE, DOWN, WANDER, CHASE, PATROL, ROAM, LOOK, WORK, BLOCK, PLATFORM, MAN, GUARD, ESCAPE, HIDE, GATE, VEHICLE, CHOICES, FACTS, BITE, SOUND, CROWD, FOODWAYS, ROAD: (typeof module !== 'undefined' && module.exports ? require('./world.js') : root.ZWorld).ROAD };
if (typeof module !== 'undefined' && module.exports) { module.exports = api; require('./traffic.js'); require('./transit.js'); require('./army.js'); require('./command.js'); require('./boats.js'); require('./care.js'); require('./regions.js'); } else root.ZSim = api;
})(typeof self !== 'undefined' ? self : this);
