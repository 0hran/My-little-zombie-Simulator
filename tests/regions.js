// node tests/regions.js [part=counts|move|start]: the simplified regions, and going from one region to another
const fs = require('fs'), path = require('path'), assert = require('assert'), Z = require('../js/sim.js'), part = (process.argv.find(a => a.startsWith('part=')) || '').slice(5);
const maps = {}, map = id => maps[id] || (maps[id] = new Z.World(JSON.parse(fs.readFileSync(path.join(__dirname, '..', Z.PLACES[id].file)))));
const make = (id, o) => { const w = map(id); w.setStage(0, 40); return new Z.Sim(w, { seed: 6, density: 5, start: 'none', ...o, ...w.place.opts }); };
const n = s => [s.count[0], s.count[1], s.count[2], s.count[3]];
function books(s) {
  const c = [0, 0, 0, 0]; let inn = 0; for (let i = 0; i < s.N; i++) { c[s.state[i]]++; if (s.loc[i] === Z.STREET) assert.equal(s.street[s.slot[i]], i, 'street list'); if (s.loc[i] === Z.INSIDE) assert.equal(s.inside[s.bld[i]][s.slot[i]], i, 'building list'); if (s.state[i] === Z.ZOMBIE && s.loc[i] === Z.INSIDE) inn++; }
  assert.deepEqual(c, s.count, 'state counts'); assert.equal(inn, s.zInAll, 'zombies indoors');
}
const sound = q => { assert.equal(q.S + q.B + q.Z + q.K + q.D + q.F + q.L, q.N, q.id + ': everybody is counted once'); for (const k of ['S', 'B', 'Z', 'K', 'D', 'F', 'L']) assert(q[k] >= 0 && Number.isInteger(q[k]), q.id + ' ' + k + ' ' + q[k]); };
const run = (s, t) => { while (s.t < t) s.step(); };
if (!part || part === 'counts') {
  const s = make('menton'), g = new Z.Regions(s).attach(s), q = g.all.nice; assert(!g.begun);
  for (const id in g.all) { sound(g.all[id]); assert(g.all[id].N <= Z.PLACES.nice.folk, 'no region holds more people than Nice'); }
  s.t = 600; g.tick(s); assert.equal(q.Z + q.B + g.all.cannes.Z, 0, 'nothing happens without a case');
  q.Z = 1; q.N++; q.bites = 1; q.first = s.t; let last = 0; for (let k = 0; k < 144 * 60; k++) { s.t += 600; s.count[Z.ZOMBIE] = 0; g.tick(s); sound(q); assert(q.bites >= last); last = q.bites; }
  assert(q.bites > 500 && q.alarmAt < 3 * Z.DAY && q.closed === q.bites >= 500, 'an outbreak'); assert(s.posts.some(p => p.who === 'Other regions' && /^Nice: /.test(p.text)), 'the feed says so'); assert(q.hist.length > 1400);
  const again = make('menton'), h = new Z.Regions(again).attach(again); h.all.nice.Z = 1; h.all.nice.N++; h.all.nice.bites = 1; again.t = 600; h.tick(again); const kept = Z.Regions.from(structuredClone(h.save()), again); assert.equal(kept.r(), h.r(), 'saved with its dice'); assert.deepEqual(kept.all, h.all);
  console.log('counts ok:', Object.values(g.all).map(q => `${q.id} ${q.bites}/${q.Z}`).join(', '));
}
if (!part || part === 'move') {
  const a = make('nice', { seed: 8 }); new Z.Regions(a).attach(a); run(a, 8400); a.begin('massena'); run(a, 6 * 3600); const g = a.reg, bites = a.bites, was = n(a), gone = a.starved + a.killed; assert(was[2] > 20, 'zombies in Nice: ' + was);
  g.road.push({ to: 'menton', from: 'nice', at: a.t, by: 'train' }, { to: 'menton', from: 'nice', at: a.t, by: 'foot' }, { to: 'menton', from: 'nice', at: a.t, by: 'foot' });
  g.fold(a); sound(g.all.nice); const t = a.t; const b = make('menton'); g.move(b); books(b);
  assert.equal(b.t, t, 'the same clock'); assert.equal(b.count[2], g.all.menton.Z); assert.equal(b.count[1], g.all.menton.B); assert(b.zero >= 0 && b.foreign); assert(b.posts.length >= a.posts.length);
  run(b, t + 2 * 3600); books(b); sound(g.all.nice); assert(g.all.nice.bites >= bites, 'Nice goes on'); const w = b.w, m = [...Array(b.N).keys()].filter(i => b.state[i] === 2);
  const saved = structuredClone(b.save()), back = () => { const c = make('menton'); assert(c.load(structuredClone(saved))); assert.deepEqual(c.reg.all, g.all); for (let k = 0; k < 40; k++) c.step(); return c; }, c = back(), e = back(); assert.deepEqual(n(c), n(e), 'goes on the same after saving'); assert.deepEqual(c.reg.save(), e.reg.save());
  // and back: as many as the numbers say, near where they were
  const N = b.reg.all.nice; b.reg.fold(b); const d = make('nice'), z = N.Z, B = N.B, S = N.S; b.reg.move(d); books(d); assert.equal(d.count[2], z); assert.equal(d.count[1], B); assert.equal(d.count[3], N.K + N.D + N.F); assert.equal(d.onMap() - d.count[1] - z - N.K - N.D - N.F - N.L, S + d.onMap() - N.N, 'nobody is lost'); assert(d.panic && d.t > t); const t2 = d.t; run(d, t2 + 7200); books(d); assert(d.history.length > 5 && d.history.every((h, k, l) => !k || h.t >= l[k - 1].t), 'one timeline');
  // a small outbreak is found again where it was, not across the region
  const g1 = make('menton', { density: 25, seed: 7 }); new Z.Regions(g1).attach(g1); run(g1, 8400); g1.begin('station'); while (g1.count[2] < 20 && g1.t < 4 * 3600) g1.step(); const [mx, my] = [g1.w.starts[1].x, g1.w.starts[1].y]; g1.reg.fold(g1); const f = make('menton', { density: 25 }); g1.reg.move(f); books(f); const D = []; for (let i = 0; i < f.N; i++) if (f.state[i] === 2) D.push(Math.hypot(f.x[i] - mx, f.y[i] - my)); D.sort((x, y) => x - y); assert(D.length >= 10 && D[D.length * .9 | 0] < 3000, 'zombies near Monaco station: ' + D.map(Math.round));
  console.log('move ok:', was.join('/'), '->', n(b).join('/'), 'zombies', m.length, '->', n(d).join('/'));
}
if (!part || part === 'start') for (const id of ['cannes', 'grasse', 'menton']) {
  const s = make(id); new Z.Regions(s).attach(s); run(s, 8400); assert(s.begin(s.w.starts.at(-1).id)); run(s, 5 * 3600); books(s); assert(s.bites >= 0); s.order('close'); assert(s.army && s.w.ring.every(([a]) => !s.w.isGate[a]), 'the roads out are closed'); assert(s.w.cutOff(s.node[0], -2), 'no way out by road'); run(s, 7 * 3600); books(s);
  for (const [a, b, c] of s.w.boats) { const x = s.wallOn(s.w.nx[b], s.w.ny[b], s.w.nx[c], s.w.ny[c]) || s.walls.find(q => q.boat); assert(x && x.boat, 'a boat stands between zombies and the islands'); }
  if (id === 'cannes') { const isle = s.w.ferries().map(l => l.at(-1)); assert(isle.every(v => s.w.doors.length > v)); }
  console.log(id, 'ok', n(s).join('/'), 'bites', s.bites, 'on the road', s.reg.road.length);
}
