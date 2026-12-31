/* Wires the engine to the two views, the timeline and the controls. */
'use strict';
{
const $ = id => document.getElementById(id), Z = ZSim;
const day = t => Math.floor((t + 21600) / 86400) + 1, stamp = t => `Day ${day(t)}, ${clock(t)}`;
const clock = t => { const m = Math.floor(t / 60 + 360) % 1440; return String(m / 60 | 0).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const num = n => n.toLocaleString('en');
const COLORS = { safe: 'var(--alive)', bitten: 'var(--bitten)', zombies: 'var(--zombie)' };
let world, link, sim, d3, map, homes, staged = 0, chased = 0, tick = 0, selected = -1, who = -1, playing = true, speed = 1, last = 0, asked = 0, jump = 0, opts = {}, view = 'both', dirty = 0, fast = false;

function shares() { if (d3) d3.updateBuildings(sim.live, sim.ill, selected, sim.bare); }
const refresh = () => { shares(); panel(); cast(); stats(); };
/* ---- the one area shown in 3D and simulated in detail ---- */
function stage(x, y) {
  world.setStage(x, y); link.call('stage', x, y); staged = performance.now();
  if (d3) { d3.stage(); shares(); }
  $('area').value = ''; $('where').textContent = Map2D.area(x, y);
}
function look(x, y, dist, now) {       // point the 3D camera somewhere, moving the area along when needed
  const s = world.stage;
  if (Math.max(Math.abs(x - s.x), Math.abs(y - s.y)) > 300) { if (!now && performance.now() - staged < 6000) return; stage(x, y); }
  if (d3) d3.focus(x, y, dist);
}
function start(from, resume) {                 // the engine makes a new city; `ready` goes on when it is there
  if (world.stage.x || world.stage.y !== 40) { world.setStage(0, 40); if (d3 && sim) d3.stage(); }
  ready.asked = false; jump = from; chosen = ''; who = selected = cam = -1; $('wide').hidden = true; link.start({ ...opts }, resume);
}
function ready(s) {
  sim = s; waiting(); $('where').textContent = world.place.centre; $('few').hidden = sim.o.density >= 100; $('few').textContent = `${Math.round(sim.o.density)}% of the population simulated`;
  homes = new Map();
  for (let i = 0; i < sim.people; i++) if (sim.home[i] >= 0) { const k = sim.home[i] * 10000 + sim.homeUnit[i]; homes.has(k) ? homes.get(k).push(i) : homes.set(k, [i]); }
  if (d3) d3.reset(sim); look(0, 0, 190, true); chart.at = -1;
  arm(false); $('begin').hidden = false; $('beginb').querySelectorAll('button').forEach(b => { b.disabled = false; }); followPerson(-1); setFollow(true); play(false); shares(); panel(); cast();
  if (sim.resumed) { jump = 0; opts = { ...sim.o, start: 'none' }; delete opts.origin; $('begin').hidden = sim.begun; if (hot0 && hot0.on) { hot0.on = false; const b = document.querySelector(`#speeds [data-s="${hot0.speed}"]`); if (b) b.click(); else play(true); note('The page was updated. Your run goes on.'); } else note(`Your run goes on from ${stamp(sim.t)}. Press Play.`); if (sim.zero >= 0 && sim.loc[sim.zero] !== Z.AWAY) look(sim.x[sim.zero], sim.y[sim.zero], 110, true); }
  if (sim.moved) { $('begin').hidden = true; regions(); note(`${stamp(sim.t)}: you now see ${world.place.title}.`); if (sim.zero >= 0 && sim.loc[sim.zero] !== Z.AWAY) look(sim.x[sim.zero], sim.y[sim.zero], 190, true); link.call('keep'); if (again) play(true); again = false; }
  if (!sim.begun && !ready.asked) { ready.asked = true; virus(); }             // first the virus, then where it starts
}
let noted = 0; function note(t) { $('hint').hidden = false; $('hint').textContent = t; clearTimeout(noted); noted = setTimeout(() => { $('hint').hidden = !armed && !aimed; }, 7000); }
/* ---- countermeasures ---- */
let aimed = '';                        // an order that waits for a place on the map
const AIM = { people: 'Click the street or the building where they should appear.', area: 'Click the place that soldiers should secure.', wall: 'Click the street to block.', food: 'Click where the helicopter should drop food.', build: 'Click the street to block. The dots show where it is easiest.' }, WHY = { nobody: 'There are no soldiers in this run.', nowhere: 'There is no street here.', dead: 'This is a dead neighbourhood: soldiers do not go in.', none: 'Nothing can be done here.', busy: 'Nobody is free for this now.', away: 'This person cannot do it now.', far: 'That street is out of reach.', stands: 'A barricade already stands there.' };
const aim = w => { arm(false); aimed = w; map.sites = w === 'wall' || w === 'build'; clearTimeout(noted); $('hint').hidden = !w; $('hint').textContent = AIM[w] || ''; $('maph').textContent = AIM[w] || 'Click the map to show that place in 3D'; if (w && innerWidth <= 800) $('map').scrollIntoView({ block: 'center' }); };
async function order(what, x, y) { const r = await link.call('order', what, x, y); commands(); refresh(); if (AIM[what]) { if (r === true) aim(''); note(r === true ? 'The order is given.' : WHY[r] || 'Not possible.'); } link.call('keep'); }
let builder = -1;                      // the person who will build the barricade
function place(x, y) {
  if (!aimed) return false; if (aimed === 'people') { addHere(x, y); return true; } if (aimed !== 'build') { order(aimed, x, y); return true; }
  link.call('build', builder, x, y).then(r => { if (r === true) aim(''); note(r === true ? `${sim.name[builder]} sets off to block that street.` : WHY[r] || 'Not possible.'); refresh(); }); return true;
}
function askBuild(i) {                 // the viewer picks the street on the map, or on the ground in 3D
  builder = i; if (view === 'd3' || document.body.classList.contains('news') || !document.body.classList.contains('focus')) { news(false); document.querySelector('[data-v="both"]').click(); }
  aim('build'); map.show(sim.x[i], sim.y[i], Math.min($('cv').clientWidth || 500, $('cv').clientHeight || 500) / 700);
}
/* ---- the news feed ---- */
const VOICE = { 'City hall': '#ffd9a8', Police: '#4f9dff', Army: '#4fd86a', Transport: '#7fe3e0', Firefighters: '#ff6a5c', Neighbours: '#ffe14a', Witness: '#e0559a', 'Other regions': '#a9b8c6' }; let only = '';
function news(open) { document.body.classList.toggle('news', open); $('feedb').setAttribute('aria-pressed', open); feed.at = -1; if (open) { feed(); if (innerWidth <= 800) $('feed').scrollIntoView(); } }
function feed() {
  if (!document.body.classList.contains('news')) return; const l = sim.posts, key = (l.length ? l.at(-1).t + l.at(-1).text : '') + l.length + only; if (feed.at === key) return; feed.at = key;
  $('feedf').innerHTML = ['', ...Object.keys(VOICE)].map(v => `<button data-w="${v}" aria-pressed="${v === only}">${v || 'All'}</button>`).join('');
  const list = l.filter(p => !only || p.who === only).slice(-150).reverse(); $('posts').replaceChildren(...(list.length ? list : [{ who: '', text: 'Nothing yet.' }]).map(p => {
    const li = document.createElement('li'), d = document.createElement('div'), q = document.createElement('p'); q.textContent = p.text; if (p.who) { const i = document.createElement('i'), b = document.createElement('b'), t = document.createElement('time'); i.style.background = VOICE[p.who]; b.textContent = p.who; t.textContent = stamp(p.t); d.append(i, b, t); } li.append(d, q);
    if (p.x !== undefined) { const b = document.createElement('button'); b.textContent = 'Go there'; b.dataset.x = p.x; b.dataset.y = p.y; li.append(b); } return li; }));
}
$('feedb').onclick = () => { const on = !document.body.classList.contains('news'); if (on) side(false); news(on); };
$('feedf').onclick = e => { const b = e.target.closest('button'); if (b) { only = b.dataset.w; feed(); } };
$('posts').onclick = e => { const b = e.target.closest('button'); if (b) visit(+b.dataset.x, +b.dataset.y); };
function commands() {
  const m = sim.sums.measures, dead = num(m.shootAt), begun = sim.begun, P = world.place;
  const row = (t, d, b, w, off) => `<div class="do"><div><b>${t}</b><span>${d}</span></div><button data-o="${w}"${off ? ' disabled' : ''}>${b}</button></div>`;
  const gun = (v, who) => v === true ? 'They shoot at zombies. Shots are loud and draw more of them.' : v === false ? 'They hold their fire.' : `${who} wait for the order. It comes by itself after ${dead} dead.`;
  $('cmds').textContent = begun ? 'You decide how to fight the epidemic, or you leave it to the authorities.' : 'The outbreak has not started yet. You can already prepare the city.';
  const html = `<section><h3>People</h3>` + row('Warn the whole city', m.alarm ? 'Everyone has been warned.' : 'People go home and hide. The police are called.', m.alarm ? 'Done' : 'Warn everyone', 'alarm', m.alarm) +
    row('Curfew', m.curfew ? 'In force. People with little trust ignore it.' : 'No more school, work or outings. People with little trust ignore it.', m.curfew ? 'End the curfew' : 'Start the curfew', m.curfew ? 'curfew-off' : 'curfew-on') +
    row('Food by helicopter', m.food ? `The helicopter is back in ${Math.ceil(m.food / 3600)} h.` : 'Five days of food for everybody at home within 250 m. Very loud.', 'Choose the place', 'food', m.food > 0) +
    row('Firefighters', !m.firemen ? 'They stay at the fire station by your order.' : `They take the bitten to hospital. ${num(m.care.trucks)} fire engines, ${num(m.care.out)} on a call. Taken to hospital: ${num(m.care.fetched)}. Crews lost: ${num(m.care.lost)}.${m.care.overrun ? ` Hospitals overrun: ${m.care.overrun} of ${m.care.hospitals}.` : ''}`, m.firemen ? 'Keep them in' : 'Send them out again', m.firemen ? 'fire-stop' : 'fire-run') +
    `</section><section><h3>Roads, trains and boats</h3>` + row(P.roads ? 'Close every road out of Nice' : 'Close every road out of the region', m.closed ? P.roads || 'Closed. Nobody gets in or out by road, and the boats to the islands stop.'.replace(world.boats.length ? '' : ', and the boats to the islands stop', '') : (P.roads ? P.roads.replace('Closed: t', 'T') : 'Every road and path that leaves the map.') + ' Nobody gets in or out by road.', m.closed ? 'Done' : 'Close the roads', 'close', m.closed) +
    row('Trains', m.rail ? 'They run and can carry the infection.' + (m.blocked.length ? ` Blocked by an infested train: ${m.blocked.join(', ')}.` : '') : 'Stopped by your order.', m.rail ? 'Stop them' : 'Let them run', m.rail ? 'trains-stop' : 'trains-run') +
    (world.lines.some(l => !l.kind) ? row('Trams', m.tram ? 'They run and can carry the infection.' + (m.tramEnd ? ` They stop by themselves after ${num(m.tramEnd)} infected.` : '') : 'They do not run.', m.tram ? 'Stop them' : 'Let them run', m.tram ? 'trams-stop' : 'trams-run') : '') +
    (m.sea ? row('Ferries and yachts', m.boat ? `They still take people out of the ports, even with the roads closed, and can carry the infection to the next region. ${num(m.yachts)} yachts and small boats are left.` : 'Kept in port by your order.', m.boat ? 'Keep them in port' : 'Let them leave', m.boat ? 'boats-stop' : 'boats-run') +
      row('Rescue from the beaches', m.saving ? `Under way by day: ${num(m.saved)} people are safe on the ships. The crowds are loud.` : (m.rescue && m.saving === null ? `Pontoons and large ships come by themselves on day ${m.rescue + 1} of the outbreak. ` : '') + 'The crowds on the beach draw zombies. People with little trust stay at home.', m.saving ? 'End it' : 'Start now', m.saving ? 'rescue-off' : 'rescue-on') : '') +
    `</section><section><h3>Police</h3>` + row('Police officers', !m.cops ? 'There are none in this run.' : m.police === 2 ? 'They are in the city.' : m.police ? 'On their way.' : 'They come 15 minutes after the warning.', m.police === 2 ? 'Done' : 'Call them now', 'police-call', m.police === 2 || !m.cops) + row('Police guns', gun(m.fireP, 'Officers'), m.fireP ? 'Hold fire' : 'Shoot now', m.fireP ? 'police-hold' : 'police-fire') +
    `</section><section><h3>Army</h3>` + row('Soldiers', !m.soldiers ? 'There are none in this run.' : m.army ? `They block the streets around contaminated areas. ${m.free} teams are free for your orders.` : 'They come when the roads are closed, or when you call them.', m.army ? 'Done' : 'Call them now', 'army-call', m.army || !m.soldiers) + row('Army guns', gun(m.fireA, 'Soldiers'), m.fireA ? 'Hold fire' : 'Shoot now', m.fireA ? 'army-hold' : 'army-fire') +
    row('Secure an area', 'Soldiers block all the streets around the place you choose.', 'Choose the place', 'area', !m.soldiers) + row('Block a street', 'One team builds a barricade and holds it.', 'Choose the street', 'wall', !m.soldiers) + '</section>' +
    (m.orders.length ? '<section><h3>Your orders to the army</h3>' + m.orders.map(o => row(o.kind === 'wall' ? 'Block a street' : 'Secure an area', `Near ${Map2D.area(o.x, o.y)}. ${o.done} of ${o.teams} teams have their barricade ready.`, 'Cancel', 'cancel:' + o.id)).join('') + '</section>' : '');
  if (html !== commands.was) { commands.was = html; $('cmd').innerHTML = html; }                // only when something changed: a button must not vanish under the pointer
}
$('cmdb').onclick = () => { aim(''); link.call('sync').then(() => { commands(); $('cmdd').showModal(); }); };
$('cmdc').onclick = () => $('cmdd').close();
$('cmd').onclick = e => { const b = e.target.closest('[data-o]'); if (!b) return; const [w, id] = b.dataset.o.split(':'); if (AIM[w]) { $('cmdd').close(); if (view === 'd3' && innerWidth > 800) document.querySelector('[data-v="both"]').click(); aim(w); } else order(w, id ? +id : undefined); };
/* ---- who has the virus first, and giving it to someone later ---- */
let chosen = '', armed = false;        // place picked while the morning is still being computed; armed = the next person clicked gets the virus
function begun() {                     // the outbreak has a patient zero
  $('begin').hidden = true; const z = sim.zero;
  setFollow(true); look(sim.x[z], sim.y[z], 110, true); if (d3) d3.follow = true; play(true); refresh();
}
async function begin(where) { if (await link.call('begin', where)) begun(); }
function arm(on) { if (on) aimed = ''; armed = on; $('virus').setAttribute('aria-pressed', on); $('hint').hidden = !on; $('hint').textContent = 'Click a person in the street, or a building to see who is inside.'; }
async function infect(i) { const r = await link.call('infect', i); if (!r) return; arm(false); if (r === 'first') { selected = who = -1; begun(); } else refresh(); }

function play(on) { if (playing && !on && sim && sim.begun) link.call('keep'); playing = on; $('play').textContent = sim && sim.t >= sim.end ? 'Play again' : on ? 'Pause' : 'Play'; }
let cam = -1, own = false;             // person the camera follows; own = the viewer picked the angle
function followPerson(i) {
  cam = i; own = false; if (d3) d3.chosen = who >= 0 ? who : i;
  if (i >= 0) { setFollow(false); link.call('track', i, true).then(refresh); if (view === 'map' && d3) document.querySelector(document.body.classList.contains('focus') ? '[data-v="both"]' : '[data-v="d3"]').click(); chase(); }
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
  const h = sim.sums.tally, o = sim.out;
  $('clock').textContent = stamp(sim.t);
  $('stats').innerHTML = [['Healthy in the city', h.safe, 'var(--alive)'], ['Of whom know', h.know, 'var(--alive)'], ['Bitten', h.bitten, 'var(--bitten)'], ['Zombies', h.zombies, 'var(--zombie)'], ['Died of a bite for good', h.killed, '#8c7f8a'], ['Zombies gone', h.dead, '#8c7f8a'], ['Starved', h.starved, '#8c7f8a'], ['Got out of the city', o.car + o.train + o.foot + (o.boat || 0) + (o.rescued || 0), '#bcaebb'], ['Days of food in shops, each', Math.round(h.shelves / Math.max(1, h.safe + h.bitten)), 'var(--sun)']]
    .map(([n, v, c]) => `<div><dt><i style="background:${c}"></i>${n}</dt><dd>${num(v)}</dd></div>`).join('');
}
function doing() {
  const h = sim.sums.tally, f = sim.sums.facts, n = sim.sums.deciding, list = n.map((v, i) => [v, i]).filter(([v, i]) => i && v).sort((a, b) => b[0] - a[0]);
  const q = sim.sums.traffic, wait = q.platform.reduce((a, p) => a + p[1], 0), out = [['By car', q.out.car], ['By train', q.out.train], ['On foot', q.out.foot], ['By boat', q.out.boat || 0], ['Rescued from the beach', q.out.rescued || 0], ['Of them bitten', q.out.bitten], ['Cars driving', q.cars - q.stuck], ['Cars stuck', q.stuck], ['Cars abandoned', q.wrecks - q.crashes], ['Cars crashed', q.crashes], ['Waiting for trains or boats', wait], ['On trams, trains, boats', q.aboard], ['Rides with zombies', q.infested]];
  $('doing').hidden = !list.length && !f[0] && !q.cars;
  const max = list.length ? list[0][0] : 1;
  const row = (n, v, m) => `<div><span>${n}</span><i style="width:${v ? Math.max(2, 46 * v / m) : 0}px"></i>${num(v)}</div>`;
  const part = (t, rows) => rows.length ? `<section><b>${t}</b>${rows.join('')}</section>` : '';
  $('doing').innerHTML = part('What healthy people know', ['Some are violent', 'Bites turn people', 'They hunt by ear', 'Crowds attract'].map((t, k) => row(t, f[k], Math.max(1, f[0])))) + part('What people chose', list.map(([v, i]) => row(i === 7 ? 'Reveal the bite' : i === 8 ? 'Hide the bite' : Z.CHOICES[i], v, max))) +
    (h.rotted || h.wasted || h.feuds ? part('Zombies that ended by themselves', [row('Starved', h.wasted, Math.max(h.rotted, h.wasted, h.feuds)), row('Fell apart', h.rotted, Math.max(h.rotted, h.wasted, h.feuds)), row('Killed by another', h.feuds, Math.max(h.rotted, h.wasted, h.feuds))]) : '') +
    (sim.begun ? part('The virus', [['Bites that kill for good', h.lethal], ['At the start', sim.o.lethal / 100]].map(([t, v]) => `<div><span>${t}</span><i style="width:${Math.round(46 * v)}px"></i>${Math.round(100 * v)}%</div>`)) : '') +
    part('Residents still healthy, by height of their home', sim.sums.byHeight.filter(t => t[2]).map(t => `<div><span>${t[0]}</span><i style="width:${Math.round(46 * t[1] / t[2])}px"></i>${Math.round(100 * t[1] / t[2])}%</div>`)) +
    part('Leaving, and the roads', out.map(([n, v], k) => row(n, v, Math.max(1, ...(k < 6 ? out.slice(0, 6) : k < 10 ? out.slice(6, 10) : k < 12 ? out.slice(10, 12) : [out[12]]).map(e => e[1])))));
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
function inside(b) { const l = [], { bld, loc } = sim; for (let i = 0; i < sim.N; i++) if (bld[i] === b && loc[i] === Z.INSIDE) l.push(i); return l; }
function panel() {
  const el = $('bld'), i = selected; el.hidden = i < 0 && who < 0; if (who >= 0) return person(el); if (i < 0) return;
  const b = world.d.buildings[i], inn = inside(i), n = [0, 0, 0];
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
    (b.food && b.z ? `<p>${b.food.map(() => '<span class="fs"></span>').join(', ')}. Shelves: <b>${num(Math.round(sim.shelf[i]))}</b> days of food for one person (${Math.round(100 * sim.shelf[i] / sim.shelfMax[i])}%)</p>` : '') + (sim.sel.i === i && sim.sel.food >= 0 ? `<p>Food in the flats: <b>${num(Math.round(sim.sel.food))}</b> days for one person</p>` : '') +
    (sim.bar[i] > 0 ? `<p>Barricade on the street door: <b>${Math.round(sim.bar[i])}%</b></p>` : '') + `<p>Inside now: <b>${n[0]}</b> healthy, <b>${n[1]}</b> bitten, <b>${n[2]}</b> zombies</p>` + (inn.length ? `<p><b>People inside</b>${inn.length > 24 ? ' (24 of ' + inn.length + ')' : ''}</p><div class="opts folk"></div>` : '');
  el.querySelector('h2').textContent = b.n || 'Building without an address'; el.querySelector('.k').textContent = (b.a ? b.a + '. ' : '') + kind;
  el.querySelectorAll('.fs').forEach((e, k) => { e.textContent = `${b.food[k][1] || 'Unnamed'} (${b.food[k][0]})`; });
  const folk = el.querySelector('.folk'); if (folk) folk.replaceChildren(...inn.slice(0, 24).map(k => { const q = document.createElement('button'); q.dataset.p = k; q.textContent = sim.name[k] + ['', ', bitten', ', zombie'][sim.state[k]]; return q; }));
  el.scrollTop = top;
}
function cast() {
  const box = $('cast'), ids = [...sim.diaries.keys()].filter(i => sim.cards.has(i)), x = box.scrollLeft;
  box.replaceChildren(...ids.map(i => {
    const b = document.createElement('button'), n = document.createElement('b'), d = document.createElement('i'), s = document.createElement('span'), c = sim.cards.get(i), st = c.state;
    d.style.background = st === 2 ? 'var(--zombie)' : st === 1 ? 'var(--bitten)' : st === 3 ? '#6b5a70' : c.aware ? '#fff' : 'var(--alive)';
    n.append(d, sim.name[i] + (i === sim.zero && !sim.foreign ? ' (patient zero)' : '')); s.textContent = st === 3 ? sim.diaries.get(i).at(-1).text : st === 2 ? `Zombie. ${c.doing}. ${c.where}` : `${c.doing}. ${c.where}`;
    b.dataset.i = i; b.setAttribute('aria-pressed', who === i); b.append(n, s); return b;
  }), Object.assign(document.createElement('button'), { className: 'add', textContent: 'Track someone else' }));
  box.scrollLeft = x;
}
$('cast').addEventListener('pointerdown', e => {      // the strip is redrawn often, so react on press
  const b = e.target.closest('button'); if (!b) return;
  if (b.className === 'add') { let i; do i = Math.random() * sim.people | 0; while ((sim.state[i] || sim.loc[i] === Z.AWAY) && sim.sums.tally.safe); link.call('track', i, true).then(cast); select(-1, i); }
  else select(-1, +b.dataset.i);
  cast();
});
$('cast').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.i) { select(-1, +e.target.dataset.i); cast(); } });
function person(el) {
  const i = who, q = sim.cards.get(i); if (naming === i && $('rn')) return; if (!q) { el.hidden = true; return; }      // comes with the next answer
  const s = q.state, b = world.d.buildings, at = q.loc === Z.INSIDE ? 'inside ' + (b[q.bld].n || 'a building') : q.loc === Z.AWAY ? 'out of the city' : q.loc === Z.VEHICLE ? q.where.toLowerCase() : 'in the street';
  const kind = ['Resident', 'Hotel guest', 'Lives outside the city, here for the day', 'Police officer', 'Soldier'][sim.kind[i]], state = ['Healthy', 'Bitten', 'Zombie', 'Dead'][s], on = sim.diaries.has(i), top = el.scrollTop;
  const can = s <= 1 && sim.kind[i] < 3 && q.loc !== Z.AWAY, opt = s === 0 ? [1, 2, 3, 11, 9, 10, 4, 5, 6] : [8, 7, 3, 9, 10, 4, 5, 6];
  el.innerHTML = '<button class="x" aria-label="Close">✕</button><h2></h2><p class="k"></p><p class="c"></p>' + (s <= 1 ? '<div class="bars">' + [['Energy', q.energy, Math.round(q.energy)], ['Cardio', q.cardio, Math.round(q.cardio)], ['Trust', q.trust, Math.round(q.trust)], ['Bravery', q.brave, Math.round(q.brave)], [sim.home[i] >= 0 ? 'Food at home' : 'Food', q.food * 10, `${q.food.toFixed(1)} days`], ['Missed meals', q.hunger / q.limit * 100, `${q.hunger.toFixed(1)} days`]].map(([n, v, t]) => `<span>${n}</span><i><b style="width:${Math.min(100, v)}%"></b></i><span>${t}</span>`).join('') + '</div>' : '') + `<div class="opts"><button data-follow aria-pressed="${cam === i}">${cam === i ? 'Stop following' : 'Follow with camera'}</button><button data-name>Rename</button><button data-track>${on ? 'Stop tracking' : 'Track this person'}</button>${s === 0 && q.loc !== Z.AWAY ? '<button data-virus class="virus">Give them the virus</button>' : ''}</div>` + (can ? '<p style="margin-top:12px"><b>Choose for them</b></p><div class="opts">' + opt.filter(c => c !== 1 || sim.home[i] >= 0).map(c => `<button data-c="${c}" aria-pressed="${q.choice === c}">${Z.CHOICES[c]}</button>`).join('') + '</div>' : '') + (on ? '<ol class="diary"></ol>' : '');
  el.querySelector('h2').textContent = `${sim.name[i]}, ${q.age}`;
  if (on) el.querySelector('.diary').replaceChildren(...sim.diaries.get(i).slice(-14).reverse().map(e => { const li = document.createElement('li'), t = document.createElement('time'); t.textContent = stamp(e.t); li.append(t, e.text); return li; }));
  el.scrollTop = top;
  el.querySelector('.k').textContent = `${i === sim.zero && !sim.foreign ? 'Patient zero' : kind}. ${state}, ${at}` + (sim.home[i] >= 0 ? `. Lives at ${b[sim.home[i]].n || 'an unnamed building'}.` : '.');
  el.querySelector('.c').textContent = s <= 1 && sim.kind[i] >= 3 ? q.doing + '.' : s <= 1 ? `${q.doing}. ${q.aware ? q.stance + '. Knows: ' + [0, 1, 2, 4].filter(b => !b || q.know & b).map(b => Z.FACTS[b].toLowerCase()).join('; ') + '.' : 'Does not know anything is wrong.'}` : '';
}
$('bld').addEventListener('click', e => {
  const c = e.target.closest('[data-c]');
  if (e.target.closest('[data-follow]')) { followPerson(cam === who ? -1 : who); panel(); cast(); return; }
  if (e.target.closest('[data-track]')) { if (cam === who) followPerson(-1); link.call('track', who, !sim.diaries.has(who)).then(refresh); return; }
  if (c && +c.dataset.c === 9) { askBuild(who); return; }
  if (c && who >= 0) { link.call('choose', who, +c.dataset.c).then(refresh); return; }
  if (e.target.closest('.x')) select(-1);
  if (e.target.closest('[data-virus]')) { infect(who); return; }
  if (e.target.closest('[data-name]')) { rename(who); return; }
  const f = e.target.closest('[data-p]'); if (f) pickPerson(+f.dataset.p);
});
const pickPerson = p => { if (armed && sim.state[p] === 0) infect(p); else select(-1, p); };
let naming = -1;                       // whose name is being typed
function rename(i) {
  const h = $('bld').querySelector('h2'), f = document.createElement('form'), q = document.createElement('input'), b = document.createElement('button'); naming = i; f.id = 'rn'; q.type = 'text'; q.maxLength = 40; q.value = sim.name[i]; q.setAttribute('aria-label', 'New name'); b.textContent = 'Save'; b.className = 'main'; f.append(q, b); h.replaceWith(f); q.focus(); q.select();
  const end = () => { naming = -1; f.remove(); refresh(); }; q.onkeydown = e => { if (e.key === 'Escape') end(); };
  f.onsubmit = async e => { e.preventDefault(); const name = await link.call('rename', i, q.value); if (name) sim.name[i] = name; end(); link.call('keep'); };
}
function select(i, p = -1) {
  naming = -1;
  selected = i; who = p; if (d3) d3.chosen = p >= 0 ? p : cam;
  if (p >= 0 && cam < 0 && d3 && sim.loc[p] !== Z.AWAY) { setFollow(false); look(sim.x[p], sim.y[p], 40, true); }      // one look; the button keeps following
  shares(); panel(); if (i >= 0 || p >= 0) link.call('sync').then(refresh); }

