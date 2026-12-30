// node tests/run.js [seed] [key=value ...]: one full day, printed hour by hour
const fs = require('fs'), path = require('path');
const Z = require('../js/sim.js');
const d = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/massena.json')));
const o = { seed: +process.argv[2] || 7 };
for (const a of process.argv.slice(3)) { const [k, v] = a.split('='); o[k] = v === 'false' ? false : +v; }
const t0 = Date.now(), s = new Z.Sim(new Z.World(d), o);
console.log(`${s.people} people, ${s.residents} sleeping here in ${s.homes} homes`);
const clock = t => { const m = (t / 60 + 360) % 1440; return String(m / 60 | 0).padStart(2, '0') + ':' + String(m % 60 | 0).padStart(2, '0'); };
const until = (o.until || 24) * 3600;
while (s.t < until && s.step()) if (s.t % 3600 === 0) {
  const h = s.tally();
  console.log(clock(s.t), Object.entries(h).slice(1).map(([k, v]) => `${k} ${v}`).join('  '), `| ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
console.log(s.deciding().map((n, i) => Z.CHOICES[i] + ' ' + n).join(', '));
for (const e of s.events) console.log(clock(e.t), e.text);
