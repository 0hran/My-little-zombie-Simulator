// node tests/compare.js [seeds] [incubation] [detailed|coarse] [runDays]: the same mornings with Masséna simulated in detail and at the coarse level; counts people within 300 m of the square.
// Single runs differ by chance; the medians should be close.
const fs = require('fs'), path = require('path');
const Z = require('../js/sim.js');
const world = new Z.World(JSON.parse(fs.readFileSync(path.join(__dirname, '../data/nice.json'))));
const seeds = (process.argv[2] || '1,2,3,4').split(',').map(Number), incubation = +process.argv[3] || 1, only = process.argv[4], runDays = +(process.argv[5] || 1);
const med = a => a.sort((x, y) => x - y)[a.length >> 1];
for (const [name, detail] of [['detailed', 1], ['coarse', 0]]) {
  if (only && only !== name) continue;
  const rows = [[], [], []];
  for (const seed of seeds) {
    const s = new Z.Sim(world, { seed, incubation, runDays, days: 1, alarm: 1e9 }), near = () => { const c = [0, 0, 0, 0]; for (let i = 0; i < s.N; i++) if (s.loc[i] < 2 && Math.hypot(s.x[i], s.y[i] - 40) < 300) c[s.state[i]]++; return { zombies: c[2], bitten: c[1], safe: c[0], dead: c[3] }; };
    [2.6, 2.75, 3].forEach((h, k) => { while (s.t < h * 3600) { if (detail && s.t >= 8400) s.focus = { x: 0, y: 40, r: 480 }; s.step(); } rows[k].push(near()); });
  }
  ['08:36', '08:45', '09:00'].forEach((t, k) => console.log(name.padEnd(9), t, ['zombies', 'bitten', 'safe', 'dead'].map(f => `${f} ${med(rows[k].map(r => r[f]))}`).join('  '), ' all:', rows[k].map(r => r.zombies).join(' ')));
}
