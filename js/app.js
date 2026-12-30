/* Wires the engine to the two views, the timeline and the controls. */
'use strict';
{
const $ = id => document.getElementById(id), Z = ZSim;
const clock = t => { const m = Math.floor(t / 60 + 360) % 1440; return String(m / 60 | 0).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const num = n => n.toLocaleString('en');
const COLORS = { safe: 'var(--alive)', bitten: 'var(--bitten)', zombies: 'var(--zombie)' };
let world, sim, d3, map, share, homes, selected = -1, who = -1, playing = true, speed = 60, acc = 0, last = 0, jump = 0, jumpEvent = false, opts = {}, view = 'both', dirty = 0;

function shares() {
  const { buildings } = world.d;
  buildings.forEach((b, i) => {
    const l = sim.inside[i]; let live = 0, inf = 0;
    for (const k of l) sim.state[k] === Z.HUMAN ? live++ : inf++;
    share[i][0] = b.z ? Math.min(1, live / Math.max(4, (b.u || 8) * 1.1)) : 0; share[i][1] = l.length ? inf / l.length : share[i][1] * .98;
  });
  if (d3) d3.updateBuildings(share, selected);
}
function start(from) {
  sim = new Z.Sim(world, opts);
  homes = new Map();
  for (let i = 0; i < sim.people; i++) if (sim.home[i] >= 0) { const k = sim.home[i] * 1000 + sim.homeUnit[i]; homes.has(k) ? homes.get(k).push(i) : homes.set(k, [i]); }
  share = world.d.buildings.map(() => [0, 0]);
  if (d3) { d3.reset(sim); d3.focus(sim.x[sim.zero], sim.y[sim.zero], 120); }
  who = -1; setFollow(true); acc = 0; jump = from; jumpEvent = false; play(true); shares(); panel();
}
function play(on) { playing = on; $('play').textContent = sim && sim.t >= Z.DAY ? 'Play again' : on ? 'Pause' : 'Play'; }
function setFollow(on) { if (d3) { d3.follow = on; if (!on) d3.focusAt = null; } $('follow').setAttribute('aria-pressed', on); }
function chase() {                    // where the action is
  if (!d3 || !d3.follow) return;
  const n = sim.noises, z = sim.zero;
  if (who >= 0 && sim.loc[who] !== Z.AWAY) { d3.focus(sim.x[who], sim.y[who], 40); return; }
  if (n.length < 5 && sim.loc[z] !== Z.AWAY) { d3.focus(sim.x[z], sim.y[z], 55); return; }
  const l = n.slice(-8); if (!l.length) return;
  let best = l[0], bs = Infinity;
  for (const a of l) { let s = 0; for (const b of l) s += Math.min(120, Math.hypot(a.x - b.x, a.y - b.y)); if (s < bs) { bs = s; best = a; } }
  d3.focus(best.x, best.y, 68);
}

/* ---- figures and timeline ---- */
function stats() {
  const h = sim.tally();
  $('clock').textContent = clock(sim.t);
  $('stats').innerHTML = [['Healthy here', h.safe, 'var(--alive)'], ['Bitten', h.bitten, 'var(--bitten)'], ['Zombies', h.zombies, 'var(--zombie)'], ['Zombies killed', h.dead, '#8c7f8a'], ['Out of the area', h.away, '#f4ebe4']]
    .map(([n, v, c]) => `<div><dt><i style="background:${c}"></i>${n}</dt><dd>${num(v)}</dd></div>`).join('');
}
function doing() {
  const n = sim.deciding(), list = n.map((v, i) => [v, i]).filter(([v, i]) => i && v).sort((a, b) => b[0] - a[0]);
  $('doing').hidden = !list.length;
  const max = list.length ? list[0][0] : 1;
  $('doing').innerHTML = '<b>What people chose</b>' + list.map(([v, i]) => `<div><span>${Z.CHOICES[i]}</span><i style="width:${Math.max(2, 64 * v / max)}px"></i>${num(v)}</div>`).join('');
}
const svg = $('svg');
function chart() {
  const W = svg.clientWidth, H = svg.clientHeight, L = 44, R = 8, T = 18, B = 20; if (!W) return;
  const X = t => L + t / Z.DAY * (W - L - R), rows = sim.history, top = Math.ceil(Math.max(...rows.map(h => h.safe + h.bitten + h.zombies)) / 4000) * 4000, Y = v => H - B - v / top * (H - B - T);
  let s = '';
  for (const v of [0, top / 2, top]) s += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${v ? v / 1000 + 'k' : 0}</text>`;
  for (let h = 0; h <= 24; h += W < 600 ? 6 : 3) s += `<text x="${X(h * 3600)}" y="${H - 4}" text-anchor="${h === 24 ? 'end' : 'middle'}">${clock(h * 3600)}</text>`;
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
    const short = { turn: 'Patient zero turns' }[e.type] || (/alert:/.test(e.text) ? 'Alert' : /outnumber/.test(e.text) ? 'Zombies outnumber the living' : '');
    if (short && x > lx + 6 && x + short.length * 6.4 < W) { s += `<text x="${x + 3}" y="${T - 6}">${short}</text>`; lx = x + short.length * 6.4; }
  }
  s += `<line x1="${X(sim.t)}" x2="${X(sim.t)}" y1="${T - 4}" y2="${H - B}" stroke="var(--ink)" stroke-width="2"/>`;
  svg.innerHTML = s;
  svg.scale = { L, R, W };
}
svg.addEventListener('pointermove', e => {
  if (!sim || !svg.scale) return;
  const { L, R, W } = svg.scale, x = e.clientX - svg.getBoundingClientRect().left, t = (x - L) / (W - L - R) * Z.DAY, h = sim.history[Math.round(t / 300)], tip = $('tip');
  if (!h || t < 0) { tip.hidden = true; return; }
  tip.hidden = false; tip.textContent = `${clock(h.t)}  Healthy ${num(h.safe)}, bitten ${num(h.bitten)}, zombies ${num(h.zombies)}`;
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
        const m = homes.get(i * 1000 + f * cols + c); let k = '';
        if (m) { lived++; people += m.length; const here = m.filter(p => sim.loc[p] === Z.INSIDE && sim.bld[p] === i);
          k = here.some(p => sim.state[p] === Z.ZOMBIE) || m.every(p => sim.state[p] >= Z.ZOMBIE) ? 'zed' : here.some(p => sim.state[p] === Z.BITTEN) ? 'bit' : here.length ? 'in' : 'out'; }
        row += `<i class="${k}"></i>`;
      }
      flats += `<div>${row}</div>`;
    }
  }
  const box = el.querySelector('.flats'), top = el.scrollTop;
  el.innerHTML = `<button class="x" aria-label="Close">✕</button><h2></h2><p class="k"></p>` + (flats ? `<p><b>About ${b.u} ${b.k === 'hotel' ? 'rooms' : 'flats'}</b> on ${b.rf} of ${b.f} floors, ${lived} occupied by ${people} people</p><div class="flats" aria-hidden="true">${flats}</div><div class="key"><span><i class="in"></i>Home</span><span><i class="out"></i>Out</span><span><i class="bit"></i>Bitten</span><span><i class="zed"></i>Lost</span><span><i></i>Empty</span></div>` : '') +
    (sim.bar[i] > 0 ? `<p>Barricade on the street door: <b>${Math.round(sim.bar[i])}%</b></p>` : '') + `<p>Inside now: <b>${n[0]}</b> healthy, <b>${n[1]}</b> bitten, <b>${n[2]}</b> zombies</p>` + (b.u && b.z ? '<button class="from">Restart with patient zero here</button>' : b.z ? '' : '<p>Outside the simulated area.</p>');
  el.querySelector('h2').textContent = b.n || 'Building without an address'; el.querySelector('.k').textContent = (b.a ? b.a + '. ' : '') + kind;
  el.scrollTop = top;
}
function person(el) {
  const i = who, s = sim.state[i], b = world.d.buildings, at = sim.loc[i] === Z.INSIDE ? 'inside ' + (b[sim.bld[i]].n || 'a building') : sim.loc[i] === Z.AWAY ? 'out of the area' : 'in the street';
  const kind = ['Resident', 'Hotel guest', 'Day visitor', 'Police officer'][sim.kind[i]], state = ['Healthy', 'Bitten', 'Zombie', 'Dead'][s];
  const can = s <= 1 && sim.kind[i] !== 3 && sim.loc[i] !== Z.AWAY, opt = s === 0 ? [1, 2, 3, 4, 5, 6] : [7, 8];
  el.innerHTML = '<button class="x" aria-label="Close">✕</button><h2></h2><p class="k"></p><p class="c"></p>' + (can ? '<p><b>Choose for them</b></p><div class="opts">' + opt.filter(c => c !== 1 || sim.home[i] >= 0).map(c => `<button data-c="${c}" aria-pressed="${sim.choice[i] === c}">${Z.CHOICES[c]}</button>`).join('') + '</div>' : '');
  el.querySelector('h2').textContent = i === sim.zero ? 'Patient zero' : kind;
  el.querySelector('.k').textContent = `${state}, ${at}` + (sim.home[i] >= 0 ? `. Lives at ${b[sim.home[i]].n || 'an unnamed building'}.` : '.');
  el.querySelector('.c').textContent = s <= 1 && sim.kind[i] !== 3 ? `Current choice: ${Z.CHOICES[sim.choice[i]]}` : '';
}
$('bld').addEventListener('click', e => {
  const c = e.target.closest('[data-c]');
  if (c && who >= 0) { sim.choose(who, +c.dataset.c, true); panel(); return; }
  if (e.target.closest('.x')) select(-1);
  if (e.target.closest('.from')) { opts.origin = selected; start(8380); }
});
function select(i, p = -1) { selected = i; who = p; if (d3) d3.chosen = p; if (p >= 0) setFollow(true); shares(); panel(); }

/* ---- log ---- */
function table() {
  $('log').replaceChildren(...sim.events.map(e => { const li = document.createElement('li'), t = document.createElement('time'); t.textContent = clock(e.t); li.append(t, e.text); return li; }));
  $('table').innerHTML = '<tr><th>Time</th><th>Healthy</th><th>Bitten</th><th>Zombies</th><th>Killed</th><th>Away</th></tr>' + sim.history.filter(h => h.t % 3600 === 0).map(h => `<tr><td>${clock(h.t)}</td>${[h.safe, h.bitten, h.zombies, h.dead, h.away].map(v => `<td>${num(v)}</td>`).join('')}</tr>`).join('');
}

/* ---- main loop ---- */
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(.1, (now - last) / 1000); last = now;
  const wasEvents = sim.events.length, wasT = sim.t;
  if (jump || jumpEvent) {
    const end = performance.now() + 24;
    while (performance.now() < end && (jumpEvent || sim.t < jump) && sim.step()) if (sim.events.length > wasEvents) { if (jumpEvent) { jumpEvent = false; break; } }
    if (sim.t >= jump) jump = 0;
    if (sim.t >= Z.DAY) jumpEvent = false;
    acc = 0;
  } else if (playing) {
    acc += dt * speed; const end = performance.now() + 14;
    while (acc >= 1) { if (!sim.step()) { acc = 0; break; } acc--; if (performance.now() > end) { acc = 0; break; } }
  }
  if (sim.t >= Z.DAY && wasT < Z.DAY) play(false);
  const slow = now - dirty > 250;
  if (slow) { dirty = now; stats(); doing(); shares(); chase(); if ((selected >= 0 || who >= 0) && !$('bld').matches(':active')) panel(); if (sim.t / 300 | 0 !== chart.at || svg.clientWidth !== chart.w) { chart.at = sim.t / 300 | 0; chart.w = svg.clientWidth; chart(); } }
  if (view !== 'map' && d3) d3.render(Math.min(1, acc), now);
  if (view !== 'd3') map.render(sim, share, selected, view === 'both' ? d3 : null);
}

/* ---- controls ---- */
const press = (box, b) => box.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
$('play').onclick = () => { if (sim.t >= Z.DAY) start(8380); else play(!playing); };
$('speeds').onclick = e => { const b = e.target.closest('button'); if (b) { speed = +b.dataset.s; press($('speeds'), b); play(true); } };
$('incub').onchange = e => { opts.incubation = sim.o.incubation = +e.target.value; };
$('views').onclick = e => { const b = e.target.closest('button'); if (b) { view = $('main').dataset.v = b.dataset.v; press($('views'), b); } };
$('half').onclick = () => { jump = Math.min(Z.DAY, Math.max(jump, sim.t) + 1800); };
$('nextev').onclick = () => { jumpEvent = true; };
$('follow').onclick = () => setFollow(d3 && !d3.follow);
$('square').onclick = () => { setFollow(false); if (d3) d3.focus(0, 15, 190); };
$('fit').onclick = () => map.fit();
$('tableb').onclick = () => { table(); $('tabled').showModal(); };
$('tclose').onclick = () => $('tabled').close();
const F = { speed: ['zombieSpeed', v => `${(+v).toFixed(1)} m/s`], police: ['police', v => v] };
const mix = [1, 2, 3, 4, 5, 6];
$('mix').innerHTML = mix.map(c => `<label>${Z.CHOICES[c]} <output id="o-c${c}"></output><input id="c${c}" type="range" min="0" max="100" step="1"></label>`).join('');
const say = () => { const sum = mix.reduce((s, c) => s + +$('c' + c).value, 0); for (const c of mix) $('o-c' + c).textContent = sum ? Math.round($('c' + c).value / sum * 100) + '%' : '0%'; $('o-iso').textContent = $('iso').value + '%'; for (const k in F) $('o-' + k).textContent = F[k][1]($(k).value); };
function fill(o) {
  for (const k in F) $(k).value = o[F[k][0]]; $('alert').checked = o.alert; for (const c of mix) $('c' + c).value = o.choices[c]; $('iso').value = o.isolate; $('seed').value = o.seed;
  const b = world.d.buildings[o.origin >= 0 ? o.origin : sim.zeroHome]; $('origin').textContent = `Patient zero lives at ${b.n || 'an unnamed building'}. To move them, click a building and choose “Restart with patient zero here”.`; say();
}
$('form').oninput = say;
$('setb').onclick = () => { fill({ ...Z.DEFAULTS, ...opts }); $('setd').showModal(); };
$('defaults').onclick = () => { opts.origin = -1; fill(Z.DEFAULTS); };
$('cancel').onclick = () => $('setd').close();
$('form').onsubmit = e => { e.preventDefault(); for (const k in F) opts[F[k][0]] = +$(k).value; opts.alert = $('alert').checked; opts.choices = [0, ...mix.map(c => +$('c' + c).value)]; opts.isolate = +$('iso').value; opts.seed = +$('seed').value || 1; $('setd').close(); start(8380); };
document.addEventListener('keydown', e => { if (e.code === 'Space' && !e.target.closest('button,input,dialog')) { e.preventDefault(); $('play').click(); } });
new ResizeObserver(() => { chart.w = 0; }).observe(svg);

/* ---- boot ---- */
async function boot(saved) {
  if (saved && saved.opts) opts = saved.opts;
  if (opts.incubation) $('incub').value = opts.incubation; else opts.incubation = +$('incub').value;
  const data = await (await fetch('data/massena.json')).json();
  world = new Z.World(data);
  map = new Map2D($('cv'), data, (x, y, b) => { if (d3) { setFollow(false); d3.focus(x, y, 110); } select(b); });
  try { d3 = new View3D($('gl'), data); } catch (e) { console.error(e); }
  $('load').hidden = !!d3;
  if (!d3) $('load').textContent = 'This browser cannot show the 3D view (WebGL is off). The map still works.';
  else {
    let p = null; const c = $('gl');
    c.addEventListener('pointerdown', e => { p = [e.clientX, e.clientY]; setFollow(false); });
    c.addEventListener('wheel', () => setFollow(false), { passive: true });
    c.addEventListener('pointerup', e => { if (p && Math.hypot(e.clientX - p[0], e.clientY - p[1]) < 5) { const q = d3.person(e.clientX, e.clientY); q >= 0 ? select(-1, q) : select(d3.pick(e.clientX, e.clientY)); } p = null; });
  }
  start(8380);                       // the page opens at 08:19, minutes before patient zero turns
  window.app = { get sim() { return sim; }, get d3() { return d3; }, map, select, jump: t => { jump = t; } };
  last = performance.now(); requestAnimationFrame(loop);
}
const hot = window.claude && window.claude.hot;
if (hot && hot.snapshot) hot.snapshot(() => ({ opts }));
const fail = e => { console.error(e); $('load').hidden = false; $('load').textContent = 'The map could not be loaded. If you opened the file directly, run a local web server (see the README).'; };
hot && hot.ready ? hot.ready(s => boot(s).catch(fail)) : boot(hot && hot.data).catch(fail);
}
