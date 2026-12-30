// node tests/care.js [part=fetch|turn|wall|add|save|places]: firefighters, hospitals, people the viewer adds, names, places to find
const fs = require('fs'), path = require('path'), assert = require('assert'), Z = require('../js/sim.js'), SPOTS = require('../js/spots.js'), part = (process.argv.find(a => a.startsWith('part=')) || '').slice(5);
const maps = {}, map = id => maps[id] || (maps[id] = new Z.World(JSON.parse(fs.readFileSync(path.join(__dirname, '..', Z.PLACES[id].file)))));
const make = (id, o) => { const w = map(id); w.setStage(0, 40); const s = new Z.Sim(w, { seed: 6, density: 5, start: 'none', ...o, ...w.place.opts }); new Z.Regions(s).attach(s); return s; }, run = (s, t) => { while (s.t < t) s.step(); }, on = k => !part || part === k;
const books = s => { const c = [0, 0, 0, 0]; for (let i = 0; i < s.N; i++) { c[s.state[i]]++; if (s.loc[i] === Z.STREET) assert.equal(s.street[s.slot[i]], i); if (s.loc[i] === Z.INSIDE) assert.equal(s.inside[s.bld[i]][s.slot[i]], i); if (s.rig.has(i) && s.loc[i] !== Z.VEHICLE) assert.equal(s.rig.get(i).state, 'load', 'out of the engine only at the patient'); } assert.deepEqual(c, s.count);
  for (const T of s.trucks) { if (T.state === 'none') assert(!T.crew.length && !T.sick.length); if (T.state !== 'load') for (const i of [...T.crew, ...T.sick]) assert(s.rig.get(i) === T && s.loc[i] === Z.VEHICLE, 'on board'); assert(Number.isFinite(T.x) && Number.isFinite(T.y)); } };