/* ---- log ---- */
function table() {
  const f = sim.food; $('foodlog').textContent = `${num(f.trips)} trips for food, ${num(f.bargains)} bargains, ${num(f.thefts)} thefts of which ${num(f.caught)} caught.`;
  $('log').replaceChildren(...sim.events.map(e => { const li = document.createElement('li'), t = document.createElement('time'); t.textContent = stamp(e.t); li.append(t, e.text); return li; }));
  $('table').innerHTML = '<tr><th>Time</th><th>Healthy</th><th>Bitten</th><th>Zombies</th><th>Died of a bite</th><th>Killed</th><th>Bites that kill</th><th>Starved</th><th>Got out</th></tr>' + sim.history.filter(h => h.t % (sim.t <= 2 * Z.DAY ? 3600 : sim.t <= 60 * Z.DAY ? Z.DAY : 7 * Z.DAY) === 0).map(h => `<tr><td>${stamp(h.t)}</td>${[h.safe, h.bitten, h.zombies, h.killed, h.dead, Math.round(100 * h.lethal) + '%', h.starved, h.out].map(v => `<td>${typeof v === 'string' ? v : num(v)}</td>`).join('')}</tr>`).join('');
}

/* ---- main loop ---- */
function ask(now) {                    // let the engine work until its next answer
  const g = d3 && d3.ctl.target, dt = Math.min(.25, (now - asked) / 1000); asked = now;
  link.step({ dt, speed, play: playing, jump, focus: g && view !== 'map' && speed <= 300 ? { x: g.x, y: -g.z, r: Math.max(90, Math.min(330, d3.cam.position.distanceTo(g) * 1.5)) } : null });      // full detail where the 3D camera looks, 2D everywhere else
}
function step(m) {                     // the engine has answered
  if (m.busy) { if (link.worker && !document.hidden) ask(performance.now()); return; }
  if (jump && sim.t >= jump) { jump = 0; if (chosen && !sim.begun) { const c = chosen; chosen = ''; begin(c); } }
  if (sim.t >= sim.end) { jump = 0; if (playing) play(false); }
  if (link.worker && !document.hidden && (m.more || jump)) ask(performance.now());
}
function loop(now) {
  requestAnimationFrame(loop); if (!sim) return;
  if (!link.pending && (playing || jump)) ask(now); else if (!link.pending) asked = now;
  const g = d3 && d3.ctl.target;
  if (g && !d3.focusAt && now - staged > 1500 && !held) { const s = world.stage; if (Math.max(Math.abs(g.x - s.x), Math.abs(-g.z - s.y)) > 340) stage(g.x, -g.z); }      // the viewer moved on: the area follows
  if (sim.fresh || !dirty) { sim.fresh = false; dirty = 1; stats(); doing(); cast(); shares(); feed(); extent(); regions(); if ($('cmdd').open && !$('cmd').matches(':active')) commands(); if ((selected >= 0 || who >= 0) && !$('bld').matches(':active')) panel(); }
  if (sim.history.length !== chart.at || svg.clientWidth !== chart.w) { chart.at = sim.history.length; chart.w = svg.clientWidth; chart(); }
  const acc = sim.acc + (playing && !jump ? Math.max(0, now - sim.got) / 1000 * speed : 0);      // between two answers the picture goes on by itself
  const alpha = Math.min(1, acc), slide = Math.max(0, Math.min(1, (sim.t - sim.lastCoarse + acc) / sim.coarseDt));
  for (const [i, k] of sim.riding) if (sim.trucks[k] && sim.loc[i] === Z.VEHICLE) { const q = world.onWay(sim.trucks[k], sim.focus ? sim.t + alpha : sim.lastCoarse + slide * sim.coarseDt); sim.x[i] = sim.px[i] = q[0]; sim.y[i] = sim.py[i] = q[1]; }      // whoever rides in a fire engine is where the engine is drawn
  if (now - chased > 250) { chased = now; chase(); }
  pace(now); if (view !== 'map' && d3) try { d3.render(alpha, now, slide); if (d3.failed) { d3.failed = 0; $('load').hidden = true; } } catch (e) { if (!d3.failed) { d3.failed = 1; console.error(e); $('load').textContent = 'The 3D view has a problem here. The map still works.'; $('load').hidden = false; } }      // a fault in 3D never stops the map
  if (view !== 'd3' && (sim.street.length < 15000 || view === 'map' || tick++ % 2 === 0)) map.render(sim, sim.ill, selected, d3, alpha, slide);
}

