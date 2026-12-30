#!/usr/bin/env python3
"""Builds the people of the 3D view: anatomical bodies from MakeHuman's CC0 mesh, dressed, rigged on 17 bones
and reduced to four levels of detail. Writes js/models.js.
  python3 -m venv v && v/bin/pip install bpy scipy        # Blender as a module
  v/bin/python tools/build_people.py <makehuman>/makehuman/data js/models.js"""
import base64, json, sys, numpy as np, bpy, bmesh
from scipy.spatial import cKDTree, ConvexHull
D, OUT = sys.argv[1], sys.argv[2]
V0, G, g = [], {}, None
for l in open(D + '/3dobjs/base.obj'):
    if l.startswith('v '): V0.append([float(x) for x in l.split()[1:4]])
    elif l.startswith('g '): g = l.split()[1]
    elif l.startswith('f '): G.setdefault(g, []).append([int(x.split('/')[0]) - 1 for x in l.split()[1:]])
V0 = np.array(V0); skel = json.load(open(D + '/rigs/default.mhskel')); mhw = json.load(open(D + '/rigs/default_weights.mhw'))['weights']
B = ['hips', 'spine', 'chest', 'neck', 'head', 'uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR']
def bone(n):
    s = n[-1] if n[-2:] in ('.L', '.R') else ''
    for k, v in (('upperarm', 'uarm'), ('shoulder', 'uarm'), ('lowerarm', 'farm'), ('wrist', 'hand'), ('finger', 'hand'), ('metacarpal', 'hand'), ('upperleg', 'thigh'), ('lowerleg', 'shin'), ('foot', 'foot'), ('toe', 'foot')):
        if n.startswith(k): return v + s
    if n in ('root', 'spine05') or n.startswith('pelvis'): return 'hips'
    if n in ('spine04', 'spine03'): return 'spine'
    if n[:7] in ('spine02', 'spine01') or n.startswith(('breast', 'clavicle')): return 'chest'
    return 'neck' if n.startswith('neck') else 'head'
W0 = np.zeros((len(V0), 17))
for n, l in mhw.items():
    for i, w in l: W0[i, B.index(bone(n))] += w
W0 /= np.maximum(W0.sum(1, keepdims=True), 1e-9)
HEAD = {'hips': 'spine05', 'spine': 'spine04', 'chest': 'spine02', 'neck': 'neck01', 'head': 'head', 'uarm': 'upperarm01', 'farm': 'lowerarm01', 'hand': 'wrist', 'thigh': 'upperleg01', 'shin': 'lowerleg01', 'foot': 'foot'}
TOP, LEGS, SKIN, HAIR, VEST, CAP, FIX = 1, 2, 3, 4, 6, 7, 0
def lerp(x, pts): return np.interp(x, [p[0] for p in pts], [p[1] for p in pts])
def normals(V, F):
    N = np.zeros_like(V)
    for f in F:
        for k in range(1, len(f) - 1):
            n = np.cross(V[f[k]] - V[f[0]], V[f[k + 1]] - V[f[0]])
            for i in (f[0], f[k], f[k + 1]): N[i] += n
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
def pick(V, W, F):
    u = sorted({i for f in F for i in f}); m = {v: k for k, v in enumerate(u)}; return V[u].copy(), W[u].copy(), [[m[i] for i in f] for f in F]
def smooth(V, F, n, k=.5, hold=None):
    nb = [set() for _ in V]
    for f in F:
        for a, b in zip(f, f[1:] + f[:1]): nb[a].add(b); nb[b].add(a)
    nb = [list(s) for s in nb]
    for _ in range(n):
        A = np.array([V[s].mean(0) if s else v for s, v in zip(nb, V)]); U = V + k * (A - V); V = U if hold is None else np.where(hold[:, None], V, U)
    return V
