// node tests/check.js [seeds...]: runs a few hours per seed and checks that the books balance
const fs = require('fs'), path = require('path'), assert = require('assert');
const Z = require('../js/sim.js');
const world = new Z.World(JSON.parse(fs.readFileSync(path.join(__dirname, '../data/massena.json'))));
const seeds = process.argv.slice(2).map(Number); if (!seeds.length) seeds.push(1, 2, 3);
function audit(s) {
  const c = [0, 0, 0, 0];
  for (let i = 0; i < s.N; i++) {
    c[s.state[i]]++;
    if (s.loc[i] === Z.STREET) assert.equal(s.street[s.slot[i]], i, 'street list');
    if (s.loc[i] === Z.INSIDE) assert.equal(s.inside[s.bld[i]][s.slot[i]], i, 'building list');
    assert(Number.isFinite(s.x[i]) && Number.isFinite(s.y[i]), 'position');
    if (s.state[i] === Z.ZOMBIE) assert.equal(s.choice[i], 0, 'zombies make no choices');
  }
  assert.deepEqual(c, s.count, 'state counts');
  s.inside.forEach((l, b) => assert.equal(l.filter(i => s.state[i] === Z.ZOMBIE).length, s.zIn[b], 'zombies per building'));
}
for (const seed of seeds) {
  const s = new Z.Sim(world, { seed, incubation: [.17, 1, 20][seed % 3], alert: seed % 2 === 0 });
  while (s.t < 5.5 * 3600) { s.step(); if (s.t % 900 === 0) audit(s); }
  if (s.street.length) {                                   // the user's own choice for someone sticks
    const p = s.street.find(i => s.state[i] === Z.HUMAN && s.kind[i] < 3);
    if (p !== undefined) { s.choose(p, 3, true); assert.equal(s.choice[p], 3); }
  }
  console.log(`seed ${seed} ok:`, s.count.join('/'));
}
const run = () => { const s = new Z.Sim(world, { seed: 5 }); while (s.t < 3 * 3600) s.step(); return JSON.stringify(s.tally()); };
assert.equal(run(), run(), 'same seed, same day'); console.log('deterministic');