/* ---- controls ---- */
const press = (box, b) => box.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
$('play').onclick = () => { if (sim.t >= sim.end) start(8380); else play(!playing); };
$('speeds').onclick = e => { const b = e.target.closest('button'); if (b) { speed = +b.dataset.s; press($('speeds'), b); play(true); } };
$('beginb').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.at === 'person') { $('begin').hidden = true; arm(true); return; } $('beginb').querySelectorAll('button').forEach(q => { q.disabled = true; }); if (jump) chosen = b.dataset.at; else begin(b.dataset.at); };
$('virus').onclick = () => { arm(!armed); if (!sim.begun) $('begin').hidden = armed; };
$('views').onclick = e => { const b = e.target.closest('button'); if (b) { view = $('main').dataset.v = b.dataset.v; press($('views'), b); } };
$('follow').onclick = () => setFollow(cam >= 0 || (d3 && !d3.follow));
$('fp').onclick = () => { followPerson(-1); panel(); };
const visit = (x, y) => { followPerson(-1); setFollow(false); const s = world.stage; if (Math.max(Math.abs(x - s.x), Math.abs(y - s.y)) > 180) stage(x, y); if (d3) d3.focus(x, y, 190); };
$('area').onchange = e => { const a = AREAS[+e.target.value]; if (e.target.value !== '') { visit(a[1], a[2]); $('where').textContent = a[0]; } };
$('fit').onclick = () => map.fit();
/* ---- find a place ---- */
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’'-]/g, ' ').replace(/\s+/g, ' ').trim();
function book() {                      // every name on the map of this region, made at the first search: [plain name, name, what, x, y, rank]
  if (book.of === world) return book.l; const L = [], S = ZSpots[world.place.id], add = (n, what, x, y, r) => { if (n) L.push([plain(n), n, what, x, y, r]); }, B = world.d.buildings, roads = new Map(); book.of = world; book.l = L; book.homes = [];
  for (const [l, what, also] of [[world.hospitals, 'hospital', 'hopital hospital '], [world.firehouses, 'fire station', 'caserne de pompiers fire station ']]) for (const q of l) { const n = what === 'hospital' ? q.name : 'Fire station ' + q.name; add(n, what, q.x, q.y, 0); L.push([also + plain(q.name), n, what, q.x, q.y, 0]); } for (const [n, x, y] of world.areas) add(n, 'area', x, y, 0); (world.towns || []).forEach((n, t) => { if (t && world.townMid[t]) add(n, 'commune', ...world.townMid[t], 0); });
  for (const s of sim.stations) add(s.name, s.port === 1 ? 'port' : s.port ? 'beach' : 'station', s.x, s.y, 0); for (const [n, x, y, what] of S.places) add(n, what, x, y, /museum|sight|stadium|marina|town|village|neigh/.test(what) ? 1 : 2);
  B.forEach((b, i) => { const at = b.a || (/^\d/.test(b.n || '') ? b.n : ''), road = at.replace(/^\d+\s*(bis|ter|quater|[a-z](?=\s))?\s*/i, ''); if (at) { book.homes.push([plain(at), at, 'address', b.x, b.y, 4, i]); const l = roads.get(road); l ? l.push(b) : roads.set(road, [b]); } if (b.n && b.n !== at) add(b.n, b.k === 'hotel' ? 'hotel' : 'building', b.x, b.y, 2); for (const f of b.food || []) if (f[1] && f[1] !== b.n) add(f[1], 'food shop', b.x, b.y, 3); });
  for (const [n, l] of roads) { const x = l.reduce((a, b) => a + b.x, 0) / l.length, y = l.reduce((a, b) => a + b.y, 0) / l.length, m = l.reduce((a, b) => Math.hypot(b.x - x, b.y - y) < Math.hypot(a.x - x, a.y - y) ? b : a); add(n, 'street', m.x, m.y, 2); }
  return L;
}
function search(text) {
  const q = plain(text), out = [], seen = new Set(); if (q.length < 2) return []; const words = q.split(' '), test = (l, extra) => { for (const e of l) { let s = 9; if (e[0] === q) s = 0; else if (e[0].startsWith(q)) s = 1; else if ((' ' + e[0]).includes(' ' + q)) s = 2; else if (words.every(w => (' ' + e[0]).includes(' ' + w))) s = 3; else if (q.length > 3 && e[0].includes(q)) s = 4; else if (q.length > 3 && e[2].startsWith(q)) s = 4; if (s < 9) out.push([s * 2 + e[5] + extra, e]); } };
  test(book(), 0); if (/\d/.test(q)) test(book.homes, 0); if (q.length > 2) { let n = 0; for (const i of sim.diaries.keys()) if (plain(sim.name[i]).includes(q)) { out.push([-1, [q, sim.name[i], 'person you track', 0, 0, 0, i]]); seen.add(i); } for (let i = 0; i < sim.N && n < 6; i++) if (!seen.has(i) && sim.name[i].length >= q.length && plain(sim.name[i]).startsWith(q)) { n++; out.push([3 + n * .1, [q, sim.name[i], ['healthy', 'bitten', 'zombie', 'dead'][sim.state[i]] + ' person', 0, 0, 0, i]]); } }
  const got = new Set(); return out.sort((a, b) => a[0] - b[0] || a[1][1].length - b[1][1].length).map(o => o[1]).filter(e => { const k = /person/.test(e[2]) ? e[6] : e[1] + '|' + Math.round(e[3] / 400) + '|' + Math.round(e[4] / 400); if (got.has(k)) return false; got.add(k); return true; }).slice(0, 12);
}
let hits = [];
function results() {
  const q = $('findq').value; hits = search(q); const box = $('findl');
  if (!hits.length) { const p = document.createElement('p'); p.textContent = plain(q).length < 2 ? 'Landmarks, areas, communes, streets, addresses, stations, ports, beaches, shops, hospitals, fire stations, and people by name.' : 'Nothing with this name in this region.'; box.replaceChildren(p); return; }
  box.replaceChildren(...hits.map(([, n, what, x, y], k) => { const b = document.createElement('button'), s = document.createElement('span'), near = /person/.test(what) ? '' : Map2D.area(x, y); b.type = 'button'; b.dataset.k = k; s.textContent = what[0].toUpperCase() + what.slice(1) + (near && near !== n ? `, ${near}` : ''); b.append(n, s); return b; }));
}
function goTo([, n, what, x, y, , i]) {
  sheet(''); if (/person/.test(what)) { map.found = null; if (sim.loc[i] === Z.AWAY) { select(-1, i); note(`${n} is not in the city now.`); return; } x = sim.x[i]; y = sim.y[i]; visit(x, y); map.show(x, y, 1); select(-1, i); return; }
  const wide = /area|commune|town|village|neighbourhood|hill/.test(what); map.found = { n, x, y }; map.show(x, y, wide ? .25 : .8); visit(x, y); $('where').textContent = n; if (what === 'address' && i >= 0) select(i);
  if (!sim.sums.measures.open[world.town[world.nodeAt(x, y)]]) note(`${n} is not on the map yet: use “Add a commune” from day 2.`);
}
function sheet(id) { for (const k of ['find', 'addp']) $(k).hidden = k !== id; $('findb').setAttribute('aria-expanded', id === 'find'); $('addb').setAttribute('aria-expanded', id === 'addp'); if (id) { $('regs').hidden = $('wide').hidden = true; aim(''); } }
$('findb').onclick = () => { const on = $('find').hidden; sheet(on ? 'find' : ''); map.found = null; if (on) { results(); $('findq').focus(); $('findq').select(); } };
$('findq').oninput = results; $('findq').onkeydown = e => { if (e.key === 'Enter' && hits.length) goTo(hits[0]); if (e.key === 'Escape') sheet(''); };
$('findl').onclick = e => { const b = e.target.closest('button'); if (b) goTo(hits[+b.dataset.k]); };
for (const k of ['find', 'addp']) $(k).querySelector('.x').onclick = () => sheet('');
/* ---- add people ---- */
function addForm() { const n = sim.sums.measures.care.places; $('addn').textContent = n ? `Healthy people who know nothing yet. They move in with households nearby. There is room for ${num(n)} now.` : 'There is no room now: the map never holds more people than at the start. Try again when people have left or died.'; $('addw').hidden = $('addk').value !== '1'; $('addp').querySelector('[type=submit]').disabled = !n; }
$('addb').onclick = () => { const on = $('addp').hidden; sheet(on ? 'addp' : ''); if (on) addForm(); }; $('addk').onchange = addForm;
$('addp').onsubmit = e => { e.preventDefault(); sheet(''); aim('people'); };
async function addHere(x, y) {
  const n = +$('addk').value, b = map.at(x, y), name = n === 1 ? $('addq').value : '', r = await link.call('add', x, y, b, n, name);
  if (!Array.isArray(r)) { note({ full: 'There is no room for more people now.', closed: 'This commune is not on the map yet.' }[r] || 'There is no street here.'); return; }
  for (const [i, home, unit] of r) { sim.kind[i] = 0; sim.home[i] = home; sim.homeUnit[i] = unit; const k = home * 10000 + unit; homes.has(k) ? homes.get(k).push(i) : homes.set(k, [i]); } if (name.trim() && r.length === 1) sim.name[r[0][0]] = name.replace(/\s+/g, ' ').trim().slice(0, 40);
  $('addq').value = ''; aim(''); visit(x, y); if (r.length === 1) select(-1, r[0][0]); note(r.length === n ? `${num(n)} ${n === 1 ? 'person' : 'people'} added.` : `Only ${num(r.length)} added: there is no more room.`); link.call('sync').then(refresh); link.call('keep');
}
async function addTown(t) {
  const r = await link.call('order', 'open', t); refresh(); extent(); note(r === true ? `${world.towns[t]} is on the map.` : r === 'full' ? 'Not enough room yet.' : 'Not possible.');
  if (r === true) { const [x, y] = world.townMid[t]; map.show(x, y, .12); link.call('keep'); }
}
function extent() {                    // which communes are on the map, and which would fit
  const m = sim.sums.measures, left = world.towns.map((n, t) => t).filter(t => t && !m.open[t]).sort((a, b) => m.folk[a] - m.folk[b]), can = m.day2 && left.length > 0;
  if (!can) $('wide').hidden = true;
  $('wideb').hidden = !can; $('wideb').setAttribute('aria-expanded', !$('wide').hidden); $('fit').textContent = world.place.id !== 'nice' ? 'Whole region' : m.open.indexOf(1, 1) > 0 ? 'City or region' : 'Whole city';
  for (const o of $('area').options) if (o.value !== '') { const a = AREAS[+o.value]; if (a.town) o.hidden = o.disabled = !m.open[a.town]; }
  if ($('wide').hidden || $('towns').matches(':active')) return;
  $('wider').textContent = `The map never holds more people and zombies than Nice did at the start (${num(m.folk[0])}). Room now: ${num(m.room)}.`;
  const html = left.map(t => `<div class="do"><div><b>${world.towns[t]}</b><span>${num(m.folk[t])} people${m.folk[t] > m.room ? `, ${num(m.folk[t] - m.room)} more must die or leave` : ''}</span></div><button data-t="${t}"${m.folk[t] > m.room ? ' disabled' : ''}>Add</button></div>`).join(''); if ($('towns').dataset.of !== html) { $('towns').dataset.of = html; $('towns').innerHTML = html; }
}
$('towns').onclick = e => { const b = e.target.closest('button'); if (b) addTown(+b.dataset.t); };
$('wideb').onclick = () => { sheet(''); $('regs').hidden = true; $('wide').hidden = !$('wide').hidden; extent(); }; $('widen').onclick = () => { $('wide').hidden = true; extent(); };
$('liveb').onclick = () => { map.living = !map.living; if (d3) d3.living = map.living; $('liveb').setAttribute('aria-pressed', map.living); $('livek').hidden = !map.living; if (map.living && map.sound) $('soundb').click(); shares(); };
$('soundb').onclick = () => { map.sound = !map.sound; $('soundb').setAttribute('aria-pressed', map.sound); $('ear').hidden = !map.sound; if (map.sound && map.living) $('liveb').click(); if (map.sound) link.call('sync').then(() => { map.heard = 0; }); };
$('zoomin').onclick = () => map.show(world.stage.x, world.stage.y, Math.min($('cv').clientWidth, $('cv').clientHeight) / 1150);
$('tableb').onclick = () => { table(); $('tabled').showModal(); };
$('tclose').onclick = () => $('tabled').close();
const side = open => { document.body.classList.toggle('focus', !open); $('lowb').textContent = open ? 'Hide lower panels' : 'Show lower panels'; $('lowb').setAttribute('aria-expanded', open); chart.w = 0; dirty = 0; };      // on the right, in place of the 2D map
$('lowb').onclick = () => { news(false); side(document.body.classList.contains('focus')); };
$('views').addEventListener('click', e => { if (e.target.dataset.v && e.target.dataset.v !== 'd3') { side(false); news(false); } });      // asking for the map puts the panel away
const F = { walkdays: ['walkDays', v => v == 1 ? '1 day' : `${v} days`], brain: ['brain', v => v == 100 ? 'every hit' : v + '%'], mutation: ['mutation', v => v == 0 ? 'not at all' : v + '%', 100], lethal: ['lethal', v => v + '%'], kill: ['kill', v => v == 0 ? 'never' : `×${(v / 100).toFixed(1)}`], runspeed: ['runSpeed', v => `${(+v).toFixed(1)} m/s`], speed: ['zombieSpeed', v => `${(+v).toFixed(1)} m/s`], police: ['police', v => num(+v)], alarm: ['alarm', v => num(+v)], soldiers: ['soldiers', v => num(+v)], tramend: ['tramEnd', v => v == 0 ? 'never' : num(+v)], garrison: ['garrison', v => v == 0 ? 'none' : v + '%'], shootat: ['shootAt', v => v == 0 ? 'the first' : num(+v)], army: ['army', v => v == 0 ? 'never' : num(+v)], exodus: ['exodus', v => v + '%'], cars: ['cars', v => v + '%'], trains: ['trains', v => v == 0 ? 'none' : v], seats: ['seats', v => num(+v)], cardio: ['cardio', v => v], trust: ['trust', v => v], bravery: ['bravery', v => v], outnumber: ['outnumber', v => `${v} to 1`], pantry: ['pantry', v => `${v} days`], flee: ['flee', v => v + '%'], curious: ['curious', v => v + '%'], blindp: ['blindP', v => v + '%'], blinddays: ['blindDays', v => v == 1 ? '1 day' : `${v} days`] };
const mix = [1, 2, 3, 4, 11, 6, 10, 9, 5];
$('mix').innerHTML = mix.map(c => `<label>${Z.CHOICES[c]} <output id="o-c${c}"></output><input id="c${c}" type="range" min="0" max="100" step="1"></label>`).join('');
const mixf = [0, 1, 2, 3];
$('mixf').innerHTML = mixf.map(c => `<label>${Z.FOODWAYS[c]} <output id="o-f${c}"></output><input id="f${c}" type="range" min="0" max="100" step="1"></label>`).join('');
const say = () => { const sf = mixf.reduce((s, c) => s + +$('f' + c).value, 0); for (const c of mixf) $('o-f' + c).textContent = sf ? Math.round($('f' + c).value / sf * 100) + '%' : '0%'; const sum = mix.reduce((s, c) => s + +$('c' + c).value, 0); for (const c of mix) $('o-c' + c).textContent = sum ? Math.round($('c' + c).value / sum * 100) + '%' : '0%'; $('o-iso').textContent = $('iso').value + '%'; for (const k in F) $('o-' + k).textContent = F[k][1]($(k).value); const m = +$('blind').value; $('l-blindp').hidden = m < 2; $('l-blinddays').hidden = m < 3; kinds(); };
/* the virus: everything about zombies, on a page of its own */
const V = ['incubation', 'lethal', 'mutation', 'kill', 'zombieSpeed', 'runDays', 'runSpeed', 'walkDays', 'blind', 'blindP', 'blindDays', 'lie', 'stay', 'swim', 'rot', 'starve', 'brain', 'feud'], MOVE = { mixed: ['1', false], walk: ['0', false], run: ['9999', false], decay: ['1', true] };
let rots = false;                       // decomposing: ends up on the ground
const part1 = o => Object.fromEntries(V.map(k => [k, o[k]]));
function kinds() {
  const r = $('run').value, is = rots ? 'decay' : Object.keys(MOVE).find(k => !MOVE[k][1] && MOVE[k][0] === r), hard = +$('brain').value < 100;
  for (const b of $('kmove').children) b.setAttribute('aria-pressed', b.dataset.move === is); for (const b of $('kdie').children) b.setAttribute('aria-pressed', (b.dataset.brain !== '100') === hard);
  $('l-walkdays').hidden = !rots; $('l-brain').hidden = !hard; $('runspeed').parentNode.hidden = r === '0';
}
$('kmove').onclick = e => { const b = e.target.closest('button'); if (!b) return; const [r, d] = MOVE[b.dataset.move]; $('run').value = r; if (d && !rots) $('walkdays').value = 4; rots = d; say(); };
$('kdie').onclick = e => { const b = e.target.closest('button'); if (b) { $('brain').value = b.dataset.brain; say(); } };
$('vform').oninput = () => say();
function virus() { if ($('vird').open) return; fill({ ...Z.DEFAULTS, ...opts }); const on = sim.begun; $('virgo').textContent = on ? 'Apply to this run' : 'Next: where it starts'; $('vircancel').hidden = !on; $('vird').showModal(); $('vform').querySelector('.page').scrollTop = 0; }
$('virb').onclick = virus; $('vircancel').onclick = () => $('vird').close();
$('virdef').onclick = () => { fill({ ...Z.DEFAULTS, ...opts, ...part1(Z.DEFAULTS) }); };
$('vform').onsubmit = e => { e.preventDefault(); read(); $('vird').close(); const o = part1(opts); Object.assign(sim.o, o); link.call('apply', o).then(refresh); if (sim.begun) note('The virus has changed.'); };
function fill(o) {
  for (const k in F) $(k).value = o[F[k][0]] * (F[k][2] || 1); rots = o.walkDays > 0; if (!rots) $('walkdays').value = 4; $('incub').value = [...$('incub').options].reduce((a, q) => Math.abs(q.value - o.incubation) < Math.abs(a - o.incubation) ? q.value : a, '1'); $('starve').value = o.starve; $('feud').value = o.feud; $('alert').checked = o.alert; $('stay').checked = o.stay; $('swim').checked = o.swim; $('rescue').value = o.rescue; $('lie').value = o.lie; for (const c of mix) $('c' + c).value = o.choices[c]; $('iso').value = o.isolate; for (const c of mixf) $('f' + c).value = o.foodways[c]; $('days').value = o.days; $('density').value = o.density; $('rot').value = o.rot; $('run').value = o.runDays; $('blind').value = o.blind; $('seed').value = o.seed;
  say();
}
$('form').oninput = say;
$('setb').onclick = () => { fill({ ...Z.DEFAULTS, ...opts }); $('setd').showModal(); };
$('density').addEventListener('change', () => { opts.picked = 1; });
$('defaults').onclick = () => { fill({ ...Z.DEFAULTS, density: light, ...part1({ ...Z.DEFAULTS, ...opts }) }); };
$('cancel').onclick = () => $('setd').close();
function read() { for (const k in F) opts[F[k][0]] = +$(k).value / (F[k][2] || 1); if (!rots) opts.walkDays = 0; opts.incubation = +$('incub').value; opts.starve = +$('starve').value; opts.feud = +$('feud').value; opts.alert = $('alert').checked; opts.choices = Z.DEFAULTS.choices.map((v, c) => mix.includes(c) ? +$('c' + c).value : v); opts.blind = +$('blind').value; opts.isolate = +$('iso').value; opts.foodways = mixf.map(c => +$('f' + c).value); opts.days = +$('days').value; opts.density = +$('density').value; opts.rot = +$('rot').value; opts.runDays = +$('run').value; opts.seed = +$('seed').value || 1; opts.stay = $('stay').checked; opts.swim = $('swim').checked; opts.rescue = +$('rescue').value; opts.lie = +$('lie').value; $('setd').close(); }
$('form').onsubmit = async e => { e.preventDefault(); read(); const { start: _, origin, ...o } = opts, late = await link.call('apply', o); Object.assign(sim.o, Object.fromEntries(Object.entries(o).filter(([k]) => !Z.NEXT.includes(k)))); sim.end = sim.o.days * Z.DAY; note(late.length ? 'Applied. The settings marked “next run” wait for a new run.' : 'Applied to this run.'); refresh(); };
$('again').onclick = () => { read(); start(8380); };
document.addEventListener('keydown', e => { if (e.code === 'Space' && !e.target.closest('button,input,select,dialog')) { e.preventDefault(); $('play').click(); } });
new ResizeObserver(() => { chart.w = 0; }).observe(svg);