def split(V, W, F):                    # one step of subdivision, for clean hems
    E, V, W, out = {}, list(V), list(W), []
    def mid(a, b):
        k = (min(a, b), max(a, b))
        if k not in E: E[k] = len(V); V.append((V[a] + V[b]) / 2); W.append((W[a] + W[b]) / 2)
        return E[k]
    for f in F:
        c = len(V); V.append(np.mean([V[i] for i in f], 0)); W.append(np.mean([W[i] for i in f], 0)); m = [mid(a, b) for a, b in zip(f, f[1:] + f[:1])]
        for k in range(len(f)): out.append([f[k], m[k], c, m[k - 1]])
    return np.array(V), np.array(W), out
def hairline(x, y, z, style):          # above 0 where hair grows; the same rule is in js/figures.js. Eye-centred metres
    l = np.interp(z, [-.2, -.115, -.085, -.07, -.045, -.02, .03], [-.085, -.075, -.03, .008, .012, .045, .062]) + (np.interp(z, [-.12, -.06, .03], [.02, .06, .09]) if style == 'thin' else 0)
    return y - l - np.where((np.abs(x) > .068) & (z > -.105) & (z < -.05), np.clip(.028 - l, 0, 1), 0)
class Part:
    def __init__(s, V, F, W, col, slot, share=1.):
        s.V, s.F, s.W, s.share = np.array(V), F, W, share; n = len(V); s.C = np.broadcast_to(np.array(col, float), (n, 3)).copy(); s.S = np.broadcast_to(np.array(slot), (n,)).copy(); s.N = normals(s.V, F)
def solid(shape, size, at, col, slot, bone_, bev=.012, rot=None, share=1.):
    bm = bmesh.new()
    if shape == 'box': bmesh.ops.create_cube(bm, size=1)
    elif shape == 'ball': bmesh.ops.create_uvsphere(bm, u_segments=26, v_segments=18, radius=.5)
    else: bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=.5, radius2=.5 if shape == 'tube' else .42, depth=1)
    for v in bm.verts:
        c = v.co; v.co = (c.x * size[0], c.y * size[1], c.z * size[2]) if shape in ('box', 'ball') else (c.x * size[0], c.z * size[1], -c.y * size[2])
    if shape != 'ball' and bev: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bev, segments=2, affect='EDGES', profile=.5)
    V = np.array([v.co[:] for v in bm.verts]); F = [[v.index for v in f.verts] for f in bm.faces if not bm.verts.index_update()]; bm.free()
    if rot is not None:
        a, ax = rot; c, s = np.cos(a), np.sin(a); R = {'x': [[1, 0, 0], [0, c, -s], [0, s, c]], 'y': [[c, 0, s], [0, 1, 0], [-s, 0, c]], 'z': [[c, -s, 0], [s, c, 0], [0, 0, 1]]}[ax]; V = V @ np.array(R).T
    W = np.zeros((len(V), 17)); W[:, B.index(bone_)] = 1; P = Part(V + np.array(at), F, W, col, slot, share); P.gear = size[0] * size[1] * size[2] > .0016 or size[2] > .4; return P

def turn(P, c, ax, a):                 # P turned by a round the axis ax through c
    ax = ax / np.linalg.norm(ax); q = P - c; return c + q * np.cos(a) + np.cross(ax, q) * np.sin(a) + np.outer(q @ ax, ax) * (1 - np.cos(a))
