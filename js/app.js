/* Wires the engine to the two views, the timeline and the controls. */
'use strict';
{
const $ = id => document.getElementById(id), Z = ZSim;
const day = t => Math.floor((t + 21600) / 86400) + 1, stamp = t => `Day ${day(t)}, ${clock(t)}`;
const clock = t => { const m = Math.floor(t / 60 + 360) % 1440; return String(m / 60 | 0).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const num = n => n.toLocaleString('en');
const COLORS = { safe: 'var(--alive)', bitten: 'var(--bitten)', zombies: 'var(--zombie)' };
let world, sim, d3, map, live, ill, homes, staged = 0, tick = 0, selected = -1, who = -1, playing = true, speed = 60, acc = 0, last = 0, jump = 0, jumpEvent = false, opts = {}, view = 'both', dirty = 0, fast = false;

function shares() {
  const B = world.d.buildings, L = sim.zIn;
  for (let i = 0; i < B.length; i++) { const n = L[i] + sim.hIn[i]; ill[i] = n ? L[i] / n : ill[i] * .98; }
  for (const i of world.stage.buildings) {
    const l = sim.inside[i]; let on = 0, inf = 0;
    for (const k of l) { if (sim.state[k] !== Z.HUMAN) inf++; if (sim.lightOn(k)) on++; }      // on: awake with the light on
    live[i] = Math.min(1, on / Math.max(4, (B[i].u || 8) * 1.1)); if (l.length) ill[i] = inf / l.length;
  }
  if (d3) d3.updateBuildings(live, ill, selected);
}
/* ---- the one area shown in 3D and simulated in detail ---- */
function stage(x, y) {
  sim.finish(); sim.setStage(x, y); acc = 0; staged = performance.now();
  if (d3) { d3.stage(); shares(); }
  $('area').value = ''; $('where').textContent = Map2D.area(x, y);
}
function look(x, y, dist, now) {       // point the 3D camera somewhere, moving the area along when needed
  const s = world.stage;
  if (Math.max(Math.abs(x - s.x), Math.abs(y - s.y)) > 300) { if (!now && performance.now() - staged < 6000) return; stage(x, y); }
  if (d3) d3.focus(x, y, dist);
}
function start(from) {
  if (world.stage.x || world.stage.y !== 40) { world.setStage(0, 40); if (d3) d3.stage(); } $('where').textContent = 'Masséna';
  sim = new Z.Sim(world, opts); $('few').hidden = sim.o.density >= 100; $('few').textContent = `${Math.round(sim.o.density)}% of the population simulated`;
  homes = new Map();
  for (let i = 0; i < sim.people; i++) if (sim.home[i] >= 0) { const k = sim.home[i] * 10000 + sim.homeUnit[i]; homes.has(k) ? homes.get(k).push(i) : homes.set(k, [i]); }
  live = new Float32Array(world.d.buildings.length); ill = new Float32Array(world.d.buildings.length);
  if (d3) { d3.reset(sim); } look(0, 0, 190, true);
  who = selected = -1; chosen = ''; arm(false); $('begin').hidden = false; $('beginb').querySelectorAll('button').forEach(b => { b.disabled = false; }); followPerson(-1); setFollow(true); acc = 0; jump = from; jumpEvent = false; play(false); shares(); panel(); cast();
}
/* ---- who has the virus first, and giving it to someone later ---- */
let chosen = '', armed = false;        // place picked while the morning is still being computed; armed = the next person clicked gets the virus
function begun() {                     // the outbreak has a patient zero
  $('begin').hidden = true; const z = sim.zero; sim.track(z, true);
  const near = []; for (let i = 0; i < sim.residents; i++) if (i !== z && sim.kind[i] === 0 && sim.state[i] === 0 && sim.loc[i] !== Z.AWAY && Math.hypot(sim.x[i] - sim.x[z], sim.y[i] - sim.y[z]) < 400) near.push(i);
  for (let k = 0; k < 3 && near.length; k++) sim.track(near[(k * .31 + .17) * near.length | 0], true);      // three people nearby to start with
  setFollow(true); look(sim.x[z], sim.y[z], 110, true); if (d3) d3.follow = true; play(true); shares(); panel(); cast();
}
function arm(on) { armed = on; $('virus').setAttribute('aria-pressed', on); $('hint').hidden = !on; $('hint').textContent = 'Click a person in the street, or a building to see who is inside.'; }
function infect(i) { sim.finish(); const first = sim.zero < 0; if (!sim.infect(i)) return; arm(false); sim.track(i, true); if (first) { selected = who = -1; begun(); } else { panel(); cast(); stats(); } }

function play(on) { playing = on; $('play').textContent = sim && sim.t >= sim.end ? 'Play again' : on ? 'Pause' : 'Play'; }
let cam = -1, own = false;             // person the camera follows; own = the viewer picked the angle
function followPerson(i) {
  cam = i; own = false; if (d3) d3.chosen = who >= 0 ? who : i;
  if (i >= 0) { setFollow(false); sim.track(i, true); if (view === 'map' && d3) document.querySelector(document.body.classList.contains('focus') ? '[data-v="both"]' : '[data-v="d3"]').click(); chase(); }
  else if (d3) { d3.follow = false; d3.focusAt = null; }
  $('fp').hidden = i < 0; if (i >= 0) $('fp').textContent = `Following ${sim.name[i]} ✕`;
}
function setFollow(on) { if (on && cam >= 0) followPerson(-1); if (d3) { d3.follow = on; if (!on) d3.focusAt = null; } $('follow').setAttribute('aria-pressed', on); }
function chase() {                    // where the action is
  if (d3 && cam >= 0) {
    if (sim.loc[cam] === Z.AWAY) return;
    d3.follow = !own; look(sim.x[cam], sim.y[cam], own ? 0 : 40); return;
  }
  if (!d3 || !d3.follow) return;
  const n = sim.noises, z = sim.zero; if (z < 0) return;
  if (n.length < 5 && sim.loc[z] !== Z.AWAY) { look(sim.x[z], sim.y[z], 55); return; }
  const near = n.filter(q => d3.inStage(q.x, q.y) && sim.t - q.t < 900), l = (near.length > 2 ? near : n).slice(-8); if (!l.length) return;
  let best = l[0], bs = Infinity;
  for (const a of l) { let s = 0; for (const b of l) s += Math.min(120, Math.hypot(a.x - b.x, a.y - b.y)); if (s < bs) { bs = s; best = a; } }
  look(best.x, best.y, 68);
}

/* ---- figures and timeline ---- */
function stats() {
  const h = sim.tally(), o = sim.out;
  $('clock').textContent = stamp(sim.t);
  $('stats').innerHTML = [['Healthy in the city', h.safe, 'var(--alive)'], ['Of whom know', h.know, '#ffffff'], ['Bitten', h.bitten, 'var(--bitten)'], ['Zombies', h.zombies, 'var(--zombie)'], ['Zombies killed', h.dead, '#8c7f8a'], ['Starved', h.starved, '#8c7f8a'], ['Got out of the city', o.car + o.train + o.foot, '#bcaebb'], ['Days of food in shops, each', Math.round(h.shelves / Math.max(1, h.safe + h.bitten)), 'var(--sun)']]
    .map(([n, v, c]) => `<div><dt><i style="background:${c}"></i>${n}</dt><dd>${num(v)}</dd></div>`).join('');
}
function doing() {
  const f = sim.facts(), n = sim.deciding(), list = n.map((v, i) => [v, i]).filter(([v, i]) => i && v).sort((a, b) => b[0] - a[0]);
  const q = sim.traffic(), wait = q.platform.reduce((a, p) => a + p[1], 0), out = [['By car', q.out.car], ['By train', q.out.train], ['On foot', q.out.foot], ['Of them bitten', q.out.bitten], ['Cars driving', q.cars - q.stuck], ['Cars stuck', q.stuck], ['Cars abandoned', q.wrecks - q.crashes], ['Cars crashed', q.crashes], ['Waiting for trains', wait]];
  $('doing').hidden = !list.length && !f[0] && !q.cars;
  const max = list.length ? list[0][0] : 1;
  const row = (n, v, m) => `<div><span>${n}</span><i style="width:${v ? Math.max(2, 46 * v / m) : 0}px"></i>${num(v)}</div>`;
  const part = (t, rows) => rows.length ? `<section><b>${t}</b>${rows.join('')}</section>` : '';
  $('doing').innerHTML = part('What healthy people know', ['Some are violent', 'Bites turn people', 'They hunt by ear', 'Crowds attract'].map((t, k) => row(t, f[k], Math.max(1, f[0])))) + part('What people chose', list.map(([v, i]) => row(i === 7 ? 'Reveal the bite' : i === 8 ? 'Hide the bite' : Z.CHOICES[i], v, max))) +
    part('Residents still healthy, by height of their home', sim.byHeight().filter(t => t[2]).map(t => `<div><span>${t[0]}</span><i style="width:${Math.round(46 * t[1] / t[2])}px"></i>${Math.round(100 * t[1] / t[2])}%</div>`)) +
    part('Leaving, and the roads', out.map(([n, v], k) => row(n, v, Math.max(1, ...(k < 4 ? out.slice(0, 4) : k < 8 ? out.slice(4, 8) : [out[8]]).map(e => e[1])))));
}
const svg = $('svg');
function chart() {
  const W = svg.clientWidth, H = svg.clientHeight, L = 44, R = 8, T = 18, B = 20; if (!W) return;
  const D = Z.DAY, span = Math.min(sim.end, [1, 2, 4, 7, 14, 30, 60, 120, 240, 365].map(d => d * D).find(d => d >= sim.t) || sim.end);
  const X = t => L + t / span * (W - L - R), all = sim.history, skip = Math.ceil(all.length / 400), rows = all.filter((h, i) => i % skip === 0 || i === all.length - 1), most = Math.max(...rows.map(h => h.safe + h.bitten + h.zombies)), unit = 10 ** Math.floor(Math.log10(most)) / 5, top = Math.ceil(most / unit) * unit, Y = v => H - B - v / top * (H - B - T);
  let s = '';
  for (const v of [0, top / 2, top]) s += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${v ? v / 1000 + 'k' : 0}</text>`;
  const n = W < 600 ? 4 : 8;
  if (span <= D) for (let h = 0; h <= n; h++) s += `<text x="${X(h * D / n)}" y="${H - 4}" text-anchor="${h === n ? 'end' : 'middle'}">${clock(h * D / n)}</text>`;
  else { const st = [1, 2, 5, 10, 20, 30, 60].find(q => span / D / q <= n) || 90; for (let d = 1; d * D < span * 1.001; d += st) s += `<text x="${X((d - 1) * D + (d > 1 ? 0 : 0))}" y="${H - 4}">Day ${d}</text>`; }
  let base = rows.map(() => 0);
  for (const [k, label] of [['zombies', 'Zombies'], ['bitten', ''], ['safe', 'Healthy']]) {
    const up = rows.map((h, i) => base[i] + h[k]);
    s += `<path fill="${COLORS[k]}" stroke="var(--bg)" stroke-width="1" d="M${up.map((v, i) => X(rows[i].t).toFixed(1) + ',' + Y(v).toFixed(1)).join('L')}L${base.map((v, i) => X(rows[i].t).toFixed(1) + ',' + Y(v).toFixed(1)).reverse().join('L')}Z"/>`;
    if (label) { let bi = 0; rows.forEach((h, i) => { if (h[k] > rows[bi][k] * 1.02) bi = i; }); if (rows[bi][k] > top * .22 && X(rows[bi].t) < X(sim.t) + 1) { const x = Math.min(W - 60, Math.max(L + 40, X(rows[bi].t) + (k === 'safe' ? 30 : 0))); if (x < X(sim.t) - 20) s += `<text x="${x}" y="${Y(base[bi] + rows[bi][k] / 2) + 4}" text-anchor="middle" style="fill:#120d16;font-weight:600">${label}</text>`; } }
    base = up;
  }
  let lx = -99;
  for (const e of sim.events) {
    if (!['turn', 'alert', 'police', 'mark'].includes(e.type)) continue;
    const x = X(e.t); s += `<line x1="${x}" x2="${x}" y1="${T - 4}" y2="${H - B}" stroke="var(--sun)" stroke-opacity=".55"/>`;
    const short = { turn: 'Patient zero turns' }[e.type] || (/whole city knows/.test(e.text) ? 'Everyone knows' : /outnumber/.test(e.text) ? 'Zombies outnumber the living' : '');
    if (short && x > lx + 6 && x + short.length * 6.4 < W) { s += `<text x="${x + 3}" y="${T - 6}">${short}</text>`; lx = x + short.length * 6.4; }
  }
  s += `<line x1="${X(sim.t)}" x2="${X(sim.t)}" y1="${T - 4}" y2="${H - B}" stroke="var(--ink)" stroke-width="2"/>`;
  svg.innerHTML = s;
  svg.scale = { L, R, W, span };
}
svg.addEventListener('pointermove', e => {
  if (!sim || !svg.scale) return;
  const { L, R, W, span } = svg.scale, x = e.clientX - svg.getBoundingClientRect().left, t = (x - L) / (W - L - R) * span, h = t <= sim.t + 3600 ? sim.history.reduce((a, b) => Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a) : null, tip = $('tip');
  if (!h || t < 0) { tip.hidden = true; return; }
  tip.hidden = false; tip.textContent = `${stamp(h.t)}  Healthy ${num(h.safe)}, bitten ${num(h.bitten)}, zombies ${num(h.zombies)}`;
  tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth, x + 10)) + 'px';
});
svg.addEventListener('pointerleave', () => { $('tip').hidden = true; });

/* ---- one building and its flats ---- */
function panel() {
  const el = $('bld'), i = selected; el.hidden = i < 0 && who < 0; if (who >= 0) return person(el); if (i < 0) return;
  const b = world.d.buildings[i], inn = sim.inside[i], n = [0, 0, 0];
  for (const k of inn) n[sim.state[k]]++;
  const kind = { home: 'Housing, tagged in OpenStreetMap', 'home?': 'Probably housing (no use tag)', hotel: 'Hotel', other: 'Not housing' }[b.k];
  let flats = '', people = 0, lived = 0;
  if (b.u && b.z) {
    const cols = b.uf;
    for (let f = b.rf - 1; f >= 0; f--) {
      let row = '';
      for (let c = 0; c < cols; c++) {
        const m = homes.get(i * 10000 + f * cols + c); let k = '';
        if (m) { lived++; people += m.length; const here = m.filter(p => sim.loc[p] === Z.INSIDE && sim.bld[p] === i);
          k = here.some(p => sim.state[p] === Z.ZOMBIE) || m.every(p => sim.state[p] >= Z.ZOMBIE) ? 'zed' : here.some(p => sim.state[p] === Z.BITTEN) ? 'bit' : here.length ? 'in' : 'out'; }
        row += `<i class="${k}"></i>`;
      }
      flats += `<div>${row}</div>`;
    }
  }
  const box = el.querySelector('.flats'), top = el.scrollTop;
  el.innerHTML = `<button class="x" aria-label="Close">✕</button><h2></h2><p class="k"></p>` + (flats ? `<p><b>About ${b.u} ${b.k === 'hotel' ? 'rooms' : 'flats'}</b> on ${b.rf} of ${b.f} floors, ${lived} occupied by ${people} people</p><div class="flats" aria-hidden="true">${flats}</div><div class="key"><span><i class="in"></i>Home</span><span><i class="out"></i>Out</span><span><i class="bit"></i>Bitten</span><span><i class="zed"></i>Lost</span><span><i></i>Empty</span></div>` : '') +
    (b.food && b.z ? `<p>${b.food.map(() => '<span class="fs"></span>').join(', ')}. Shelves: <b>${num(Math.round(sim.shelf(i)))}</b> days of food for one person (${Math.round(100 * sim.shelf(i) / sim.shelfMax[i])}%)</p>` : '') + (sim.flats[i].length ? `<p>Food in the flats: <b>${num(Math.round(sim.flats[i].reduce((s, g) => s + sim.pantry[g], 0)))}</b> days for one person</p>` : '') +
    (sim.bar[i] > 0 ? `<p>Barricade on the street door: <b>${Math.round(sim.bar[i])}%</b></p>` : '') + `<p>Inside now: <b>${n[0]}</b> healthy, <b>${n[1]}</b> bitten, <b>${n[2]}</b> zombies</p>` + (inn.length ? `<p><b>People inside</b>${inn.length > 24 ? ' (24 of ' + inn.length + ')' : ''}</p><div class="opts folk"></div>` : '');
  el.querySelector('h2').textContent = b.n || 'Building without an address'; el.querySelector('.k').textContent = (b.a ? b.a + '. ' : '') + kind;
  el.querySelectorAll('.fs').forEach((e, k) => { e.textContent = `${b.food[k][1] || 'Unnamed'} (${b.food[k][0]})`; });
  const folk = el.querySelector('.folk'); if (folk) folk.replaceChildren(...inn.slice().sort((a, b) => a - b).slice(0, 24).map(k => { const q = document.createElement('button'); q.dataset.p = k; q.textContent = sim.name[k] + ['', ', bitten', ', zombie'][sim.state[k]]; return q; }));
  el.scrollTop = top;
}
const stance = i => { if (sim.choice[i] === 7) return 'Everyone knows about the bite and keeps away'; if (sim.choice[i] === 8) return 'Acts friendly so nobody notices the bite'; const v = sim.open(i); return v === 0 ? 'Distrustful: keeps away from others and does not cooperate' : v === 1 ? 'Trusting: joins others, helps and opens the door' : 'Wary: sometimes cooperates'; };
function doingNow(i) {
  if (sim.state[i] === Z.ZOMBIE) return (sim.t - sim.born[i] < sim.o.runDays * Z.DAY ? 'Can run' : 'Slow') + (sim.isBlind(i) ? ', blind' : ', can see');
  if (sim.asleep[i]) return 'Asleep';
  if (sim.kind[i] === 4) return sim.loc[i] === Z.AWAY ? (sim.teams ? 'In an army truck' : 'Not called yet') : sim.posted(i) ? 'Building or holding a barricade' : 'On the way to a barricade';
  if (sim.kind[i] === 3) return sim.loc[i] === Z.AWAY ? 'Not called yet' : sim.defend && sim.post[i] ? (sim.posted(i) ? 'Holding a barricade' : 'On the way to a barricade') : 'Hunting zombies';
  if (sim.mode[i] === Z.MAN && sim.loc[i] === Z.STREET) return 'Militia: holding a barricade';
  if (sim.choice[i] === Z.GUARD) return sim.loc[i] === Z.STREET ? 'Militia: on the way' : 'Militia: resting';
  if (sim.mode[i] === Z.PLATFORM && sim.loc[i] === Z.STREET) return 'Waiting for a train';
  if (sim.mode[i] === Z.LOOK && sim.loc[i] === Z.STREET) return 'Watching something strange';
  if (sim.mode[i] === Z.FLEE && sim.loc[i] === Z.STREET) return sim.sneak[i] ? 'Sneaking away' : 'Running away';
  if (sim.errand[i]) return sim.errand[i] === 1 ? 'Out looking for food' : 'Carrying food back';
  if (sim.aware[i] && !sim.choice[i] && sim.loc[i] === Z.AWAY) return 'Heard the news, staying away';
  return Z.CHOICES[sim.choice[i]];
}
function cast() {
  const box = $('cast'), ids = [...sim.diaries.keys()], x = box.scrollLeft;
  box.replaceChildren(...ids.map(i => {
    const b = document.createElement('button'), n = document.createElement('b'), d = document.createElement('i'), s = document.createElement('span'), st = sim.state[i];
    d.style.background = st === 2 ? 'var(--zombie)' : st === 1 ? 'var(--bitten)' : st === 3 ? '#6b5a70' : sim.aware[i] ? '#fff' : 'var(--alive)';
    n.append(d, sim.name[i] + (i === sim.zero ? ' (patient zero)' : '')); s.textContent = st === 3 ? sim.diaries.get(i).at(-1).text : st === 2 ? `Zombie. ${doingNow(i)}. ${sim.where(i)}` : `${doingNow(i)}. ${sim.where(i)}`;
    b.dataset.i = i; b.setAttribute('aria-pressed', who === i); b.append(n, s); return b;
  }), Object.assign(document.createElement('button'), { className: 'add', textContent: 'Track someone else' }));
  box.scrollLeft = x;
}
$('cast').addEventListener('pointerdown', e => {      // the strip is redrawn often, so react on press
  const b = e.target.closest('button'); if (!b) return;
  if (b.className === 'add') { let i; do i = Math.random() * sim.people | 0; while ((sim.state[i] || sim.loc[i] === Z.AWAY) && sim.tally().safe); sim.track(i, true); select(-1, i); }
  else select(-1, +b.dataset.i);
  cast();
});
$('cast').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.i) { select(-1, +e.target.dataset.i); cast(); } });
function person(el) {
  const i = who, s = sim.state[i], b = world.d.buildings, at = sim.loc[i] === Z.INSIDE ? 'inside ' + (b[sim.bld[i]].n || 'a building') : sim.loc[i] === Z.AWAY ? 'out of the city' : sim.loc[i] === Z.VEHICLE ? sim.where(i).toLowerCase() : 'in the street';
  const kind = ['Resident', 'Hotel guest', 'Lives outside the city, here for the day', 'Police officer', 'Soldier'][sim.kind[i]], state = ['Healthy', 'Bitten', 'Zombie', 'Dead'][s], on = sim.diaries.has(i), top = el.scrollTop;
  const can = s <= 1 && sim.kind[i] < 3 && sim.loc[i] !== Z.AWAY, opt = s === 0 ? [1, 2, 3, 11, 9, 10, 4, 5, 6] : [8, 7, 3, 9, 10, 4, 5, 6];
  el.innerHTML = '<button class="x" aria-label="Close">✕</button><h2></h2><p class="k"></p><p class="c"></p>' + (s <= 1 ? '<div class="bars">' + [['Energy', sim.energy[i], Math.round(sim.energy[i])], ['Cardio', sim.cardio[i], Math.round(sim.cardio[i])], ['Trust', sim.trust[i], Math.round(sim.trust[i])], ['Bravery', sim.brave[i], Math.round(sim.brave[i])], (q => [sim.home[i] >= 0 ? 'Food at home' : 'Food', q * 10, `${q.toFixed(1)} days`])(sim.home[i] >= 0 ? sim.pantry[sim.grp[i]] / sim.gPeople[sim.grp[i]].length : sim.stock(i)), ['Missed meals', sim.hunger[i] / sim.limit[i] * 100, `${sim.hunger[i].toFixed(1)} days`]].map(([n, v, t]) => `<span>${n}</span><i><b style="width:${Math.min(100, v)}%"></b></i><span>${t}</span>`).join('') + '</div>' : '') + `<div class="opts"><button data-follow aria-pressed="${cam === i}">${cam === i ? 'Stop following' : 'Follow with camera'}</button><button data-track>${on ? 'Stop tracking' : 'Track this person'}</button>${s === 0 && sim.loc[i] !== Z.AWAY ? '<button data-virus class="virus">Give them the virus</button>' : ''}</div>` + (can ? '<p style="margin-top:12px"><b>Choose for them</b></p><div class="opts">' + opt.filter(c => c !== 1 || sim.home[i] >= 0).map(c => `<button data-c="${c}" aria-pressed="${sim.choice[i] === c}">${Z.CHOICES[c]}</button>`).join('') + '</div>' : '') + (on ? '<ol class="diary"></ol>' : '');
  el.querySelector('h2').textContent = `${sim.name[i]}, ${sim.age[i]}`;
  if (on) el.querySelector('.diary').replaceChildren(...sim.diaries.get(i).slice(-14).reverse().map(e => { const li = document.createElement('li'), t = document.createElement('time'); t.textContent = stamp(e.t); li.append(t, e.text); return li; }));
  el.scrollTop = top;
  el.querySelector('.k').textContent = `${i === sim.zero ? 'Patient zero' : kind}. ${state}, ${at}` + (sim.home[i] >= 0 ? `. Lives at ${b[sim.home[i]].n || 'an unnamed building'}.` : '.');
  el.querySelector('.c').textContent = s <= 1 && sim.kind[i] >= 3 ? doingNow(i) + '.' : s <= 1 ? `${doingNow(i)}. ${sim.aware[i] ? stance(i) + '. Knows: ' + [0, 1, 2, 4].filter(b => !b || sim.know[i] & b).map(b => Z.FACTS[b].toLowerCase()).join('; ') + '.' : 'Does not know anything is wrong.'}` : '';
}
$('bld').addEventListener('click', e => {
  const c = e.target.closest('[data-c]');
  if (e.target.closest('[data-follow]')) { followPerson(cam === who ? -1 : who); panel(); cast(); return; }
  if (e.target.closest('[data-track]')) { if (cam === who) followPerson(-1); sim.track(who, !sim.diaries.has(who)); panel(); cast(); return; }
  if (c && who >= 0) { sim.finish(); sim.way[who] = 0; sim.choose(who, +c.dataset.c, true); panel(); return; }
  if (e.target.closest('.x')) select(-1);
  if (e.target.closest('[data-virus]')) { infect(who); return; }
  const f = e.target.closest('[data-p]'); if (f) pickPerson(+f.dataset.p);
});
const pickPerson = p => { if (armed && sim.state[p] === 0) infect(p); else select(-1, p); };
function select(i, p = -1) {
  selected = i; who = p; if (d3) d3.chosen = p >= 0 ? p : cam;
  if (p >= 0 && cam < 0 && d3 && sim.loc[p] !== Z.AWAY) { setFollow(false); look(sim.x[p], sim.y[p], 40, true); }      // one look; the button keeps following
  shares(); panel(); }

/* ---- log ---- */
function table() {
  const f = sim.food; $('foodlog').textContent = `${num(f.trips)} trips for food, ${num(f.bargains)} bargains, ${num(f.thefts)} thefts of which ${num(f.caught)} caught.`;
  $('log').replaceChildren(...sim.events.map(e => { const li = document.createElement('li'), t = document.createElement('time'); t.textContent = stamp(e.t); li.append(t, e.text); return li; }));
  $('table').innerHTML = '<tr><th>Time</th><th>Healthy</th><th>Bitten</th><th>Zombies</th><th>Killed</th><th>Starved</th><th>Got out</th></tr>' + sim.history.filter(h => h.t % (sim.t <= 2 * Z.DAY ? 3600 : sim.t <= 60 * Z.DAY ? Z.DAY : 7 * Z.DAY) === 0).map(h => `<tr><td>${stamp(h.t)}</td>${[h.safe, h.bitten, h.zombies, h.dead, h.starved, h.out].map(v => `<td>${num(v)}</td>`).join('')}</tr>`).join('');
}

/* ---- main loop ---- */
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(.1, (now - last) / 1000); last = now;
  const wasEvents = sim.events.length, wasT = sim.t;
  const g = d3 && d3.ctl.target; let busy = false;
  if (jump || jumpEvent) {
    const end = performance.now() + 30; sim.focus = null;
    while (performance.now() < end && (jumpEvent || sim.t < jump)) { const q = sim.partly(end); if (q === false) break; if (q && jumpEvent && sim.events.length > wasEvents) { jumpEvent = false; break; } }
    if (sim.t >= jump) { jump = 0; if (chosen && sim.zero < 0) { const c = chosen; chosen = ''; sim.finish(); sim.begin(c); begun(); } }
    if (sim.t >= sim.end) jumpEvent = false;
    acc = 0;
  } else if (playing) {
    if (!sim.job1) {                                     // full detail where the 3D camera looks, 2D everywhere else
      sim.focus = g && view !== 'map' && speed <= 300 ? { x: g.x, y: -g.z, r: Math.max(90, Math.min(330, d3.cam.position.distanceTo(g) * 1.5)) } : null;
      acc += dt * speed;
    }
    const end = performance.now() + (speed > 300 ? 24 : 13);
    while (sim.job1 || acc >= (sim.focus ? 1 : sim.coarseDt)) { const t = sim.t, q = sim.partly(end); if (q === undefined) { busy = true; break; } if (!q) { acc = 0; break; } acc -= sim.t - t; if (performance.now() > end) { acc = Math.min(acc, sim.coarseDt); break; } }
    if (acc < 0) acc = 0;
  }
  if (g && !d3.focusAt && now - staged > 1500 && !held) { const s = world.stage; if (Math.max(Math.abs(g.x - s.x), Math.abs(-g.z - s.y)) > 340) stage(g.x, -g.z); }      // the viewer moved on: the area follows
  if (sim.t >= sim.end && wasT < sim.end) play(false);
  const slow = now - dirty > (sim.street.length > 20000 ? 700 : 250);
  if (slow) { dirty = now; stats(); doing(); cast(); shares(); chase(); if ((selected >= 0 || who >= 0) && !$('bld').matches(':active') && panel.t !== sim.t) { panel(); panel.t = sim.t; } if (sim.history.length !== chart.at || svg.clientWidth !== chart.w) { chart.at = sim.history.length; chart.w = svg.clientWidth; chart(); } }
  const alpha = Math.max(0, Math.min(1, acc)), slide = Math.max(0, Math.min(1, busy && !sim.focus ? 0 : (sim.t - sim.lastCoarse) % sim.coarseDt / sim.coarseDt + acc / sim.coarseDt));
  if (view !== 'map' && d3) d3.render(alpha, now, slide);
  if (view !== 'd3' && (sim.street.length < 15000 || view === 'map' || tick++ % 2 === 0)) map.render(sim, ill, selected, d3, alpha, slide);
}

/* ---- controls ---- */
const press = (box, b) => box.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
$('play').onclick = () => { if (sim.t >= sim.end) start(8380); else play(!playing); };
$('speeds').onclick = e => { const b = e.target.closest('button'); if (b) { speed = +b.dataset.s; press($('speeds'), b); play(true); } };
$('beginb').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.at === 'person') { $('begin').hidden = true; arm(true); return; } $('beginb').querySelectorAll('button').forEach(q => { q.disabled = true; }); if (jump) chosen = b.dataset.at; else { sim.finish(); if (sim.begin(b.dataset.at)) begun(); } };
$('virus').onclick = () => { arm(!armed); if (sim.zero < 0) $('begin').hidden = armed; };
$('incub').onchange = e => { opts.incubation = sim.o.incubation = +e.target.value; };
$('views').onclick = e => { const b = e.target.closest('button'); if (b) { view = $('main').dataset.v = b.dataset.v; press($('views'), b); } };
$('half').onclick = () => { jump = Math.min(sim.end, Math.max(jump, sim.t) + 3600); };
$('nextev').onclick = () => { jumpEvent = true; };
$('follow').onclick = () => setFollow(cam >= 0 || (d3 && !d3.follow));
$('fp').onclick = () => { followPerson(-1); panel(); };
const visit = (x, y) => { followPerson(-1); setFollow(false); const s = world.stage; if (Math.max(Math.abs(x - s.x), Math.abs(y - s.y)) > 180) stage(x, y); if (d3) d3.focus(x, y, 190); };
$('area').innerHTML = '<option value="">Switch to…</option>' + AREAS.map((a, i) => `<option value="${i}">${a[0]}</option>`).join('');
$('area').onchange = e => { const a = AREAS[+e.target.value]; if (e.target.value !== '') { visit(a[1], a[2]); $('where').textContent = a[0]; } };
$('fit').onclick = () => map.fit();
$('soundb').onclick = () => { map.sound = !map.sound; $('soundb').setAttribute('aria-pressed', map.sound); $('ear').hidden = !map.sound; };
$('zoomin').onclick = () => map.show(world.stage.x, world.stage.y, Math.min($('cv').clientWidth, $('cv').clientHeight) / 1150);
$('tableb').onclick = () => { table(); $('tabled').showModal(); };
$('tclose').onclick = () => $('tabled').close();
const side = open => { document.body.classList.toggle('focus', !open); $('lowb').textContent = open ? 'Hide lower panels' : 'Show lower panels'; $('lowb').setAttribute('aria-expanded', open); chart.w = 0; dirty = 0; };      // on the right, in place of the 2D map
$('lowb').onclick = () => side(document.body.classList.contains('focus'));
$('views').addEventListener('click', e => { if (e.target.dataset.v && e.target.dataset.v !== 'd3') side(false); });      // asking for the map puts the panel away
const F = { kill: ['kill', v => v == 0 ? 'never' : `×${(v / 100).toFixed(1)}`], runspeed: ['runSpeed', v => `${(+v).toFixed(1)} m/s`], speed: ['zombieSpeed', v => `${(+v).toFixed(1)} m/s`], police: ['police', v => num(+v)], alarm: ['alarm', v => num(+v)], soldiers: ['soldiers', v => num(+v)], army: ['army', v => v == 0 ? 'never' : num(+v)], exodus: ['exodus', v => v + '%'], cars: ['cars', v => v + '%'], trains: ['trains', v => v == 0 ? 'none' : v], seats: ['seats', v => num(+v)], cardio: ['cardio', v => v], trust: ['trust', v => v], bravery: ['bravery', v => v], outnumber: ['outnumber', v => `${v} to 1`], pantry: ['pantry', v => `${v} days`], flee: ['flee', v => v + '%'], curious: ['curious', v => v + '%'], blindp: ['blindP', v => v + '%'], blinddays: ['blindDays', v => v == 1 ? '1 day' : `${v} days`] };
const mix = [1, 2, 3, 4, 11, 6, 10, 9, 5];
$('mix').innerHTML = mix.map(c => `<label>${Z.CHOICES[c]} <output id="o-c${c}"></output><input id="c${c}" type="range" min="0" max="100" step="1"></label>`).join('');
const mixf = [0, 1, 2, 3];
$('mixf').innerHTML = mixf.map(c => `<label>${Z.FOODWAYS[c]} <output id="o-f${c}"></output><input id="f${c}" type="range" min="0" max="100" step="1"></label>`).join('');
const say = () => { const sf = mixf.reduce((s, c) => s + +$('f' + c).value, 0); for (const c of mixf) $('o-f' + c).textContent = sf ? Math.round($('f' + c).value / sf * 100) + '%' : '0%'; const sum = mix.reduce((s, c) => s + +$('c' + c).value, 0); for (const c of mix) $('o-c' + c).textContent = sum ? Math.round($('c' + c).value / sum * 100) + '%' : '0%'; $('o-iso').textContent = $('iso').value + '%'; for (const k in F) $('o-' + k).textContent = F[k][1]($(k).value); const m = +$('blind').value; $('l-blindp').hidden = m < 2; $('l-blinddays').hidden = m < 3; };
function fill(o) {
  for (const k in F) $(k).value = o[F[k][0]]; $('alert').checked = o.alert; for (const c of mix) $('c' + c).value = o.choices[c]; $('iso').value = o.isolate; for (const c of mixf) $('f' + c).value = o.foodways[c]; $('days').value = o.days; $('density').value = o.density; $('rot').value = o.rot; $('run').value = o.runDays; $('blind').value = o.blind; $('seed').value = o.seed;
  say();
}
$('form').oninput = say;
$('setb').onclick = () => { fill({ ...Z.DEFAULTS, ...opts }); $('setd').showModal(); };
$('defaults').onclick = () => { fill({ ...Z.DEFAULTS, density: light }); };
$('cancel').onclick = () => $('setd').close();
$('form').onsubmit = e => { e.preventDefault(); for (const k in F) opts[F[k][0]] = +$(k).value; opts.alert = $('alert').checked; opts.choices = Z.DEFAULTS.choices.map((v, c) => mix.includes(c) ? +$('c' + c).value : v); opts.blind = +$('blind').value; opts.isolate = +$('iso').value; opts.foodways = mixf.map(c => +$('f' + c).value); opts.days = +$('days').value; opts.density = +$('density').value; opts.rot = +$('rot').value; opts.runDays = +$('run').value; opts.seed = +$('seed').value || 1; $('setd').close(); start(8380); };
document.addEventListener('keydown', e => { if (e.code === 'Space' && !e.target.closest('button,input,select,dialog')) { e.preventDefault(); $('play').click(); } });
new ResizeObserver(() => { chart.w = 0; }).observe(svg);

/* ---- boot ---- */
const light = innerWidth <= 800 || (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4 ? 25 : 100;      // phones and small computers simulate one person in four
let held = false;
async function boot(saved) {
  if (saved && saved.opts) opts = saved.opts;
  opts.start = 'none'; delete opts.origin;      // the viewer chooses on the page
  if (!opts.density) opts.density = light;
  if (opts.choices && opts.choices.length < Z.DEFAULTS.choices.length) delete opts.choices;
  if (opts.incubation) $('incub').value = opts.incubation; else opts.incubation = +$('incub').value;
  const data = await (await fetch('data/nice.json')).json();
  world = new Z.World(data);
  map = new Map2D($('cv'), world, (x, y, b) => {
    let p = -1; if (map.k > .5) { let bd = (10 / map.k) ** 2; for (const i of sim.street) { const d = (sim.x[i] - x) ** 2 + (sim.y[i] - y) ** 2; if (d < bd) { bd = d; p = i; } } }
    visit(x, y); if (p >= 0) pickPerson(p); else select(b);
  });
  try { d3 = new View3D($('gl'), world); } catch (e) { console.error(e); }
  $('load').hidden = !!d3;
  if (!d3) $('load').textContent = 'This browser cannot show the 3D view (WebGL is off). The map still works.';
  else {
    let p = null; const c = $('gl');
    for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => { held = false; });
    c.addEventListener('pointerdown', e => { held = true; p = [e.clientX, e.clientY]; if (cam >= 0) own = true; else setFollow(false); });
    c.addEventListener('wheel', () => { if (cam >= 0) own = true; else setFollow(false); }, { passive: true });
    c.addEventListener('pointerup', e => { if (p && Math.hypot(e.clientX - p[0], e.clientY - p[1]) < 5) { const q = d3.person(e.clientX, e.clientY); q >= 0 ? pickPerson(q) : select(d3.pick(e.clientX, e.clientY)); } p = null; });
  }
  start(8380);                       // the page opens at 08:19, and waits for the viewer to say where it starts
  window.app = { get sim() { return sim; }, get d3() { return d3; }, map, select, stage, visit, jump: t => { jump = t; } };
  last = performance.now(); requestAnimationFrame(loop);
}
const hot = window.claude && window.claude.hot;
if (hot && hot.snapshot) hot.snapshot(() => ({ opts }));
const fail = e => { console.error(e); $('load').hidden = false; $('load').textContent = 'The map could not be loaded. If you opened the file directly, run a local web server (see the README).'; };
hot && hot.ready ? hot.ready(s => boot(s).catch(fail)) : boot(hot && hot.data).catch(fail);
}
