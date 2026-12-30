// node tests/compare.js [seeds] [incubation] [detailed|coarse] [runDays]: the same mornings simulated in detail and at the coarse level.
// Single runs differ by chance; the medians should be close.
const fs = require('fs'), path = require('path');
const Z = require('../js/sim.js');
const world = new Z.World(JSON.parse(fs.readFileSync(path.join(__dirname, '../data/massena.json'))));
const seeds = (process.argv[2] || '1,2,3,4').split(',').map(Number), incubation = +process.argv[3] || 1, only = process.argv[4], runDays = +(process.argv[5] || 1);
const med = a => a.sort((x, y) => x - y)[a.length >> 1];
for (const [name, detail] of [['detailed', 1], ['coarse', 0]]) {
  if (only && only !== name) continue;
  const rows = [[], [], []];
  for (const seed of seeds) {
    const s = new Z.Sim(world, { seed, incubation, runDays, days: 1 });
    [3, 3.5, 5].forEach((h, k) => { while (s.t < h * 3600) { if (detail && s.t >= 8400) s.focus = { x: 0, y: 0, r: 1e6 }; s.step(); } rows[k].push(s.tally()); });
  }
  ['09:00', '09:30', '11:00'].forEach((t, k) => console.log(name.padEnd(9), t, ['zombies', 'bitten', 'safe', 'dead', 'away'].map(f => `${f} ${med(rows[k].map(r => r[f]))}`).join('  '), ' all:', rows[k].map(r => r.zombies).join(' ')));
}
