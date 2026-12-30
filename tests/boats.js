// node tests/boats.js [part=lines|ports|rescue|swim]: ferries, yachts, the rescue from the beaches, zombies under water
const fs = require('fs'), path = require('path'), assert = require('assert'), Z = require('../js/sim.js'), part = (process.argv.find(a => a.startsWith('part=')) || '').slice(5);
const maps = {}, map = id => maps[id] || (maps[id] = new Z.World(JSON.parse(fs.readFileSync(path.join(__dirname, '..', Z.PLACES[id].file)))));
const make = (id, o) => { const w = map(id); w.setStage(0, 40); const s = new Z.Sim(w, { seed: 6, density: 5, start: 'none', ...o, ...w.place.opts }); new Z.Regions(s).attach(s); return s; }, run = (s, t) => { while (s.t < t) s.step(); };
const books = s => { const c = [0, 0, 0, 0]; for (let i = 0; i < s.N; i++) { c[s.state[i]]++; if (s.loc[i] === Z.STREET) assert.equal(s.street[s.slot[i]], i); if (s.loc[i] === Z.INSIDE) assert.equal(s.inside[s.bld[i]][s.slot[i]], i); } assert.deepEqual(c, s.count); };
const on = k => !part || part === k;
if (on('lines')) for (const id of ['nice', 'cannes', 'menton', 'grasse']) {
  const w = map(id), L = w.lines.filter(l => l.kind > 1); if (id === 'grasse') { assert(!L.length && !w.quays.length); continue; }
  assert.equal(L.filter(l => l.kind === 2).length, 2); for (const q of [...w.quays, ...w.beaches]) { const d = Math.hypot(w.nx[q.node] - q.x, w.ny[q.node] - q.y); assert(d < 250, `${q.name}: ${d} m from the street`); assert(!w.wet[q.node]); } for (const l of L) assert(l.len > 300 && l.stops.every(s => s.s <= l.len + 1), l.name);
  console.log(id, 'lines ok', w.quays.map(q => q.name + ' ' + Math.round(Math.hypot(w.nx[q.node] - q.x, w.ny[q.node] - q.y))).join(', '), '|', w.beaches.map(q => q.name + ' ' + Math.round(Math.hypot(w.nx[q.node] - q.x, w.ny[q.node] - q.y))).join(', '));
}
if (on('ports')) {
  const s = make('nice', { lethal: 0, seed: 8 }); run(s, 8400); s.begin('massena'); run(s, 4 * 3600); if (!s.panic) s.order('alarm'); const p = s.stations.find(q => q.name === 'Port of Nice'), b0 = p.boats; assert(b0 > 5); let most = 0; const seen = new Set();
  while (s.t < 8 * 3600) { s.step(); most = Math.max(most, p.wait.length); for (const v of s.trams) seen.add(s.w.lines[v.l].kind); } books(s); assert(most > 0, 'people gather at the port'); assert(s.out.boat > 0, 'some get away'); assert(p.boats < b0, 'yachts leave'); assert(seen.has(2) && seen.has(3), 'ferries and yachts');
  s.order('boats-stop'); const n = s.sailed, q = p.boats; run(s, s.t + 3600); assert.equal(p.boats, q, 'no yacht leaves after the order'); assert.equal(p.wait.filter(i => s.mode[i] === Z.PLATFORM && s.loc[i] === Z.STREET).length, 0, 'nobody waits for nothing');
  // someone turns on a ferry that has left: it arrives elsewhere with zombies
  s.order('boats-run'); const l = s.w.lines.find(l => l.kind === 2 && l.to === 'menton'), v = { l: l.id, k: 1, riders: [], zeds: [], sick: false, end: 0, room: 40, s0: l.stops[0].s, s1: l.len, t0: s.t, t1: s.t + 1500 }; s.trams.push(v); const who = []; for (let i = 0; who.length < 12; i++) if (s.state[i] === 0 && s.loc[i] === Z.INSIDE && s.atHome(i)) { who.push(i); s.board(i, v, 99); s.aware[i] = 1; }
  const road = s.reg.road.length, all = s.reg.all.menton.bites; s.setState(who[0], Z.BITTEN); s.turnAt[who[0]] = s.t + 60; run(s, s.t + 5 * 3600); books(s); assert(s.reg.road.length > road || s.reg.all.menton.bites > all, 'the infection sails to Monaco');
  console.log('ports ok: at most', most, 'waiting,', s.out.boat, 'left by boat,', b0 - q, 'of', b0, 'yachts gone');
}
if (on('rescue')) {
  const s = make('nice', { rescue: 1 }); run(s, 8400); s.begin('massena'); run(s, 4 * 3600); s.order('alarm'); if (!s.count[2]) s.infect([...Array(s.residents).keys()].find(i => s.state[i] === 0 && s.loc[i] === Z.INSIDE)); run(s, 8 * 3600); assert(s.saving === null); let k = 0; while (!s.saving && s.t < 3 * Z.DAY) { s.step(); if (!(s.count[1] + s.count[2])) { for (let i = 0; i < s.residents; i++) if (s.state[i] === 0 && s.loc[i] === Z.INSIDE) { s.infect(i); break; } } } assert(s.saving, 'starts by itself'); assert(s.t - s.firstAt >= Z.DAY && s.t - s.firstAt < 2.1 * Z.DAY);
  const go = new Set(), t0 = s.t; let most = 0; while (s.t < t0 + 6 * 3600) { s.step(); const B = s.stations.filter(q => q.port === 2); for (const q of B) { for (const i of q.wait) go.add(i); most = Math.max(most, q.wait.length); } } books(s);
  assert(go.size > 20, 'people gather on the beach: ' + go.size); let low = 0; for (const i of go) if (s.trust0[i] < 30) low++; assert(low < go.size * .1, `the distrustful stay at home: ${low} of ${go.size}`); assert(s.out.rescued > 0, 'some are rescued');
  const saved = structuredClone(s.save()), c = make('nice', { rescue: 1 }); assert(c.load(saved)); run(c, c.t + 1800); books(c); assert(c.out.rescued >= s.out.rescued); s.order('rescue-off'); run(s, s.t + 1800); assert(!s.stations.some(q => q.port === 2 && q.wait.length)); books(s);
  console.log('rescue ok: day', (t0 / Z.DAY).toFixed(2), 'gathered', go.size, 'at most', most, 'rescued', s.out.rescued);
}
if (on('swim')) for (const swim of [false, true]) {
  const s = make('cannes', { seed: 3, swim, kill: 0, police: 0, soldiers: 0, lie: 0, starve: 0 }); run(s, 8400); const w = s.w, [a, b] = w.boats[0]; let z = -1; const Q = []; for (let i = 0; i < s.residents && Q.length < 40; i++) if (s.loc[i] === Z.INSIDE && s.state[i] === 0) { Q.push(i); s.goOut(i, a, w.nx[a], w.ny[a]); s.rise(i); } s.mark0(Q[0]);
  let wet = 0; const end = s.t + 2 * 3600; while (s.t < end) { s.step(); for (const i of Q) if (s.state[i] === 2 && s.loc[i] === Z.STREET && w.wet[s.node[i]]) wet++; } console.log('swim', swim, 'zombies on the sea bed', wet); assert(swim ? wet > 0 : wet === 0); books(s);
}