const inside = (s, k = 0) => { for (let i = 0, n = 0; i < s.residents; i++) if (s.kind[i] === 0 && s.state[i] === 0 && s.loc[i] === Z.INSIDE && s.townOn[s.homeTown[i]] && !s.w.wards.has(s.bld[i]) && n++ === k) return i; };
const ill = (s, i, late, c = Z.CHOICES.findIndex(x => /isolate|alone/i.test(x))) => { s.infect(i); s.turnAt[i] = s.t + late; s.choice[i] = c; s.forced[i] = 1; return i; };
if (on('fetch')) for (const id of ['nice', 'cannes', 'menton', 'grasse']) {
  const s = make(id); assert(s.w.hospitals.length && s.w.firehouses.length); run(s, 8400); const i = ill(s, inside(s, 40), 6 * 3600); let seen = 0; while (s.t < 8400 + 5400 && !s.fetched) { s.step(); if (s.rig.has(i)) seen++; }
  assert(s.fetched === 1 && seen && s.loc[i] === Z.INSIDE && s.w.wards.has(s.bld[i]), id + ': taken to hospital'); books(s); assert(s.posts.some(p => p.who === 'Firefighters')); const min = Math.round((s.t - 8400) / 60);
  run(s, s.t + 3600); books(s); assert(s.trucks.filter(T => T.state === 'idle').length >= 1, 'back at the station'); console.log(id, 'fetched after', min, 'min to', s.w.d.buildings[s.bld[i]].n);
}
if (on('turn')) {
  const s = make('nice', { lethal: 0, kill: 0 }); run(s, 8400); const i = ill(s, inside(s, 40), 6 * 3600); while (!(s.rig.has(i) && s.loc[i] === Z.VEHICLE)) { s.step(); assert(s.t < 14000); } const T = s.rig.get(i), crew = T.crew.slice(); s.turnAt[i] = s.t + 60; run(s, s.t + 180);
  assert(s.state[i] === 2 && T.state === 'none' && crew.every(k => s.loc[k] !== Z.VEHICLE), 'turns on board: everyone out'); books(s);
  const h = make('nice', { lethal: 0, kill: 0 }); run(h, 8400); const j = ill(h, inside(h, 40), 6 * 3600); while (!h.fetched) h.step(); const b = h.bld[j]; h.turnAt[j] = h.t + 60; run(h, h.t + 3 * 3600); books(h); assert(h.bites > 3, 'the hospital becomes a cluster: ' + h.bites);
  const hide = make('nice'); run(hide, 8400); ill(hide, inside(hide, 40), 6 * 3600, Z.CHOICES.findIndex(x => /hide the bite/i.test(x))); run(hide, 12000); assert.equal(hide.rang.size, 0, 'whoever hides the bite does not call');
  const no = make('nice'); run(no, 8400); no.order('fire-stop'); ill(no, inside(no, 40), 6 * 3600); run(no, 12000); assert.equal(no.fetched, 0); no.order('fire-run'); run(no, 16000); assert.equal(no.fetched, 1, 'goes out again'); console.log('turn ok, bitten around the hospital', h.bites);
}
if (on('wall')) {                      // a fire engine never crosses a barricade
  const s = make('nice', { lethal: 0 }), w = s.w; run(s, 8400); const i = ill(s, inside(s, 40), 9 * 3600); while (!s.trucks.some(T => T.state === 'out')) s.step(); const T = s.trucks.find(T => T.state === 'out'), P = T.path, n = P.length; let site = null, k = 2;
  for (; k < n - 2 && !site; k++) site = w.sites.find(q => (q.from === P[k] && q.to === P[k + 1]) || (q.to === P[k] && q.from === P[k + 1])) || null; if (!site) site = w.bar(P[n >> 1], P[(n >> 1) + 1], 12);
  s.addWall({ site, x: site.x, y: site.y, ax: site.ax, ay: site.ay, bx: site.bx, by: site.by, h: site.h, s: 100, t: s.t, z: 0, d: 0, hit: 0, done: true }); const end = s.t + 7200; while (s.t < end && !s.fetched) { s.step(); if (T.path) for (let q = s.truckAt(T, s.t)[4]; q + 1 < T.path.length; q++) assert(!s.blockedRoad(T.path[q], T.path[q + 1]) || s.t % 60, 'way round'); }
  books(s); console.log('wall ok, fetched', s.fetched);
}
if (on('add')) {
  const s = make('nice'), w = s.w, N = s.N; run(s, 8400); const n0 = s.careFacts().places, room0 = s.spare(); assert(n0 > 20); const [x, y] = [w.starts[0].x, w.starts[0].y], q = s.addPeople(x, y, -1, 10); assert.equal(q.length, 10); assert.equal(s.spare(), room0, 'never more people than at the start');
  for (const [i, b] of q) { assert(Math.hypot(s.x[i] - x, s.y[i] - y) < 200, 'where asked'); assert(s.home[i] === b && s.gPeople[s.grp[i]].includes(i) && s.state[i] === 0 && s.loc[i] === Z.STREET); }
  const one = s.addPeople(x, y, s.gHome[50], 1, '  Zoé   Martin '); assert.equal(one.length, 1); assert.equal(s.name[one[0][0]], 'Zoé Martin'); assert(s.diaries.has(one[0][0]) && s.bld[one[0][0]] === s.gHome[50] && s.home[one[0][0]] === s.gHome[50]);
  assert.equal(s.rename(3, '<b>x</b>'.repeat(9)).length, 40); assert.equal(s.rename(3, '   '), false); assert.equal(s.addPeople(1e6, 1e6, -1, 1), 'nowhere'); run(s, s.t + 6 * 3600); books(s); assert(q.filter(([i]) => s.loc[i] === Z.INSIDE && s.bld[i] === s.home[i]).length > 6, 'they go home');
  let all = 21, r; while (Array.isArray(r = s.addPeople(x, y, -1, 1000))) all += r.length; assert.equal(r, 'full'); assert.equal(s.N, N); books(s); s.order('alarm'); run(s, s.t + 7200); books(s); console.log('add ok, room for', n0, 'at 08:20, in all', all);
}
if (on('save')) {
  const s = make('nice', { incubation: 240, lethal: 0 }); run(s, 8400); s.rename(7, 'Someone Else'); const q = s.addPeople(s.w.starts[0].x, s.w.starts[0].y, -1, 5); ill(s, inside(s, 40), 4 * 3600); while (!s.trucks.some(T => T.state === 'ride')) s.step(); const o = structuredClone(s.save()), go = s => { run(s, s.t + 20 * 3600); books(s); return [s.count.join(), s.fetched, s.bites].join(); };
  const back = () => { const c = make('nice', { incubation: 240, lethal: 0 }); assert(c.load(structuredClone(o))); return c; }, c = back(); books(c); assert.equal(c.name[7], 'Someone Else'); for (const [i, b] of q) assert(c.home[i] === b && c.gPeople[c.grp[i]].includes(i)); const T = c.trucks.find(T => T.state === 'ride'); assert(T.crew.every(i => c.rig.get(i) === T)); assert.equal(go(c), go(back()), 'the same twice');
  const old = structuredClone(o); for (const k of ['trucks', 'calls', 'rang', 'rig', 'fetched', 'lostH', 'named', 'settlers', 'added', 'crewsLost', 'noFire']) delete old[k]; for (const i of o.rig.keys()) old.loc[i] = Z.AWAY; const e = make('nice', { incubation: 240, lethal: 0 }); assert(e.load(old), 'a run from before the firefighters'); run(e, e.t + 7200); console.log('save ok', c.count.join());
}
if (on('places')) for (const id in SPOTS) { const w = map(id), S = SPOTS[id], [x0, y0, x1, y1] = w.d.zone; assert(S.places.length > 300); for (const [n, x, y] of [...S.places, ...S.care, ...S.fire]) assert(n && x > x0 - 100 && x < x1 + 100 && y > y0 - 100 && y < y1 + 100, n); console.log(id, S.places.length, 'places'); }