FING = {f'finger{k}-{j}.{s}': np.array([[i, w] for i, w in mhw[f'finger{k}-{j}.{s}']]) for k in range(1, 6) for j in (1, 2, 3) for s in 'LR'}
def relax(V):                          # fingers closer and half curled, as in a hand at rest
    at = lambda n, e='head': V[skel['joints'][skel['bones'][n][e]]].mean(0)
    for s, g in (('L', 1), ('R', -1)):
        across = at(f'finger5-1.{s}') - at(f'finger2-1.{s}'); along = at(f'finger3-1.{s}') - at(f'wrist.{s}'); nor = np.cross(along, across) * g; nor /= np.linalg.norm(nor); mid = at(f'finger3-1.{s}', 'tail') - at(f'finger3-1.{s}'); jobs = []
        for k in range(1, 6):
            H = [at(f'finger{k}-{j}.{s}') for j in (1, 2, 3)]; d = at(f'finger{k}-1.{s}', 'tail') - H[0]; a = d - nor * (d @ nor); b = mid - nor * (mid @ nor); sp = np.arctan2(np.cross(a, b) @ nor, a @ b); jobs.append((k, H, sp))
        for k, H, sp in jobs:
            U = V.copy(); acc = np.zeros(len(V)); D = np.zeros_like(V); T = [(H[0], nor, sp * (.8 if k > 1 else .35))] if True else []
            for j in (1, 2, 3):
                T = T + [(H[j - 1], across, g * (-.42 if k > 1 else -.12))]; w = FING[f'finger{k}-{j}.{s}']; ii = w[:, 0].astype(int); q = V[ii]
                for c, ax, a in reversed(T): q = turn(q, c, ax, a)
                np.add.at(D, ii, (q - V[ii]) * w[:, 1:2])
            V += D
    return V
def trim(V, F, lim=.05):               # hems, cuffs and collars cut straight: each open edge laid in a plane
    cnt = {}
    for f in F:
        for a, b in zip(f, f[1:] + f[:1]): k = (min(a, b), max(a, b)); cnt[k] = cnt.get(k, 0) + 1
    nb = {}
    for (a, b), n in cnt.items():
        if n == 1: nb.setdefault(a, []).append(b); nb.setdefault(b, []).append(a)
    seen = set()
    for a in nb:
        if a in seen: continue
        st, L = [a], []
        while st:
            x = st.pop()
            if x in seen: continue
            seen.add(x); L.append(x); st += nb[x]
        if len(L) < 8: continue
        P = V[L]; c = P.mean(0); n = np.linalg.svd(P - c)[2][2]
        if abs(n[1]) > .9: n = np.array([0, 1., 0])
        d = (P - c) @ n; V[L] = P - np.clip(d, -lim, lim)[:, None] * n
        for _ in range(4): Q = V.copy(); V[L] = [.5 * V[i] + .5 * np.mean([Q[j] for j in nb[i]], 0) for i in L]
    return V
