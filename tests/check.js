// node tests/check.js [seeds...]: checks that the books balance, in both levels of detail, and that key rules hold
const fs = require('fs'), path = require('path'), assert = require('assert');
const Z = require('../js/sim.js');
const world = new Z.World(JSON.parse(fs.readFileSync(path.join(__dirname, '../data/massena.json'))));
const seeds = process.argv.slice(2).map(Number); if (!seeds.length) seeds.push(1, 2);
function audit(s) {
  const c = [0, 0, 0, 0]; let zAll = 0;
  for (let i = 0; i < s.N; i++) {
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
  for (const q of [s.pantry, s.dry, s.fresh]) for (const v of q) assert(v >= 0 && Number.isFinite(v), 'food');
}
for (const seed of seeds) {
  const s = new Z.Sim(world, { seed, incubation: [.17, 1, 20][seed % 3], alert: seed % 2 === 0, days: 12, rot: seed % 2 ? 5 : 0 });
  s.track(s.zero, true); let k = 0;
  while (s.step()) {                                       // the camera wanders in and out during the first hours, as a viewer's would
    if (s.t > 8400 && s.t < 14000) { const c = s.t / 700 | 0; s.focus = c % 4 === 3 ? null : { x: (c * 97 % 500) - 250, y: (c * 61 % 400) - 200, r: 150 }; } else s.focus = null;
    if (s.t >= k) { audit(s); k = s.t + (s.t < 40000 ? 1200 : 43200); }
  }
  assert(s.diaries.get(s.zero).length > 1, 'diary');
  if (seed % 2) assert.equal(s.count[Z.ZOMBIE] > 0 && s.t - Math.max(...s.born) > 8 * Z.DAY, false, 'old zombies fall apart');
  console.log(`seed ${seed} ok:`, s.count.join('/'), JSON.stringify(s.food), 'starved', s.starved);
}
{ // sight: in front yes, behind no; not knowing = looks from a distance, knowing = runs
  const s = new Z.Sim(world, { seed: 3, curious: 100, flee: 100 }); s.focus = { x: 0, y: 0, r: 200 }; s.night = 0;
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
{ // running: fast on the first day, slow after, never when switched off
  const s = new Z.Sim(world, { seed: 3 }); s.born[7] = 1000; s.t = 2000; assert.equal(s.chaseSpeed(7), 4);
  s.t = 1000 + Z.DAY; assert.equal(s.chaseSpeed(7), 2.5); s.o.runDays = 0; s.t = 1000; assert.equal(s.chaseSpeed(7), 2.5);
  console.log('running ok');
}
{ // the bitten behave like people who know, and nobody can tell
  const s = new Z.Sim(world, { seed: 3, flee: 100, incubation: 600 }); s.focus = { x: 0, y: 0, r: 200 }; s.night = 0;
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
{ // trust: joins, takes in, opens; distrust: none of it
  const s = new Z.Sim(world, { seed: 3 }), folk = s.inside.flat().filter(i => i !== s.zero), [a, k] = folk, B = s.w.d.buildings;
  const b = s.inside.findIndex((l, q) => l.length > 3 && B[q].u > s.flats[q].length + 3 && q !== s.home[a] && q !== s.home[k]);
  const go = t => { for (const i of folk) s.trust[i] = t; for (const i of [a, k]) { s.goOut(i, 5, s.w.nx[5], s.w.ny[5]); s.aware[i] = 1; s.choice[i] = 2; s.mode[i] = Z.TRAVEL; } s.dest[a] = s.home[a]; s.dest[k] = b; s.join(a, k); const joined = s.dest[a] === b; s.bar[b] = 100; const open = s.admitted(b); s.enter(a, b, -1); return [joined, open, s.inside[b].some(i => i !== a && s.unit[i] === s.unit[a])]; };
  assert.deepEqual(go(80), [true, true, true]); assert.deepEqual(go(20), [false, false, false]); console.log('trust ok');
}
{ // senses: sound, darkness, blindness
  const s = new Z.Sim(world, { seed: 3 }); s.focus = { x: 0, y: 0, r: 200 }; s.night = 0;
  const [a, z] = s.inside.flat().filter(i => i !== s.zero), n = s.w.nodeAt(0, 0), X = s.w.nx[n], Y = s.w.ny[n];
  s.goOut(z, n, X + 20, Y); s.setState(z, Z.ZOMBIE); s.head[z] = Math.PI; s.goOut(a, n, X, Y); s.mode[a] = Z.TRAVEL; s.buckets();
  assert.equal(s.sense(z), -1, 'blind: a walker 20 m away is not heard'); s.mode[a] = Z.FLEE; assert.equal(s.sense(z), a, 'a runner is'); s.sneak[a] = 1; assert.equal(s.sense(z), -1, 'a sneaker is not');
  s.o.blind = 0; assert.equal(s.sense(z), a, 'seen by day'); s.night = 1; assert.equal(s.sense(z), -1, 'not in the dark');
  s.o.blind = 2; s.o.blindP = 50; let c = 0; for (let i = 0; i < s.N; i++) c += s.isBlind(i); assert(c > s.N * .45 && c < s.N * .55, 'about half blind');
  s.o.blind = 3; s.t = 8 * Z.DAY; assert(s.isBlind(z) && s.isBlind(a), 'all blind after a week'); s.t = 0;
  s.hum(); const l = s.zoneB.filter(b => s.hIn[b] > 0).sort((p, q) => s.hIn[p] - s.hIn[q]); assert(s.bNoise[l.at(-1)] > s.bNoise[l[0]] * 2, 'crowded buildings are louder');
  s.emit(X, Y, 110, 60); s.field(); assert(s.aV[s.cell(X + 60, Y)] > 0 && s.aV[s.cell(X + 200, Y)] < 90, 'sound carries'); console.log('senses ok');
}
{ // knowledge: learned alone or from someone trusted
  const s = new Z.Sim(world, { seed: 3 }), [a, k, m] = s.inside.flat().filter((i, q) => i !== s.zero && q % 50 === 0);
  for (const i of [a, k, m]) { s.aware[i] = 1; s.choice[i] = 2; s.asleep[i] = 0; } s.trust[a] = s.trust[k] = 90; s.trust[m] = 10; s.know[k] = 7;
  s.teach(k, m); assert.equal(s.know[m], 0, 'distrustful: not told'); s.teach(k, a); assert.equal(s.know[a] & 1, 1, 'told by a trusted person'); assert(s.trust[a] < 90, 'trusts less');
  console.log('knowledge ok');
}
{ // street barricades: built on the quiet side, stop zombies until broken, people climb over
  const s = new Z.Sim(world, { seed: 3 }), w = world, [a, k, ...rest] = s.inside.flat().filter(i => i !== s.zero), q = w.sites.find(b => Math.hypot(b.x, b.y) < 200 && b.w < 16);
  s.focus = { x: q.x, y: q.y, r: 150 }; s.t = 14400; s.night = 0;
  for (let i = 0; i < 12; i++) { const z = rest[i]; s.goOut(z, q.to, q.x + q.ux * 40, q.y + q.uy * 40); s.setState(z, Z.ZOMBIE); s.wait[z] = 1e9; s.fine[z] = 1; }
  s.goOut(a, q.from, w.nx[q.from], w.ny[q.from]); s.trust[a] = 90; s.aware[a] = 1; s.norm = m => m; s.coarse(1);
  assert(s.findPost(a), 'finds a street to block'); const b = s.post[a]; assert.equal(s.walls.length, 1);
  s.choice[a] = 9; s.node[a] = b.safe; s.mode[a] = Z.WORK; const e0 = s.energy[a]; for (let i = 0; i < 1200 && b.s < 100; i++) { s.t++; s.work(a, 1); if (s.mode[a] !== Z.WORK) break; }
  assert(b.done && s.energy[a] < e0, 'built, and tiring'); const X = p => [b.x + b.ux * p, b.y + b.uy * p];
  assert(s.wallOn(...X(4), ...X(-4)) === b && !s.wallOn(...X(4), ...X(9)), 'crossing');
  const z = rest[0]; [s.x[z], s.y[z]] = X(3); s.stuck[z] = 0; for (let i = 0; i < 20; i++) s.move(z, ...X(-4), 1); assert((s.x[z] - b.x) * b.ux + (s.y[z] - b.y) * b.uy > 0, 'zombie stopped'); assert(b.s < 100, 'and batters it');
  [s.x[k], s.y[k]] = X(3); s.stuck[k] = 0; let over = false; for (let i = 0; i < 200 && !over; i++) { s.move(k, ...X(-4), 1); over = (s.x[k] - b.x) * b.ux + (s.y[k] - b.y) * b.uy < 0; } assert(over, 'people climb over');
  while (b.s > 0) s.batter(b, 5); assert.equal(s.walls.length, 0, 'broken'); console.log('street barricades ok');
}
const run = () => { const s = new Z.Sim(world, { seed: 5, days: 1 }); while (s.step()); return JSON.stringify(s.tally()); };
assert.equal(run(), run(), 'same seed, same day'); console.log('deterministic');
