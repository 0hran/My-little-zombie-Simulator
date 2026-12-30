// node tests/check.js [seeds...]: checks that the books balance, in both levels of detail, and that key rules hold
const fs = require('fs'), path = require('path'), assert = require('assert');
const Z = require('../js/sim.js');
const world = new Z.World(JSON.parse(fs.readFileSync(path.join(__dirname, '../data/nice.json'))));
const seeds = process.argv.slice(2).filter(a => !a.includes('=')).map(Number); if (!seeds.length) seeds.push(1, 2);
// the city with one person in twenty; `part=rules` or `part=runs` does part of the work
const part = (process.argv.find(a => a.startsWith('part=')) || '').slice(5), Sim = class extends Z.Sim { constructor(w, o) { w.setStage(0, 40); super(w, { density: 5, ...o }); } };
// `only=0,3` runs just those rules, counted from 0 in the order below, so that several can run side by side
const only = (process.argv.find(a => a.startsWith('only=')) || '').slice(5); let at = -1; const due = () => { at++; return !only || only.split(',').includes(String(at)); };
function audit(s) {
  const c = [0, 0, 0, 0]; let zAll = 0;
  const riding = new Map(); let cars = 0; for (const l of s.lane.concat(s.yard)) for (const q of l) { cars++; for (const i of q.people) riding.set(i, q); }
  assert.equal(cars, s.cars, 'cars on the roads');
  for (let i = 0; i < s.N; i++) {
    if (s.loc[i] === Z.VEHICLE && s.veh[i]) assert.equal(riding.get(i), s.veh[i], 'seat in a car');
    if (s.loc[i] !== Z.VEHICLE) assert(!riding.has(i), 'left the car');
    c[s.state[i]]++;
    if (s.loc[i] === Z.STREET) assert.equal(s.street[s.slot[i]], i, 'street list');
    if (s.loc[i] === Z.INSIDE) assert.equal(s.inside[s.bld[i]][s.slot[i]], i, 'building list');
    assert(Number.isFinite(s.x[i]) && Number.isFinite(s.y[i]), 'position');
    assert(s.energy[i] >= 0 && s.energy[i] <= 100 && s.trust[i] >= 0 && s.trust[i] <= 100 && s.carry[i] >= 0 && Number.isFinite(s.hunger[i]), 'needs');
    if (s.state[i] === Z.ZOMBIE) assert.equal(s.choice[i], 0, 'zombies make no choices');
  }
  assert.deepEqual(c, s.count, 'state counts');
  s.inside.forEach((l, b) => { const z = l.filter(i => s.state[i] === Z.ZOMBIE).length; zAll += z; assert.equal(z, s.zIn[b], 'zombies per building'); assert.equal(l.filter(i => s.state[i] <= Z.BITTEN).length, s.hIn[b], 'people per building'); });
  assert.equal(zAll, s.zInAll, 'zombies indoors');
  if (s.swept && s.cz) { let n = 0; const seen = new Set(); for (const c of new Set(s.used)) { let m = 0; for (let z = s.cz[c]; z >= 0; z = s.clink[z]) { assert(s.state[z] === Z.ZOMBIE && s.loc[z] === Z.STREET && !seen.has(z), 'sleeping zombies are where the books say'); seen.add(z); m++; } assert.equal(m, s.cn[c], 'zombies per square'); n += m; } assert(n <= s.street.length); }
  for (const q of [s.pantry, s.dry, s.fresh]) for (const v of q) assert(v >= 0 && Number.isFinite(v), 'food');
}
if (part !== 'rules') for (const seed of seeds) {
  const s = new Sim(world, { seed, incubation: [.17, 1, 20][seed % 3], alert: seed % 2 === 0, days: 12, rot: seed % 2 ? 5 : 0, alarm: 100 });
  let k = 0;
  while (s.step()) { if (s.zero >= 0 && !s.diaries.size) s.track(s.zero, true);                                       // the camera wanders in and out during the first hours, as a viewer's would
    if (s.t > 8400 && s.t < 14000) { const c = s.t / 700 | 0; if (s.at !== c) { s.at = c; if (c % 3 === 0) s.setStage((c * 577 % 4000) - 2000, c * 311 % 2000); } const g = s.w.stage; s.focus = c % 4 === 3 ? null : { x: g.x + (c * 97 % 500) - 250, y: g.y + (c * 61 % 400) - 200, r: 150 }; } else s.focus = null;
    if (s.t >= k) { audit(s); k = s.t + (s.t < 40000 ? 1200 : 43200); }
  }
  assert(s.diaries.get(s.zero).length > 1, 'diary');
  if (seed % 2) assert.equal(s.count[Z.ZOMBIE] > 0 && s.t - Math.max(...s.born) > 8 * Z.DAY, false, 'old zombies fall apart');
  console.log(`seed ${seed} ok:`, s.count.join('/'), JSON.stringify(s.food), 'starved', s.starved);
}
if (part !== 'runs') {
if (due()) { // sight: in front yes, behind no; not knowing = looks from a distance, knowing = runs
  const s = new Sim(world, { seed: 3, curious: 100, flee: 100 }); s.focus = { x: 0, y: 0, r: 200 }; s.night = 0;
  const [a, z] = s.inside.flat().filter(i => i !== s.zero), n = s.w.nodeAt(0, 0), X = s.w.nx[n], Y = s.w.ny[n];
  s.goOut(z, n, X + 18, Y); s.setState(z, Z.ZOMBIE); s.wait[z] = 1e9; s.mode[z] = Z.DOWN; s.goOut(a, n, X, Y); s.buckets();
  assert(world.sees(X, Y, X + 18, Y), 'open square');
  s.head[a] = 0; assert.equal(s.see(a, s.hz, 45, 5), z); s.head[a] = Math.PI; assert.equal(s.see(a, s.hz, 45, 5), -1);
  s.head[a] = 0; s.t = 100 + a % 2; s.person(a); assert.equal(s.mode[a], Z.LOOK); assert.equal(s.aware[a], 0);
  let near = 99; for (let k = 0; k < 24 && s.mode[a] === Z.LOOK; k++) { s.t++; s.buckets(); s.look(a); near = Math.min(near, Math.hypot(s.x[a] - s.x[z], s.y[a] - s.y[z])); }
  assert(near > 8 && near < 18, 'keeps its distance: ' + near);
  s.aware[a] = 1; s.choice[a] = 2; s.mode[a] = 0; s.nerve[a] = 0; s.head[a] = Math.atan2(s.y[z] - s.y[a], s.x[z] - s.x[a]); s.t += (a + s.t) % 2; s.person(a); assert.equal(s.mode[a], Z.FLEE);
  const d0 = Math.hypot(s.x[a] - s.x[z], s.y[a] - s.y[z]); for (let k = 0; k < 8 && s.loc[a] === Z.STREET; k++) { s.t++; s.buckets(); s.person(a); }
  if (s.loc[a] === Z.STREET) assert(Math.hypot(s.x[a] - s.x[z], s.y[a] - s.y[z]) > d0, 'runs away from it');
  console.log('sight ok');
}
if (due()) { // running: fast on the first day, slow after, never when switched off
  const s = new Sim(world, { seed: 3 }); s.born[7] = 1000; s.t = 2000; assert.equal(s.chaseSpeed(7), 4);
  s.t = 1000 + Z.DAY; assert.equal(s.chaseSpeed(7), 2.5); s.o.runDays = 0; s.t = 1000; assert.equal(s.chaseSpeed(7), 2.5);
  console.log('running ok');
}
if (due()) { // the bitten behave like people who know, and nobody can tell
  const s = new Sim(world, { seed: 3, flee: 100, incubation: 600 }); s.focus = { x: 0, y: 0, r: 200 }; s.night = 0;
  const [a, z] = s.inside.flat().filter(i => i !== s.zero), n = s.w.nodeAt(0, 0), X = s.w.nx[n], Y = s.w.ny[n];
  s.goOut(z, n, X + 18, Y); s.setState(z, Z.ZOMBIE); s.goOut(a, n, X, Y); s.t = 100 + a % 2;
  s.know[a] = Z.BITE; s.energy[a] = 0; while (s.state[a] === Z.HUMAN) s.attack(z, a, false);
  assert(s.choice[a] === 7 || s.choice[a] === 8, 'hides the bite or reveals it');
  s.goOut(a, n, X, Y); s.choice[a] = 8; s.mode[a] = 0; s.nerve[a] = 0; s.head[a] = 0; s.head[z] = Math.PI; s.buckets(); assert.equal(s.see(z, s.hp, 25, 9), a, 'zombies hunt the bitten'); s.person(a); assert.equal(s.mode[a], Z.FLEE, 'runs from zombies');
  const b = s.inside.findIndex((l, q) => l.length > 3 && s.w.d.buildings[q].u > s.flats[q].length + 6 && q !== s.home[a]); s.bar[b] = 100; for (const k of s.inside[b]) { s.trust[k] = 100; s.know[k] = Z.BITE; }
  assert(s.admitted(b, a), 'hidden bite: let in'); s.enter(a, b, -1); assert(s.unit[a] >= 0 && !s.alone(a), 'among people');
  s.choose(a, 7); assert(s.loc[a] !== Z.INSIDE || s.alone(a), 'revealed: alone'); assert(!s.admitted(b, a), 'revealed: refused');
  const left = s.turnAt[a] - s.t, n0 = s.bites; s.o.kill = 0; let q = 0; while (s.turnAt[a] - s.t === left && q++ < 99) s.attack(z, a, false); assert(s.turnAt[a] - s.t < left && s.bites === n0 && s.state[z] === Z.ZOMBIE, 'second bite, and nobody kills at 0');
  console.log('bitten ok');
}
if (due()) { // trust: joins, takes in, opens; distrust: none of it
  const s = new Sim(world, { seed: 3 }), folk = s.inside.flat().filter(i => i !== s.zero), [a, k] = folk, B = s.w.d.buildings;
  const b = s.inside.findIndex((l, q) => l.length > 3 && B[q].u > s.flats[q].length + 3 && q !== s.home[a] && q !== s.home[k]);
  const go = t => { for (const i of folk) s.trust[i] = t; for (const i of [a, k]) { s.goOut(i, 5, s.w.nx[5], s.w.ny[5]); s.aware[i] = 1; s.choice[i] = 2; s.mode[i] = Z.TRAVEL; } s.dest[a] = s.home[a]; s.dest[k] = b; s.join(a, k); const joined = s.dest[a] === b; s.bar[b] = 100; const open = s.admitted(b); s.enter(a, b, -1); return [joined, open, s.inside[b].some(i => i !== a && s.unit[i] === s.unit[a])]; };
  assert.deepEqual(go(80), [true, true, true]); assert.deepEqual(go(20), [false, false, false]); console.log('trust ok');
}
if (due()) { // senses: sound, darkness, blindness
  const s = new Sim(world, { seed: 3 }); s.focus = { x: 0, y: 0, r: 200 }; s.night = 0;
  const [a, z] = s.inside.flat().filter(i => i !== s.zero), n = s.w.nodeAt(0, 0), X = s.w.nx[n], Y = s.w.ny[n];
  s.goOut(z, n, X + 20, Y); s.setState(z, Z.ZOMBIE); s.head[z] = Math.PI; s.goOut(a, n, X, Y); s.mode[a] = Z.TRAVEL; s.buckets();
  assert.equal(s.sense(z), -1, 'blind: a walker 20 m away is not heard'); s.mode[a] = Z.FLEE; assert.equal(s.sense(z), a, 'a runner is'); s.sneak[a] = 1; assert.equal(s.sense(z), -1, 'a sneaker is not');
  s.o.blind = 0; assert.equal(s.sense(z), a, 'seen by day'); s.night = 1; assert.equal(s.sense(z), -1, 'not in the dark');
  s.o.blind = 2; s.o.blindP = 50; let c = 0; for (let i = 0; i < s.N; i++) c += s.isBlind(i); assert(c > s.N * .45 && c < s.N * .55, 'about half blind');
  s.o.blind = 3; s.t = 8 * Z.DAY; assert(s.isBlind(z) && s.isBlind(a), 'all blind after a week'); s.t = 0;
  s.big = new Uint8Array(s.w.SQN).fill(1); s.hum(); const l = s.zoneB.filter(b => s.hIn[b] > 0).sort((p, q) => s.hIn[p] - s.hIn[q]); assert(s.bNoise[l.at(-1)] > s.bNoise[l[0]] * 2, 'crowded buildings are louder');
  s.emit(X, Y, 110, 60); s.field(); assert(s.aV[s.cell(X + 60, Y)] > 0 && s.aV[s.cell(X + 200, Y)] < 90, 'sound carries'); console.log('senses ok');
}
if (due()) { // knowledge: learned alone or from someone trusted
  const s = new Sim(world, { seed: 3 }), [a, k, m] = s.inside.flat().filter((i, q) => i !== s.zero && q % 50 === 0);
  for (const i of [a, k, m]) { s.aware[i] = 1; s.choice[i] = 2; s.asleep[i] = 0; } s.trust[a] = s.trust[k] = 90; s.trust[m] = 10; s.know[k] = 7;
  s.teach(k, m); assert.equal(s.know[m], 0, 'distrustful: not told'); s.teach(k, a); assert.equal(s.know[a] & 1, 1, 'told by a trusted person'); assert(s.trust[a] < 90, 'trusts less');
  console.log('knowledge ok');
}
if (due()) { // street barricades: built on the quiet side, stop zombies until broken, people climb over
  const s = new Sim(world, { seed: 3 }), w = world, [a, k, ...rest] = s.inside.flat().filter(i => i !== s.zero), q = w.sites.find(b => Math.hypot(b.x, b.y) < 200 && b.w < 16);
  s.focus = { x: q.x, y: q.y, r: 150 }; s.t = 14400; s.night = 0;
  for (let i = 0; i < 12; i++) { const z = rest[i]; s.goOut(z, q.to, q.x + q.ux * 40, q.y + q.uy * 40); s.setState(z, Z.ZOMBIE); s.wait[z] = 1e9; s.fine[z] = 1; }
  s.goOut(a, q.from, w.nx[q.from], w.ny[q.from]); s.trust[a] = 90; s.aware[a] = 1; s.norm = m => m; s.coarse(1);
  assert(s.findPost(a), 'finds a street to block'); const b = s.post[a]; assert.equal(s.walls.length, 1);
  s.choice[a] = 9; s.node[a] = b.safe; s.mode[a] = Z.WORK; const e0 = s.energy[a]; for (let i = 0; i < 1200 && b.s < 100; i++) { s.t++; s.work(a, 1); if (s.mode[a] !== Z.WORK) break; }
  assert(b.done && s.energy[a] < e0, 'built, and tiring'); const X = p => [b.x + b.ux * p, b.y + b.uy * p];
  assert(s.wallOn(...X(4), ...X(-4)) === b && !s.wallOn(...X(4), ...X(9)), 'crossing');
  const z = rest[0]; [s.x[z], s.y[z]] = X(3); s.stuck[z] = 0; for (let i = 0; i < 20; i++) s.move(z, ...X(-4), 1); assert((s.x[z] - b.x) * b.ux + (s.y[z] - b.y) * b.uy > 0, 'zombie stopped'); assert.equal(b.s, 100, 'and leaves it alone');
  [s.x[k], s.y[k]] = X(3); s.stuck[k] = 0; let over = false; for (let i = 0; i < 200 && !over; i++) { s.move(k, ...X(-4), 1); over = (s.x[k] - b.x) * b.ux + (s.y[k] - b.y) * b.uy < 0; } assert(over, 'people climb over');
  while (b.s > 0) s.batter(b, 5); assert.equal(s.walls.length, 0, 'broken'); console.log('street barricades ok');
}
if (due()) { // homes, the alarm and the ways out
  const s = new Sim(world, { seed: 7, alarm: 60 }); let home = 0, all = 0; for (let i = 0; i < s.people; i++) { if (s.kind[i] < 2) assert(s.home[i] >= 0, 'residents and hotel guests have a home'); else assert(s.home[i] < 0); }
  while (!s.panic && s.t < 20000) s.step(); assert(s.panic, 'the city hears'); const t0 = s.t; while (s.t < t0 + 3600) s.step();
  let aware = 0, street = 0; for (let i = 0; i < s.people; i++) if (s.state[i] === Z.HUMAN && s.loc[i] !== Z.AWAY && !s.asleepTown(i)) { all++; aware += s.aware[i]; if ((s.loc[i] === Z.INSIDE && s.bld[i] === s.home[i]) || (s.loc[i] === Z.VEHICLE && s.dest[i] === s.home[i])) home++; if (s.loc[i] === Z.STREET && s.mode[i] !== Z.PLATFORM) street++; }
  assert(aware > all * .95, 'nearly everyone knows'); assert(home > all * .5 && home > street * 5, `most are at home or on the way there: ${home} of ${all}, ${street} in the street`);
  while (s.t < t0 + 14400) s.step(); assert(s.out.car > 0 && s.out.train > 0 && s.out.foot > 0, 'people get out by car, train and on foot'); console.log('homes and escape ok', home, 'home,', street, 'street,', JSON.stringify(s.out));
}
if (due()) { // bridges and tunnels: heights fit the streets, and people above and below do not meet
  let up = 0, under = 0, steep = 0; for (let k = 0; k < world.ea.length; k++) { const a = world.ea[k], b = world.eb[k]; if (world.ec[k] === 12) continue; up += world.el[k] > 0; under += world.el[k] < 0; if (world.el[k] === 0 && Math.abs(world.nz[a] - world.nz[b]) > 2.6 && !world.town[a]) steep++; }
  assert(up > 500 && under > 300, 'bridges and tunnels'); assert(steep < 60, `ramps are gentle, but for a few beside a street that has to pass under a bridge: ${steep}`); const s = new Sim(world, { seed: 3 }), [a, z] = s.inside.flat();
  const v = world.nz.findIndex((h, i) => h > 5 && world.off[i + 1] > world.off[i] && Math.hypot(world.nx[world.nodeAt(world.nx[i], world.ny[i] + 1)] - world.nx[i]) < 40), g = world.nx.findIndex((_, i) => !world.nz[i] && world.off[i + 1] > world.off[i]);
  s.goOut(a, v, world.nx[v], world.ny[v]); s.goOut(z, g, world.nx[v], world.ny[v]); assert(s.up(a) > 5 && s.up(z) === 0 && s.apart(a, z)); s.node[z] = s.next[z] = v; assert(!s.apart(a, z)); console.log('bridges ok', up, 'pieces above,', under, 'below');
}
if (due()) { // the start: anywhere, anyone, and again later
  for (const start of ['massena', 'station', 'airport']) { const s = new Sim(world, { seed: 2, start }); while (s.zero < 0) s.step(); const at = s.places()[start]; assert.equal(s.t >= 8100, true); assert(Math.hypot(s.x[s.zero] - at[0], s.y[s.zero] - at[1]) < 400, start); while (s.t < 8700) s.step(); assert(s.state[s.zero] >= Z.ZOMBIE, 'turns'); }
  const s = new Sim(world, { seed: 2, start: 'none' }); while (s.t < 9000) s.step(); assert.equal(s.count[1] + s.count[2], 0); const i = s.inside.flat()[500], k = s.inside.flat()[900];
  assert(s.infect(i) && s.zero === i && !s.infect(i)); while (s.t < 9600) s.step(); assert(s.state[i] >= Z.ZOMBIE); s.finish(); assert(s.state[k] !== 0 || (s.infect(k) && s.zero === i && s.state[k] === 1)); console.log('start ok');
}
if (due()) { // first day: home; second day: the brave go out, the others do not; the police protect when outnumbered
  const s = new Sim(world, { seed: 7, lethal: 0 }), count = () => { const n = [0, 0, 0]; for (let i = 0; i < s.people; i++) if (s.state[i] === 0 && [5, 9, 10].includes(s.choice[i])) n[s.brave[i] <= 35 ? 0 : s.brave[i] < 60 ? 1 : 2]++; return n; };
  const cops = () => { let n = 0; for (let i = s.people; i < s.N; i++) if (s.state[i] === 0 && s.posted(i)) n++; return n; }; let held = 0;
  while (s.t < s.second - 60 && s.t < 90000) { s.step(); if (s.t % 600 === 0) held = Math.max(held, cops()); } assert.deepEqual(count(), [0, 0, 0], 'nobody fights, blocks or joins on the first day');
  let best = [0, 0, 0], crew = 0;
  while (s.t < s.second + 21600) { s.step(); if (s.t % 1800 === 0) { const n = count(); if (n[2] > best[2]) best = n; crew = Math.max(crew, s.walls.reduce((a, b) => a + (b.crew || 0), 0)); held = Math.max(held, cops()); } }
  assert(best[2] > 0 && best[0] === 0, 'only the brave: ' + best); assert(crew > 0, 'barricades are manned'); assert(s.marks.has('police') && s.defend && held > 0, 'police hold barricades'); console.log('second day ok', best, 'fighting by bravery,', crew, 'at barricades at most, police holding', held, 'protecting', s.defend);
}
if (due()) { // a militia at a barricade kills across it
  const s = new Sim(world, { seed: 3 }), all = s.inside.flat(), q = world.sites.find(b => Math.hypot(b.x, b.y) < 300 && b.w < 14), a = all[0]; s.t = 90000; s.second = 86400; s.setState(all[1], Z.ZOMBIE); s.goOut(all[1], q.to, q.x + q.ux * 90, q.y + q.uy * 90);
  s.goOut(a, q.from, world.nx[q.from], world.ny[q.from]); s.aware[a] = 1; s.choice[a] = Z.GUARD; s.mode[a] = Z.MAN; s.post[a] = s.hold({ s: q, old: null, hold: q.from }); const b = s.post[a]; s.grid(); for (let k = 0; k < 900; k++) { s.t++; s.energy[a] = 90; s.guard(a, 1); } assert(b.s === 100 && b.done, 'built in about 15 minutes'); s.x[all[1]] = q.x + q.ux * 4; s.y[all[1]] = q.y + q.uy * 4; s.grid(); for (let k = 0; k < 4000 && s.state[all[1]] === Z.ZOMBIE && s.state[a] === 0; k++) { s.t++; s.energy[a] = 90; s.guard(a, 1); }
  assert(s.state[all[1]] === Z.DEAD || s.state[a] === Z.BITTEN, 'one of them loses'); console.log('militia ok');
}
if (due()) { // crashes and barricades cut the road for cars
  const s = new Sim(world, { seed: 4, density: 100, occupancy: .05, commuters: 0, visitors: 0 }), L = world.links.find(l => l.lanes === 1 && l.back >= 0 && l.len > 90 && !l.exit && world.linkFrom.get(l.b).length > 2), folk = s.inside.flat().slice(0, 12); s.t = 3000;
  const goal = world.linkFrom.get(L.b).map(k => world.links[k]).find(l => l.b !== L.a && world.zone[l.b] >= 0); const T = Z.GATE; for (const i of folk) s.startCar([i], T, 0, L.id); for (let k = 0; k < 40 && s.lane[L.id].length < 6; k++) { s.t += 1; s.moveCars(1); }
  const c = s.lane[L.id][1]; c.ready = s.t + 5; const n0 = s.cars; s.crash(c, 1); assert.equal(s.cars, n0 - 1); assert(s.closed(L.id) && s.closed(L.back) && s.wrecks.at(-1)[6] === 1, 'blocked both ways'); assert(c.people.every(i => s.loc[i] === Z.STREET), 'they leave the car');
  const behind = s.lane[L.id].filter(q => !q.past), next = world.linkFrom.get(L.b).filter(k => world.links[k].b !== L.a); let through = 0; for (let k = 0; k < 900; k++) { s.t++; s.moveCars(1); for (const l of next) for (const q of s.lane[l]) if (behind.includes(q) && k < 60) through++; } assert.equal(through, 0, 'nobody drives through'); assert(!behind.some(q => s.lane[L.id].includes(q)), 'those behind turn round');
  const e = world.links.find(l => l.nodes.length > 2 && l.cls > 1 && world.sites.some(x => x.from === l.nodes[0] && x.to === l.nodes[1])), site = world.sites.find(x => x.from === e.nodes[0] && x.to === e.nodes[1]); s.addWall({ ...site, site, s: 50, t: s.t }); s.barriers(); assert(s.closed(e.id), 'street barricade'); s.walls[0].s = 0; s.barriers(); assert(!s.closed(e.id)); console.log('road blocks ok');
}
if (due()) { // traffic: a road lets no more cars through than it can carry, and fills up
  const s = new Sim(world, { seed: 4 }), L = world.links.find(l => l.exit && l.lanes === 1), folk = s.inside.flat().filter(i => i !== s.zero).slice(0, 300); let n = 0;
  for (const i of folk) if (s.startCar([i], Z.GATE, 0, L.id)) n++; assert.equal(n, 300); let most = 0;
  for (let k = 0; k < 120; k++) { s.t += 5; s.moveCars(5); most = Math.max(most, s.lane[L.id].length); }
  const gone = 300 - s.cars; assert(gone > 0 && gone <= L.flow * s.part * 600 + 2, 'flow'); assert(most <= s.caps[L.id] + 1, 'room'); console.log('traffic ok', gone, 'cars through in ten minutes, at most', most, 'on the road');
}
/* a barricade with `n` zombies on the side of `to` and `m` militia behind it, seen from the coarse level */
const ISO = Z.CHOICES.findIndex(c => /isolate|alone|reveal/i.test(c));
function gate(n, m, trust = 60) {
  const s = new Sim(world, { seed: 3 }), l = s.inside.flat().filter(i => i !== s.zero), w = world, q = w.sites.find(b => Math.hypot(b.x, b.y) < 300 && b.w < 14); s.t = 90000; s.second = 86400; s.night = 0;
  const zs = l.slice(0, n), men = l.slice(500, 500 + m); for (const z of zs) { s.goOut(z, q.to, w.nx[q.to], w.ny[q.to]); s.setState(z, Z.ZOMBIE); s.next[z] = s.step1[z] = q.to; s.stim[z] = s.t; s.place(z); }
  const b = Object.assign({ site: q, s: 100, t: s.t, done: true, safe: q.from, hold: q.from }, q); s.addWall(b);
  for (const i of men) { s.goOut(i, q.from, w.nx[q.from], w.ny[q.from]); s.aware[i] = 1; s.know[i] = 1; s.trust[i] = trust; s.choice[i] = Z.GUARD; s.mode[i] = Z.MAN; s.post[i] = b; s.guards.add(i); }
  return { s, w, q, b, zs, men, other: l.slice(1000), across: () => zs.filter(z => s.state[z] === Z.ZOMBIE && s.loc[z] === Z.STREET && s.wallMap.size && Math.hypot(s.x[z] - b.x, s.y[z] - b.y) < 40 && (s.x[z] - b.x) * b.ux + (s.y[z] - b.y) * b.uy < 0).length };
}
if (due()) { // a street barricade: left alone by one zombie or a horde that notices nobody; holds or falls by numbers once they do
  for (const n of [1, 40]) { const g = gate(n, 0); for (let k = 0; k < 60; k++) { g.s.coarse(10); g.s.assault(10); g.s.t += 10; assert.equal(g.across(), 0, 'nobody through'); } assert.equal(g.b.s, 100, n + ' leave it alone'); }
  const push = (n, m, secs) => { const g = gate(n, m); g.s.grid(); g.s.crews(); let k = 0; for (; k < secs && g.b.s >= 10; k += 10) { g.s.grid(); g.s.assault(10); g.s.t += 10; } return [g.b.s, k, g.b.z, g.b.d]; };
  assert.equal(push(4, 6, 3600)[0], 100, 'more people than zombies: holds'); const few = push(12, 6, 3600), many = push(40, 6, 3600); assert(few[0] < 10 && many[0] < 10 && many[1] < few[1], 'fewer people: falls, sooner the more there are: ' + few + ' / ' + many);
  const g = gate(3, 0), k = g.other[0]; g.s.goOut(k, g.q.from, g.w.nx[g.q.from], g.w.ny[g.q.from]); for (let t = 0; t < 60; t += 10) { g.s.grid(); g.s.assault(10); g.s.t += 10; } assert(g.b.s < 100, 'they follow someone who crossed'); g.s.goAway(k); for (let t = 0; t < 180; t += 10) { g.s.grid(); g.s.assault(10); g.s.t += 10; } const s0 = g.b.s; for (let t = 0; t < 300; t += 10) { g.s.grid(); g.s.assault(10); g.s.t += 10; } assert.equal(g.b.s, s0, 'and give up when the trail is cold');
  console.log('hold or fall ok: 12 against 6 falls after', few[1], 's, 40 against 6 after', many[1], 's');
}
if (due()) { // who gets over: nobody when trust is low, all but a visible bite otherwise; whoever is inside may leave
  for (const [trust, want] of [[20, [false, false, true]], [70, [true, false, true]]]) {
    const { s, w, q, b, other: [a, c, d] } = gate(0, 4, trust); s.crews(); for (const i of [a, c]) s.goOut(i, q.to, w.nx[q.to], w.ny[q.to]); s.goOut(d, q.from, w.nx[q.from], w.ny[q.from]); s.setState(c, Z.BITTEN); s.choice[c] = ISO;
    assert.deepEqual([a, c, d].map(i => s.lets(i, b)), want, 'trust ' + trust); if (trust > 50) continue;
    s.aware[a] = 1; s.choice[a] = 1; s.mode[a] = Z.TRAVEL; s.dest[a] = -10 - q.from; s.r = () => .5; let hit = 0; for (let k = 0; k < 60; k++) { const x0 = (s.x[a] - b.x) * b.ux + (s.y[a] - b.y) * b.uy; s.grid(); s.cPerson(a, 10); s.t += 10; if (s.loc[a] !== Z.STREET) break; if (Math.hypot(s.x[a] - b.x, s.y[a] - b.y) < 9 && x0 > 0 && (s.x[a] - b.x) * b.ux + (s.y[a] - b.y) * b.uy < 0) hit++; }
    assert(s.refusals > 0 && !hit, 'turned away, goes round or shelters');
  }
  console.log('trust at the barricade ok');
}
if (due()) { // a horde: its core moves as one, those on the outside on their own; it can break in two at a corner, so over four draws
  let sum = 0; for (const seed of [3, 4, 5, 6]) {
  const s = new Sim(world, { seed, density: 25 }), w = world, l = s.inside.flat().filter(i => i !== s.zero).slice(0, 100), n = w.nodeAt(0, 0); s.t = 90000; s.second = 86400; for (const z of l) { s.goOut(z, n, w.nx[n], w.ny[n]); s.setState(z, Z.ZOMBIE); s.next[z] = s.step1[z] = n; s.stim[z] = s.t; s.place(z); }
  s.lastZ = s.t; const far = s.inside.flat().find(i => i !== s.zero), m = w.nodeAt(-4000, 0); s.goOut(far, m, w.nx[m], w.ny[m]); s.cPerson = () => {}; let minds = 0; const zn = s.zNode; s.zNode = function (i, led) { minds++; return zn.call(this, i, led); }; for (let k = 0; k < 15; k++) { s.coarse(20); s.t += 20; } const at = {}; for (const z of l) if (s.loc[z] === Z.STREET) at[s.node[z]] = (at[s.node[z]] || 0) + 1;
  const top = Math.max(...Object.values(at)), out = Object.values(at).reduce((a, b) => a + b, 0); assert(top >= .3 * out && top < out, 'the core stays together, the rest spreads: ' + JSON.stringify(at)); assert(minds < 1200, 'few decisions ' + minds); sum += top / out / 4; }
  assert(sum > .42, 'core ' + sum); console.log('hordes ok: largest group', Math.round(100 * sum), '% on average');
}
if (due()) { // 10,000 infected: the army closes every way out of Nice, for cars, walkers and whoever comes in; trains are all that is left
  const s = new Sim(world, { seed: 3, density: 10, start: 'none' }), w = world, mid = w.nodeAt(0, 0), walk = (v, t = Z.GATE) => { for (let k = 0; k < 9000 && (t === Z.GATE ? !w.isGate[v] : v !== t); k++) { const m = w.step(v, t); if (m === v) break; v = m; } return v; }, town = n => w.nodeAt(...w.townMid[w.towns.indexOf(n)]);
  while (s.t < 11000) s.step(); assert(w.isGate[walk(mid)], 'open: there is a way out'); s.bites = 999; s.minute(); assert(!s.army, 'not yet'); s.bites = 1000; s.minute(); assert(s.army, 'closed');
  for (const n of ['the A8 motorway', 'the road to the Mercantour', 'the road to Villefranche-sur-Mer', 'Pont Napoléon III', 'the motorway bridge', 'the M6202 bis bridge']) assert(s.army.some(b => b.name === n), n);
  assert(!w.isGate[walk(mid)] && w.cutOff(mid, Z.GATE), 'no way out on foot'); for (const n of ['Villefranche-sur-Mer', 'Carros', 'Colomars', 'La Trinité']) assert(w.cutOff(mid, town(n)) && walk(mid, town(n)) !== town(n), n);
  s.exitT = null; const T = s.roadsTo(Z.GATE); for (const l of w.links) if (!w.town[l.a] && !w.town[l.b]) assert(!(T.next[l.id] >= 0), 'no car finds a way out'); for (const [a, b] of [...w.varWays, ...w.ring]) assert(s.wallOn(w.nx[a], w.ny[a], w.nx[b], w.ny[b]) || s.walls.some(q => (q.sealed || q.ring) && Math.hypot(q.x - (w.nx[a] + w.nx[b]) / 2, q.y - (w.ny[a] + w.ny[b]) / 2) < 3), 'a barricade on every way');
  for (let k = 0; k < 120; k++) s.step(); s.crews(); const R = s.walls.filter(b => b.ring); assert(R.every(b => s.manning(b) > 0), 'soldiers at each'); const c = s.inside.flat().find(i => s.kind[i] < 3 && !w.town[w.d.buildings[s.bld[i]].d[0]]); assert(!s.lets(c, R[0]), 'nobody is let through');
  const foot = s.out.foot + s.out.car; while (s.t < 30000) s.step(); const lost = s.street.filter(i => s.kind[i] < 3 && s.state[i] < 2 && s.mode[i] === Z.TRAVEL && w.cutOff(s.node[i], s.destNode(s.dest[i]))).length; assert.equal(lost, 0, 'nobody walks towards a closed road'); audit(s);
  new Sim(world, { seed: 3, density: 10 }); assert(w.isGate[walk(mid)], 'a new run starts with open roads'); console.log('roads out of Nice ok', R.length, 'barricades on land');
}
if (due()) { // relief: real heights, uphill slower than downhill, zombies drift down, hills serve as refuge
  const w = world, a = w.nodeAt(0, 0), b = w.nodeAt(2500, -800); assert(w.alt(0, 0) < 20 && w.high[b] > 120, 'Mont Boron is a hill');
  const s = new Sim(w, { seed: 3, density: 10 }), i = s.inside.flat().find(k => k !== s.zero && s.home[k] >= 0), go = (n, t) => { let d = 0; for (let k = 0; n !== t && k < 9000; k++) { s.node[i] = n; const m = w.step(n, t); d += s.hop(i, m); n = m; } return d; };
  s.energy[i] = 80; const up = go(a, b), e = s.energy[i], down = go(b, a); assert(up > down * 1.15, `up ${up} down ${down}`); assert(e < 77 && s.energy[i] >= e - 3, 'climbing tires');
  let climbs = 0, falls = 0; const z = s.inside.flat().filter(k => k !== s.zero).slice(0, 400), slope = w.zoneNodes.flat().filter(v => w.high[v] > 60 && w.high[v] < 160 && !w.nz[v]); z.forEach((k, q) => { const v = slope[q * 37 % slope.length]; s.goOut(k, v, w.nx[v], w.ny[v]); s.setState(k, 2); }); s.grid(); s.field(); s.aV.fill(0);
  for (const k of z) { const h = w.high[s.node[k]]; for (let q = 0; q < 40; q++) { s.next[k] = s.node[k]; s.zNode(k, true); if (s.next[k] !== s.node[k]) s.hop(k, s.next[k]); } w.high[s.node[k]] > h ? climbs++ : falls++; } assert(falls > climbs * 1.3, `down ${falls}, up ${climbs}`);
  const n = w.nodeAt(1200, 400); s.goOut(i, n, w.nx[n], w.ny[n]); s.choose(i, 11, true); assert(s.dest[i] >= 0 && w.alt(w.d.buildings[s.dest[i]].d[1], w.d.buildings[s.dest[i]].d[2]) > w.alt(1200, 400) + 35, 'heads for a hill');
  console.log(`relief ok: Masséna to Mont Boron ${Math.round(up)} up, ${Math.round(down)} down; idle zombies ${falls} down, ${climbs} up`);
}
if (due()) { // soldiers: nobody before 10,000 infected, then barricades around the contaminated squares, and they stay at them
  const s = new Sim(world, { seed: 3, density: 10, soldiers: 2000 }), w = world, first = s.people + s.cops; const l = s.inside.flat().filter(i => i !== s.zero && s.kind[i] < 3), n0 = w.nodeAt(-600, 1300);
  for (let k = 0; k < 60; k++) { const n = w.zoneNodes[w.zone[n0]][k * 5 % w.zoneNodes[w.zone[n0]].length]; s.goOut(l[k], n, w.nx[n], w.ny[n]); s.setState(l[k], 2); s.wait[l[k]] = 1e9; }
  s.t = 40000 - 40000 % 60; s.second = 0; s.lastZ = s.lastCoarse = s.t; s.coarseDt = 0; s.minute(); assert(!s.teams && s.loc[first] === 2, 'not before'); s.bites = 1000; s.minute(); assert.equal(s.teams.length, 34); const end = s.t + 3 * 3600; while (s.t < end) s.step();
  const M = s.walls.filter(b => b.army && b.s > 0), men = []; for (let i = first; i < s.N; i++) if (s.state[i] === 0 && s.loc[i] === 1) men.push(i);
  assert(M.length >= 10 && s.cordon.done >= s.cordon.need * .5, `cordon ${JSON.stringify(s.cordon)}`); assert(men.filter(i => s.posted(i)).length > men.length * .6, 'at their posts'); console.log('soldiers ok', M.length, 'barricades, cordon', JSON.stringify(s.cordon), men.length, 'soldiers out');
}
if (due()) { // once hidden at home: out only for food, to leave the city or to join the militia, unless zombies are inside
  const s = new Sim(world, { seed: 3, lethal: 0 }), at = new Uint8Array(s.N), bad = {}; let left = 0;
  let shop = false; const buy = s.goShopping, out = s.outDoor; s.goShopping = function (i) { shop = true; buy.call(this, i); shop = false; }; s.outDoor = function (i) { if (this.state[i] === 0 && this.aware[i] && this.atHome(i) && !this.zIn[this.bld[i]]) { left++; if (!shop && !this.errand[i] && ![Z.ESCAPE, Z.GUARD].includes(this.choice[i])) bad[this.choice[i]] = (bad[this.choice[i]] || 0) + 1; } return out.call(this, i); };
  while (s.t < 126000) s.step(); assert(left > 100, 'some go out: ' + left); assert.deepEqual(bad, {}, 'only for the three reasons'); console.log('staying home ok', left, 'went out');
}
if (due()) { // sound map: a road with cars is loud, louder with more, silent without; zombies are drawn to it
  const s = new Sim(world, { seed: 4 }), L = world.links.find(l => l.lanes === 1 && l.len > 90 && !l.exit && Math.hypot(l.x, l.y) < 900 && world.nz[l.a] === 0), folk = s.inside.flat().slice(0, 40), v = L.nodes[0], z = folk[39]; s.t = 3000;
  assert.equal(s.rumble(L.id), 0); s.startCar([folk[0]], Z.GATE, 0, L.id); s.moveCars(5); const one = s.rumble(L.id); for (let k = 1; k < 9; k++) s.onto({ people: [folk[k]], dest: Z.GATE, to: Z.GATE, link: L.id, ready: 0, moved: s.t, seed: 1 }, L.id, s.t); s.cars += 8;
  assert(one >= 80 && s.rumble(L.id) > one, 'louder with more cars'); s.goOut(z, v, world.nx[v] + 30, world.ny[v]); s.setState(z, Z.ZOMBIE); s.grid(); s.backdrop(); s.field();
  assert(s.aV[s.cell(world.nx[v] + 30, world.ny[v])] > 40, 'heard by the zombie'); const V = s.soundscape(); assert(V[s.cell(world.nx[v], world.ny[v])] > 80, 'on the map');
  s.emit(world.nx[v], world.ny[v], 190, 10); s.field(); const c = s.cell(world.nx[v], world.ny[v]); assert(s.aV[c] > 170); s.t += 60; s.field(); assert(Math.abs(s.aV[c] - s.bV[c]) < .01, 'a sudden sound fades, the traffic stays'); console.log('sound map ok');
}
if (due()) { // trams and trains: a passenger turns, those on board are bitten, the next stop is where everybody comes out, and others then avoid it
  const s = new Sim(world, { seed: 5, density: 10, start: 'none', lethal: 0, kill: 0 }); while (s.t < 9000) s.step(); assert(s.aboard > 50, 'people ride: ' + s.aboard);
  const seen = new Set(); for (const v of s.trams) for (const i of v.riders) { assert(!seen.has(i) && s.on[i] === v, 'on one vehicle only'); seen.add(i); }
  const v = s.trams.filter(v => !v.end && v.s1 > v.s0 && v.t1 - s.runsT > 45 && v.k < world.lines[v.l].stops.length - 1).sort((a, b) => b.riders.length - a.riders.length)[0], stop = world.lines[v.l].stops[v.k], i = v.riders[0], all = v.riders.slice(); assert(all.length > 4);
  s.finish(); s.infect(i); s.turnAt[i] = s.t; while (!v.end) { s.step(); if (!v.end) for (const k of all) assert(s.loc[k] !== 1, 'nobody gets out between stops'); }
  assert(v.sick && s.infested === 1 && all.some(k => k !== i && s.state[k]), 'bitten on board'); assert(s.skips(stop), 'others do not stop there'); assert(all.every(k => s.loc[k] !== Z.VEHICLE || s.on[k] !== v), 'everybody out');
  assert(all.some(k => s.loc[k] === 1 && Math.hypot(s.x[k] - stop.x, s.y[k] - stop.y) < 150), 'at the next stop'); console.log(`trams ok: ${all.filter(k => s.state[k]).length} of ${all.length} on board infected, all out at ${stop.name}`);
}
if (due()) { // strains: the chance to die for good passes on with the bite; milder strains win by themselves, and only because they change a little
  const go = o => { const s = new Sim(world, { seed: 10, density: 5, ...o }); while (s.t < 21600 && s.step()); return s; }, s = go({}), same = go({ mutation: 0 }), none = go({ lethal: 0 });
  assert(s.killed > 50 && s.lethality() < .45, `selection: ${s.lethality()}`); assert(Math.abs(same.lethality() - .5) < 1e-6, 'no mutation, no change'); assert.equal(none.killed, 0);
  const q = same.killed / (same.killed + same.bites - same.killed); assert(q > .35 && q < .6, 'about half: ' + q); console.log(`strains ok: 50% to ${Math.round(100 * s.lethality())}% in six hours, ${s.killed} dead for good`);
}
if (due()) { // when no zombie is left, time passes quickly but people still eat
  const s = new Sim(world, { seed: 2, alarm: 1, pantry: 2 }); while (s.t < 20000) s.step(); for (let i = 0; i < s.N; i++) if (s.state[i] === 1 || s.state[i] === 2) s.destroy(i); s.bitten.length = 0;
  while (s.t < 60000) s.step(); let n = 0; const food = s.food.trips; while (s.t < 60000 + 5 * Z.DAY) { s.step(); n++; } assert(n < 5 * 1440 / 3, 'few steps: ' + n); assert(s.food.trips > food, 'they still go out for food'); audit(s); console.log('quiet days ok', n, 'steps in five days');
}
if (due()) { // old zombies lie down and get up when somebody comes; those who turn at home stay in until there is a loud noise
  const s = new Sim(world, { seed: 3, density: 10, start: 'none', lie: 3 }), w = world, l = s.inside.flat().filter(i => s.kind[i] < 3).slice(0, 40), n = w.nodeAt(0, 0); while (s.t < 3600) s.step();
  const z = l[0], h = l[1]; s.goOut(z, n, w.nx[n], w.ny[n]); s.setState(z, Z.ZOMBIE); s.born[z] = -9 * Z.DAY; s.stim[z] = -Z.DAY; for (let k = 0; k < 60 && !s.lyN; k++) s.settleDown(); assert.equal(s.loc[z], Z.GROUND, 'lies down'); assert(!s.street.includes(z) && s.lyN === 1); audit(s);
  s.goOut(h, n, w.nx[n], w.ny[n]); for (let k = 0; k < 400 && s.lyN; k++) s.tread(h, 5); assert(s.loc[z] === Z.STREET && s.mode[z] !== undefined, 'gets up'); s.goAway(h); s.destroy(z);
  const b = l.slice(2).find(i => s.home[i] >= 0 && s.loc[i] === Z.INSIDE && s.hIn[s.bld[i]] === 1), q = b === undefined ? l.slice(2).find(i => s.loc[i] === Z.INSIDE) : b, B = s.bld[q], d = w.d.buildings[B].d; for (const i of s.inside[B].slice()) if (i !== q) s.goAway(i); s.infect(q); s.strain[q] = 0; s.turnAt[q] = s.t; while (s.state[q] === 1) s.step(); assert.equal(s.homely[q], 1);
  for (let k = 0; k < 40; k++) s.step(); assert(s.loc[q] === Z.INSIDE, 'stays in'); for (let k = 0; k < 30 && s.loc[q] === Z.INSIDE; k++) { s.heardAt.clear(); s.callOut(w.nx[d[0]], w.ny[d[0]], 150); s.comeOut(); } assert.equal(s.loc[q], Z.STREET, 'comes out for a bang'); console.log('lying down and staying in ok');
}
if (due()) { // guns wait for 5,000 dead or an order; orders to the army; dead neighbourhoods
  const s = new Sim(world, { seed: 3, density: 10, start: 'none' }), w = world, cop = s.people, man = s.people + s.cops; while (s.t < 9000) s.step(); assert(!s.gun(cop) && !s.gun(man) && s.gun(s.gar0), 'hold fire, but the soldiers of a town shoot');
  s.count[3] = 499; s.threshold(); assert(!s.gun(cop)); s.count[3] = 500; s.threshold(); assert(s.gun(cop) && s.gun(man), '5,000 dead'); s.count[3] = 0; s.order('police-hold'); assert(!s.gun(cop) && s.gun(man)); s.order('police-fire'); assert(s.gun(cop));
  assert.equal(s.order('police-call'), true); s.minute(); assert(s.marks.has('police')); assert.equal(s.order('area', 400, 1900), true); assert.equal(s.order('wall', -1183, 700), true); assert(s.teams, 'the army comes'); const T = s.teams.filter(q => q.order); while (s.t < 16000) s.step(); assert(T.filter(q => q.post.done && s.manning(q.post)).length > T.length * .8, 'barricades stand and are held');
  const id = s.orders[0].id; assert.equal(s.order('cancel', id), true); assert(!s.teams.some(q => q.order === id)); assert.equal(s.order('trains-stop'), true); assert(w.lines.every(l => l.kind !== 1 || !s.gap(l))); s.order('trains-run'); s.order('trams-stop'); assert(w.lines.every(l => l.kind || !s.gap(l))); s.order('trams-run'); s.tramsKept = false; s.bites = 1000; s.threshold(); assert(s.noTram, 'the trams stop at 10,000 infected');
  const p0 = s.pantry.reduce((a, v) => a + v, 0); assert.equal(s.order('food', -612, 1323), true); assert(s.pantry.reduce((a, v) => a + v, 0) > p0 + 50); assert.equal(s.order('food', -612, 1323), 'busy');
  s.order('curfew-on'); const out = () => s.street.filter(i => s.kind[i] < 3 && !s.aware[i]).length, o0 = out(); while (s.t < 22000) s.step(); assert(out() < o0 * .75, `curfew ${o0} to ${out()}`);
  const g = w.zone[w.nodeAt(-1183, 700)]; for (let i = 0; i < s.people; i++) { if (s.state[i] > 1) continue; const v = s.loc[i] === 0 ? w.d.buildings[s.bld[i]].d[0] : s.loc[i] === 1 ? s.node[i] : -1; if (v >= 0 && w.zone[v] === g) { if (s.r() < .3) { s.setState(i, 2); } else s.goAway(i); } } s.census(); assert.equal(s.deadZ[g], 1, 'dead neighbourhood'); assert.equal(s.order('area', -1183, 700), 'dead', 'soldiers do not go in');
  s.deploy && s.headquarters(); assert(!s.teams.some(q => q.post && q.post.s >= 0 && w.zone[q.post.hold] === g && !q.order), 'no team is sent there'); console.log('orders ok', T.length, 'teams');
}
if (due()) { // the towns: nothing happens there until an infected person comes near, then every street is blocked and guarded
  const s = new Sim(world, { seed: 3, density: 10, start: 'none' }), w = world, t = w.towns.indexOf('Carros'); while (s.t < 9000) s.step(); const folk = []; for (let i = 0; i < s.residents; i++) if (s.homeTown[i] === t) folk.push(i);
  assert(folk.length > 300 && folk.every(i => s.loc[i] === 0 && s.bld[i] === s.home[i]), 'asleep at home'); const z = s.inside.flat().find(i => s.kind[i] < 3 && !s.homeTown[i]), n = w.nodeAt(...w.townMid[t]); s.goOut(z, n, w.nx[n], w.ny[n]); s.setState(z, 2); s.second = 86400; assert.equal(s.order('open', t), 'early', 'not on the first day'); s.minute(); assert.equal(s.townOn[t], 0); s.second = 0; assert.equal(s.order('open', t), 'full', 'no room while Nice is full');
  let k = 0; const need = s.townFolk[t] - s.spare(); for (let i = 0; i < s.residents && k < need + 20; i++) if (!s.homeTown[i] && s.loc[i] === Z.INSIDE && i !== z) { if (k++ % 2) { s.aware[i] = 1; s.goAway(i); } else s.destroy(i); } const h0 = s.tally().safe; assert.equal(s.order('open', t), true); assert.equal(s.tally().safe, h0 + folk.length, 'its people count now'); assert(s.spare() <= 20, 'the room is taken'); assert(s.walls.some(b => b.fort === t) && !s.townOn[t], 'blocked at once, still asleep');
  for (let u = 1; u < w.towns.length; u++) s.order('open', u); let on = 0; for (let i = 0; i < s.people; i++) on += s.townOpen[s.homeTown[i]] && s.state[i] < 3 && !(s.loc[i] === Z.AWAY && s.aware[i]); assert(on <= s.townFolk[0], 'never more than Nice at the start'); s.minute(); assert.equal(s.townOn[t], 1, 'awake');
  s.crews(); const F = s.walls.filter(b => b.fort === t), E = F.filter(b => b.entry); assert(F.length > 100 && E.length > 5 && F.every(b => s.manning(b) > 0), 'soldiers at every barricade'); for (let v = 0; v < w.n; v++) if (w.town[v] === t) for (let e = w.off[v]; e < w.off[v + 1]; e++) { const u = w.to[e]; if (w.town[u] !== t) assert(s.walls.some(b => Math.hypot(b.x - (w.nx[u] + w.nx[v]) / 2, b.y - (w.ny[u] + w.ny[v]) / 2) < 3.1), 'every street in is blocked'); }
  assert(!s.lets(z - 1, E[0]) && s.lets(folk[0], E[0]), 'only its own people get in'); assert(s.asleepT, 'the others sleep on'); audit(s); console.log('towns ok', F.length, 'barricades');
}
if (due()) { // a train with zombies on board does not get out: it blocks the line
  const s = new Sim(world, { seed: 5, density: 10, start: 'none', lethal: 0, kill: 0 }), w = world; while (s.t < 9000) s.step(); let v; for (let k = 0; k < 4000 && !v; k++) { v = s.trams.find(v => { const l = w.lines[v.l]; return l.kind && l.out && !v.end && v.k === l.stops.length - 1 && v.riders.length > 4 && v.s1 > v.s0 && v.t1 - s.runsT > 30; }); if (!v) s.step(); } assert(v, 'a train on its way out');
  const l = w.lines[v.l], i = v.riders[0]; s.finish(); s.infect(i); s.turnAt[i] = s.t; while (!v.end) s.step(); assert(s.blocked.has(l.name) && !s.gap(l) && !s.leaves(l), 'line blocked'); assert.notEqual(s.loc[i], Z.AWAY, 'the zombie is not out'); console.log('blocked train ok', l.name);
}
if (due()) { // a run that is saved and taken up again is the same run; settings change without a new one
  const go = s => { while (s.t < 14400) s.step(); return JSON.stringify([s.tally(), s.out, s.food, s.events.length]); }, a = new Sim(world, { seed: 3, density: 10, lethal: 0 }); while (a.t < 12000) a.step(); const snap = structuredClone(a.save()), back = () => { const s = new Sim(world, { ...snap.o0 }); assert(s.load(structuredClone(snap))); return s; };
  const b = back(); assert.equal(b.t, a.t); assert.deepEqual(b.tally(), a.tally()); audit(b); const x = go(b); audit(b); assert.equal(go(back()), x, 'the same twice');
  const c = back(), n = c.N, tr = c.trust[5]; assert.deepEqual(c.apply({ trust: c.o.trust + 10, density: 50, shootAt: 100, days: 9 }), ['density']); assert(c.N === n && c.o.shootAt === 100 && c.end === 9 * Z.DAY && c.trust[5] >= tr); console.log('saving ok');
}
if (due()) { // the news feed, and a barricade built where the viewer wants it
  const s = new Sim(world, { seed: 3, density: 10, start: 'none' }), w = world; while (s.t < 9000) s.step(); const i = s.inside.flat().find(i => s.kind[i] === 0 && s.home[i] >= 0 && Math.hypot(s.x[i], s.y[i]) < 900 && s.state[i] === 0), q = w.sites.filter(q => { const d = Math.hypot(q.x - s.x[i], q.y - s.y[i]); return d > 150 && d < 400; })[0];
  assert.equal(s.build(i, q.x + 3, q.y + 3), true); assert(s.post[i].site === q || Math.hypot(s.post[i].x - q.x, s.post[i].y - q.y) < 10); while (s.t < 14000 && !s.post[i]?.done) s.step(); const b = s.walls.find(b => Math.hypot(b.x - q.x, b.y - q.y) < 10); assert(b && b.done, 'stands where it was asked'); assert(s.posts.some(p => p.who === 'Neighbours' && Math.hypot(p.x - b.x, p.y - b.y) < 1), 'the neighbours say so'); assert.equal(s.build(i, q.x, q.y), 'stands');
  s.order('curfew-on'); s.order('alarm'); s.order('close'); while (s.t < 24000) s.step(); const T = s.posts.map(p => p.who + ': ' + p.text).join('\n'); for (const r of [/City hall: Curfew/, /Army: .*every road/i, /City hall: Update/, /City hall: What we know/]) assert(r.test(T), r + T.slice(0, 900)); assert(!/patient zero/i.test(T)); console.log('news ok', s.posts.length, 'posts');
}
if (due()) { // the virus page: decomposing, brain only, starving, fighting each other
  const s = new Sim(world, { seed: 6, density: 5, lethal: 0, kill: 0, lie: 0, police: 0 }); while (s.t < 18000) s.step(); const zed = () => { const l = []; for (let i = 0; i < s.N; i++) if (s.state[i] === Z.ZOMBIE) l.push(i); return l; }, l = zed(); assert(l.length > 150, 'an outbreak: ' + l.length); const snap = structuredClone(s.save()), back = () => { assert(s.load(structuredClone(snap))); };
  s.o.walkDays = .01; const out = l.filter(i => s.loc[i] === Z.STREET && s.fallen(i)); for (let k = 0; k < 40; k++) s.settleDown(); assert(out.length && out.every(i => s.loc[i] === Z.GROUND), 'too far gone: all on the ground'); const h = s.street.find(i => s.state[i] === 0 && s.kind[i] === 0), z = out[0]; assert(s.chaseSpeed(z) <= 4);
  s.leave(h); s.goOut(h, s.node[z], s.x[z], s.y[z]); s.asleep[h] = 0; for (let k = 0; k < 4000 && s.state[h] === 0; k++) { if (s.loc[h] !== Z.STREET) s.goOut(h, s.node[z], s.x[z], s.y[z]); s.x[h] = s.x[z]; s.y[h] = s.y[z]; s.t += 5; s.tread(h, 60); } assert.equal(s.state[h], 1, 'still bites who comes close'); assert.equal(s.loc[z], Z.GROUND, 'without getting up');
  back(); s.o.brain = 30; let dead = 0; for (const i of zed().slice(0, 150)) dead += s.strike(i); assert(dead > 25 && dead < 70, 'one hit in three: ' + dead);
  back(); const n0 = s.count[2]; s.wither(); assert.equal(s.count[2], n0, 'off by default'); s.o.starve = .001; s.t += 3600; s.wither(); assert.equal(s.count[2], 0, 'all starve'); assert.equal(s.wasted, n0); 
  back(); s.o.feud = 2; const n1 = s.count[2]; for (let k = 0; k < 240; k++) s.brawl(1); assert(s.count[2] < n1 && s.count[2] > 0 && s.feuds === n1 - s.count[2], 'they fight: ' + s.feuds); audit(s);
  const f = new Sim(world, { seed: 6, density: 5, runDays: 1, walkDays: 1.2, brain: 30, starve: 1, feud: 2, lethal: 0 }); while (f.t < 60000) f.step(); audit(f); console.log('virus ok', dead, 'of 150 hits in the brain,', s.feuds, 'killed by another');
}
}
if (part !== 'rules') {
const run = () => { const s = new Sim(world, { seed: 5, days: .3 }); while (s.step()); return JSON.stringify(s.tally()); };
assert.equal(run(), run(), 'same seed, same morning'); console.log('deterministic');
}