def person(sex, age, race, weight='averageweight', muscle='averagemuscle', sleeve='long', bottom='trousers', hair='short', gear=None, loose=1., shoe=(.12, .1, .1), tone=(1, 1, 1)):
    V = V0.copy()
    for t in (f'{race}-{sex}-{age}', f'universal-{sex}-{age}-{muscle}-{weight}'):
        for l in open(f'{D}/targets/macrodetails/{t}.target'):
            if l[0] != '#' and l.strip(): a = l.split(); V[int(a[0])] += [float(x) for x in a[1:4]]
    V /= 10; relax(V); V[:, 1] -= V[:13380, 1].min(); V[:, 1] += .02; J = {}
    for b in B: J[b] = V[skel['joints'][skel['bones'][HEAD[b.rstrip('LR')] + ('.' + b[-1] if b[-1] in 'LR' else '')]['head']]].mean(0)
    mid = (J['thighL'] + J['thighR']) / 2; J['hips'] = np.array([0, mid[1] + .03, J['hips'][2]]); ix = {b: i for i, b in enumerate(B)}; arm = lambda W: W[:, 5:11].sum(1); leg = lambda W: W[:, 11:].sum(1); parts = []
    eye = {s: V[sorted({i for f in G[f'helper-{s}-eye'] for i in f})].mean(0) for s in 'lr'}; ey, ez = eye['l'][1], eye['l'][2]; ex = abs(eye['l'][0])
    # the skin that shows: head and neck, hands, and arms or legs left bare
    body = G['body']; bv, bw, bf = pick(V, W0, body); hd = bw[:, 3] + bw[:, 4]; hand = bw[:, 7] + bw[:, 10]; fore = hand + bw[:, 6] + bw[:, 9]; keep = (hd > .3) | (hand > .2)
    if sleeve == 'short': keep |= arm(bw) > .6
    if bottom == 'skirt': keep |= (leg(bw) > .5) & (bv[:, 1] < J['shinL'][1] + .16)
    sv, sw, sf = pick(bv, bw, [f for f in bf if all(keep[i] for i in f)]); P = Part(sv, sf, sw, (1, 1, 1), SKIN, 3.); P.C *= np.array(tone); parts.append(P)
    for s in 'lr':
        ev, ew, ef = pick(V, W0, G[f'helper-{s}-eye']); E = Part(ev, ef, ew, (.9, .88, .85), 5, .5); parts.append(E)
    T = G['helper-tights']; tv, tw, tf = pick(V, W0, T); tv, tw, tf = split(tv, tw, tf); waist = J['hips'][1] + .085
    def garment(ok, off, n, slot, col=(1, 1, 1), fit=None, share=1.):
        gv, gw, gf = pick(tv, tw, [f for f in tf if all(ok[i] for i in f)]); gv = smooth(gv, gf, n); gv = gv + normals(gv, gf) * (off(gv, gw) if callable(off) else off)[..., None] if callable(off) else gv + normals(gv, gf) * off
        gv = trim(gv, gf)
        if fit: gv = trim(smooth(fit(gv, gw), gf, 2), gf)
        P = Part(gv, gf, gw, col, slot, share); parts.append(P); return P
    def legs(R):                       # cloth hangs straight from the thigh
        def f(v, w):
            v = v.copy()
            for s in 'LR':
                m = (w[:, ix['thigh' + s]] + w[:, ix['shin' + s]] + w[:, ix['foot' + s]] > .55) & (v[:, 1] < J['thigh' + s][1] - .1); a = np.array([J[b + s] for b in ('foot', 'shin', 'thigh')]); cx, cz = np.interp(v[m, 1], a[:, 1], a[:, 0]), np.interp(v[m, 1], a[:, 1], a[:, 2]); dx, dz = v[m, 0] - cx, v[m, 2] - cz; r = np.hypot(dx, dz); t = lerp(v[m, 1], [(.05, R[0]), (J['shinL'][1], R[1]), (J['thighL'][1] - .1, 0)]) * loose; q = np.maximum(r, t) / np.maximum(r, 1e-6); v[m, 0] = cx + dx * q; v[m, 2] = cz + dz * q
            return v
        return f
    LT, LC = (LEGS, (1, 1, 1)) if not gear else (TOP, {'police': (.9, .9, .9), 'army': (1, 1, 1), 'fire': (.92, .92, .92)}[gear])
    big = 1.22 if gear else 1.
    if bottom == 'trousers': L = garment((arm(tw) < .3) & (tv[:, 1] < waist + .03) & (tv[:, 1] > .055), .012 * big, 3, LT, LC, fit=legs((.066 * big, .074 * big)), share=1.4)
    elif bottom == 'skirt':
        kv, kw, kf = pick(V, W0, G['helper-skirt']); kf = [f for f in kf if all(kv[i, 1] > J['shinL'][1] - .02 for i in f)]; kv, kw, kf = pick(kv, kw, kf); kv, kw, kf = split(kv, kw, kf); kv = smooth(kv, kf, 2) + normals(kv, kf) * .008; parts.append(Part(kv, kf, kw, (1, 1, 1), LEGS, 1.2)); parts[-1].gear = 1
    a, b = J['uarmL'], J['farmL']; reach = np.where(tv[:, 0] > 0, tv[:, 0], -tv[:, 0]); lim = a[0] + (b[0] - a[0]) * (.62 if sleeve == 'short' else 9); hem = J['hips'][1] - (.045 if gear else .075)
    ok = (leg(tw) < .75) & (tv[:, 1] > hem) & ((arm(tw) < .5) | (reach < lim)) & (tv[:, 1] < J['neck'][1] + (.05 if gear else .012))
    if sleeve == 'long': ok &= (tw[:, 7] + tw[:, 10]) < .9
    def puff(v, w): return .016 * big + .012 * np.clip((J['chest'][1] - v[:, 1]) / .3, 0, 1) * (arm(w) < .4) + (.006 if gear else .004) * (arm(w) > .5) + (.008 if gear else 0)
    S = garment(ok, puff, 7, TOP, share=1.8); sy = S.V[:, 1]
    for s in 'LR':                     # shoes: the hull of the foot on a sole
        m = (bw[:, ix['foot' + s]] > .5) & (bv[:, 1] < (.115 if gear else .088)); f = bv[m]; f = f + normals(bv, bf)[m] * .011; f = np.vstack([f, np.c_[f[:, 0], np.zeros(len(f)), f[:, 2]][f[:, 1] < .06]]); f[:, 1] = np.maximum(f[:, 1], 0); h = ConvexHull(f); u = {v: k for k, v in enumerate(h.vertices)}; hv = f[h.vertices]; c = hv.mean(0); F = []
        for q in h.simplices:
            q = [u[i] for i in q]; n = np.cross(hv[q[1]] - hv[q[0]], hv[q[2]] - hv[q[0]]); F.append(q if n @ (hv[q[0]] - c) > 0 else q[::-1])
        w = np.zeros((len(hv), 17)); w[:, ix['foot' + s]] = 1; Q = Part(hv, F, w, shoe, FIX, .7); Q.C[hv[:, 1] < .018] = (.75, .73, .7) if not gear else (.05, .05, .05); parts.append(Q)
        if gear: parts.append(solid('tube', (.125, .13, .135), J['foot' + s] + np.array([0, .065, -.005]), shoe, FIX, 'shin' + s, .02, share=.5))
    # hair
    if hair:
        X, Y, Z = bv.T; m = (bw[:, 3] + bw[:, 4] > .85) & (hairline(X, Y - ey, Z - ez, hair) > .004); hv, hw, hf = pick(bv, bw, [f for f in bf if all(m[i] for i in f)]); hv, hw, hf = split(hv, hw, hf); th = {'thin': .004, 'short': .017, 'long': .017, 'bob': .02}[hair]
        edge = np.clip(hairline(hv[:, 0], hv[:, 1] - ey, hv[:, 2] - ez, hair) / .035, .1, 1); hv = smooth(hv, hf, 6) + normals(hv, hf) * th * edge[:, None]; hv += normals(hv, hf) * (.0025 * np.sin(np.arctan2(hv[:, 0], hv[:, 2] - ez + .09) * 31 + hv[:, 1] * 40) * edge)[:, None]; H = Part(hv, hf, hw, (1, 1, 1), HAIR, 1.4); H.C *= (.84 + .22 * np.sin(np.arctan2(hv[:, 0], hv[:, 2] - ez + .09) * 23) ** 2)[:, None]; parts.append(H)
        if hair in ('long', 'bob'):    # the fall: from the crown over the ears and round the back of the neck
            low = -.25 if hair == 'long' else -.13; rows, cols = 14, 30; cz = ez - .09; hv, hw, F = [], [], []
            for i in range(rows):
                t = i / (rows - 1); yy = .07 + (low - .07) * t
                for j in range(cols):
                    a = np.pi * (-.2 + 1.4 * j / (cols - 1)); fall = np.clip((-.06 - yy) / .16, 0, 1); rx = lerp(yy, [(-.3, .098), (-.12, .099), (-.02, .097), (.03, .091), (.07, .07)]); rz = lerp(yy, [(-.3, .09), (-.12, .1), (0, .117), (.04, .112), (.07, .09)]); wob = 1 + .03 * np.sin(j * 2.1 + t * 3); front = max(0, abs(j / (cols - 1) - .5) - .36) / .14
                    hv.append([np.cos(a) * rx * wob, ey + yy + front * .03 * t, cz - np.sin(a) * rz * wob - .012 * fall]); w = np.zeros(17); w[4] = 1 - .5 * fall; w[2] = .5 * fall; hw.append(w)
            for i in range(rows - 1):
                for j in range(cols - 1): k = i * cols + j; F.append([k, k + 1, k + cols + 1, k + cols])
            hv = np.array(hv); n = normals(hv, F); F = F if (n[cols * 3 + cols // 2][2] < 0) else [f[::-1] for f in F]; H = Part(hv, F, np.array(hw), (1, 1, 1), HAIR, 1.2); H.C *= (.84 + .2 * np.sin(np.arange(len(hv)) % cols * 1.9) ** 2)[:, None]; H.gear = 1; parts.append(H)
    # belts, vests, helmets, packs
    top = V[13380 - 1:13380, 1]; crown = bv[:, 1].max(); hz = ez - .088; hw_ = .078; cb = J['chest']; ty = lambda y: S.V[np.abs(sy - y) < .03]
    def shell(lo, hi, off, col, slot, wide=.17):
        m = (sy > lo) & (sy < hi) & (np.abs(S.V[:, 0]) < wide) & (arm(S.W) < .45); v, w, f = pick(S.V, S.W, [q for q in S.F if all(m[i] for i in q)]); v = trim(v + normals(v, f) * off, f); P = Part(v, f, w, col, slot, 1.); parts.append(P); return P
    if gear:
        dark = (.07, .07, .085); shell(hem - .005, hem + .05, .012, dark, FIX, 1)
        up = J['neck'][1] - .004; front = lambda y, x=0: S.V[(np.abs(sy - y) < .03) & (np.abs(S.V[:, 0] - x) < .04), 2].max()
        pouch = lambda x, y, w, h, d, col, slot=VEST: parts.append(solid('box', (w, h, d), (x, y, front(y, x) + .028 + d / 2), col, slot, 'spine' if y < cb[1] else 'chest', .008))
        if gear == 'police':           # black vest, garrison cap, holster
            v = (.02, .02, .023); shell(waist + .03, up, .026, v, VEST, .152); pouch(-.1, waist + .1, .085, .12, .035, v); pouch(.1, waist + .1, .085, .12, .035, v); pouch(.1, cb[1] + .02, .06, .1, .03, (.03, .03, .035)); pouch(-.12, cb[1] + .03, .045, .09, .03, (.03, .03, .035))
            c = solid('ball', (.182, .165, .262), (0, crown - .025, hz + .004), (1, 1, 1), CAP, 'head', share=1.4); q = (c.V[:, 1] - crown + .025) / .095; c.V[:, 0] *= np.where(q > 0, 1 - .6 * q, 1); c.V[:, 1] = np.maximum(c.V[:, 1], crown - .066 + .03 * (c.V[:, 2] - hz)); c.N = normals(c.V, c.F); parts.append(c)
            parts += [solid('box', (.05, .16, .075), (-J['thighL'][0] - .125, J['hips'][1] - .06, J['hips'][2]), dark, FIX, 'thighR')]
        elif gear == 'army':           # plate carrier, beret pulled to the right, rifle across the chest
            v = (.8, .72, .55); shell(waist + .02, up, .032, v, VEST, .152); [pouch(x, waist + .09, .078, .12, .045, v) for x in (-.095, 0, .095)]; pouch(-.09, cb[1] + .08, .06, .09, .03, v); parts.append(solid('box', (.24, .3, .1), (0, cb[1] + .03, cb[2] - .17), v, VEST, 'chest', .03))
            c = solid('ball', (.25, .1, .275), (-.018, crown - .018, hz - .005), (.035, .04, .06), FIX, 'head', share=1.3); c.V[:, 1] += np.clip(c.V[:, 0] + .018, -.2, .2) * .28; c.V[:, 1] = np.maximum(c.V[:, 1], crown - .062); c.N = normals(c.V, c.F); parts += [c, solid('tube', (.182, .022, .222), (0, crown - .058, hz), (.02, .02, .025), FIX, 'head', .004)]
            gunc = (.03, .03, .033); gun = [solid('box', (.05, .075, .4), (0, 0, 0), gunc, FIX, 'chest', .008), solid('tube', (.022, .3, .022), (0, .012, .33), gunc, FIX, 'chest', 0, (np.pi / 2, 'x')), solid('box', (.03, .16, .06), (0, -.1, .06), gunc, FIX, 'chest', .006), solid('box', (.034, .1, .045), (0, -.075, -.12), gunc, FIX, 'chest', .006), solid('box', (.042, .11, .22), (0, -.015, -.3), gunc, FIX, 'chest', .01), solid('tube', (.045, .14, .045), (0, .068, 0), gunc, FIX, 'chest', .004, (np.pi / 2, 'x'))]
            f = np.array([.86, .4, .3]); f /= np.linalg.norm(f); rgt = np.cross([0, 1., 0], f); rgt /= np.linalg.norm(rgt); u = np.cross(f, rgt); R = np.array([rgt, u, f]).T; at = np.array([.01, J['neck'][1] - .25, front(J['neck'][1] - .25) + .15])      # held across the chest, the muzzle up to the left; js/figures.js brings the hands to it
            for q in gun: q.V = q.V @ R.T + at; q.N = q.N @ R.T; q.gear = 1
            parts += gun; J['grip'] = at + R @ np.array([-.0, -.09, -.12]); J['guard'] = at + R @ np.array([0, -.035, .2])
        else: pouch(.09, cb[1] + .075, .06, .05, .012, (.05, .05, .07)); pouch(-.09, cb[1] + .075, .09, .022, .01, (.85, .85, .85), FIX)      # firefighters in station dress: the red band is drawn in js/figures.js
    # soft shade where cloth and limbs meet
    for P in parts:
        y = P.V[:, 1]; P.C *= (1 - .16 * np.exp(-((y - J['hips'][1] + .05) / .06) ** 2) * (np.abs(P.V[:, 0]) < .08))[:, None]
    # far away: the whole body as one closed skin that wears the colours of what lies nearest, so that no gap opens
    near = [P for P in parts if P.S[0] != 5]; far = [P for P in near if getattr(P, 'gear', 0)]; A = [np.concatenate([getattr(P, k) for P in near if P not in far]) for k in 'VCSW']; o = bv + normals(bv, bf) * .016; k = cKDTree(A[0]).query(o)[1]; skinny = Part(smooth(o, bf, 3), bf, bw, A[1][k], A[2][k], 6.)
    return parts, [skinny] + far, J, (float(ex), float(ey), float(ez))

def reduce(P, tris):                   # Blender's collapse, then colours, weights and normals from the full mesh
    n0 = sum(len(f) - 2 for f in P.F)
    if n0 > tris:
        m = bpy.data.meshes.new('m'); m.from_pydata(P.V.tolist(), [], P.F); o = bpy.data.objects.new('o', m); bpy.context.scene.collection.objects.link(o); d = o.modifiers.new('d', 'DECIMATE'); d.ratio = tris / n0; d.use_collapse_triangulate = True; e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); V = np.array([v.co[:] for v in e.vertices]); F = [list(p.vertices) for p in e.polygons]; bpy.data.objects.remove(o)
    else: V, F = P.V, P.F
    if not len(V): return None
    T = [[f[0], f[k], f[k + 1]] for f in F for k in range(1, len(f) - 1)]; k = cKDTree(P.V).query(V)[1]; n = normals(V, T); m = P.N[k]; N = np.where((n * m).sum(1, keepdims=True) > .2, m, n); return V, N, P.C[k], P.S[k], P.W[k], T
def pack(parts, tris):
    A = np.array([P.share * np.sqrt(sum(len(f) - 2 for f in P.F)) for P in parts]); A = A / A.sum() * tris; full = np.array([sum(len(f) - 2 for f in P.F) for P in parts])
    for _ in range(6): over = A > full; spare = (A - full)[over].sum(); A[over] = full[over]; r = ~over; A[r] += spare * A[r] / max(A[r].sum(), 1) if r.any() else 0
    V, N, C, S, W, T, o = [], [], [], [], [], [], 0
    for P, a in zip(parts, A):
        if tris < 400 and a < 6: continue
        r = reduce(P, max(8, a)); 
        if r is None: continue
        for L, x in zip((V, N, C, S, W), r): L.append(x)
        T += [[i + o for i in t] for t in r[5]]; o += len(r[0])
    V, N, C, S, W = (np.concatenate(x) for x in (V, N, C, S, W)); i = np.argsort(-W, 1)[:, :2]; a, b = np.take_along_axis(W, i, 1).T; w = a / np.maximum(a + b, 1e-9)
    e = lambda x, t: base64.b64encode(np.ascontiguousarray(x, t).tobytes()).decode()
    return {'n': len(V), 't': len(T), 'p': e(np.round(V * 10000), '<i2'), 'm': e(np.round(N * 127), 'i1'), 'c': e(np.clip(np.round(C * 200), 0, 255), 'u1'), 's': e(S, 'u1'), 'b': e(i, 'u1'), 'w': e(np.round(w * 255), 'u1'), 'i': e(T, '<u2')}
CAST = {
 'man': dict(sex='male', age='young', race='caucasian', sleeve='short', hair='short', shoe=(.75, .74, .72)),
 'woman': dict(sex='female', age='young', race='african', sleeve='short', hair='long', loose=.86, shoe=(.7, .68, .66)),
 'worker': dict(sex='male', age='young', race='asian', weight='maxweight', sleeve='long', hair='short', shoe=(.2, .13, .09)),
 'lady': dict(sex='female', age='young', race='caucasian', sleeve='long', bottom='skirt', hair='bob', shoe=(.13, .1, .1)),
 'grandpa': dict(sex='male', age='old', race='caucasian', sleeve='long', hair='thin', shoe=(.2, .14, .1)),
 'grandma': dict(sex='female', age='old', race='asian', weight='maxweight', sleeve='long', bottom='skirt', hair='bob', shoe=(.25, .2, .2)),
 'police': dict(sex='male', age='young', race='caucasian', muscle='maxmuscle', gear='police', hair='short', shoe=(.05, .05, .055)),
 'policewoman': dict(sex='female', age='young', race='african', gear='police', hair='short', shoe=(.05, .05, .055)),
 'soldier': dict(sex='male', age='young', race='african', muscle='maxmuscle', gear='army', hair='short', shoe=(.42, .31, .2)),
 'fireman': dict(sex='male', age='young', race='caucasian', muscle='maxmuscle', gear='fire', hair='short', shoe=(.05, .05, .05)),
 'firewoman': dict(sex='female', age='young', race='caucasian', gear='fire', hair='long', shoe=(.05, .05, .05))}
if __name__ == '__main__':
    out = {'bones': B, 'people': {}}
    for name, k in CAST.items():
        parts, far, J, eye = person(**k); L = [pack(p, t) for p, t in ((parts, 5200), (parts, 1300), (far, 360), (far, 130))]; out['people'][name] = {'joints': [[round(float(x), 4) for x in J[b]] for b in B + (['grip', 'guard'] if 'grip' in J else [])], 'eye': eye, 'hair': k.get('hair') == 'thin', 'lod': L}; print(name, [(q['n'], q['t']) for q in L], flush=True)
    open(OUT, 'w').write('/* Made by tools/build_people.py from MakeHuman (CC0): bodies, clothes, bones. */\nconst PEOPLE = ' + json.dumps(out, separators=(',', ':')) + ';\n')