/* ---- boot ---- */
const light = 10;      // one person in ten, unless the viewer asks for more
let held = false;
/* ---- one region at a time in detail ---- */
async function fetchMap(id) { const raw = await (await fetch(Z.PLACES[id].file)).arrayBuffer(); world = new Z.World(JSON.parse(new TextDecoder().decode(raw))); return raw; }
function views() {                     // both pictures, for the region that `world` holds now
  const fresh = id => { const c = $(id), n = c.cloneNode(); c.replaceWith(n); return n; }, was = map; if (d3) { d3.r.dispose(); d3.r.forceContextLoss(); d3 = null; }
  for (const a of world.areas) a.town = world.town[world.nodeAt(a[1], a[2])];
  map = new Map2D(fresh('cv'), world, (x, y, b) => {
    if (place(x, y)) return;
    let p = -1; if (map.k > .5) { let bd = (10 / map.k) ** 2; for (const i of sim.street) { const d = (sim.x[i] - x) ** 2 + (sim.y[i] - y) ** 2; if (d < bd) { bd = d; p = i; } } }
    visit(x, y); if (p >= 0) pickPerson(p); else select(b);
  });
  if (was) { map.living = was.living; map.sound = was.sound; }
  solid(fresh('gl')); const P = world.place; $('title').textContent = `Zombie outbreak in ${P.title}`;
  $('area').innerHTML = '<option value="">Switch to…</option>' + world.areas.map((a, i) => `<option value="${i}"></option>`).join(''); world.areas.forEach((a, i) => { $('area').options[i + 1].textContent = a[0]; });
  $('beginb').replaceChildren(...[...world.starts.map(s => [s.id, s.label]), ['person', 'Choose a person']].map(([id, label]) => { const b = document.createElement('button'); b.dataset.at = id; b.textContent = label; return b; }));
  $('beginr').innerHTML = Object.values(Z.PLACES).map(q => `<button data-r="${q.id}" aria-pressed="${q === P}">${q.title}</button>`).join('');
}
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => { held = false; });
/* ---- the 3D picture: detailed, or light for computers that struggle ---- */
const mem = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };      // not every page may remember
const little = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4 || mem.get('zombies-weak') === '1';
let taste = mem.get('zombies-3d') || 'light', weak = little || mem.get('zombies-up') === '1', slow = 0, seen3 = 0, lost = 0;      // 'zombies-up' still there: last time the page ended in a crash
const lean = () => taste === 'light' || (taste === 'auto' && weak);
function solid(c) {
  d3 = null; try { if (lost < 3) d3 = new View3D(c, world, lean()); } catch (e) { console.error(e); } slow = 0; seen3 = 0; waiting(); if (!d3) return;
  d3.ctl.addEventListener('start', () => { if (cam >= 0) own = true; else setFollow(false); });      // the arrow keys, like the mouse, take the camera over
  let p = null; d3.living = map.living; c.addEventListener('webglcontextlost', () => { if (!d3 || d3.canvas !== c) return; lost++; weak = true; mem.set('zombies-weak', '1'); if (taste === 'full') taste = 'auto'; setTimeout(again3, 500, 'The graphics card gave up: the 3D view goes on with simple figures.'); });
  c.addEventListener('pointerdown', e => { held = true; p = [e.clientX, e.clientY]; if (cam >= 0) own = true; else setFollow(false); });
  c.addEventListener('wheel', () => { if (cam >= 0) own = true; else setFollow(false); }, { passive: true });
  c.addEventListener('pointerup', e => { if (p && Math.hypot(e.clientX - p[0], e.clientY - p[1]) < 5) { if (aimed) { const g = d3.spot(e.clientX, e.clientY); if (g) place(...g); p = null; return; } const q = d3.person(e.clientX, e.clientY); q >= 0 ? pickPerson(q) : select(d3.pick(e.clientX, e.clientY)); } p = null; });
}
function again3(why) {                 // draws the 3D view anew, from the same place
  const o = d3, v = o && [o.cam.position.clone(), o.ctl.target.clone(), o.follow, o.chosen], c = $('gl'), n = c.cloneNode(); d3 = null; if (o) { o.r.dispose(); o.r.forceContextLoss(); } c.replaceWith(n); solid(n);
  if (d3 && sim) { d3.reset(sim); if (v) { d3.cam.position.copy(v[0]); d3.ctl.target.copy(v[1]); d3.follow = v[2]; d3.chosen = v[3]; } shares(); } if (why) note(why);
}
function waiting() { $('load').hidden = !!d3 && !!sim; if (!d3) $('load').textContent = lost > 2 ? 'The graphics card cannot keep up with the 3D view. The map still works.' : 'This browser cannot show the 3D view (WebGL is off). The map still works.'; else if (!sim) $('load').textContent = 'Preparing the city and its people… This can take a minute on a slow computer.'; }
function pace(now) {                   // under about 14 pictures a second for a while: the light view
  const dt = now - seen3; seen3 = now; if (taste !== 'auto' || weak || !d3 || view === 'map' || document.hidden || dt > 2000) { slow = 0; return; } slow = Math.max(0, slow + (dt > 70 ? dt : -2 * dt)); if (slow > 6000) { weak = true; mem.set('zombies-weak', '1'); again3('Your computer struggles with the detailed 3D view, so it now shows simple figures. You can change this in “Set up”.'); }
}
$('look3').value = taste; $('look3').onchange = () => { taste = $('look3').value; mem.set('zombies-3d', taste); mem.set('zombies-weak', '0'); weak = false; lost = 0; if (d3 ? d3.light !== lean() : true) again3(); };
addEventListener('pagehide', () => mem.set('zombies-up', '0'));
let going = false;
async function go(id) {                // before the outbreak: start there. Afterwards: take the outbreak along, this region becomes a few numbers
  if (going || id === world.place.id || !Z.PLACES[id]) return; going = true; const on = !!sim.begun, ran = on && playing, P = Z.PLACES[id]; play(false); aim(''); arm(false); $('begin').hidden = true; $('regs').hidden = true; $('load').hidden = false; $('load').textContent = `Loading the map of ${P.title}…`;
  try {
    const raw = await fetchMap(id); sim = null; views(); if (on) $('load').textContent = `Going to ${P.title}…`;
    jump = on ? 0 : 8380; chosen = ''; who = selected = cam = -1; $('wide').hidden = true; again = ran; link.go(world, raw, { ...opts }, on);
  } catch (e) { console.error(e); $('load').hidden = !!d3; note(`The map of ${P.title} could not be loaded.`); }
  going = false;
}
function fault(e) { play(false); $('load').hidden = false; $('load').textContent = `The simulation stopped because of a fault (${e}). Reload the page: your run goes on from where it was last saved.`; }
let again = false;                     // goes on by itself after a change of region
function regions() {
  $('regb').setAttribute('aria-expanded', !$('regs').hidden); if ($('regs').hidden) return; const l = sim.sums.regions, here = l.find(q => q.here).id;
  if (regions.was !== here) { regions.was = here; $('regl').innerHTML = l.map(q => `<div class="do"><div><b>${Z.PLACES[q.id].title}</b><span></span></div><button data-r="${q.id}"${q.here ? ' disabled' : ''}>${q.here ? 'Shown now' : 'Go there'}</button></div>`).join(''); }
  const s = $('regl').querySelectorAll('span'); l.forEach((q, k) => { const text = `${num(q.victims)} victims, ${num(q.zombies)} zombies`; if (s[k].textContent !== text) s[k].textContent = text; });      // the buttons stay the same, so a tap is never lost
}
$('regb').onclick = () => { sheet(''); $('regs').hidden = !$('regs').hidden; $('wide').hidden = true; regions(); }; $('regx').onclick = () => { $('regs').hidden = true; regions(); };
$('regl').onclick = $('beginr').onclick = e => { const b = e.target.closest('button'); if (b && b.dataset.r) go(b.dataset.r); };
let hot0 = null;
async function boot(saved) {
  hot0 = saved; if (saved) weak = little;      // the page was updated, not ended by a crash
  if (saved && saved.opts) opts = saved.opts;
  opts.start = 'none'; delete opts.origin;      // the viewer chooses on the page
  if (!opts.density || !opts.picked) opts.density = light;      // a number of people the viewer has not chosen follows the default
  if (opts.choices && opts.choices.length < Z.DEFAULTS.choices.length) delete opts.choices;
  const id = (hot0 && hot0.region) || await ZHost.base(o => o.get('where')), raw = await fetchMap(Z.PLACES[id] ? id : 'nice');
  link = new ZLink(world, { ready, step, fault }, () => ({ ids: [who, cam], sel: selected, sound: !!map.sound })); const opened = link.open(raw); views();
  document.addEventListener('visibilitychange', () => { if (document.hidden && sim && sim.begun) link.call('keep'); });
  await opened; start(8380, true);         // the page opens at 08:19, and waits for the viewer to say where it starts
  window.app = { get sim() { return sim; }, get d3() { return d3; }, map, select, stage, visit, link, jump: t => { jump = t; } };
  last = performance.now(); mem.set('zombies-up', '1'); addEventListener('pageshow', () => mem.set('zombies-up', '1')); requestAnimationFrame(loop);
}
const hot = window.claude && window.claude.hot;
if (hot && hot.snapshot) hot.snapshot(() => { if (sim && sim.begun) link.call('keep'); return { opts, region: world && world.place.id, on: !!(sim && sim.begun && playing), speed }; });
const fail = e => { console.error(e); $('load').hidden = false; $('load').textContent = 'The map could not be loaded. If you opened the file directly, run a local web server (see the README).'; };
hot && hot.ready ? hot.ready(s => boot(s).catch(fail)) : boot(hot && hot.data).catch(fail);
}
