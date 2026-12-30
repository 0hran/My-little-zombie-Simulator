/* The people of the 3D view. Bodies come from js/models.js (MakeHuman's CC0 anatomy, dressed by tools/build_people.py).
   Each has 17 bones; the graphics card bends them, from poses worked out once at the start. Four levels of detail. */
'use strict';
class Figures {
  constructor(scene, data) {
    const get = (b, T) => { const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new T(u.buffer); };
    this.names = Object.keys(data.people); this.bones = data.bones; this.CLIPS = ['idle', 'walk', 'run', 'zidle', 'zwalk', 'zrun', 'lie']; const F = this.F = 16, NB = this.bones.length, rows = this.names.length * this.CLIPS.length * F;
    const tex = new Float32Array(rows * NB * 3 * 4); this.names.forEach((n, b) => this.CLIPS.forEach((c, k) => { for (let f = 0; f < F; f++) this.pose(data.people[n].joints, c, f / F, n, tex, ((b * this.CLIPS.length + k) * F + f) * NB * 12); }));
    this.tex = new THREE.DataTexture(tex, NB * 3, rows, THREE.RGBAFormat, THREE.FloatType); this.tex.needsUpdate = true;
    const lin = h => new THREE.Color(h).convertSRGBToLinear(), V = l => ({ value: l.map(h => { const c = lin(h); return new THREE.Vector3(c.r, c.g, c.b); }) });
    const wc = document.createElement('canvas'); wc.width = 256; wc.height = 64; const wx = wc.getContext('2d'); wx.fillStyle = '#000'; wx.fillRect(0, 0, 256, 64); wx.fillStyle = '#fff'; wx.font = '800 58px Barlow,Arial,sans-serif'; wx.textAlign = 'center'; wx.textBaseline = 'middle'; wx.fillText('POLICE', 128, 35, 250);
    this.uni = { uWord: { value: new THREE.CanvasTexture(wc) }, uPose: { value: this.tex },
      uSkin: V([0xe9bfa3, 0xd9a583, 0xc58c69, 0x9c6a4a, 0x6f4731, 0xf0cdb6, 0xb3b3a2, 0x8e8f80]), uHair: V([0x2a1d16, 0x4a3222, 0x15110f, 0x7d5a35, 0xb08a55, 0x8f8a86, 0xc9c5c0, 0x3a2430]),
      uLegs: V([0x33415c, 0x23262e, 0x5b5f68, 0x8b8272, 0x46536b, 0xb3aa9a, 0x3a3b2e, 0x6b4a35]) };
    const mat = this.mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }); mat.onBeforeCompile = s => {
      Object.assign(s.uniforms, this.uni);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
        attribute vec4 iPos; attribute vec4 iAct; attribute vec4 iTop; attribute vec4 bone; attribute vec3 tint; attribute vec3 face; varying vec4 vFace; flat varying int vWho; varying float vBand; varying float vNose;
        uniform highp sampler2D uPose; uniform vec3 uSkin[8]; uniform vec3 uHair[8]; uniform vec3 uLegs[8]; varying vec3 vTint; varying vec4 vRest; varying vec3 vHair;
        mat4 joint(float b, int r) { int x = int(b + .5) * 3; vec4 a = texelFetch(uPose, ivec2(x, r), 0), c = texelFetch(uPose, ivec2(x + 1, r), 0), d = texelFetch(uPose, ivec2(x + 2, r), 0); return mat4(a.x, c.x, d.x, 0., a.y, c.y, d.y, 0., a.z, c.z, d.z, 0., a.w, c.w, d.w, 1.); }
        mat3 place3() { float c = cos(iPos.w), s = sin(iPos.w); return iAct.w < 0. ? mat3(c, 0., -s, -s, 0., -c, 0., 1., 0.) : mat3(c, 0., -s, 0., 1., 0., s, 0., c); }`)
        .replace('#include <beginnormal_vertex>', `float ph = fract(iAct.y) * ${F}.; int f0 = int(ph), r0 = int(iAct.x + .5) * ${F}; mat4 S0 = joint(bone.x, r0 + f0) * bone.z + joint(bone.y, r0 + f0) * (1. - bone.z);
        #ifdef FINE
        int f1 = (f0 + 1) % ${F}; S0 = S0 * (1. - fract(ph)) + (joint(bone.x, r0 + f1) * bone.z + joint(bone.y, r0 + f1) * (1. - bone.z)) * fract(ph);
        #endif
        mat3 P3 = place3(); vec3 objectNormal = P3 * (mat3(S0) * normal);`)
        .replace('#include <begin_vertex>', `vec3 transformed = P3 * ((S0 * vec4(position, 1.)).xyz * abs(iAct.w)) + iPos.xyz;
        int look = int(iAct.z + .5), slot = int(bone.w + .5) % 8; float dead = iTop.a; vRest = vec4(position, dead);
        vFace = vec4(face, bone.w); vWho = int(iAct.x + .5) / 7; vBand = position.y - face.y - .315; vNose = face.z + .09; vHair = uHair[(look / 8) % 8];
        vTint = tint * (slot == 1 ? iTop.rgb : slot == 2 ? uLegs[(look / 64) % 8] : slot == 3 ? uSkin[look % 8] : slot == 4 ? uHair[(look / 8) % 8] : slot == 7 ? iTop.rgb : vec3(1.));`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vTint; varying vec4 vRest; varying vec4 vFace; varying vec3 vHair; flat varying int vWho; varying float vBand; varying float vNose; uniform sampler2D uWord;
        float seg(float z, float a, float b, float u, float v) { return mix(u, v, clamp((z - a) / (b - a), 0., 1.)); }
        float hairline(vec3 q, bool thin) { float z = q.z, l = z < -.115 ? seg(z, -.2, -.115, -.085, -.075) : z < -.085 ? seg(z, -.115, -.085, -.075, -.03) : z < -.07 ? seg(z, -.085, -.07, -.03, .008) : z < -.045 ? seg(z, -.07, -.045, .008, .012) : z < -.02 ? seg(z, -.045, -.02, .012, .045) : seg(z, -.02, .03, .045, .062);
          if (thin) l += z < -.06 ? seg(z, -.12, -.06, .02, .06) : seg(z, -.06, .03, .06, .09); if (q.x > .038 && z > -.105 && z < -.05) l = max(l, .028); return q.y - l; }
        float h3(vec3 p) { return fract(sin(dot(p, vec3(12.9, 78.2, 37.7))) * 43758.5); }
        float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y), mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
        .replace('#include <color_fragment>', `diffuseColor.rgb = vTint; int slot = int(mod(vFace.w + .5, 8.)); vec3 q = vFace.xyz;
        #ifdef FINE
        if (slot == 3 && q.y > -.2) {                                  // the face: q.x is the distance from the eye's middle line
          float ax = abs(vRest.x); vec3 k = diffuseColor.rgb; bool front = q.z > -.035;
          if (front) {
            k *= 1. - .3 * smoothstep(.024, .008, length(vec2(q.x, q.y * 1.7 - .004)));
            float bw = abs(q.y - .021 + 12. * q.x * q.x - q.x * .12); k = mix(k, vHair * .8, .85 * smoothstep(.0045, .002, bw) * smoothstep(.02, .013, abs(q.x)));
            float lp = smoothstep(.0085, .006, abs(q.y + .068 + ax * .08) + ax * .16); k = mix(k, k * vec3(.86, .5, .5), lp * .8 * smoothstep(.029, .021, ax)); k *= 1. - .55 * smoothstep(.0014, .0005, abs(q.y + .0675)) * step(ax, .022);
            k = mix(k, k * vec3(1.05, .86, .84), .5 * smoothstep(.02, .004, length(vec2(q.x - .008, q.y + .034))));
          }
          k = mix(k, vHair * .8, smoothstep(-.004, .003, hairline(q, vFace.w > 7.5)) * step(-.14, q.y)); diffuseColor.rgb = k;
        }
        if (slot == 5) { float e = length(q.xy); diffuseColor.rgb = mix(vec3(.02), mix(vec3(.12, .06, .03), vec3(.8, .78, .75), smoothstep(.0055, .0065, e)), smoothstep(.002, .003, e)); if (vRest.w > .5) diffuseColor.rgb = mix(vec3(.75, .7, .55), vec3(.5, .1, .1), smoothstep(.002, .012, e)); }
        #endif
        float ax2 = abs(vRest.x);
        if (vWho == 8 && (slot == 1 || slot == 6)) {                       // French camouflage: sand, green, brown, a little black
          float c = n3(vRest.xyz * vec3(9., 15., 9.)), e = n3(vRest.xyz * vec3(11., 17., 11.) + 40.), f = n3(vRest.xyz * vec3(17., 26., 17.) + 90.); vec3 k = vec3(.225, .185, .115); k = mix(k, vec3(.075, .095, .042), step(.5, c)); k = mix(k, vec3(.085, .05, .028), step(.6, e)); k = mix(k, vec3(.02, .022, .02), step(.7, f)); diffuseColor.rgb = k * (slot == 6 ? 1.12 : 1.) * vTint / max(max(vTint.r, vTint.g), .2);
        }
        if (vWho > 8 && slot == 1) {                                       // firefighters: the red band of the chest and arms, silver at the ankles
          float y = q.y, band = ax2 < .185 ? abs(vRest.y - vBand) : abs(ax2 * .75 + (vBand + .115 - vRest.y) * .66 - .245); if (band < .013 && vRest.y > vBand - .3) diffuseColor.rgb = vec3(.55, .01, .015); if (abs(vRest.y - .27) < .017) diffuseColor.rgb = vec3(.62, .65, .68);
        }
        if (slot == 7 && abs(q.y - .083 - .03 * q.z) < .0035) diffuseColor.rgb = vec3(.75);
        #ifdef FINE
        if ((vWho == 6 || vWho == 7) && slot == 6) { vec2 w = vec2((abs(vRest.z) < .02 ? 9. : (vRest.x * (vNose > 0. ? 1. : -1.) + .07) / .14), (vRest.y - vBand + .02) / .044); if (w.x > 0. && w.x < 1. && w.y > 0. && w.y < 1.) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.8), texture2D(uWord, w).r); }
        #endif
        #ifdef FINE
        if (vRest.w != 0.) {                                               // blood: everywhere on the undead, on one sleeve of the bitten
          float seed = floor(abs(vRest.w) + .5) * 7., n = n3(vRest.xyz * 7. + seed) * .55 + n3(vRest.xyz * 19. + seed) * .3 + n3(vRest.xyz * 60. + seed) * .15, drip = n3(vec3(vRest.x * 34., vRest.y * 4., vRest.z * 34.) + seed) , a;
          if (vRest.w > 0.) { float mouth = smoothstep(.13, .02, length(vec3(vRest.x, q.y + .085, q.z * .6))), chest = smoothstep(.42, .05, abs(q.y + .36)) * step(-.09, q.z + .09); a = smoothstep(.565, .61, n + .27 * mouth + .1 * chest) + .8 * smoothstep(.72, .8, drip + .1 * chest + .15 * mouth); if (slot != 5) diffuseColor.rgb *= .62 + .5 * n; }
          else a = smoothstep(.5, .56, n + .3 * smoothstep(.12, .02, abs(vRest.x - .36)) - .3) * step(.25, vRest.x);
          if (slot != 5) diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.17, .004, .006), vec3(.04, .002, .004), smoothstep(.58, .74, n)), clamp(a, 0., 1.) * .93);
        }
        #else
        if (vRest.w > 0. && slot != 5) diffuseColor.rgb = mix(diffuseColor.rgb * .8, vec3(.17, .004, .006), .75 * smoothstep(.56, .68, n3(vRest.xyz * 6. + vRest.w) + .1));
        #endif`);
    };
    this.fine = mat.clone(); this.fine.onBeforeCompile = mat.onBeforeCompile; this.fine.defines = { FINE: 1 };
    this.cap = [40, 240, 1400, 7000]; const small = innerWidth <= 800; this.all = small ? [30, 200, 1200, 9000] : [90, 600, 3000, 9000]; this.near = small ? [15, 45, 130, 1e9] : [26, 75, 210, 1e9]; this.sets = this.names.map(n => data.people[n].lod.map((L, l) => {
      const p = get(L.p, Int16Array), m = get(L.m, Int8Array), c = get(L.c, Uint8Array), s = get(L.s, Uint8Array), b = get(L.b, Uint8Array), w = get(L.w, Uint8Array), g = new THREE.InstancedBufferGeometry(), P = new Float32Array(p.length), B = new Float32Array(4 * L.n), C = new Float32Array(3 * L.n), E = new Float32Array(3 * L.n);
      for (let i = 0; i < p.length; i++) P[i] = p[i] / 1e4; for (let i = 0; i < L.n; i++) { B[4 * i] = b[2 * i]; B[4 * i + 1] = b[2 * i + 1]; B[4 * i + 2] = w[i] / 255; B[4 * i + 3] = s[i] + (data.people[n].hair ? 8 : 0); const e = data.people[n].eye; E[3 * i] = Math.abs(P[3 * i]) - e[0]; E[3 * i + 1] = P[3 * i + 1] - e[1]; E[3 * i + 2] = P[3 * i + 2] - e[2]; for (let k = 0; k < 3; k++) { const v = c[3 * i + k] / 200; C[3 * i + k] = s[i] ? v : Math.min(1, v) ** 2.2; } }
      const nf = new Float32Array(m.length); for (let i = 0; i < m.length; i++) nf[i] = m[i] / 127;
      g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nf, 3)); g.setAttribute('bone', new THREE.BufferAttribute(B, 4)); g.setAttribute('face', new THREE.BufferAttribute(E, 3)); g.setAttribute('tint', new THREE.BufferAttribute(C, 3)); g.setIndex(new THREE.BufferAttribute(get(L.i, Uint16Array), 1));
      const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(this.cap[l] * 12), 12); buf.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iPos', new THREE.InterleavedBufferAttribute(buf, 4, 0)); g.setAttribute('iAct', new THREE.InterleavedBufferAttribute(buf, 4, 4)); g.setAttribute('iTop', new THREE.InterleavedBufferAttribute(buf, 4, 8)); g.instanceCount = 0;
      const mesh = new THREE.Mesh(g, l < 2 ? this.fine : this.mat); mesh.frustumCulled = false; scene.add(mesh); return { mesh, g, buf, a: buf.array, n: 0 };
    }));
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), q = x.createRadialGradient(32, 32, 2, 32, 32, 31); q.addColorStop(0, 'rgba(20,14,28,.62)'); q.addColorStop(.55, 'rgba(20,14,28,.3)'); q.addColorStop(1, 'rgba(20,14,28,0)'); x.fillStyle = q; x.fillRect(0, 0, 64, 64);      // a soft shadow at the feet
    this.blob = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.15, 1.15).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -24, polygonOffsetUnits: -120 }), 900); this.blob.count = 0; this.blob.frustumCulled = false; this.blob.renderOrder = 8; scene.add(this.blob);
  }
  /* One pose of a clip, as 17 matrices of 3 rows. x turns forward and back (negative = forward), the arms first come down from the modelling pose. */
  pose(J, clip, u, who, out, at) {
    const T = 2 * Math.PI, M = THREE.Matrix4, X = a => new M().makeRotationX(a * Math.PI / 180), Y = a => new M().makeRotationY(a * Math.PI / 180), Z = a => new M().makeRotationZ(a * Math.PI / 180), mul = (...l) => l.reduce((a, b) => a.multiply(b), new M()), hump = (p, c, w) => { let d = Math.abs((p - c) % 1); d = Math.min(d, 1 - d); return Math.exp(-((d / w) ** 2)); };
    const id = n => this.bones.indexOf(n), z = clip[0] === 'z', run = clip.endsWith('run'), walk = clip.endsWith('walk'), go = run || walk, R = {}, gun = J.length > 17 && !z && clip !== 'lie', s1 = Math.sin(T * u), c1 = Math.cos(T * u);
    const leg = (s, p) => {
      let hip = 0, knee = 2, foot = 0; const lame = z && s === 'R' && !run;
      if (walk && !z) { hip = 7 + 20 * Math.cos(T * p); knee = 4 + 13 * hump(p, .13, .1) + 54 * hump(p, .73, .13); foot = 6 * hump(p, 0, .08) - 16 * hump(p, .6, .09) + 4; }
      if (run) { hip = 17 + 36 * Math.cos(T * (p - .02)); knee = 16 + 26 * hump(p, .12, .1) + 82 * hump(p, .68, .17); foot = 8 - 26 * hump(p, .42, .12); }
      if (walk && z) { hip = lame ? 2 + 11 * Math.cos(T * p) : 9 + 16 * Math.cos(T * p); knee = lame ? 8 + 8 * hump(p, .7, .15) : 12 + 34 * hump(p, .72, .14); foot = lame ? -14 * hump(p, .7, .2) : 4; }
      if (clip === 'zidle') { hip = 6; knee = 13 + 2 * s1; } if (clip === 'lie') { hip = s === 'L' ? 16 : 3; knee = s === 'L' ? 34 : 7; foot = -22; }
      R['thigh' + s] = mul(X(-hip), Z((s === 'L' ? 1 : -1) * (clip === 'lie' ? 7 : z ? 1 : -2))); R['shin' + s] = X(knee); R['foot' + s] = X(hip - knee - foot);
    };
    leg('L', u); leg('R', u + .5);
    const lean = clip === 'lie' ? 0 : run ? (z ? 17 : 9) : z ? 13 : walk ? 2.5 : 0; R.hips = mul(Y(go ? 6 * c1 : 0), Z(go ? (z ? 4 : 2) * s1 : clip === 'idle' ? 1.2 * s1 : 2 * s1)); R.spine = mul(X(lean * .5), Y(go ? -5 * c1 : 0)); R.chest = mul(X(lean * .5 + (clip === 'idle' ? .8 * s1 : 0)), Y(go ? -7 * c1 : 0), Z(z ? 5 : 0)); R.neck = X(z ? 6 : -lean * .5); R.head = mul(X(z ? 4 + 5 * s1 : -lean * .3), Y(go ? 5 * c1 : clip === 'idle' ? 9 * s1 : 0), Z(z ? -15 + 5 * c1 : 0)); if (clip === 'lie') R.head = mul(Y(38), X(-6));
    for (const s of 'LR') {
      const g = s === 'L' ? 1 : -1, i = id('uarm' + s), a = J[i], b = J[i + 1], c = J[i + 2], down = (Math.atan2(Math.abs(b[0] - a[0]), a[1] - b[1]) * 180 / Math.PI), fd = Math.atan2(Math.abs(c[0] - b[0]), b[1] - c[1]) * 180 / Math.PI, sw = (g === 1 ? -c1 : c1); const ahead = Math.atan2(c[2] - b[2], Math.hypot(c[0] - b[0], c[1] - b[1])) * 180 / Math.PI; let swing = 3, bend = 12, out = 7;
      if (walk) { swing = 2 + 21 * sw; bend = 17 + 11 * sw; } if (run) { swing = -6 + 40 * sw; bend = 86; out = 10; } if (clip === 'idle') { swing = 2 + 2 * s1; }
      if (z) { swing = (g === 1 ? 58 : 34) + 7 * Math.sin(T * u + g); bend = g === 1 ? 24 : 42; out = 6; if (clip === 'zidle') { swing = g === 1 ? 22 : 9; bend = 26; } if (run) { swing = 66 + 14 * sw; bend = 32; } }
      if (clip === 'lie') { swing = 4; bend = g === 1 ? 38 : 10; out = g === 1 ? 58 : 30; } 
      if (gun) {                       // both hands on the rifle: the elbow follows from the two lengths of the arm
        const V = q => new THREE.Vector3(...q), A = V(a), E = V(b), H = V(c), t = V(J[g === 1 ? 18 : 17]).add(new THREE.Vector3(g === 1 ? .02 : -.085, g === 1 ? -.075 : .03, -.02)), l1 = A.distanceTo(E), l2 = E.distanceTo(H), d = t.clone().sub(A), D = Math.min(d.length(), (l1 + l2) * .98); d.normalize();
        const k = (l1 * l1 + D * D - l2 * l2) / (2 * D), h = Math.sqrt(Math.max(0, l1 * l1 - k * k)), pole = new THREE.Vector3(g * .55, -1, -.25); pole.addScaledVector(d, -pole.dot(d)).normalize(); const e = A.clone().addScaledVector(d, k).addScaledVector(pole, h), turn = (u, v) => new M().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(u.normalize(), v.normalize()));
        const Ru = turn(E.clone().sub(A), e.clone().sub(A)), Rf = turn(H.clone().sub(E), A.clone().addScaledVector(d, D).sub(e)); R['uarm' + s] = Ru; R['farm' + s] = Ru.clone().invert().multiply(Rf); R['hand' + s] = new M(); continue;
      }
      R['uarm' + s] = mul(X(-swing), Z(-g * (down - out))); const D = -g * (down - out); R['farm' + s] = mul(Z(-D), X(ahead - bend), Z(D), Z(-g * (fd - down) * .8)); R['hand' + s] = X(z ? 24 : 0);
    }
    const P = [-1, 0, 1, 2, 3, 2, 5, 6, 2, 8, 9, 0, 11, 12, 0, 14, 15], W = []; this.bones.forEach((n, i) => { const p = J[i], loc = mul(new M().makeTranslation(...p), R[n], new M().makeTranslation(-p[0], -p[1], -p[2])); W[i] = P[i] < 0 ? loc : W[P[i]].clone().multiply(loc); });
    let low = 9; if (clip !== 'lie') for (const s of 'LR') { const f = id('foot' + s), q = J[f]; for (const v of [[q[0], 0, q[2] - .05], [q[0], 0, q[2] + .16]]) low = Math.min(low, new THREE.Vector3(...v).applyMatrix4(W[f]).y); } else low = 0;      // the lower foot touches the ground
    const lift = run ? (z ? .02 : .05) * (1 + Math.cos(2 * T * (u - .4))) / 2 : 0; W.forEach((m, i) => { const e = m.elements; for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) out[at + i * 12 + r * 4 + c] = e[c * 4 + r]; out[at + i * 12 + 7] += lift - low; });
  }
  begin() { for (const b of this.sets) for (const l of b) l.n = 0; this.blobs = 0; this.used = [0, 0, 0, 0]; }
  /* who: a row of names; clip: a row of CLIPS; look: skin + 8 hair + 64 trousers; d: metres from the eye; dead: 0, 1 + a seed for zombies, -1 - a seed for the bitten. */
  add(who, clip, phase, x, y, z, yaw, size, look, c, dead, d, k = 1) {
    let l = 0; while (l < 3 && (d > this.near[l] * k || this.used[l] >= this.all[l] || this.sets[who][l].n >= this.cap[l])) l++; const L = this.sets[who][l]; if (L.n >= this.cap[l]) return; this.used[l]++; const a = L.a, o = L.n++ * 12;
    a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = yaw; a[o + 4] = who * this.CLIPS.length + clip; a[o + 5] = phase; a[o + 6] = look; a[o + 7] = clip === 6 ? -size : size; a[o + 8] = c[0]; a[o + 9] = c[1]; a[o + 10] = c[2]; a[o + 11] = dead;
    if (l < 2 && clip !== 6 && this.blobs < 900) { const e = this.blob.instanceMatrix.array, q = this.blobs++ * 16; e.fill(0, q, q + 16); e[q] = e[q + 5] = e[q + 10] = e[q + 15] = 1; e[q + 12] = x; e[q + 13] = y; e[q + 14] = z; }
  }
  end() { for (const b of this.sets) for (const l of b) { l.g.instanceCount = l.n; l.mesh.visible = l.n > 0; if (l.n) { l.buf.updateRange.count = l.n * 12; l.buf.needsUpdate = true; } } this.blob.count = this.blobs; this.blob.instanceMatrix.needsUpdate = true; }
}
