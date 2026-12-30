// node tests/run.js [seed] [key=value ...]: a run in the terminal. days=365 by default; density=10 simulates one person in ten
const fs = require('fs'), path = require('path');
const Z = require('../js/sim.js');
const d = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/nice.json')));
const o = { seed: +process.argv[2] || 9 };
for (const a of process.argv.slice(3)) { const [k, v] = a.split('='); o[k] = v === 'false' ? false : +v; }
const t0 = Date.now(), s = new Z.Sim(new Z.World(d), o);
console.log(`${s.people} people, ${s.residents} sleeping here in ${s.homes} homes, ${s.larders.length} places with food`);
const clock = t => { const m = (t / 60 + 360) % 1440; return `day ${String(Math.floor((t + 21600) / 86400) + 1).padStart(3)} ${String(m / 60 | 0).padStart(2, '0')}:${String(m % 60 | 0).padStart(2, '0')}`; };
let next = 3600;
while (s.step()) if (s.t >= next) {
  const h = s.tally(), day = s.t / 86400; next = s.t + (day < .5 ? 3600 : day < 2 ? 21600 : day < 14 ? 172800 : 86400 * 30);
  console.log(clock(s.t), Object.entries(h).slice(1).map(([k, v]) => `${k} ${v}`).join('  '), `| ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
console.log(s.deciding().map((n, i) => Z.CHOICES[i] + ' ' + n).join(', ')); console.log(s.food);
for (const e of s.events) console.log(clock(e.t), e.text);
