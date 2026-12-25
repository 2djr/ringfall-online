'use strict';
// ===== 링폴: 게임 본체 =====
const $ = id => document.getElementById(id), V3 = THREE.Vector3, now = () => performance.now() / 1000;
const T_PLANE = 8, BASE_FOV = 72, VEL = { pistol: 380, smg: 400, ar: 800, sg: 360, dmr: 850, sr: 900 };
const S = { ping: {}, pingN: {}, myPing: null, admin: false, room: null, myPeer: null, hostPeer: null, name: '', joined: false, peers: [], hostSeen: -99, hostState: null, netReady: false };
let sun = null, sky = null, slowT = 0, grass = null, grassAt = null;
// 화질: 크롬북과 내장 그래픽은 성능 우선으로 시작한다. pr은 해상도 배율로, 화면이 느리면 단계적으로 낮춘다(adapt).
const LOW_GPU = /CrOS|Android/.test(navigator.userAgent) || (() => { try { const g = document.createElement('canvas').getContext('webgl'), e = g.getExtension('WEBGL_debug_renderer_info'), n = String(g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER)); const x = g.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); return /Intel|Mali|Adreno|PowerVR|SwiftShader|llvmpipe|Basic Render|Radeon(\(TM\))? (Graphics|Vega|R\d)/i.test(n) && !/Arc/.test(n); } catch (e) { return true; } })();
const PR = { lo: [.85, .7, .55], hi: [1.25, 1, .8] };
const Q = { hi: !LOW_GPU, manual: false, lv: 0, get pr() { return PR[this.hi ? 'hi' : 'lo'][this.lv]; } };
try { const s = localStorage.getItem('rf_q'); if (s) { Q.hi = s === 'hi'; } } catch (e) { }
// 숨겨 둔 것(먼 봇, 먼 바닥 물건)은 위치 계산도 건너뛴다. 다시 보이면 그 프레임에 계산된다.
{ const um = THREE.Object3D.prototype.updateMatrixWorld; THREE.Object3D.prototype.updateMatrixWorld = function (f) { if (this.visible) um.call(this, f); else this.matrixWorldNeedsUpdate = true; }; }
function applyQ() {
  if (!scene || !W) return;
  for (const [m, lo, hi] of W.sw) m.material = Q.hi ? hi : lo;
  scene.traverse(o => { if (o.userData.vc) o.material = vcMat(o.userData.vc); });
  sun.castShadow = Q.hi; for (const m of W.leaf2) m.visible = Q.hi; for (const m of W.blob) m.visible = !Q.hi; if (grass) grass.visible = Q.hi && Q.lv < 2; renderer.shadowMap.autoUpdate = false; $('vig').hidden = !Q.hi;
  const fk = M && M.wx ? M.wx.fk : 1; scene.fog.near = (Q.hi ? 110 : 90) * fk; scene.fog.far = (Q.hi ? 900 : [650, 550, 450][Q.lv]) * fk; camera.far = Q.hi ? 4500 : 4200; camera.updateProjectionMatrix();
  renderer.setPixelRatio(Q.hi ? Math.min(devicePixelRatio || 1, Q.pr) : Q.pr); resize();
}
// 실제 프레임 간격의 평균이 45 fps에 못 미치면 2초마다 한 단계씩 낮춘다. 직접 고른 고화질(이번에 O를 누름)은 해상도만 낮춘다.
let avgF = .016, fpsT = '';
function adapt(raw) {
  if (raw > .5) return; avgF = lerp(avgF, Math.min(raw, .1), .05); slowT = avgF > 1 / 45 ? slowT + raw : 0; if (slowT < 2) return; slowT = 0;
  if (Q.lv < 2) { Q.lv++; applyQ(); } else if (Q.hi && !Q.manual) setQ(false);
}
function setQ(hi, manual) { Q.hi = hi; Q.lv = 0; slowT = 0; avgF = .016; if (manual) { Q.manual = true; try { localStorage.setItem('rf_q', hi ? 'hi' : 'lo'); } catch (e) { } } applyQ(); toast(hi ? '고화질 (O 키로 변경)' : '성능 우선 화질 (O 키로 변경)'); }
let renderer, scene, camera, W = null, M = null, me = null, bots = [], vehicles = [], lastFrame = 0, AC = null;
const actors = new Map(), items = new Map(), keys = {}, fx = [];
let locked = false, mouseL = false, invOpen = false, mapOpen = false, spec = { target: null, pos: new V3(0, 300, 0), yaw: 0, pitch: -.5 };
const BOTN = ['늑대', '여우', '매', '곰', '표범', '까치', '수달', '담비', '삵', '고래', '참새', '올빼미', '너구리', '사슴', '멧돼지', '두루미', '족제비', '해달', '황조롱이', '산양'];
const botName = i => BOTN[i % BOTN.length] + '_' + (11 + i);

// ---------- 소리 ----------
function audio() { if (!AC) try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { } return AC; }
function noise(vol, dur, freq, pan) {
  const a = audio(); if (!a || vol < .004) return;
  const n = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.2);
  const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); s.buffer = buf; f.type = 'lowpass'; f.frequency.value = freq; g.gain.value = vol; s.connect(f); f.connect(g); if (pan && a.createStereoPanner) { const pn = a.createStereoPanner(); pn.pan.value = pan; g.connect(pn); pn.connect(a.destination); } else g.connect(a.destination); s.start();
}
function beep(freq, dur, vol) { const a = audio(); if (!a) return; const o = a.createOscillator(), g = a.createGain(); o.frequency.value = freq; g.gain.value = vol; g.gain.exponentialRampToValueAtTime(.001, a.currentTime + dur); o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + dur); }
function shotSound(pos, def, quiet) { const d = pos.distanceTo(camera.position), v = Math.pow(clamp(1 - d / (quiet ? 120 : 450), 0, 1), 2) * (quiet ? .12 : .32); noise(v, def && def.type === 'sr' ? .3 : def && def.type === 'sg' ? .25 : .13, d > 90 ? 800 : 2600); }

// 발소리: 가까이에서 뛰는 상대만 들리고, 좌우 방향이 구분된다. 앉거나 엎드리면 소리가 나지 않는다.
function footstep(a, dt) {
  if (a.state !== 'ground' || a.spd < 3 || a.crouch || a.prone) return; a.stepT = (a.stepT || 0) - dt; if (a.stepT > 0) return; a.stepT = .34; if (a.spd > 5.5) puff(a.pos, 0xb9ad94, .5, .45, { g: 2, a: .28, vy: .5 });
  const dx = a.pos.x - camera.position.x, dz = a.pos.z - camera.position.z, d = Math.hypot(dx, dz); if (d > 28) return; const yaw = camera.rotation.y;
  noise((1 - d / 28) * .1, .06, 320, clamp((dx * Math.cos(yaw) - dz * Math.sin(yaw)) / (d || 1), -1, 1));
}
// ---------- 화면 요소 ----------
const txtCache = new Map();
function setText(id, s) { if (txtCache.get(id) !== s) { txtCache.set(id, s); $(id).textContent = s; } }
function show(id, on) { $(id).hidden = !on; }
function toast(msg) { const e = $('toast'); e.textContent = msg; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => e.hidden = true, 1800); }
function center(msg, dur) { const e = $('center'); e.textContent = msg; e.hidden = false; clearTimeout(center.t); center.t = setTimeout(() => e.hidden = true, (dur || 3) * 1000); }
function feed(killer, victim, wname) {
  const li = document.createElement('li'), a = document.createElement('b'), b = document.createElement('b');
  a.textContent = killer || ''; b.textContent = victim; li.append(a, document.createTextNode(killer ? ' ▸ ' + (wname || '') + ' ▸ ' : ''), b); if (!killer) li.append(document.createTextNode(' ' + (wname || '탈락')));
  $('feed').prepend(li); while ($('feed').children.length > 6) $('feed').lastChild.remove(); setTimeout(() => li.remove(), 9000);
}
const fmtT = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

// ---------- 재질/모델 ----------
const MATS = {}, GEOS = {};
const lam = (c, glow) => MATS[c + (glow ? 'g' : '')] || (MATS[c + (glow ? 'g' : '')] = new THREE.MeshLambertMaterial(glow ? { color: c, emissive: c, emissiveIntensity: .3 } : { color: c }));
const geo = (x, y, z) => GEOS[x + '_' + y + '_' + z] || (GEOS[x + '_' + y + '_' + z] = new THREE.BoxGeometry(x, y, z));
const LVC = [0, 0xcfd6dc, 0x4a8bff, 0xc04cff];
const SUN_DIR = new V3(.5, 1, .3).normalize();
// 날씨·시간대: 판마다 시드로 정해서 모든 참가자가 같은 하늘을 본다. fk는 시야 거리 배율, vis는 봇의 시야 배율.
const WXS = [
  { n: '맑음', p: 38, lo: 0xc6dcea, hi: 0x3f82cc, fog: 0xcfe0ea, fk: 1, vis: 1, sun: 2.4, sc: 0xfff0d0, hem: 1, dir: [.5, 1, .3], cc: 0xffffff, co: .88 },
  { n: '노을', gc: 0xffd2b0, p: 16, lo: 0xf0b07c, hi: 0x4a5f9c, fog: 0xe4b48c, fk: .9, vis: 1, sun: 1.9, sc: 0xffa860, hem: .8, dir: [.85, .26, .3], cc: 0xffd2b0, co: .8 },
  { n: '흐림', gc: 0xd0d4d4, p: 16, lo: 0xb4bcc2, hi: 0x7f8a94, fog: 0xb4bcc2, fk: .75, vis: .9, sun: 1, sc: 0xdfe4e8, hem: 1.15, dir: [.4, 1, .3], cc: 0xc4c9cd, co: .95, nosun: 1 },
  { n: '안개', gc: 0xd8dcdc, p: 12, lo: 0xc9cfd2, hi: 0xaab4ba, fog: 0xc9cfd2, fk: .22, vis: .4, sun: .9, sc: 0xe8ecee, hem: 1.1, dir: [.4, 1, .3], cc: 0xd0d4d6, co: .5, nosun: 1 },
  { n: '비', gc: 0xb0b8b8, p: 10, lo: 0x8f989e, hi: 0x5f6a74, fog: 0x8f989e, fk: .5, vis: .7, sun: .7, sc: 0xd0d8de, hem: 1, dir: [.4, 1, .3], cc: 0x8a9096, co: .95, nosun: 1, rain: 1 },
  { n: '달밤', gc: 0x33415e, p: 8, lo: 0x1c2740, hi: 0x070b18, fog: 0x18223a, fk: .6, vis: .55, sun: .6, sc: 0x9fb4ff, hem: .42, hs: 0x8fa4d8, dir: [-.4, .8, .4], cc: 0x39435c, co: .5, dc: 0xe6ecff },
];
function pickWx(seed) { if (window.RF_WX != null) return WXS[window.RF_WX]; let r = hash2(7, 13, seed) * 100; for (const w of WXS) if ((r -= w.p) < 0) return w; return WXS[0]; }
// 하늘: 그러데이션 돔과 해(카메라를 따라감), 구름(고정)
function addSky(wx) {
  const sg = new THREE.SphereGeometry(4000, 32, 48), p = sg.attributes.position, c = new Float32Array(p.count * 3), lo = new THREE.Color(wx.lo), hi = new THREE.Color(wx.hi), cc = new THREE.Color();
  for (let i = 0; i < p.count; i++) { cc.copy(lo).lerp(hi, clamp(p.getY(i) / 2600, 0, 1) ** .7); c[i * 3] = cc.r; c[i * 3 + 1] = cc.g; c[i * 3 + 2] = cc.b; }
  sg.setAttribute('color', new THREE.BufferAttribute(c, 3));
  sky = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })); sky.frustumCulled = false;
  { const pm = new THREE.PMREMGenerator(renderer), es = new THREE.Scene(); es.add(sky); scene.environment = pm.fromScene(es).texture; pm.dispose(); } // 하늘빛을 환경광으로
  const disc = new THREE.Mesh(new THREE.SphereGeometry(110, 12, 8), new THREE.MeshBasicMaterial({ color: wx.dc || 0xfff4cf, fog: false })); disc.position.copy(SUN_DIR).multiplyScalar(3700); disc.visible = !wx.nosun; sky.add(disc); scene.add(sky);
  { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), gr = x.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,244,210,.9)'); gr.addColorStop(.25, 'rgba(255,236,190,.28)'); gr.addColorStop(1, 'rgba(255,230,180,0)'); x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
    const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), blending: THREE.AdditiveBlending, fog: false, depthWrite: false })); gl.scale.set(1800, 1800, 1); gl.position.copy(disc.position); gl.visible = !wx.nosun && !wx.dc; sky.add(gl); } // 햇무리
  // 구름: 부드러운 얼룩 질감 두 겹을 겹쳐 흘려보내는 판 한 장. 가장자리는 하늘에 녹아든다.
  const cvs = document.createElement('canvas'); cvs.width = cvs.height = 256; { const x = cvs.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, 256, 256); for (let i = 0; i < 90; i++) { const px = Math.random() * 256, py = Math.random() * 256, r = 10 + Math.random() * 46; for (const dx of [-256, 0, 256]) for (const dy of [-256, 0, 256]) { const g = x.createRadialGradient(px + dx, py + dy, 0, px + dx, py + dy, r); g.addColorStop(0, 'rgba(255,255,255,.34)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(px + dx - r, py + dy - r, r * 2, r * 2); } } }
  const ct = new THREE.CanvasTexture(cvs); ct.wrapS = ct.wrapT = THREE.RepeatWrapping;
  M.cloudU = { map: { value: ct }, t: { value: 0 }, col: { value: new THREE.Color(wx.cc) }, shade: { value: new THREE.Color(wx.cc).multiplyScalar(.62).lerp(new THREE.Color(wx.hi), .25) }, cov: { value: wx.co > .9 ? .2 : wx.co < .6 ? .62 : .5 }, op: { value: Math.min(1, wx.co + .08) } };
  const cl = new THREE.Mesh(new THREE.PlaneGeometry(14000, 14000), new THREE.ShaderMaterial({ uniforms: M.cloudU, transparent: true, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform sampler2D map; uniform float t, cov, op; uniform vec3 col, shade; varying vec3 vW;\nvoid main(){ vec2 p = vW.xz * .00016 + vec2(t * .0011, t * .0004); float d = texture2D(map, p).r * .62 + texture2D(map, p * 3.1 + vec2(.3, .7) - vec2(t * .001, 0.)).r * .38, d2 = texture2D(map, p + vec2(.012, .008)).r;\n float a = smoothstep(cov, cov + .3, d) * op * (1. - smoothstep(2600., 6600., distance(vW.xz, cameraPosition.xz)));\n gl_FragColor = vec4(mix(shade, col, clamp(.5 + (d - d2) * 5. + (1. - smoothstep(cov, cov + .5, d)) * .5, 0., 1.)), a);\n#include <tonemapping_fragment>\n#include <encodings_fragment>\n}' }));
  cl.rotation.x = Math.PI / 2; cl.position.y = 760; cl.frustumCulled = false; cl.renderOrder = -1; sky.add(cl); M.cloud = cl;
}
// 풀: 카메라 주변에만 깔고, 움직이면 다시 놓는다(고화질 전용).
function initGrass() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  for (let i = 0; i < 70; i++) { const bx = 5 + Math.random() * 118, h = 40 + Math.random() * 84, lean = (Math.random() - .5) * 34, v = 125 + Math.random() * 75, g = x.createLinearGradient(0, 128, 0, 128 - h); g.addColorStop(0, `rgb(${v * .42 | 0},${v * .62 | 0},${v * .28 | 0})`); g.addColorStop(1, `rgb(${v * .78 | 0},${v | 0},${v * .46 | 0})`); x.fillStyle = g; x.beginPath(); x.moveTo(bx - 2, 128); x.lineTo(bx + 2, 128); x.quadraticCurveTo(bx + lean * .3, 128 - h * .6, bx + lean, 128 - h); x.quadraticCurveTo(bx + lean * .15, 128 - h * .6, bx - 2, 128); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
  const g = new THREE.BufferGeometry(), P = [], U = [], N = [], I = [];
  for (let k = 0; k < 2; k++) { const a = k * Math.PI / 2, cx = Math.cos(a) * .55, cz = Math.sin(a) * .55, b = k * 4; P.push(-cx, 0, -cz, cx, 0, cz, cx, .5, cz, -cx, .5, -cz); U.push(0, 0, 1, 0, 1, 1, 0, 1); N.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0); I.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setIndex(I);
  grass = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ map: t, alphaTest: .45, side: THREE.DoubleSide, color: M.wx.gc || 0xffffff }), 5200); grass.frustumCulled = false; grass.count = 0; grassAt = null; scene.add(grass);
}
const GD = new THREE.Object3D();
function updateGrass() {
  if (!Q.hi) return; const cp = camera.position;
  if (grassAt && Math.hypot(cp.x - grassAt.x, cp.z - grassAt.z) < 4) return; grassAt = { x: cp.x, z: cp.z };
  let n = 0; const CS2 = .9, R = 30, c0 = Math.floor(cp.x / CS2), c1 = Math.floor(cp.z / CS2), near = W.sites.filter(s => Math.hypot(s.x - cp.x, s.z - cp.z) < s.R + 60);
  if (cp.y - hAt(W, cp.x, cp.z) < 60) for (let i = -34; i <= 34 && n < 5200; i++) for (let j = -34; j <= 34 && n < 5200; j++) {
    const ci = c0 + i, cj = c1 + j, r1_ = hash2(ci, cj, 91), r2_ = hash2(ci, cj, 17); if (r1_ < .12) continue;
    const x = (ci + r1_) * CS2, z = (cj + r2_) * CS2, d = Math.hypot(x - cp.x, z - cp.z); if (d > R) continue;
    const h = hAt(W, x, z); if (h < 1.6 || h > 110 || W.noGrass(x, z) || near.some(s => Math.hypot(s.x - x, s.z - z) < s.R + 4)) continue;
    const sc = (.7 + r2_ * .7) * clamp((R - d) / 9, 0, 1); GD.position.set(x, h - .03, z); GD.rotation.y = r1_ * 6.283; GD.scale.set(sc, sc, sc); GD.updateMatrix(); grass.setMatrixAt(n++, GD.matrix);
  }
  grass.count = n; grass.instanceMatrix.needsUpdate = true;
}
// ---------- 합친 모델 ----------
// 상자·원통·공을 색과 함께 하나의 지오메트리로 합친다. 부품이 많아도 드로 콜은 하나라서 크롬북에서도 버틴다.
// 캐릭터, 총, 장비, 탈것, 아이템이 모두 이 방식으로 만들어진다.
const _M4 = new THREE.Matrix4(), _N3 = new THREE.Matrix3(), _EU = new THREE.Euler(), _QQ = new THREE.Quaternion(), _VA = new V3(), _VB = new V3(), _CC = new THREE.Color(), PRIM = {}, PI2 = Math.PI / 2;
const prim = (k, f) => { if (!PRIM[k]) { const g = f(); (PRIM[k] = g.toNonIndexed()).userData = g.userData; } return PRIM[k]; };
const bx = (c, w, h, d, x, y, z, rx, ry, rz) => [prim('b', () => { const g = new THREE.BoxGeometry(1, 1, 1); g.userData.fl = 1; return g; }), c, x, y, z, rx || 0, ry || 0, rz || 0, w, h, d];
const cy = (c, rt, rb, h, x, y, z, rx, ry, rz, sx, sz, seg) => [prim('c' + r2(rt / rb) + '_' + (seg || 8), () => new THREE.CylinderGeometry(rt / rb, 1, 1, seg || 8)), c, x, y, z, rx || 0, ry || 0, rz || 0, rb * (sx || 1), h, rb * (sz || 1)];
// q: 1 = 얼굴처럼 가까이 보이는 곳(촘촘하게), 2 = 관절처럼 거의 가려지는 곳(성기게)
const sp = (c, r, x, y, z, sx, sy, sz, cap, q) => [prim('s' + (cap || 0) + '_' + (q || 0), () => new THREE.SphereGeometry(1, q === 1 ? 16 : q === 2 ? 6 : 10, cap ? (q === 1 ? 7 : 4) : q === 1 ? 11 : q === 2 ? 4 : 6, 0, 6.2832, 0, cap || Math.PI)), c, x, y, z, 0, 0, 0, r * (sx || 1), r * (sy || 1), r * (sz || 1)];
// 사다리꼴 상자: 윗면을 (tx, tz)배로 줄이고, 앞쪽(-z) 끝을 fx배로 좁힌다. 차 지붕, 뱃머리에 쓴다.
const tb = (c, w, h, d, tx, tz, fx, x, y, z, rx, ry, rz) => [prim('t' + [tx, tz, fx], () => { const g = new THREE.BoxGeometry(1, 1, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) { let X = p.getX(i), Z = p.getZ(i); if (p.getY(i) > 0) { X *= tx; Z *= tz; } if (Z < 0) X *= fx; p.setXYZ(i, X, p.getY(i), Z); } g.computeVertexNormals(); g.userData.fl = 1; return g; }), c, x, y, z, rx || 0, ry || 0, rz || 0, w, h, d];
const rot = (q, rx, ry, rz) => { q[5] = rx || 0; q[6] = ry || 0; q[7] = rz || 0; return q; };
const shade = (c, f) => (Math.min(255, (c >> 16 & 255) * f) << 16) | (Math.min(255, (c >> 8 & 255) * f) << 8) | Math.min(255, (c & 255) * f) | 0;
function merged(parts) {
  let n = 0; for (const q of parts) n += q[0].attributes.position.count;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3); let o = 0;
  for (const q of parts) {
    const gp = q[0].attributes.position, gn = q[0].attributes.normal, fl = q[0].userData.fl;
    _M4.compose(_VA.set(q[2], q[3], q[4]), _QQ.setFromEuler(_EU.set(q[5], q[6], q[7])), _VB.set(q[8], q[9], q[10])); _N3.getNormalMatrix(_M4); _CC.set(q[1]);
    for (let i = 0; i < gp.count; i++, o += 3) {
      _VA.fromBufferAttribute(gp, i).applyMatrix4(_M4); P[o] = _VA.x; P[o + 1] = _VA.y; P[o + 2] = _VA.z;
      _VA.fromBufferAttribute(gn, i).applyMatrix3(_N3).normalize(); N[o] = _VA.x; N[o + 1] = _VA.y; N[o + 2] = _VA.z;
      const ao = fl ? .86 + .14 * _VA.y : 1; C[o] = _CC.r * ao; C[o + 1] = _CC.g * ao; C[o + 2] = _CC.b * ao; // 아래를 향한 면은 조금 어둡게
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.computeBoundingSphere(); return g;
}
// 재질 키: 'b' 기본, 'g' 바닥 아이템(은은하게 빛남), 'l1'~'l3' 장비 등급 색, 'l1g'~ 바닥에 놓인 장비. 화질에 따라 Lambert/Standard로 바뀐다.
// 'c'로 시작하는 키는 코어록 모델: 'cs' 뼈대가 있는 캐릭터, 'c' 총, 'cg' 바닥에 놓인 총. glo는 광택이고 1이면 스스로 빛난다.
const gloShader = sh => {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float glo; varying float vGlo;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlo = glo;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGlo;').replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(.92, .34, min(vGlo * 1.25, 1.));').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor * step(.95, vGlo) * 1.1;');
};
const VCM = {};
function vcMat(k) {
  const key = k + (Q.hi ? 'h' : 'l'); if (VCM[key]) return VCM[key];
  const o = { vertexColors: true }; if (k[0] === 'l') o.color = LVC[+k[1]]; if (k === 'g' || k.length === 3) o.emissive = 0x343434;
  if (k[0] === 'c') { o.skinning = k === 'cs'; if (k === 'cg') o.emissive = 0x1c1c1c; }
  const m = VCM[key] = Q.hi ? new THREE.MeshStandardMaterial(Object.assign(o, { roughness: .74, metalness: .06 })) : new THREE.MeshLambertMaterial(o);
  if (k[0] === 'c') m.onBeforeCompile = gloShader; return m;
}
const vmesh = (g, k) => { const m = new THREE.Mesh(g, vcMat(k)); m.userData.vc = k; m.castShadow = true; return m; };
const setVc = (m, k) => { if (m.userData.vc !== k) { m.userData.vc = k; m.material = vcMat(k); } };
const MG = {}, mg = (k, f) => MG[k] || (MG[k] = merged(f()));
const K_ = 0x17181b, MT = 0x2b2e33, WD = 0x7a5230, GL = 0x27384a, LENS = 0x3a8fb0, STRAP = 0x2a2d32;

// ---------- 캐릭터 ----------
// 몸통(머리 포함) 1 + 팔 4 + 다리 4 조각. 팔꿈치와 무릎이 따로 움직인다. 좌표의 앞쪽은 -z.
const SKIN = [0xf0c8a0, 0xe0ac7e, 0xc68e5e, 0x9a6a44, 0x70482c], HAIR = [0x2a2018, 0x4a3220, 0x8a6a3a, 0x1c1c1e, 0x6e4a2a, 0xb89a5a], PANTS = [0x3b4252, 0x4a4436, 0x2f3a2c, 0x50463a], PCOL = [0x7a6a4f, 0x4f6f8a, 0x8a4f4f, 0x5a7a4f, 0x8a7a3c, 0x6a4f8a];
const NECK = .585, HY = y => y - .92; // 몸통 조각의 원점은 골반 높이
function humanGeo(col, v) {
  const k = 'h' + col + '_' + v; if (MG[k]) return MG[k];
  const skin = SKIN[v % 5], hair = HAIR[(v * 7 + 3) % 6], dk = shade(col, .62), lt = shade(col, 1.18), pants = PANTS[v % 4], boot = [0x2a2420, 0x3a2c20, 0x1f2226][v % 3], sk2 = shade(skin, .84), hs = (v * 3 + 1) % 5, ov = v % 4, slv = ov === 3 ? dk : col, arm2 = ov === 2 ? skin : slv, eye = [0x3a2a1c, 0x2c4a66, 0x34503a][v % 3], hatc = [0x8a2f2f, 0x2f4f7a, 0x3a3a3a, 0xb8a060][v % 4];
  const cap = (c, r, ang, tilt, y, z) => rot(sp(c, r, 0, HY(y || 1.652), z == null ? .006 : z, .95, 1.08, 1.03, ang, 1), tilt);
  const hairP = hs === 0 ? [cap(hair, .129, 1.4, .5)] // 짧은 머리
    : hs === 1 ? [cap(hair, .136, 1.5, .6), sp(hair, .06, .02, HY(1.735), -.082, 1.5, .5, .8, 0, 2)] // 앞머리
      : hs === 2 ? [cap(hair, .134, 1.5, .55), sp(hair, .108, 0, HY(1.6), .058, 1.02, 1.3, .72), sp(hair, .05, 0, HY(1.48), .1, 1.2, 1.5, .7, 0, 2)] // 긴 머리
        : hs === 3 ? [cap(hatc, .135, 1.25, .2, 1.665), bx(hatc, .15, .014, .11, 0, HY(1.71), -.165, .12), bx(shade(hatc, .7), .14, .03, .004, 0, HY(1.725), -.117), sp(hair, .112, 0, HY(1.615), .03, 1, 1, .9)] // 모자
          : [cap(shade(hair, 1.3), .1245, 1.42, .5)]; // 아주 짧은 머리
  const torso = merged([
    cy(pants, .168, .182, .16, 0, HY(.95), 0, 0, 0, 0, 1, .68, 12), sp(pants, .182, 0, HY(.872), 0, 1, .34, .68),
    cy(0x3a2e22, .172, .172, .045, 0, HY(1.035), 0, 0, 0, 0, 1, .7, 12), bx(0xc8ae62, .05, .04, .02, 0, HY(1.035), -.121),
    // 상체: 허리에서 가슴으로 넓어지고 어깨가 둥글다. 지퍼와 주머니, 밑단이 있는 재킷.
    cy(col, .212, .166, .33, 0, HY(1.225), 0, 0, 0, 0, 1, .64, 12), sp(col, .212, 0, HY(1.388), 0, 1, .36, .64),
    cy(dk, .17, .17, .03, 0, HY(1.07), 0, 0, 0, 0, 1, .665, 12), bx(dk, .014, .33, .012, 0, HY(1.225), -.126, -.095),
    bx(dk, .085, .065, .014, -.098, HY(1.3), -.131, -.095), bx(dk, .085, .065, .014, .098, HY(1.3), -.131, -.095), bx(lt, .085, .012, .016, -.098, HY(1.335), -.133, -.095), bx(lt, .085, .012, .016, .098, HY(1.335), -.133, -.095),
    cy(dk, .066, .09, .055, 0, HY(1.452), 0, 0, 0, 0, 1, .9, 10), cy(skin, .05, .056, .1, 0, HY(1.5), 0, 0, 0, 0, 1, 1, 10),
    cy(dk, .2, .176, .05, 0, HY(1.36), 0, 0, 0, 0, 1, .66, 12), // 어깨선
  ].concat(ov === 0 ? [bx(lt, .05, .1, .012, -.045, HY(1.42), -.118, -.2, 0, .5), bx(lt, .05, .1, .012, .045, HY(1.42), -.118, -.2, 0, -.5), bx(dk, .06, .02, .11, -.2, HY(1.432), 0), bx(dk, .06, .02, .11, .2, HY(1.432), 0)] // 재킷: 깃과 견장
    : ov === 1 ? [sp(col, .1, 0, HY(1.45), .085, 1.25, .75, .8, 0, 2), bx(dk, .21, .085, .014, 0, HY(1.13), -.118, -.1), bx(0xf2efe6, .008, .11, .008, -.03, HY(1.39), -.128, -.1), bx(0xf2efe6, .008, .11, .008, .03, HY(1.39), -.128, -.1)] // 후드티: 모자, 앞주머니, 끈
      : ov === 2 ? [bx(STRAP, .035, .36, .014, -.09, HY(1.25), -.127, -.095, 0, .22), bx(STRAP, .035, .36, .014, .09, HY(1.25), -.127, -.095, 0, -.22), bx(STRAP, .1, .08, .04, -.09, HY(1.14), -.135, -.08), bx(STRAP, .1, .08, .04, .09, HY(1.14), -.135, -.08), bx(STRAP, .3, .03, .014, 0, HY(1.3), .136, .06)] // 반팔 + 멜빵 주머니
        : [cy(hatc, .078, .09, .06, 0, HY(1.468), 0, 0, 0, 0, 1, 1, 10), bx(hatc, .09, .1, .02, .03, HY(1.41), -.112, -.15, 0, .2)])); // 목수건
  const head = merged([
    // 머리: 턱이 갸름하고 눈·눈썹·코·입·귀가 있다.
    sp(skin, .122, 0, HY(1.632), 0, .93, 1.17, 1, 0, 1),
    sp(0xf4f2ec, .021, -.044, HY(1.652), -.104, 1, .7, .5, 0, 2), sp(0xf4f2ec, .021, .044, HY(1.652), -.104, 1, .7, .5, 0, 2),
    sp(eye, .0115, -.044, HY(1.652), -.1135, 1, 1, .5, 0, 2), sp(eye, .0115, .044, HY(1.652), -.1135, 1, 1, .5, 0, 2),
    bx(shade(hair, .8), .042, .009, .012, -.045, HY(1.683), -.111, 0, 0, -.12), bx(shade(hair, .8), .042, .009, .012, .045, HY(1.683), -.111, 0, 0, .12),
    sp(sk2, .017, 0, HY(1.624), -.121, .85, 1.3, 1, 0, 2), bx(shade(skin, .62), .042, .008, .01, 0, HY(1.583), -.107),
    sp(sk2, .027, -.113, HY(1.64), .005, .45, 1, .75, 0, 2), sp(sk2, .027, .113, HY(1.64), .005, .45, 1, .75, 0, 2),
    ].concat(hairP));
  const hand = v % 3 ? skin : 0x2b2d30;
  const pk = shade(pants, .78), fist = bx(hand, .062, .04, .05, 0, -.3, -.02);
  return MG[k] = {
    torso, head,
    uarm: merged([sp(slv, .068, 0, 0, 0, 1.03, 1, 1.03), cy(slv, .07, .056, .27, 0, -.15, 0, 0, 0, 0, 1, 1, 10)].concat(ov === 2 ? [cy(skin, .054, .05, .14, 0, -.222, 0, 0, 0, 0, 1, 1, 10), cy(dk, .064, .062, .02, 0, -.15, 0, 0, 0, 0, 1, 1, 10)] : ov === 0 ? [bx(dk, .05, .06, .012, 0, -.1, .066)] : [])),
    farm: merged([sp(arm2, .05, 0, 0, 0), cy(arm2, .054, .043, .21, 0, -.115, 0, 0, 0, 0, 1, 1, 10), cy(ov === 2 ? 0x2b2d30 : dk, .047, .047, .035, 0, -.225, 0), sp(hand, .046, 0, -.282, 0, .55, 1.2, .82), sp(hand, .019, 0, -.268, -.036, 1, 1.5, 1, 0, 2), fist]),
    thigh: merged([sp(pants, .098, 0, -.01, 0, 1, .85, 1), cy(pants, .1, .078, .42, 0, -.21, 0, 0, 0, 0, 1, 1, 10), bx(pk, .02, .12, .1, .092, -.2, 0), bx(pk, .02, .12, .1, -.092, -.2, 0), bx(shade(pants, .6), .024, .02, .104, .092, -.145, 0), bx(shade(pants, .6), .024, .02, .104, -.092, -.145, 0)]),
    shin: merged([sp(pants, .072, 0, 0, 0), cy(pants, .074, .058, .35, 0, -.185, 0, 0, 0, 0, 1, 1, 10), cy(0x30343a, .081, .078, .085, 0, -.035, 0, 0, 0, 0, 1, 1, 10), bx(0x1e2125, .09, .07, .02, 0, -.035, -.075), cy(boot, .064, .07, .12, 0, -.375, 0, 0, 0, 0, 1, 1, 10), cy(shade(boot, 1.5), .068, .068, .02, 0, -.32, 0, 0, 0, 0, 1, 1, 10), sp(boot, .07, 0, -.452, -.05, .95, .64, 1.95), bx(0x15130f, .125, .028, .26, 0, -.488, -.05), bx(shade(boot, 1.7), .05, .01, .07, 0, -.412, -.085, -.55)]),
  };
}
const gearParts = k => (k === 'helm' ? [rot(sp(0xffffff, .15, 0, HY(1.66), .008, .98, 1.04, 1.07, 1.5, 1), .22), rot(cy(0xffffff, .153, .158, .022, 0, HY(1.662), .01, 0, 0, 0, 1, 1.07, 14), .22), bx(STRAP, .19, .045, .02, 0, HY(1.735), -.142, .25), bx(LENS, .15, .03, .014, 0, HY(1.737), -.152, .25), bx(STRAP, .014, .15, .02, -.117, HY(1.585), -.02), bx(STRAP, .014, .15, .02, .117, HY(1.585), -.02), bx(STRAP, .05, .02, .03, 0, HY(1.525), -.085)]
  : k === 'vest' ? [cy(0xffffff, .236, .2, .3, 0, HY(1.235), 0, 0, 0, 0, 1, .74, 12), sp(0xffffff, .236, 0, HY(1.385), 0, .78, .2, .74, 0, 2), bx(0xffffff, .075, .05, .3, -.125, HY(1.425), 0), bx(0xffffff, .075, .05, .3, .125, HY(1.425), 0), cy(STRAP, .203, .203, .04, 0, HY(1.09), 0, 0, 0, 0, 1, .74, 12), bx(STRAP, .09, .11, .05, -.11, HY(1.16), -.168, -.06), bx(STRAP, .09, .11, .05, 0, HY(1.16), -.172, -.06), bx(STRAP, .09, .11, .05, .11, HY(1.16), -.168, -.06), bx(STRAP, .14, .05, .012, 0, HY(1.33), -.172, -.1)]
    : k === 'pack' ? [bx(0xffffff, .3, .36, .15, 0, HY(1.21), .245), sp(0xffffff, .15, 0, HY(1.39), .245, 1, .45, .5, 0, 0), sp(0xffffff, .15, 0, HY(1.03), .245, 1, .3, .5, 0, 2), bx(0xffffff, .2, .15, .05, 0, HY(1.13), .335), bx(STRAP, .21, .012, .055, 0, HY(1.2), .336), cy(STRAP, .05, .05, .32, 0, HY(1.47), .24, 0, 0, PI2), bx(STRAP, .04, .2, .09, -.17, HY(1.12), .245), bx(STRAP, .04, .2, .09, .17, HY(1.12), .245), bx(STRAP, .03, .3, .012, -.12, HY(1.3), -.139, -.1), bx(STRAP, .03, .3, .012, .12, HY(1.3), -.139, -.1)]
      : [sp(0xff7a1a, 2.3, 0, 3.3, 0, 1, .75, 1, 1.2), sp(0xffffff, 2.32, 0, 3.3, 0, 1, .75, 1, .45), sp(0xb8520e, 2.27, 0, 3.3, 0, -1, .75, 1, 1.2), bx(0xdddddd, .02, 2.98, .02, 1.15, 2.72, 0, 0, 0, -.607), bx(0xdddddd, .02, 2.98, .02, -1.15, 2.72, 0, 0, 0, .607), bx(0xdddddd, .02, 2.98, .02, 0, 2.72, 1.1, .607), bx(0xdddddd, .02, 2.98, .02, 0, 2.72, -1.1, -.607)]);
const gearGeo = k => mg('gear_' + k, () => gearParts(k));
// 총: 종류마다 실루엣이 다르다. 원점은 손잡이, 총구는 -z.
function gunParts(d) {
  const p = [], brl = (r, z0, len, y) => p.push(cy(K_, r, r, len, 0, y == null ? .02 : y, z0 - len / 2, PI2));
  const grip = (z, rx) => p.push(bx(K_, .036, .11, .05, 0, -.07, z, rx)), scope = (r, len, y) => p.push(cy(K_, r, r, len, 0, y, -.05, PI2), cy(LENS, r * 1.25, r * 1.25, .03, 0, y, -.05 - len / 2, PI2), cy(K_, r * 1.3, r * 1.3, .04, 0, y, -.05 + len / 2, PI2), bx(K_, .02, y - .06, .03, 0, .06 + (y - .06) / 2, -.12), bx(K_, .02, y - .06, .03, 0, .06 + (y - .06) / 2, .02));
  switch (d.type) {
    case 'pistol': p.push(bx(MT, .036, .05, .2, 0, .03, -.05), bx(K_, .03, .11, .05, 0, -.045, .03, .2), bx(K_, .012, .012, .03, 0, .062, -.13), bx(K_, .012, .035, .05, 0, -.02, -.03)); break;
    case 'smg': p.push(bx(MT, .05, .08, .3, 0, .02, -.05), bx(K_, .032, .2, .045, 0, -.11, -.1, .1), bx(K_, .015, .015, .22, 0, .03, .21), bx(K_, .035, .1, .02, 0, .01, .32), bx(K_, .02, .025, .05, 0, .075, -.02)); brl(.013, -.2, .14); brl(.021, -.26, .1); grip(.06, .25); break;
    case 'ar': { const w = d.k === 'volk', f = w ? WD : 0x8f7f5e;
      p.push(bx(MT, .052, .085, .28, 0, .02, -.04), bx(f, .056, .06, .26, 0, .02, -.31), bx(K_, .02, .07, .02, 0, .06, -.5), bx(K_, .03, .02, .24, 0, .072, -.04), bx(K_, .036, .17, .06, 0, -.1, -.1, .22));
      if (w) p.push(bx(K_, .036, .09, .06, 0, -.2, -.14, .6), tb(WD, .042, .09, .26, 1, .8, 1, 0, -.01, .27, -.08), cy(K_, .01, .01, .22, 0, .055, -.33, PI2)); else p.push(cy(K_, .016, .016, .14, 0, .02, .17, PI2), bx(K_, .042, .1, .16, 0, 0, .3));
      brl(.012, -.44, .2); brl(.018, -.63, .05); grip(.08, .3); break; }
    case 'sg': p.push(bx(MT, .05, .08, .24, 0, .02, 0), bx(WD, .05, .05, .18, 0, -.02, -.32), tb(WD, .045, .09, .3, 1, .8, 1, 0, -.02, .28, -.1), bx(WD, .04, .08, .06, 0, -.05, .12, .4), bx(K_, .01, .015, .01, 0, .045, -.62)); brl(.016, -.12, .52); brl(.014, -.12, .4, -.015); break;
    case 'dmr': p.push(bx(MT, .05, .085, .3, 0, .02, -.04), bx(0x4d5540, .05, .055, .34, 0, .02, -.36), bx(K_, .036, .12, .07, 0, -.08, -.1, .1), bx(0x4d5540, .045, .11, .3, 0, -.005, .3), bx(K_, .04, .03, .14, 0, .06, .27), bx(K_, .03, .035, .06, 0, .02, -.85)); brl(.012, -.53, .3); grip(.08, .3); scope(.022, .26, .115); break;
    default: { const c = d.k === 'titan' ? 0x3f4a3a : WD;
      p.push(bx(c, .05, .07, .6, 0, -.005, -.1), tb(c, .048, .11, .3, 1, .8, 1, 0, -.02, .33, -.08), bx(MT, .03, .03, .1, .035, .045, .08), sp(K_, .018, .06, .03, .12), bx(K_, .034, .06, .08, 0, -.06, -.08));
      if (d.k === 'titan') p.push(bx(K_, .012, .2, .012, -.03, -.1, -.42, .5), bx(K_, .012, .2, .012, .03, -.1, -.42, .5), bx(K_, .04, .05, .1, 0, .02, -.92));
      brl(.013, -.4, .5); scope(.026, .32, .125); }
  }
  if (d.k === 'rex') p.push(cy(MT, .03, .03, .055, 0, .028, -.02, PI2, 0, 0, 1, 1, 8), cy(K_, .011, .011, .17, 0, .042, -.2, PI2), bx(WD, .032, .1, .05, 0, -.05, .04, .25));
  if (d.k === 'drum') p.push(cy(K_, .075, .075, .06, 0, -.1, -.12, 0, 0, PI2, 1, 1, 10), bx(K_, .012, .22, .012, -.035, -.09, -.5, .45), bx(K_, .012, .22, .012, .035, -.09, -.5, .45), bx(MT, .05, .03, .3, 0, .075, -.2));
  if (d.k === 'wasp') p.push(bx(0x5a6a4a, .056, .05, .2, 0, .02, -.1), bx(K_, .03, .16, .04, 0, -.1, -.02, .1));
  return p;
}
const RM = window.RF_MODELS, core = d => RM && RM.ready ? RM.guns[d.k] : null; // 코어록 모델이 있는 무기인가
const gunGeo = (i, near) => core(ITEMS[i]) ? RM.gun(ITEMS[i].k, !!near) : mg('gun' + i, () => gunParts(ITEMS[i])), gunKey = i => core(ITEMS[i]) ? 'c' : 'b';
const gunEnd = d => core(d) ? core(d).end : (d.len || .5) * .85;
const idHash = id => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) % 9973; return h; };
const BLOBG = new THREE.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2); let BLOBM = null; // 발밑 그림자(진짜 그림자가 꺼진 화질에서)
// 코어록 캐릭터: 관절 이름과 방향은 예전 모델과 같아서 animHuman과 래그돌이 그대로 움직인다. 몸 전체가 메시 하나(드로 콜 1)다.
function makeCore(n, v) {
  const C = RM.chars[n], q = C.rig, g = new THREE.Group(), J = (par, x, y, z) => { const p = new THREE.Group(); p.position.set(x, y, z || 0); par.add(p); return p; };
  const body = J(g, 0, 0), pel = J(body, 0, 0), up = J(body, 0, q.up), head = J(up, 0, q.neck, q.nz), cap = J(head, q.cap[0], q.cap[1], q.cap[2]);
  const lL = J(body, -q.hx, q.hip), lR = J(body, q.hx, q.hip), kL = J(lL, 0, -q.kn), kR = J(lR, 0, -q.kn), aL = J(up, -q.sx, q.sy), aR = J(up, q.sx, q.sy), eL = J(aL, 0, -q.el), eR = J(aR, 0, -q.el);
  const bones = [pel, up, head, cap, lL, kL, lR, kR, aL, eL, aR, eR], skin = new THREE.SkinnedMesh(RM.body(n, true), vcMat('cs')); skin.userData.vc = 'cs'; skin.castShadow = true; skin.bind(new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4())), new THREE.Matrix4()); g.add(skin);
  const u = { body, up, head, lL, lR, kL, kR, aL, aR, eL, eR, ph: v, gw: -1, core: n, pel, cap, hip: q.hip, skin, near: true, A: [q.sx, q.sy, q.el, .28] };
  u.gun = vmesh(gunGeo(0), gunKey(0)); addGear(u); u.helm.position.set(0, -NECK - .008, q.cap[2]);
  u.vest.position.y = u.pack.position.y = .02; u.vest.scale.set(C.tw / .236, 1, C.td / .175); u.back = C.td - .175; u.pack.position.z = u.back; g.add(u.chute, u.blob); g.userData = u; return g;
}
const LOD2 = () => Q.hi ? 420 : 70; // 이 거리(제곱)보다 멀면 가벼운 모형으로 바꾼다
function lodHuman(m) { const u = m.userData; if (u.core == null) return; const z = camera.fov / BASE_FOV, near = m.position.distanceToSquared(camera.position) * z * z < LOD2() * (u.near ? 1.2 : 1); if (near !== u.near) { u.near = near; u.skin.geometry = RM.body(u.core, near); u.gw = -1; } }
function addGear(u) {
  const { head, up } = u;
  u.helm = vmesh(gearGeo('helm'), 'l1'); u.helm.position.y = -NECK; head.add(u.helm); u.vest = vmesh(gearGeo('vest'), 'l1'); u.pack = vmesh(gearGeo('pack'), 'l1'); up.add(u.gun, u.vest, u.pack);
  u.pan = vmesh(mg('panw', () => [cy(0x3a3d42, .2, .18, .05, 0, 0, 0, 0, 0, 0, 1, 1, 12), cy(0x24262a, .18, .18, .052, 0, .005, 0, 0, 0, 0, 1, 1, 12), bx(0x6b4a2e, .045, .03, .3, 0, 0, -.33)]), 'b'); u.pan.visible = false; up.add(u.pan);
  u.chute = vmesh(gearGeo('chute'), 'b'); u.chute.castShadow = false; u.blob = new THREE.Mesh(BLOBG, blobMat()); u.blob.position.y = .12;
}
// ch: 코어록 캐릭터 번호. 없거나 이상한 값이면 v로 정한다.
function makeHuman(col, v, ch) {
  v = v | 0; if (RM && RM.ready) return makeCore(RM.chars[ch] ? ch : v % RM.chars.length, v);
  const G = humanGeo(col, v), g = new THREE.Group(), body = new THREE.Group(), up = new THREE.Group(); g.add(body); up.position.y = .92; body.add(up);
  const piv = (par, x, y, ge) => { const p = new THREE.Group(); p.position.set(x, y, 0); par.add(p); p.add(vmesh(ge, 'b')); return p; };
  up.add(vmesh(G.torso, 'b'));
  const aL = piv(up, -.262, .46, G.uarm), aR = piv(up, .262, .46, G.uarm), eL = piv(aL, 0, -.29, G.farm), eR = piv(aR, 0, -.29, G.farm), lL = piv(body, -.092, .92, G.thigh), lR = piv(body, .092, .92, G.thigh), kL = piv(lL, 0, -.43, G.shin), kR = piv(lR, 0, -.43, G.shin);
  const head = new THREE.Group(), hm = vmesh(G.head, 'b'); head.position.y = NECK; hm.position.y = -NECK; head.add(hm); up.add(head); // 머리는 목에서 따로 돈다
  const u = { body, up, head, lL, lR, kL, kR, aL, aR, eL, eR, ph: v, gw: -1 };
  u.gun = vmesh(gunGeo(0), 'b'); addGear(u); g.add(u.chute, u.blob); g.userData = u; return g;
}
// 두 마디 팔 IK: 어깨에서 본 손 목표에 닿도록 어깨 회전(x, z)과 팔꿈치 굽힘을 구한다. 손이 총과 운전대를 실제로 잡게 된다.
const _ik = [0, 0, 0], _iv = new V3();
function armIK(tx, ty, tz, L1, L2) {
  const n = Math.hypot(tx, ty, tz) || 1, d = clamp(n, .14, (L1 + L2) * .995), k = d / n; tx *= k; ty *= k; tz *= k;
  const el = Math.PI - Math.acos(clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1)), hy = -(L1 + L2 * Math.cos(el)), hz = -L2 * Math.sin(el), ph = Math.asin(clamp(tx / -hy, -1, 1));
  let th = Math.atan2(tz, ty) - Math.atan2(hz, hy * Math.cos(ph)); th = Math.atan2(Math.sin(th), Math.cos(th));
  _ik[0] = th; _ik[1] = ph; _ik[2] = el; return _ik;
}
const ARM0 = [.262, .46, .29, .275]; // 어깨 위치 x·y, 윗팔·아랫팔 길이
const LGRIP = { smg: .16, ar: .22, sg: .24, dmr: .25, sr: .25 };
function animHuman(a, dt, spd) {
  const m = a.model, u = m.userData; m.position.copy(a.pos); m.rotation.y = a.yaw;
  // 움직이는 방향: 뒤로 걷거나 옆걸음일 때 다리가 그쪽으로 움직인다.
  if (!u.lp) u.lp = a.pos.clone();
  if (dt > 0) { const dx = a.pos.x - u.lp.x, dz = a.pos.z - u.lp.z, n = Math.hypot(dx, dz); if (n > dt * .6) { const sy = Math.sin(a.yaw), cw = Math.cos(a.yaw); u.mf = lerp(u.mf == null ? 1 : u.mf, (-dx * sy - dz * cw) / n, .25); u.ms = lerp(u.ms || 0, (dx * cw - dz * sy) / n, .25); } u.lp.copy(a.pos); }
  const F = u.mf == null ? 1 : u.mf, Sd = u.ms || 0;
  const st = a.state, air = st === 'fall', ch = st === 'chute', sit = st === 'veh', swim = st === 'ground' && a.pos.y < -1.15, pr = (a.prone || swim) && !air && !ch && !sit, cr = a.crouch && !pr && !air && !ch && !sit, armed = a.wIdx >= 0 && !air && !ch && !sit && st !== 'down' && !swim;
  const jump = st === 'ground' && a.onGround === false && !pr && !a.vault, run = spd > 5.4 && !cr && !pr && !jump && F > .3;
  if (u.wasJ && !jump) u.land = 1; u.wasJ = jump; u.land = Math.max(0, (u.land || 0) - dt * 4.5); u.fl = Math.max(0, (u.fl || 0) - dt * 5);
  const amp = Math.min(1, spd / 3) * (pr && !swim ? .35 : 1); u.ph += (swim ? Math.max(spd, 1.6) : spd) * dt * (cr ? 3.4 : run ? 2.15 : 2.5); const s = Math.sin(u.ph), c = Math.cos(u.ph), kn = run ? 1.75 : 1.3;
  let hip = Math.abs(c) * (run ? .06 : .035) * amp - u.land * .14, tl = s * (run ? 1.08 : .85) * amp * F + u.land * .45, tr = -s * (run ? 1.08 : .85) * amp * F + u.land * .45, kl = -Math.max(0, c) * kn * amp - .06 - u.land * .8, kr = -Math.max(0, -c) * kn * amp - .06 - u.land * .8, lean = -(run ? .27 : .14) * amp * F - u.land * .12, sw = s * .3 * amp * Sd;
  if (sit) { hip = -.27; tl = tr = 1.45; kl = kr = -1.35; lean = .08; } else if (cr) { hip = -.39; tl = 1.15 + s * .25 * amp; tr = 1.15 - s * .25 * amp; kl = kr = -2; lean = -.32; } else if (air) { tl = tr = -.35; kl = kr = -.7; lean = 0; } else if (ch) { tl = .2 + Math.sin(now() * 1.3) * .08; tr = .1 - Math.sin(now() * 1.3) * .08; kl = kr = -.35; lean = 0; }
  else if (swim) { tl = s * .45; tr = -s * .45; kl = -.25 - Math.max(0, c) * .4; kr = -.25 - Math.max(0, -c) * .4; lean = 0; } else if (jump) { tl = .75; tr = .15; kl = -1.25; kr = -.45; lean = -.12; }
  // 자세는 한 번에 바뀌지 않고 부드럽게 넘어간다. 총을 들면 윗몸이 조준 방향을 따라 젖혀지고, 서 있을 때는 숨을 쉰다.
  const kb = dt > 0 ? 1 - Math.exp(-dt * 15) : 1, B = (o, k2, v) => { o[k2] += (v - o[k2]) * kb; }, tm = now() + (a.idx || 0) * 1.7, idle = Math.sin(tm * 1.7 + u.ph * .01) * (1 - amp), pit = clamp(a.pitch || 0, -1, 1);
  if (armed && !pr) lean += pit * .42; if (!pr && !air && !sit) lean += idle * .012; lean += u.fl * .2;
  B(u.lL.rotation, 'x', tl); B(u.lR.rotation, 'x', tr); B(u.lL.rotation, 'z', sw); B(u.lR.rotation, 'z', sw); B(u.kL.rotation, 'x', kl); B(u.kR.rotation, 'x', kr); B(u.up.rotation, 'x', lean);
  const still = pr || air || sit || ch; u.up.rotation.y = still ? 0 : s * (run ? .16 : .09) * amp * (armed ? .4 : 1); B(u.up.rotation, 'z', (a.lean || 0) * -.2 - (still ? 0 : Sd * .05 * amp));
  u.body.rotation.y = still ? 0 : -s * .06 * amp; B(u.body.rotation, 'z', still ? 0 : -Sd * .07 * amp + Math.sin(tm * .45) * .018 * (1 - amp)); // 골반은 윗몸과 반대로 틀리고, 서 있을 때는 무게 중심을 옮긴다
  B(u.body.rotation, 'x', air ? -1.25 : swim ? -1.32 : pr ? -1.5 : 0); B(u.body.position, 'y', swim ? 1.08 + Math.sin(tm * 2) * .03 : pr ? .2 : hip); u.chute.visible = ch; u.blob.visible = !Q.hi && (st === 'ground' || st === 'down') && !swim; if (pr) u.blob.scale.set(1, 1, 1.7); else u.blob.scale.set(1, 1, 1);
  // 무기 자세: 견착, 조준(눈높이), 달릴 때 낮춰 들기, 재장전
  const side = armed && ITEMS[a.wIdx].slot === 'side', ads = armed && !run && (a.ads || (a.kind === 'remote' && a.fov < 60));
  let rl = -1; if (armed && a.reloadT > 0) { if (!(u.rl0 >= a.reloadT)) u.rl0 = a.reloadT; rl = 1 - a.reloadT / u.rl0; } else u.rl0 = 0;
  u.gun.visible = armed; const gp = u.gun.position, gr = u.gun.rotation;
  if (armed) {
    if (u.gw !== a.wIdx) { u.gw = a.wIdx; u.gun.geometry = gunGeo(a.wIdx, u.near); setVc(u.gun, gunKey(a.wIdx)); }
    let px = .08, py = .36, pz = -.22, rx = 0, ry = 0, rz = 0; // 개머리판이 오른쪽 어깨에 닿는 자리
    if (pr) { py = .78; pz = -.1; rx = 1.5; } else if (side) { if (run) { px = .2; py = .02; pz = -.2; rx = -1; } else { px = 0; py = .43; pz = -.5; } }
    else if (run) { px = .03; py = .2; pz = -.27; rx = -.3; ry = .8; } else if (ads) { px = .055; py = .455; pz = -.21; }
    if (rl >= 0 && !pr) { rx += .28; rz = .45; py -= .04; }
    B(gp, 'x', px); B(gp, 'y', py); B(gp, 'z', pz); B(gr, 'y', ry); B(gr, 'z', rz); u.grx = u.grx == null ? rx : u.grx + (rx - u.grx) * kb; gr.x = u.grx;
    if (u.kick > 0 && !pr) { u.kick = Math.max(0, u.kick - dt * 11); gp.z += u.kick * .02; gr.x = u.grx + u.kick * .07; }
  }
  const gpt = (x, y, z) => _iv.set(x, y, z).applyEuler(gr).add(gp);
  // 팔: 총·운전대·낙하산 줄은 손이 그 자리에 닿게 풀고(IK), 맨손이면 다리와 엇갈려 흔든다.
  let ax = -tl * .7, bx_ = -tr * .7, az = -.07, bz = .07, el = .25 + amp * .5, er = el, L = null, R = null;
  if (armed) {
    const q = gpt(0, -.045, .02); R = [q.x, q.y, q.z];
    let lx, ly, lz; if (side) { const p = gpt(-.035, -.05, .035); lx = p.x; ly = p.y; lz = p.z; } else { const p = gpt(0, -.025, -(LGRIP[ITEMS[a.wIdx].type] || .22)); lx = p.x; ly = p.y; lz = p.z; }
    if (rl >= 0 && !pr) { const p = gpt(0, -.2, -.1), mx = p.x, my = p.y, mz = p.z, t2 = rl < .25 ? 0 : rl < .5 ? (rl - .25) / .25 : rl < .75 ? 1 - (rl - .5) / .25 : 0, e = rl < .12 ? rl / .12 : rl > .88 ? (1 - rl) / .12 : 1; // 탄창으로 → 허리로 → 다시 탄창으로 → 앞손잡이로
      const hx = lerp(mx, -.2, t2), hy = lerp(my, .02, t2), hz = lerp(mz, -.1, t2); lx = lerp(lx, hx, e); ly = lerp(ly, hy, e); lz = lerp(lz, hz, e); }
    L = [lx, ly, lz];
  } else if (sit) { const w = Math.sin(tm * 1.1) * .03; L = [-.17, .27 + w, -.42]; R = [.17, .27 - w, -.42]; }
  else if (ch) { L = [-.34, .96, -.04]; R = [.34, .96, -.04]; }
  else if (air) { ax = bx_ = .3; az = -1.15; bz = 1.15; el = er = .3; }
  else if (swim) { ax = 1.7 + s * 1.25; bx_ = 1.7 - s * 1.25; az = .15; bz = -.15; el = .25 + Math.max(0, -c) * .9; er = .25 + Math.max(0, c) * .9; }
  else if (pr) { ax = 2.5 + s * .45 * amp; bx_ = 2.5 - s * .45 * amp; el = er = .2; az = .25; bz = -.25; }
  else if (jump) { ax = -.5; bx_ = .9; az = -.25; bz = .25; el = er = .9; }
  else {
    if (run) { ax = -s * 1.05 * F; bx_ = s * 1.05 * F; el = er = 1.4; az = -.12; bz = .12; } else { ax += idle * .03; bx_ -= idle * .03; }
    if (a.punchT > 0) { const k = Math.sin(clamp(1 - a.punchT / .2, 0, 1) * Math.PI); R = [lerp(.2, .08, k), lerp(.28, .43, k), lerp(-.18, -.6, k)]; L = [-.16, .3, -.22]; } // 주먹·근접 무기 휘두르기
    else if (a.gear && a.gear[3] === 2) { R = [.19, .15, -.36]; L = [-.1, .2, -.3]; } // 프라이팬을 앞에 든다
    else if (a.heal) { const w = Math.sin(tm * 6) * .02; L = [-.02, .5 + w, -.2]; R = [.1, .3, -.28]; } // 치료·음료
  }
  const [sx, sy, l1, l2] = u.A || ARM0;
  if (L) { const k = armIK(L[0] + sx, L[1] - sy, L[2], l1, l2); ax = k[0]; az = k[1]; el = k[2]; } if (R) { const k = armIK(R[0] - sx, R[1] - sy, R[2], l1, l2); bx_ = k[0]; bz = k[1]; er = k[2]; }
  B(u.aL.rotation, 'x', ax); B(u.aL.rotation, 'z', az); B(u.aR.rotation, 'x', bx_); B(u.aR.rotation, 'z', bz); B(u.eL.rotation, 'x', el); B(u.eR.rotation, 'x', er);
  // 머리: 조준 방향을 보고, 한가할 때는 둘러본다. 엎드리면 고개를 든다. 맞으면 움찔한다.
  B(u.head.rotation, 'x', (pr ? (swim ? 1.0 : 1.05) : air ? .9 : pit * .3 - lean * .45) - u.fl * .25); B(u.head.rotation, 'y', still || armed || amp > .3 ? (still ? 0 : -u.up.rotation.y) : Math.sin(tm * .37) * .45 * Math.max(0, Math.sin(tm * .11))); B(u.head.rotation, 'z', ads && !side ? -.16 : 0);
  const g = a.gear || [0, 0, 0];
  u.pan.visible = g[3] > 0; if (g[3] === 2) { u.pan.position.set(.12, .2, -.52); u.pan.rotation.set(Math.PI / 2, 0, 2.9); } else if (g[3]) { u.pan.position.set(0, .02, g[2] ? .3 : .17); u.pan.rotation.set(Math.PI / 2, 0, .5); }
  if (u.core != null) { // 헬멧을 쓰면 머리카락·모자를 감추고, 앉거나 타면 외투 자락을 걷어 올린다
    u.cap.scale.setScalar(g[0] > 0 ? .001 : 1); const k = sit || cr ? .5 : 1; B(u.pel.scale, 'y', k); u.pel.position.y = u.hip * (1 - u.pel.scale.y); lodHuman(m);
    if (g[3] === 1) u.pan.position.z += u.back; }
  u.helm.visible = g[0] > 0; if (g[0]) setVc(u.helm, 'l' + g[0]); u.vest.visible = g[1] > 0; if (g[1]) setVc(u.vest, 'l' + g[1]); u.pack.visible = g[2] > 0; if (g[2]) { setVc(u.pack, 'l' + g[2]); u.pack.scale.setScalar(.8 + g[2] * .1); }
}
function nameTag(text) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d'); x.font = 'bold 34px sans-serif'; x.textAlign = 'center'; x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(0, 8, 256, 48); x.fillStyle = '#fff'; x.fillText(text, 128, 44);
  const tx = new THREE.CanvasTexture(c); tx.encoding = THREE.sRGBEncoding; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, depthTest: false })); s.scale.set(2.4, .6, 1); s.position.y = 2.4; return s;
}
const LBL = {};
function itemLabel(def) {
  let m = LBL[def];
  if (!m) { const c = document.createElement('canvas'); c.width = 256; c.height = 48; const x = c.getContext('2d'), d = ITEMS[def]; x.font = 'bold 25px sans-serif'; x.textAlign = 'center'; x.fillStyle = 'rgba(0,0,0,.62)'; x.fillRect(0, 0, 256, 48); x.fillStyle = d.cat === 'weapon' ? '#ffc23a' : d.cat === 'ammo' ? '#ffe9a0' : '#fff'; x.fillText((d.cat === 'weapon' ? '[총] ' : d.cat === 'melee' ? '[근접] ' : '') + d.name, 128, 33, 246); m = LBL[def] = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }); m.map.encoding = THREE.sRGBEncoding; }
  const s = new THREE.Sprite(m); s.scale.set(1.5, .28, 1); s.position.y = .6; return s;
}
// 바닥 아이템: 종류마다 모양이 다르고, 총은 노란 받침 위에 눕혀 놓아 한눈에 구분된다. 정의마다 지오메트리 하나를 돌려 쓴다.
function itemParts(d) {
  const Y = 0xffc23a, C = 0x19d3c5;
  switch (d.cat) {
    case 'weapon': return gunParts(d).concat([cy(Y, .3, .3, .02, -.035, 0, -.1, 0, 0, PI2, .6, (d.len * .6 + .2) / .3, 14)]);
    case 'melee': return d.k === 'pan' ? [cy(0x3a3d42, .17, .15, .05, 0, 0, .14, 0, 0, 0, 1, 1, 12), cy(0x24262a, .15, .15, .052, 0, .005, .14, 0, 0, 0, 1, 1, 12), bx(0x6b4a2e, .045, .03, .3, 0, 0, -.16)] : d.k === 'blade' ? [bx(0xdfe5ea, .012, .09, .5, 0, 0, .22), bx(0xdfe5ea, .012, .05, .1, 0, -.02, .5, .4), bx(0x3a3d42, .03, .14, .03, 0, 0, -.04), bx(0x6b4a2e, .035, .05, .2, 0, 0, -.15)] : [cy(0xc0392b, .018, .018, .7, 0, 0, 0, PI2), bx(0xc0392b, .03, .03, .1, 0, .04, .36, -.9), bx(0x8a8f96, .035, .012, .08, 0, 0, -.36)];
    case 'ammo': return [bx(d.col, .34, .2, .22, 0, .02, 0), bx(0x1e2024, .36, .04, .24, 0, .13, 0), bx(0x1e2024, .16, .03, .03, 0, .17, 0), bx(0xf2efe6, .2, .08, .01, 0, .03, -.111), bx(shade(d.col, .6), .02, .2, .225, -.12, .02, 0), bx(shade(d.col, .6), .02, .2, .225, .12, .02, 0)];
    case 'heal': if (d.k === 'bandage') return [cy(0xf4f1e8, .09, .09, .16, 0, .02, 0, 0, 0, PI2, 1, 1, 12), cy(0xe02020, .092, .092, .04, 0, .02, 0, 0, 0, PI2, 1, 1, 12), cy(0xcfc9b8, .035, .035, .165, 0, .02, 0, 0, 0, PI2)];
      { const s = d.k === 'aid' ? .32 : .44, c = d.k === 'medkit' ? 0xff7b2e : 0xf2efe6, r = d.k === 'medkit' ? 0xffffff : 0xe02020; return [bx(c, s, .2, s * .75, 0, .02, 0), bx(shade(c, .8), s + .01, .03, s * .75 + .01, 0, .05, 0), bx(r, s * .5, .01, s * .15, 0, .125, 0), bx(r, s * .15, .01, s * .5, 0, .125, 0), bx(0x30343a, s * .3, .03, .03, 0, .135, -s * .3), bx(0x9aa0a6, .04, .05, .02, -s * .3, .04, -s * .38), bx(0x9aa0a6, .04, .05, .02, s * .3, .04, -s * .38)]; }
    case 'boost': return d.k === 'drink' ? [cy(0x2a9df0, .065, .065, .24, 0, .04, 0, 0, 0, 0, 1, 1, 12), cy(0xf2f2f2, .067, .067, .07, 0, .04, 0, 0, 0, 0, 1, 1, 12), cy(0xc0c4c8, .05, .065, .02, 0, .17, 0, 0, 0, 0, 1, 1, 12)] : d.k === 'pill' ? [cy(0xe8a33a, .075, .075, .17, 0, .01, 0, 0, 0, 0, 1, 1, 12), cy(0xfafafa, .077, .077, .08, 0, .0, 0, 0, 0, 0, 1, 1, 12), cy(0xfafafa, .06, .06, .06, 0, .12, 0, 0, 0, 0, 1, 1, 12)] : [cy(0xe9f4f6, .03, .03, .22, 0, 0, 0, PI2), cy(0x35c46a, .031, .031, .1, 0, 0, .02, PI2), cy(0xc0c4c8, .005, .005, .1, 0, 0, -.16, PI2), bx(0xff7b2e, .09, .02, .02, 0, 0, .12), cy(0xff7b2e, .012, .012, .08, 0, 0, .15, PI2)];
    case 'vest': return gearParts('vest').map(q => { const e = q.slice(); e[3] -= .12; return e; });
    case 'helm': return gearParts('helm').map(q => { const e = q.slice(); e[3] -= .62; return e; });
    case 'pack': return gearParts('pack').map(q => { const e = q.slice(); e[3] -= .12; e[4] -= .29; return e; });
    case 'att': return d.as === 'scope' ? [cy(C, .035, .035, .22 + d.zoom * .025, 0, .03, 0, PI2), cy(K_, .045, .045, .04, 0, .03, -.11 - d.zoom * .0125, PI2), cy(LENS, .042, .042, .03, 0, .03, .11 + d.zoom * .0125, PI2), bx(K_, .03, .06, .1, 0, -.02, 0)] : d.as === 'muz' ? [cy(C, .035, .035, .26, 0, .02, 0, PI2, 0, 0, 1, 1, 10), cy(K_, .037, .037, .03, 0, .02, -.08, PI2, 0, 0, 1, 1, 10), cy(K_, .037, .037, .03, 0, .02, .08, PI2, 0, 0, 1, 1, 10)] : d.as === 'mag' ? [bx(C, .06, .28, .1, 0, .08, 0, .25), bx(K_, .07, .03, .11, 0, -.06, -.03, .25)] : d.as === 'stock' ? [bx(C, .05, .12, .24, 0, .03, .04), cy(K_, .02, .02, .2, 0, .05, -.16, PI2), bx(K_, .055, .13, .03, 0, .03, .17)] : d.as === 'rail' ? [bx(C, .06, .06, .14, 0, .02, 0), cy(0xe02020, .012, .012, .02, 0, .02, -.08, PI2), bx(K_, .04, .03, .1, 0, -.03, 0)] : [bx(C, .06, .2, .07, 0, .02, 0, .15), bx(K_, .09, .04, .1, 0, .13, 0)];
    case 'util': return d.k === 'fuel' ? [bx(0xc8312b, .3, .34, .16, 0, .1, 0), bx(0xa3241f, .18, .18, .165, 0, .1, 0), bx(0x1e2024, .16, .03, .04, 0, .31, 0), bx(0x1e2024, .03, .05, .04, -.07, .285, 0), bx(0x1e2024, .03, .05, .04, .07, .285, 0), cy(0x1e2024, .03, .03, .06, .11, .29, 0)] : [cy(0xff8a1e, .045, .045, .3, 0, .08, 0, 0, 0, 0, 1, 1, 10), cy(0x1e2024, .05, .05, .06, 0, .25, 0, 0, 0, 0, 1, 1, 10), cy(0xf2efe6, .047, .047, .05, 0, .08, 0, 0, 0, 0, 1, 1, 10), bx(0x1e2024, .01, .12, .01, 0, .33, 0)];
    default: return d.k === 'frag' ? [sp(0x4a6b34, .085, 0, .02, 0, 1, 1.15, 1), cy(0x8a8f96, .03, .03, .05, 0, .13, 0), bx(0x8a8f96, .02, .1, .03, .05, .08, 0, 0, 0, -.3), cy(0xc0c4c8, .025, .025, .008, -.04, .15, 0, PI2)] : d.k === 'fire' ? [cy(0x7a4a22, .06, .06, .17, 0, .02, 0, 0, 0, 0, 1, 1, 10), cy(0x7a4a22, .025, .06, .06, 0, .135, 0, 0, 0, 0, 1, 1, 10), cy(0x7a4a22, .022, .022, .06, 0, .19, 0), bx(0xe8e0cc, .03, .1, .03, .01, .25, 0, 0, 0, .3), cy(0xd9622b, .061, .061, .06, 0, .02, 0, 0, 0, 0, 1, 1, 10)] : [cy(d.k === 'smoke' ? 0x9aa3ab : 0xdfe3ea, .05, .05, .2, 0, .03, 0, 0, 0, 0, 1, 1, 10), cy(d.k === 'smoke' ? 0x3fa35a : 0x2a6fd0, .052, .052, .04, 0, .06, 0, 0, 0, 0, 1, 1, 10), cy(0x1e2024, .03, .03, .05, 0, .15, 0), bx(0x8a8f96, .02, .12, .03, .045, .1, 0, 0, 0, -.2)];
  }
}
// 코어록 총은 받침과 함께 잇는다. near: 가까이 있을 때 쓰는 세밀한 모형
const coreItem = (d, near) => MG['ci' + d.k + near] || (MG['ci' + d.k + near] = RM.join([[RM.gun(d.k, near), 0, .02, 0]].concat(d.cat === 'weapon' ? [[merged([cy(0xffc23a, .3, .3, .02, -.05, 0, -.1, 0, 0, PI2, .6, (d.len * .6 + .2) / .3, 14)])]] : [])));
function itemMesh(def) { const d = ITEMS[def]; if (core(d)) { const m = vmesh(coreItem(d, false), 'cg'); m.castShadow = false; m.rotation.z = PI2; return m; }
  const lv = /vest|helm|pack/.test(d.cat), m = vmesh(mg('it' + (lv ? d.cat : def), () => itemParts(d)), lv ? 'l' + d.lvl + 'g' : 'g'); m.castShadow = false; if (d.cat === 'weapon') m.rotation.z = PI2; return m; }
// 탈것: 종류와 색마다 지오메트리 하나. 앞쪽은 -z.
function vehParts(kind, c) {
  const p = [], dkc = shade(c, .72);
  if (kind === 1) { // 버기
    p.push(tb(c, 1.5, .2, 3, 1, 1, .6, 0, .6, 0), tb(c, 1.1, .35, .9, .7, .8, .5, 0, .82, -1.2), bx(K_, .5, .12, .5, -.33, .76, .25), bx(K_, .5, .12, .5, .33, .76, .25), bx(K_, .5, .55, .1, -.33, 1.04, .52, -.12), bx(K_, .5, .55, .1, .33, 1.04, .52, -.12),
      bx(0x5a5f66, .9, .45, .7, 0, .92, 1.15), bx(0x3a3d42, .7, .1, .5, 0, 1.18, 1.15), cy(0x8a8f96, .05, .05, .5, -.3, 1.05, 1.6, PI2), cy(0x8a8f96, .05, .05, .5, .3, 1.05, 1.6, PI2), cy(K_, .16, .16, .03, -.33, 1.12, -.22, 1.1, 0, 0, 1, 1, 10), cy(K_, .02, .02, .4, -.33, .98, -.38, .5),
      sp(0xfff2c0, .09, -.4, 1, -1.52), sp(0xfff2c0, .09, .4, 1, -1.52), cy(K_, .04, .04, 1.3, 0, .72, -1.62, 0, 0, PI2), bx(0xd02a2a, .2, .08, .04, -.5, .95, 1.52), bx(0xd02a2a, .2, .08, .04, .5, .95, 1.52));
    for (const s of [-1, 1]) p.push(cy(K_, .035, .035, 1.05, s * .72, 1.17, -.42, -.2), cy(K_, .035, .035, 1.0, s * .72, 1.17, .75, .1), cy(K_, .035, .035, 1.2, s * .72, 1.66, .17, PI2), cy(K_, .035, .035, .75, s * .72, .98, .2, PI2));
    p.push(cy(K_, .035, .035, 1.44, 0, 1.66, -.42, 0, 0, PI2), cy(K_, .035, .035, 1.44, 0, 1.66, .76, 0, 0, PI2));
  } else if (kind === 2) { // 트럭
    p.push(bx(K_, 2, .25, 5.6, 0, .78, -.2), bx(c, 2.2, .78, 1.8, 0, 1.3, -1.7), tb(GL, 2.14, .6, 1.5, .9, .8, 1, 0, 1.99, -1.6), bx(c, 1.95, .07, 1.25, 0, 2.31, -1.6), tb(c, 2.1, .6, .75, .94, .9, 1, 0, 1.2, -2.95), bx(K_, 1.5, .42, .05, 0, 1.15, -3.33), bx(0x9aa0a6, 2.3, .25, .22, 0, .78, -3.36),
      bx(0xfff2c0, .3, .16, .05, -.85, 1.25, -3.33), bx(0xfff2c0, .3, .16, .05, .85, 1.25, -3.33), bx(c, .08, .6, .1, -1.0, 1.99, -1.6, 0, 0, -.16), bx(c, .08, .6, .1, 1.0, 1.99, -1.6, 0, 0, .16), bx(c, .16, .22, .08, -1.22, 1.85, -2.25), bx(c, .16, .22, .08, 1.22, 1.85, -2.25),
      bx(dkc, 2.2, .12, 3.3, 0, 1.0, 1), bx(c, .1, .65, 3.3, -1.05, 1.38, 1), bx(c, .1, .65, 3.3, 1.05, 1.38, 1), bx(c, 2.2, .85, .1, 0, 1.45, -.66), bx(c, 2.2, .65, .1, 0, 1.38, 2.62), bx(K_, .05, .05, 3.3, -1.05, 1.73, 1), bx(K_, .05, .05, 3.3, 1.05, 1.73, 1),
      cy(0x8a8f96, .25, .25, .8, 1.0, .8, -.45, PI2, 0, 0, 1, 1, 10), cy(0x8a8f96, .06, .06, 1.4, -1.02, 1.9, -.74), bx(0xd02a2a, .3, .14, .05, -.85, .95, 2.68), bx(0xd02a2a, .3, .14, .05, .85, .95, 2.68), bx(K_, .01, .5, .02, -1.105, 1.25, -1.3), bx(K_, .01, .5, .02, 1.105, 1.25, -1.3));
  } else if (kind === 3) { // 보트 (물 위에 뜨도록 원점이 수면 아래 0.25)
    const H = 0xe9e4d8;
    p.push(tb(H, 1.5, .7, 3.4, 1.4, 1, 1, 0, .35, .6), tb(H, 1.5, .7, 1.6, 1.4, 1, .12, 0, .35, -1.9), bx(0x9a7a50, 1.9, .03, 3.36, 0, .705, .6), tb(c, 2.1, .06, 1.6, 1, 1, .12, 0, .73, -1.9), bx(c, .12, .12, 3.4, -1.0, .75, .6), bx(c, .12, .12, 3.4, 1.0, .75, .6), bx(c, 2.1, .12, .12, 0, .75, 2.28),
      bx(shade(H, .8), 2.12, .1, 5, 0, .2, -.2), bx(H, .8, .5, .35, 0, .98, -.5), bx(GL, 1.3, .4, .04, 0, 1.22, -.74, -.35), cy(K_, .14, .14, .03, 0, 1.17, -.3, 1.2, 0, 0, 1, 1, 10), bx(c, .6, .12, .5, 0, .82, .35), bx(c, .6, .5, .1, 0, 1.05, .62, -.1), bx(c, 1.6, .25, .4, 0, .84, 1.9),
      bx(K_, .42, .6, .5, 0, .95, 2.58), bx(0x8a8f96, .44, .1, .52, 0, 1.1, 2.58), bx(K_, .12, .8, .12, 0, .2, 2.66), cy(0xc0c4c8, .025, .025, 1.3, 0, 1.0, -2.2, 0, 0, PI2), bx(0xf0f0f0, .5, .1, .02, -1.05, .5, .3, 0, PI2));
  } else { // 승용차
    p.push(bx(K_, 1.8, .2, 3.7, 0, .42, 0), tb(c, 1.9, .5, 4.1, .96, .97, 1, 0, .69, 0), tb(GL, 1.72, .5, 2.1, .82, .62, 1, 0, 1.19, .3), bx(c, 1.44, .06, 1.34, 0, 1.46, .3), bx(c, .07, .5, .1, -.78, 1.19, .3, 0, 0, -.3), bx(c, .07, .5, .1, .78, 1.19, .3, 0, 0, .3),
      bx(K_, 1.94, .22, .2, 0, .5, -2.05), bx(K_, 1.94, .22, .2, 0, .5, 2.05), bx(K_, 1.1, .16, .04, 0, .72, -2.06), bx(0xfff2c0, .34, .13, .05, -.68, .77, -2.04), bx(0xfff2c0, .34, .13, .05, .68, .77, -2.04), bx(0xd02a2a, .36, .11, .05, -.68, .79, 2.04), bx(0xd02a2a, .36, .11, .05, .68, .79, 2.04), bx(0xf0f0f0, .4, .11, .03, 0, .52, 2.16),
      bx(c, .14, .09, .08, -1.0, 1.0, -.55), bx(c, .14, .09, .08, 1.0, 1.0, -.55), bx(K_, .01, .42, .02, -.955, .7, .35), bx(K_, .01, .42, .02, .955, .7, .35), bx(0xc0c4c8, .02, .03, .12, -.96, .85, .58), bx(0xc0c4c8, .02, .03, .12, .96, .85, .58), bx(dkc, 1.5, .02, .9, 0, .945, -1.45));
  }
  return p;
}
// 바퀴 [x, z, 반지름, 폭], 앞바퀴는 z < 0. 전조등 [x, y, z].
const WHEELS = [[[-.92, -1.3, .38, .26], [.92, -1.3, .38, .26], [-.92, 1.3, .38, .26], [.92, 1.3, .38, .26]], [[-.95, -1.05, .47, .34], [.95, -1.05, .47, .34], [-.95, 1.05, .47, .34], [.95, 1.05, .47, .34]], [[-1.02, -2.3, .5, .36], [1.02, -2.3, .5, .36], [-1.02, .8, .5, .36], [1.02, .8, .5, .36], [-1.02, 1.95, .5, .36], [1.02, 1.95, .5, .36]], []];
const LAMPS = [[.68, .77, -2.1], [.4, 1, -1.6], [.85, 1.25, -3.4], null];
const wheelGeo = (r, w) => mg('wheel' + r + '_' + w, () => [cy(0x141518, r, r, w, 0, 0, 0, 0, 0, PI2, 1, 1, 14), cy(0x23252a, r * .93, r * .93, w + .012, 0, 0, 0, 0, 0, PI2, 1, 1, 14), cy(0xa9afb6, r * .6, r * .6, w + .03, 0, 0, 0, 0, 0, PI2, 1, 1, 10), cy(0x4a4e55, r * .22, r * .22, w + .06, 0, 0, 0, 0, 0, PI2, 1, 1, 6), bx(0x4a4e55, w + .05, r * 1.1, .05, 0, 0, 0), bx(0x4a4e55, w + .05, .05, r * 1.1, 0, 0, 0)]);
const blobMat = () => BLOBM || (BLOBM = new THREE.MeshBasicMaterial({ map: makeTextures().blob, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 }));
const vehMesh = (kind, c) => {
  const m = vmesh(mg('veh' + kind + '_' + c, () => vehParts(kind, c)), 'b'), u = m.userData; u.wh = WHEELS[kind].map(q => { const wm = vmesh(wheelGeo(q[2], q[3]), 'b'); wm.position.set(q[0], q[2], q[1]); wm.rotation.order = 'YXZ'; wm.userData.fr = q[1] < 0; wm.userData.r = q[2]; m.add(wm); return wm; });
  if (kind !== 3) { u.sh = new THREE.Mesh(BLOBG, blobMat()); u.sh.scale.set(kind === 2 ? 2.4 : 2, 1, kind === 2 ? 5 : 3.6); u.sh.position.y = .1; m.add(u.sh); }
  return m;
};
// 기수는 -Z. 고정 부품은 한 메시로 합치고 프로펠러만 따로 회전한다.
function planeMesh() {
  const hull = 0x83989e, dark = 0x233446, gold = 0xff9316, glass = 0x102638;
  const engines = [-13,-7,7,13];
  const body = vmesh(mg('plane', () => {
    const parts = [
      cy(hull,2.5,2.5,19,0,0,-2,PI2,0,0,1,1,24),
      sp(hull,2.5,0,0,-11.45,1,1,1.65,0,1),
      sp(glass,2.2,0,1.24,-12,1,.54,1.38,0,1),
      sp(hull,2.2,0,1.75,-11.7,.94,.37,1.13,0,1),
      cy(hull,.69,2.52,10,0,.91,12.35,PI2-.185,0,0,1,1,24),
      tb(dark,.64,6.6,6.4,.55,.43,1,0,5,15,.36),
      bx(gold,.44,.69,3.12,0,8.04,16.15,.36),
      bx(hull,15,.36,2.9,0,2.65,15.6),
      bx(dark,14,.21,.68,0,2.6,17.17),
      cy(gold,2.53,2.53,1,0,0,6,PI2,0,0,1,1,24)
    ];
    for (const s of [-1,1]) {
      parts.push(
        tb(hull,.62,19,6,.54,.55,1,s*9.5,2.12,-.9,0,-s*.095,-s*PI2),
        bx(dark,18,.22,.52,s*9,2.06,2.38,0,-s*.03),
        bx(gold,1.2,.42,3.38,s*18.35,2.14,0,0,-s*.095),
        sp(s<0?0xff3020:0x00ff99,.23,s*19,2.15,-1.32),
        sp(dark,1,s*2,-1,1,.85,.85,5.3),
        bx(dark,.16,1.7,2,s*2.39,0,4),
        bx(gold,.2,.18,1.7,s*2.4,-.55,4)
      );
      for(let z=-10;z<3;z+=1.65) parts.push(sp(glass,.31,s*2.44,.51,z,.45,1,1));
    }
    for(const x of engines) {
      const z = Math.abs(x) === 7 ? -2.6 : -2;
      parts.push(cy(dark,1,1.16,5,x,1,z,PI2,0,0,1,1,16),
        cy(gold,1.18,1.18,.42,x,1,z-2.27,PI2,0,0,1,1,16),
        cy(0x111822,.78,.88,.68,x,1,z+2.63,PI2),
        sp(hull,.66,x,1,z-2.65,1,1,1.5));
    }
    return parts;
  }), 'b');
  const rotor = mg('rotor', () => Array.from({length:6},(_,i)=>{
    const a = i*Math.PI/3;
    return [bx(dark,.32,2,.1,-1.34*Math.sin(a),1.34*Math.cos(a),0,0,0,a),
      bx(gold,.32,.29,.11,-2.2*Math.sin(a),2.2*Math.cos(a),0,0,0,a)];
  }).flat());
  for(const x of engines) {
    const prop = vmesh(rotor,'b');
    prop.position.set(x,1,Math.abs(x)===7?-5.5:-4.9);
    prop.castShadow = false;
    body.add(prop);
  }
  return body;
}

function spinProps(plane,t) {
  for(const prop of plane.children) prop.rotation.z = t * 10;
}

const crateMesh = (c, s) => vmesh(mg('crate' + c + s, () => [bx(c, s, s * .7, s * .75, 0, s * .35, 0), bx(shade(c, .7), s * 1.04, s * .08, s * .79, 0, s * .66, 0), bx(shade(c, .55), s * .08, s * .72, s * .77, -s * .3, s * .35, 0), bx(shade(c, .55), s * .08, s * .72, s * .77, s * .3, s * .35, 0), bx(0xf2efe6, s * .3, s * .2, .01, 0, s * .36, -s * .38), bx(0x9aa0a6, s * .1, s * .08, .03, 0, s * .58, -s * .385)]), 'b');

// ---------- 아이템 ----------
function addItem(id, def, n, x, y, z, extra) {
  if (M.gone.has(id) || items.has(id)) return;
  const it = Object.assign({ id, def, n, pos: new V3(x, y, z) }, extra || {}); it.mesh = itemMesh(def); it.mesh.position.set(x, y + .12, z); it.mesh.rotation.y = (x * 7 + z * 3) % 6; it.mesh.visible = false; it.mesh.matrixAutoUpdate = false; it.mesh.updateMatrix(); it.mesh.matrixWorldNeedsUpdate = true; scene.add(it.mesh); items.set(id, it);
}
function removeItem(id, mine) { M.gone.add(id); const it = items.get(id); if (it) { scene.remove(it.mesh); items.delete(id); } if (mine && String(id)[0] !== 'L') { M.picked.push(id); if (M.picked.length > 250) M.picked.shift(); } }
function spawnLoot(prefix, pos, list) { if (/^[bd]/.test(prefix) && list.length) { const m = crateMesh(0x4d5a3c, .8); m.position.set(pos.x, Math.max(groundAt(W, pos.x, pos.z, pos.y + .6), pos.y - .5), pos.z); m.rotation.y = pos.x * 3; scene.add(m); } list.forEach((e, i) => { const a = i * 2.4, r = .6 + (i % 3) * .5, x = pos.x + Math.cos(a) * r, z = pos.z + Math.sin(a) * r; addItem(prefix + '_' + i, e[0], e[1], x, Math.max(groundAt(W, x, z, pos.y + .6), pos.y - .5), z); }); }
function dropLocal(def, n, extra) { const a = Math.random() * 6.28; addItem('L' + (M.lseq++), def, n, me.pos.x + Math.cos(a), me.pos.y, me.pos.z + Math.sin(a), extra); }

// ---------- 매치 시작/종료 ----------
// 탈것 세 가지: 승용차(무난), 버기(빠르고 약함), 트럭(느리고 튼튼함). 도로 위에서는 더 빨리 달린다.
const VT = [{ k: 0, n: '승용차', max: 25, acc: 14, turn: 1.5, hp: 100 }, { k: 1, n: '버기', max: 31, acc: 19, turn: 1.9, hp: 65 }, { k: 2, n: '트럭', max: 19, acc: 9, turn: 1.15, hp: 190 }, { k: 3, n: '보트', max: 17, acc: 8, turn: 1.2, hp: 110, boat: 1 }];
// 문: 누가 몇 번 여닫았는지를 각자 목록(M.myDoors)으로 알리고, 모든 목록에 홀수 번 들어 있으면 열린 문이다.
const _dm = new THREE.Object3D();
function doorMat(i) { const d = W.doors[i]; let x = d.x, z = d.z, ry = d.ax ? 0 : Math.PI / 2; if (d.open) { if (d.ax) { x -= .75; z += .75; } else { z -= .75; x += .75; } ry += Math.PI / 2; } _dm.position.set(x, d.y + 1.1, z); _dm.rotation.set(0, ry, 0); _dm.updateMatrix(); M.doorMesh.setMatrixAt(i, _dm.matrix); M.doorMesh.instanceMatrix.needsUpdate = true; }
function recalcDoors() { const n = {}; for (const i of M.myDoors) n[i] = 1; for (const k in M.drBy) for (const i of M.drBy[k]) n[i] = (n[i] || 0) + 1; W.doors.forEach((d, i) => { const o = (n[i] & 1) === 1; if (!!d.open === o) return; d.open = o; const c = W.col[d.ci]; c[1] = o ? -999 : d.y; c[4] = o ? -999 : d.y + 2.2; doorMat(i); }); }
function nearDoor(p, r) { let best = -1, bd = r * r; W.doors.forEach((d, i) => { const dy = p.y - d.y; if (dy < -1 || dy > 2) return; const q = (d.x - p.x) ** 2 + (d.z - p.z) ** 2; if (q < bd) { bd = q; best = i; } }); return best; }
function toggleDoor(i) { const k = M.myDoors.indexOf(i); if (k >= 0) M.myDoors.splice(k, 1); else if (M.myDoors.length >= 120) return; else M.myDoors.push(i); recalcDoors(); const d = W.doors[i]; if (camera.position.distanceToSquared(_dm.position.set(d.x, d.y, d.z)) < 900) beep(d.open ? 190 : 130, .08, .05); pushPresence(true); }
// 지도 표시 기둥: 내 표시는 노랑, 팀원 표시는 하늘색.
function beam(key, mk, col) { let b = M.beams[key]; if (!mk) { if (b) b.visible = false; return; } if (!b) { b = M.beams[key] = new THREE.Mesh(new THREE.CylinderGeometry(.4, .4, 90, 6), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: .4, depthWrite: false, fog: false })); scene.add(b); } b.visible = true; b.position.set(mk[0], Math.max(0, hAt(W, mk[0], mk[1])) + 45, mk[1]); }
function setMark(x, z) { M.mark = M.mark && Math.hypot(M.mark[0] - x, M.mark[1] - z) < 40 ? null : [Math.round(x), Math.round(z)]; pushPresence(true); }
function planePos(t, out) { const p = W.plane, k = clamp((t - T_PLANE) / p.dur, 0, 1); return (out || new V3()).set(p.sx + p.dx * p.len * k, p.alt, p.sz + p.dz * p.len * k); }
function clearMatch() {
  if (scene) scene.traverse(o => { if (o.geometry && !Object.values(GEOS).includes(o.geometry)) o.geometry.dispose(); if (o.skeleton) o.skeleton.dispose(); });
  actors.clear(); items.clear(); bots = []; vehicles = []; fx.length = 0; me = null; W = null; scene = null; $('feed').textContent = '';
}
function startMatch(o) {
  if (fpGun) fpGun.userData.gw = -1;
  clearMatch();
  M = { ts: o.ts || 1, tm: o.tm || [], teams: {}, team: null, smokes: [], areas: [], flashT: 0, mySmokes: [], id: o.id, seed: o.seed, nb: o.nb, df: o.df || 1, solo: !!o.solo, t0: now() - o.t, t: o.t, over: false, host: !!o.solo || S.admin, spect: !o.solo && (!!S.watch || S.admin && !S.hostPlay), hitSeq: 0, myHits: [], hostHits: [], lastSeq: {}, picked: [], gone: new Set(), kills: 0, total: 0, lseq: 0, botsSynced: false, drops: [], zone: null, mark: null, myDoors: [], drBy: {}, beams: {}, fallers: [], bodies: [], scorch: [], shake: 0, fl: [0, 0], shots: [], st: { dmg: 0, hit: 0, hs: 0, shot: 0 } };
  for (const e of M.tm) if (Array.isArray(e)) M.teams[e[0]] = e[1];
  const wx = M.wx = pickWx(o.seed); SUN_DIR.set(wx.dir[0], wx.dir[1], wx.dir[2]).normalize();
  scene = new THREE.Scene(); scene.background = new THREE.Color(wx.lo); scene.fog = new THREE.Fog(wx.fog, 320, 2000);
  scene.add(new THREE.HemisphereLight(wx.hs || 0xd6e8ff, 0x8a8068, wx.hem)); sun = new THREE.DirectionalLight(wx.sc, wx.sun); scene.add(sun, sun.target);
  sun.castShadow = true; slowT = 0; const sc = sun.shadow.camera; sc.left = sc.bottom = -110; sc.right = sc.top = 110; sc.near = 1; sc.far = 700; sc.updateProjectionMatrix(); sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0004; sun.shadow.normalBias = .4;
  addSky(wx); initGrass();
  if (!wx.rain) { const n = 200, a = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) a[i] = (Math.random() - .5) * (i % 3 === 1 ? 16 : 56); const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(a, 3)); M.motes = new THREE.Points(bg, new THREE.PointsMaterial({ color: wx.dc ? 0xfff0a0 : 0xffffff, size: wx.dc ? .11 : .07, transparent: true, opacity: wx.dc ? .8 : .5, depthWrite: false })); M.motes.frustumCulled = false; scene.add(M.motes); } // 공기 중에 떠다니는 먼지·꽃가루(밤에는 반딧불처럼 보인다)
  if (wx.rain) { const n = Q.hi ? 700 : 350, a = new Float32Array(n * 6); for (let i = 0; i < n; i++) { const x = (Math.random() - .5) * 44, y = Math.random() * 60, z = (Math.random() - .5) * 44; a.set([x, y, z, x + .05, y - .7, z], i * 6); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a, 3)); M.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xcfd8e0, transparent: true, opacity: .45, fog: false })); M.rain.frustumCulled = false; scene.add(M.rain); }
  W = buildWorld(o.seed, scene); scene.add(camera); { const u = W.waterU, nt = wx.dc ? .22 : wx.nosun ? .7 : wx.gc ? .85 : 1; u.cSky.value.set(wx.lo); u.sunDir.value.copy(SUN_DIR); u.sunK.value = wx.nosun ? 0 : wx.dc ? .5 : 1; u.lit.value = nt; } applyQ();
  for (const it of W.items) addItem(it.id, it.def, it.n, it.x, it.y, it.z);
  // 폭풍 벽, 수송기, 차량
  M.wall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 700, 96, 1, true), new THREE.ShaderMaterial({ uniforms: M.wallU = { t: { value: 0 } }, transparent: true, side: THREE.DoubleSide, depthWrite: false, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'uniform float t; varying vec2 vUv; void main(){ float s = (sin(vUv.x * 1500. + sin(vUv.y * 26. + t) * 2.5) * .5 + .5) * (sin(vUv.y * 30. - t * 2.6) * .5 + .5), b = sin(vUv.x * 190. + t * .7) * .5 + .5; float a = (.2 + .22 * s + .08 * b) * (1. - smoothstep(.55, 1., vUv.y)); gl_FragColor = vec4(mix(vec3(.45, .12, .78), vec3(.9, .62, 1.), s * .7), a); }' })); scene.add(M.wall);
  const pl = planeMesh(); pl.castShadow = false;
  pl.rotation.y = Math.atan2(-W.plane.dx, -W.plane.dz); scene.add(pl); M.plane = pl;
  M.doorMesh = new THREE.InstancedMesh(geo(1.5, 2.2, .1), lam(0x7a5230), Math.max(1, W.doors.length)); M.doorMesh.frustumCulled = false; scene.add(M.doorMesh); W.doors.forEach((d, i) => doorMat(i));
  W.vehSpots.concat(W.boatSpots.map(s => [s[0], s[1], 3])).forEach((s, i) => {
    const kind = s[2] || [0, 1, 0, 2][i % 4], vt = VT[kind], g = vehMesh(kind, [0xd2553f, 0x3f7fd2, 0xe0b23a, 0x5a9c5a, 0xe8e6e0, 0x2f3437][(i * 7 + (i >> 2)) % 6]); g.rotation.order = 'YXZ';
    const v = { id: i, pos: new V3(s[0], kind === 3 ? -.25 : hAt(W, s[0], s[1]), s[1]), tpos: null, yaw: i * 1.7, speed: 0, driver: null, mesh: g, fuel: 35 + 65 * hash2(i, 21, o.seed), dmgMine: 0, dmgBy: {}, hp: vt.hp, vt, dead: false }; g.position.copy(v.pos); g.rotation.y = v.yaw; scene.add(g); vehicles.push(v);
  });
  M.dropMesh = W.drops.map(() => { const g = new THREE.Group(); g.add(crateMesh(0xd43b3b, 2)); const s = new THREE.Mesh(new THREE.CylinderGeometry(.5, .5, 120, 6), new THREE.MeshBasicMaterial({ color: 0xff4040, transparent: true, opacity: .35, depthWrite: false })); s.position.y = 60; g.add(s); g.visible = false; scene.add(g); return g; });
  if (!M.spect) {
    me = { id: S.myPeer || 'me', name: S.name || '나', kind: 'me', pos: planePos(M.t), vel: new V3(), kb: new V3(), yaw: 0, pitch: -.3, state: 'plane', hp: 100, boost: 0, alive: true, vest: null, helm: null, pack: 0, weapons: [null, null, null], cur: -1, bag: {}, crouch: false, onGround: false, fireT: 0, reloadT: 0, heal: null, bloom: 0, ads: false, veh: null, shotSeq: 0, lastShot: [0, 0, 0], wIdx: -1, gear: [0, 0, 0], death: null, model: makeHuman(0x2e8b7a, 1, S.ch), punchT: 0 };
    me.yaw = Math.atan2(-W.plane.dx, -W.plane.dz); scene.add(me.model); me.rvSeen = {}; M.team = M.teams[me.id] != null ? M.teams[me.id] : me.id;
  } else { spec.target = null; spec.pos.set(0, 500, 600); spec.yaw = 0; spec.pitch = -.7; }
  spawnProps(o.seed);
  if (M.host) spawnBots(o.nb);
  if (S.room && !M.solo) for (const p of S.peers) syncPeer(p);
  show('lobby', false); show('result', false); show('hud', !M.spect); show('admin', M.spect); show('adTab', !S.watch); show('btnReset', !S.watch); setText('adTitle', S.watch ? '관전' : '관리자 관전'); setText('btnEnd', S.watch ? '관전 그만하기 (대기실로)' : '게임 종료 (대기실로)'); show('spechud', false); show('mini', true); show('topbar', true);
  center((M.spect ? '관전 모드: 왼쪽 목록에서 참가자를 선택하세요' : '수송기 탑승 완료') + ' · 날씨: ' + wx.n, 4); pushPresence(true);
}
function backToLobby() { if (document.pointerLockElement) document.exitPointerLock(); clearMatch(); M = null; invOpen = mapOpen = false; document.body.classList.remove('play', 'ing'); S.play = S.ing = false; for (const id of ['hud', 'admin', 'result', 'inv', 'bigmap', 'spechud', 'mini', 'topbar', 'scope', 'zonefx', 'clickhint']) show(id, false); show('lobby', true); renderLobby(); pushPresence(true); }

// ---------- 팀 ----------
function teamOf(a) { return a === me ? M.team : a.kind === 'bot' ? (M.ts > 1 ? 'B' + Math.floor(a.idx / M.ts) : a.id) : (M.teams[a.id] != null ? M.teams[a.id] : a.id); }
const teamLabel = t => typeof t === 'number' ? t + '팀' : '봇 ' + (+String(t).slice(1) + 1) + '팀';
function makeTeams(ts) { return ts < 2 ? [] : S.peers.filter(p => p.kind === 'viewer' && p.presence && p.presence.r === 'p').map((p, i) => [p.peer, Math.floor(i / ts) + 1]); }
function stateMsg() { return M && !M.solo ? { ph: 'run', id: M.id, seed: M.seed, nb: M.nb, t: r1(now() - M.t0), ts: M.ts, tm: M.tm, pn: S.pn } : { ph: 'lobby', pn: S.pn }; }
function canDown() { if (M.ts < 2) return false; for (const a of actors.values()) if (a.alive && a.state !== 'down' && teamOf(a) === M.team) return true; return false; }
function downedMate() { if (M.ts < 2) return null; for (const a of actors.values()) if (a.alive && a.state === 'down' && teamOf(a) === M.team && a.pos.distanceTo(me.pos) < 2.4) return a; return null; }
function leaveVeh() { if (me.veh) { if (!me.pass) me.veh.driver = null; me.veh = null; } me.pass = false; }
function goDown(byId, byName, wname) {
  leaveVeh(); me.state = 'down'; me.hp = 100; me.downs = (me.downs || 0) + 1; me.downBy = { by: byId, bn: byName, w: wname }; me.ads = false; me.heal = null; me.reloadT = 0; me.vel.set(0, 0, 0);
  feed(byName, me.name, '기절'); center('기절! 팀원이 다가와 F를 길게 누르면 일어납니다', 5); if (invOpen) { invOpen = false; show('inv', false); } pushPresence(true);
}

// ---------- 봇 (호스트가 시뮬레이션) ----------
function spawnBots(n) {
  const rnd = mulberry32(M.seed ^ 0xb07);
  for (let i = 0; i < n; i++) {
    const tj = T_PLANE + (.06 + .86 * rnd()) * W.plane.dur, jp = planePos(tj); let lx = jp.x, lz = jp.z;
    for (let k = 0; k < 14; k++) { const a = rnd() * 6.283, d = 80 + rnd() * 750; lx = clamp(jp.x + Math.cos(a) * d, -1450, 1450); lz = clamp(jp.z + Math.sin(a) * d, -1450, 1450); if (hAt(W, lx, lz) > 1.5) break; }
    if (hAt(W, lx, lz) < 1) { const t = W.towns[i % W.towns.length]; lx = t.x + (rnd() - .5) * 60; lz = t.z + (rnd() - .5) * 60; }
    const airDur = 30 + rnd() * 20;
    const b = { idx: i, id: 'b' + i, name: botName(i), kind: 'bot', pos: jp.clone(), yaw: 0, pitch: 0, hp: 100, alive: true, state: 'plane', tj, jp, land: new V3(lx, hAt(W, lx, lz), lz), airDur, armedAt: tj + airDur + 6 + rnd() * 35, wIdx: -1, skill: .7 + rnd() * .8, armor: .6 + rnd() * .4, think: rnd(), nextShot: 0, mag: 0, reloadT: 0, goal: null, target: null, reactAt: 0, strafe: 1, strafeT: 0, fseq: 0, crouch: false, stuck: 0, kills: 0, keepT: 0, detour: 0, spd: 0, gear: [rnd() < .5 ? 1 + Math.floor(rnd() * 2) : 0, rnd() < .6 ? 1 + Math.floor(rnd() * 2) : 0, 1], model: makeHuman([0x8a5a3c, 0x6b6f8a, 0x7a3c5a, 0x4f6b3c, 0x8a7a3c][i % 5], i) };
    b.model.visible = false; scene.add(b.model); bots.push(b);
  }
}
function botWeapon(late) { const r = Math.random(); return IDX[late ? (r < .35 ? 'kara' : r < .65 ? 'volk' : r < .8 ? 'lynx' : r < .9 ? 'vex' : 'falcon') : (r < .3 ? 'p9' : r < .6 ? 'vex' : r < .75 ? 'hammer' : r < .9 ? 'kara' : 'volk')]; }
function botLoot(idx, w) { const rnd = mulberry32(M.seed + idx * 7919), l = []; if (w >= 0) { l.push([w, 1]); const a = IDX[ITEMS[w].ammo]; l.push([a, a === IDX.a12 ? 15 : 60]); } l.push(rollLoot(rnd), rollLoot(rnd)); return l; }
function losClear(a, b) {
  const d = new V3().subVectors(b, a), len = d.length(); d.divideScalar(len || 1);
  for (const q of M.smokes) { const t = clamp((q.x - a.x) * d.x + (q.y - a.y) * d.y + (q.z - a.z) * d.z, 0, len); if (Math.hypot(a.x + d.x * t - q.x, a.y + d.y * t - q.y, a.z + d.z * t - q.z) < 5.5) return false; }
  return rayWorld(W, a, d, len) >= len - .5;
}
const eyeOf = (a, out) => (out || new V3()).set(a.pos.x, a.pos.y + (a.prone ? .4 : a.crouch ? 1.1 : 1.55), a.pos.z);
function botThink(b) {
  let best = null, bd = 1e9;
  for (const c of M.targets) {
    if (c === b || !c.alive || (c.state !== 'ground' && c.state !== 'veh') || (M.ts > 1 && teamOf(c) === teamOf(b))) continue;
    const d = b.pos.distanceTo(c.pos), range = (c.kind === 'bot' ? 38 : c.prone ? 60 : c.crouch ? 90 : 125) * M.wx.vis;
    if (d < range && d < bd) { bd = d; best = c; }
  }
  if (best && !losClear(eyeOf(b), eyeOf(best))) best = null;
  if (best !== b.target) { if (best || M.t > b.keepT) { b.target = best; if (best) b.reactAt = M.t + (.5 + Math.random() * .7) / b.skill / M.df; } }
  const z = M.zone, dn = Math.hypot(b.pos.x - z.next.x, b.pos.z - z.next.z), safe = dn < Math.max(z.next.r * .9, 6);
  b.urgent = Math.hypot(b.pos.x - z.x, b.pos.z - z.z) > z.r - 8;
  if (!safe && !(b.goal && b.goalSafe)) { const a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * z.next.r * .7; b.goal = [z.next.x + Math.cos(a) * d, z.next.z + Math.sin(a) * d]; b.goalSafe = true; }
  else if (!b.goal) { const a = Math.random() * 6.283, d = 30 + Math.random() * 110, x = b.pos.x + Math.cos(a) * d, zz = b.pos.z + Math.sin(a) * d; if (hAt(W, x, zz) > .5 && Math.hypot(x - z.next.x, zz - z.next.z) < Math.max(z.next.r * .95, 10)) { b.goal = [x, zz]; b.goalSafe = false; } }
}
function updateBots(dt) {
  for (const b of bots) {
    if (!b.alive) continue;
    if (M.t < b.tj) { b.state = 'plane'; planePos(M.t, b.pos); continue; }
    const a = (M.t - b.tj) / b.airDur;
    if (a < 1) { b.state = a < .55 ? 'fall' : 'chute'; b.pos.x = lerp(b.jp.x, b.land.x, a); b.pos.z = lerp(b.jp.z, b.land.z, a); const ch = b.land.y + 95; b.pos.y = a < .55 ? lerp(b.jp.y, ch, a / .55) : lerp(ch, b.land.y, (a - .55) / .45); b.yaw = Math.atan2(-(b.land.x - b.jp.x), -(b.land.z - b.jp.z)); continue; }
    b.state = 'ground';
    if (b.wIdx < 0 && M.t > b.armedAt) { b.wIdx = botWeapon(false); b.mag = ITEMS[b.wIdx].mag; }
    if (!b.up && M.t > 330 && b.wIdx >= 0) { b.up = 1; if (Math.random() < .65) { b.wIdx = botWeapon(true); b.mag = ITEMS[b.wIdx].mag; b.gear = [2, 2, 2]; b.armor *= .85; } }
    b.think -= dt; if (b.think <= 0) { b.think = .45 + Math.random() * .2; botThink(b); }
    let mx = 0, mz = 0; const ox = b.pos.x, oz = b.pos.z, t = b.target;
    if (t && !t.alive) b.target = null;
    if (b.target && b.wIdx >= 0) {
      const dx = t.pos.x - b.pos.x, dz = t.pos.z - b.pos.z, d = Math.hypot(dx, dz) || 1; b.yaw = Math.atan2(-dx, -dz);
      b.strafeT -= dt; if (b.strafeT <= 0) { b.strafeT = .8 + Math.random() * 1.6; b.strafe = Math.random() < .5 ? -1 : 1; }
      mx = -dz / d * b.strafe * 2.2; mz = dx / d * b.strafe * 2.2; const want = ITEMS[b.wIdx].range * .45; if (d > want) { mx += dx / d * 3; mz += dz / d * 3; }
      if (b.urgent && b.goal) { const gx = b.goal[0] - b.pos.x, gz = b.goal[1] - b.pos.z, gd = Math.hypot(gx, gz) || 1; mx = gx / gd * 5.5; mz = gz / gd * 5.5; }
    } else if (b.goal) {
      const dx = b.goal[0] - b.pos.x, dz = b.goal[1] - b.pos.z, d = Math.hypot(dx, dz);
      if (d < 4) b.goal = null; else { const sp = b.urgent ? 6 : 4.2; mx = dx / d * sp; mz = dz / d * sp; b.yaw = Math.atan2(-dx, -dz); }
    }
    if (b.detour > 0) { b.detour -= dt; mx = b.dvx; mz = b.dvz; }
    b.pos.x = clamp(b.pos.x + mx * dt, -1580, 1580); b.pos.z = clamp(b.pos.z + mz * dt, -1580, 1580);
    if (resolveXZ(W, b.pos, .4, 1.7)) { b.stuck += dt; if (b.stuck > .7) { const di = nearDoor(b.pos, 3); if (di >= 0 && !W.doors[di].open) toggleDoor(di); b.stuck = 0; b.detour = 1.2; const a2 = Math.random() * 6.283; b.dvx = Math.cos(a2) * 4; b.dvz = Math.sin(a2) * 4; } } else b.stuck = Math.max(0, b.stuck - dt * .5);
    b.pos.y = Math.max(groundAt(W, b.pos.x, b.pos.z, b.pos.y + .4), -1.3);
    b.spd = Math.hypot(b.pos.x - ox, b.pos.z - oz) / dt;
    const z = M.zone; if (Math.hypot(b.pos.x - z.x, b.pos.z - z.z) > z.r) { b.hp -= z.dmg * dt; if (b.hp <= 0) { killBot(b, null, null, -1); continue; } }
    b.reloadT -= dt; b.nextShot -= dt;
    if (b.target && b.wIdx >= 0 && M.t > b.reactAt && b.nextShot <= 0 && b.reloadT <= 0) botShoot(b);
  }
}
function botShoot(b) {
  const def = ITEMS[b.wIdx], c = b.target; if (!c.alive) { b.target = null; return; }
  if (--b.mag <= 0) { b.reloadT = def.reload + .5; b.mag = def.mag; }
  b.nextShot = 60 / def.rpm / (def.auto ? .45 : .6) + (Math.random() < .15 ? .7 : 0); b.fseq++;
  const d = b.pos.distanceTo(c.pos); let p = clamp((.75 - d / (def.range * 1.3)) * b.skill * .6, .04, .6); if (c.kind !== 'bot') p *= M.df; if ((c.spd || 0) > 3) p *= .7; if (c.crouch) p *= .85; if (c.prone) p *= .6; if (c.state === 'veh' || c.kind === 'bot') p *= .5;
  const end = eyeOf(c).add(new V3((Math.random() - .5) * 1.4, (Math.random() - .5) * 1.2 - .3, (Math.random() - .5) * 1.4));
  tracer(eyeOf(b), end); shotSound(b.pos, def); flash(b);
  if (Math.random() < p) {
    { const pn = c.gear && c.gear[3], fd = pn ? -((c.pos.x - b.pos.x) * Math.sin(c.yaw) + (c.pos.z - b.pos.z) * Math.cos(c.yaw)) / (d || 1) : 0; if (pn && !c.prone && (pn === 1 ? fd > .35 : fd < -.35) && Math.random() < .4) { if (c === me) { beep(2600, .07, .08); toast('프라이팬이 총알을 막았습니다'); } return; } } // 봇의 총알도 프라이팬에 막힌다
    const head = Math.random() < .1, dmg = def.dmg * (def.pellets ? def.pellets * (d > 15 ? .35 : .8) : 1) * .55 * (head ? 2 : 1);
    if (c.kind === 'bot') damageBot(c, dmg, head, b.id, b.name, b.wIdx); else if (c === me) hurtMe(dmg, head, b.id, b.name, def.name, b.pos);
    else { M.hostHits.push([++M.hitSeq, c.id, Math.round(dmg), b.wIdx, head ? 1 : 0, b.idx]); if (M.hostHits.length > 14) M.hostHits.shift(); }
  }
}
function noteHit(a) { M.lastHit = a.id; if (a.model) a.model.userData.fl = 1; if (M.spect && spec.target !== a.id && M.t - (M.hitTT || -9) > 4) { M.hitTT = M.t; toast(a.name + ' 피격 · H를 누르면 이동'); } }
function actorById(id) { if (me && id === me.id) return me; if (typeof id === 'string' && id[0] === 'b' && bots[+id.slice(1)]) return bots[+id.slice(1)]; return actors.get(id); }
function damageBot(b, dmg, head, byId, byName, wIdx) {
  if (!b.alive) return; b.hp -= dmg * b.armor; noteHit(b);
  const src = actorById(byId); if (src && src !== b && (!b.target || b.target.kind === 'bot')) { b.target = src; b.reactAt = Math.min(b.reactAt, M.t + .4); b.keepT = M.t + 4; }
  if (b.hp <= 0) killBot(b, byId, byName, wIdx);
}
function killBot(b, byId, byName, wIdx) {
  b.alive = false; b.hp = 0; fall(b, byId, wIdx <= -2 && wIdx !== -4); spawnLoot(b.id, b.pos, botLoot(b.idx, b.wIdx));
  const wn = wIdx >= 0 ? ITEMS[wIdx].name : wIdx === -2 ? '차량' : wIdx === -3 ? '수류탄' : wIdx === -4 ? '주먹' : wIdx === -5 ? '포격' : '폭풍';
  feed(byName, b.name, wn); if (me && byId === me.id) gotKill(); const kb = actorById(byId); if (kb && kb.kind === 'bot') kb.kills++;
  if (S.room && !M.solo) S.room.emit('kill', { v: b.name, k: byId, kn: byName, w: wn }).catch(() => { });
}
function gotKill() { M.kills++; center('처치! (' + M.kills + '킬)', 2); beep(880, .15, .08); }

// ---------- 네트워크 ----------
const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100;
const STC = { plane: 1, fall: 2, chute: 3, ground: 4, veh: 5, dead: 6, down: 7 }, STN = [, 'plane', 'fall', 'chute', 'ground', 'veh', 'dead', 'down'];
function pushPresence(force) {
  if (!S.room || !force && S.watch && M && !M.solo) return; /* 관전자는 보낼 것이 없다 */ const t = now(); if (!force && t - (pushPresence.t || 0) < .1) return; pushPresence.t = t;
  let p; const clr = { p: null, a: null, s: null, c: null, w: null, hp: null, k: null, f: null, ft: null, h: null, pk: null, v: null, d: null, z: null, g: null, bots: null, bh: null, pm: null, pg: null, kd: null, rv: null, sm: null, vd: null, dr: null, mk: null };
  const pm = S.admin ? S.peers.filter(q => S.ping[q.peer] != null).slice(0, 60).map(q => [q.peer, S.ping[q.peer]]) : null;
  if (M && !M.solo && M.spect && M.host) p = Object.assign(clr, { n: '관리자', r: 'a', m: M.id, bots: bots.map(b => [r1(b.pos.x), r1(b.pos.y), r1(b.pos.z), r1(b.yaw), b.alive ? STC[b.state] + (b.crouch ? 8 : 0) : 0, b.wIdx, b.fseq % 1000, b.kills | 0]), bh: M.hostHits, dr: M.myDoors, follow: spec.target && actors.has(spec.target) ? { of: spec.target } : { none: 1 }, pm });
  else if (M && !M.solo && me) p = { n: S.name, r: 'p', ch: S.ch, m: M.id, p: [r1(me.pos.x), r1(me.pos.y), r1(me.pos.z)], a: [r2(me.yaw), r2(me.pitch)], s: STC[me.state], c: me.prone ? 2 : me.crouch ? 1 : 0, w: me.wIdx, hp: Math.ceil(me.hp), k: M.kills, f: me.shotSeq, ft: me.lastShot, h: M.myHits, pk: M.picked, v: me.veh && !me.pass ? [me.veh.id, r1(me.veh.pos.x), r1(me.veh.pos.y), r1(me.veh.pos.z), r2(me.veh.yaw)] : null, d: me.death, z: Math.round(camera.fov), g: me.gear, bots: null, bh: null, pg: S.pg || null, kd: me.state === 'down' ? me.downBy : null, rv: me.rv || null, sm: M.mySmokes, dr: M.myDoors, mk: M.mark, vd: vehicles.filter(v => v.dmgMine > 0).map(v => [v.id, Math.round(v.dmgMine)]) };
  else p = Object.assign(clr, { n: S.admin && !S.hostPlay ? '관리자' : S.name, r: S.admin && !S.hostPlay ? 'a' : S.watch ? 's' : S.joined ? 'p' : '-', m: 0, solo: M && M.solo ? 1 : 0, ch: S.ch, pm, pg: S.admin ? null : S.pg || null });
  if (M && !M.solo && M.host && !M.spect && me) Object.assign(p, { bots: bots.map(b => [r1(b.pos.x), r1(b.pos.y), r1(b.pos.z), r1(b.yaw), b.alive ? STC[b.state] + (b.crouch ? 8 : 0) : 0, b.wIdx, b.fseq % 1000, b.kills | 0]), bh: M.hostHits, pm }); // 연습 방 방장은 직접 뛰면서 봇도 돌린다
  S.room.presence(p).catch(() => { });
}
function syncPeer(peer) {
  if (peer.sameTab || peer.kind !== 'viewer' || !M || M.solo) return;
  const pr = peer.presence || {}, id = peer.peer;
  if (pr.m === M.id && Array.isArray(pr.dr)) { const l = pr.dr.filter(i => W.doors[i]).slice(0, 120); if (String(l) !== String(M.drBy[id] || '')) { M.drBy[id] = l; recalcDoors(); } }
  if (pr.m === M.id && id === S.hostPeer && !M.host) { if (Array.isArray(pr.bots)) syncHostBots(pr.bots); if (Array.isArray(pr.bh)) applyHits(pr.bh, 'H', null); if (pr.r === 'a') return; }
  let a = actors.get(id);
  if (pr.r !== 'p' || pr.m !== M.id || !Array.isArray(pr.p)) { if (a) dropPeer(id); return; }
  if (!a) {
    a = { id, name: String(pr.n || '학생').slice(0, 12), kind: 'remote', pos: new V3(pr.p[0], pr.p[1], pr.p[2]), tpos: new V3(), yaw: 0, pitch: 0, hp: 100, alive: true, state: 'plane', crouch: false, wIdx: -1, fseq: pr.f || 0, kills: 0, gear: [0, 0, 0], spd: 0, fov: BASE_FOV, model: makeHuman(PCOL[idHash(id) % 6], idHash(id), pr.ch) };
    if (M.spect || (M.ts > 1 && teamOf(a) === M.team)) a.model.add(a.tag = nameTag(a.name)); scene.add(a.model); actors.set(id, a);
  }
  a.tpos.set(+pr.p[0] || 0, +pr.p[1] || 0, +pr.p[2] || 0); if (Array.isArray(pr.a)) { a.tyaw = +pr.a[0] || 0; a.pitch = +pr.a[1] || 0; }
  const st = STN[pr.s] || 'ground'; a.crouch = pr.c === 1; a.prone = pr.c === 2 || st === 'down'; a.rv = Array.isArray(pr.rv) ? pr.rv : null; a.wIdx = ITEMS[pr.w] ? pr.w : -1; { const nh = +pr.hp || 0; if (nh <= a.hp - 5 && st !== 'dead') noteHit(a); a.hp = nh; } a.kills = +pr.k || 0; a.mk = Array.isArray(pr.mk) ? [+pr.mk[0] || 0, +pr.mk[1] || 0] : null; a.fov = clamp(+pr.z || BASE_FOV, 8, 90); if (Array.isArray(pr.g)) a.gear = pr.g;
  if (typeof pr.f === 'number' && pr.f !== a.fseq) { a.fseq = pr.f; if (Array.isArray(pr.ft) && a.alive) { tracer(eyeOf(a), new V3(pr.ft[0], pr.ft[1], pr.ft[2])); shotSound(a.pos, ITEMS[a.wIdx]); flash(a); if (M.host) alertBots(a, 140); } }
  if (st === 'dead' && a.alive) {
    a.alive = false; const d = pr.d || {}; if (d.t > 0) a.deadT = +d.t; /* 늦게 들어온 관전자도 순위를 맞게 본다 */ fall(a, d.by, /수류탄|차량|포격|폭발/.test(String(d.w))); feed(d.bn ? String(d.bn).slice(0, 14) : null, a.name, String(d.w || '').slice(0, 20)); if (me && d.by === me.id) gotKill();
    if (Array.isArray(d.loot)) spawnLoot('d' + id, a.tpos, d.loot.filter(e => Array.isArray(e) && ITEMS[e[0]]).slice(0, 16)); if (spec.target === id) center(a.name + ' 탈락', 3);
  }
  if (st === 'down' && a.state !== 'down') { const kd = pr.kd || {}; feed(kd.bn ? String(kd.bn).slice(0, 14) : null, a.name, '기절'); }
  a.state = st;
  if (Array.isArray(pr.sm)) for (const e of pr.sm) if (Array.isArray(e)) addArea(clamp(+e[4] | 0, 0, 3), +e[0] || 0, +e[1] || 0, +e[2] || 0, +e[3] || 0, id + '_' + e[3], false, id, a.name);
  if (Array.isArray(pr.vd)) for (const e of pr.vd) if (Array.isArray(e) && vehicles[e[0]]) vehicles[e[0]].dmgBy[id] = clamp(+e[1] || 0, 0, 1000);
  if (Array.isArray(pr.pk)) for (const k of pr.pk) if (!M.gone.has(k)) removeItem(k);
  if (Array.isArray(pr.v) && vehicles[pr.v[0]]) { const v = vehicles[pr.v[0]]; if (!me || me.veh !== v || me.pass) { v.driver = id; v.tpos = new V3(pr.v[1], pr.v[2], pr.v[3]); v.tyaw = pr.v[4]; } } else for (const v of vehicles) if (v.driver === id) v.driver = null;
  if (Array.isArray(pr.h)) applyHits(pr.h, id, a);
}
function applyHits(list, from, a) {
  let mx = M.lastSeq[from] || 0;
  for (const h of list) {
    if (!Array.isArray(h) || h[0] <= (M.lastSeq[from] || 0)) continue; mx = Math.max(mx, h[0]);
    const wn = ITEMS[h[3]] ? ITEMS[h[3]].name : h[3] === -2 ? '차량' : h[3] === -3 ? '수류탄' : '주먹';
    if (me && h[1] === me.id) { if (a) hurtMe(h[2], h[4], from, a.name, wn, a.pos); else { const b = bots[h[5]]; hurtMe(h[2], h[4], 'b' + h[5], botName(h[5]), wn, b ? b.pos : me.pos); } }
    else if (M.host && a && typeof h[1] === 'string' && h[1][0] === 'b' && bots[+h[1].slice(1)]) damageBot(bots[+h[1].slice(1)], h[2], h[4], from, a.name, h[3]);
  }
  M.lastSeq[from] = mx;
}
function syncHostBots(arr) {
  M.botsSynced = true;
  arr.slice(0, 40).forEach((e, i) => {
    if (!Array.isArray(e)) return; let b = bots[i];
    if (!b) { b = bots[i] = { idx: i, id: 'b' + i, name: botName(i), kind: 'bot', pos: new V3(e[0], e[1], e[2]), tpos: new V3(), yaw: 0, alive: true, state: 'plane', wIdx: -1, fseq: e[6], crouch: false, gear: [1, 1, 1], spd: 0, model: makeHuman([0x8a5a3c, 0x6b6f8a, 0x7a3c5a, 0x4f6b3c, 0x8a7a3c][i % 5], i) }; b.model.visible = false; scene.add(b.model); }
    b.tpos.set(e[0], e[1], e[2]); b.tyaw = e[3]; b.kills = e[7] | 0; const st = e[4] & 7;
    if (st === 0) { if (b.alive) { b.alive = false; fall(b); spawnLoot(b.id, b.tpos, botLoot(i, b.wIdx)); } return; }
    b.state = STN[st]; b.crouch = !!(e[4] & 8); b.wIdx = ITEMS[e[5]] ? e[5] : -1;
    if (e[6] !== b.fseq) { b.fseq = e[6]; if (b.wIdx >= 0) { const o = eyeOf(b); tracer(o, o.clone().add(new V3(-Math.sin(b.yaw) * 60, 0, -Math.cos(b.yaw) * 60))); shotSound(b.pos, ITEMS[b.wIdx]); flash(b); } }
  });
}
function dropPeer(id) { const a = actors.get(id); if (a) { scene.remove(a.model); actors.delete(id); } for (const v of vehicles) if (v.driver === id) v.driver = null; if (spec.target === id) spec.target = null; }
function alertBots(src, range) { for (const b of bots) if (b.alive && b.state === 'ground' && !b.target && b.pos.distanceTo(src.pos) < range) { b.target = src; b.reactAt = M.t + .9; b.keepT = M.t + 3; } }
function setKicked(v) { S.kicked = v; try { if (v) sessionStorage.setItem('rf_kick', '1'); else sessionStorage.removeItem('rf_kick'); } catch (e) { } }
async function initNet() {
  try { S.kicked = sessionStorage.getItem('rf_kick') === '1'; } catch (e) { }
  if (window.PRACTICE) { S.netReady = true; renderLobby(); return; } // 연습판은 방에 들어가지 않는다
  let room = null;
  try { if (window.claude && claude.use) { const user = await claude.use('user'); S.canAdmin = S.admin = !!(user && await user.canEdit()); } } catch (e) { }
  S.hostPlay = S.admin && !!(window.RF_ROOM && RF_ROOM.code); // 학생이 만든 연습 방의 방장
  renderLobby();
  try { if (window.claude && claude.use) room = await claude.use('room'); } catch (e) { }
  S.room = room; S.netReady = true; renderLobby(); if (!room) return;
  room.onPeers(ch => {
    S.peers = ch.peers; const self = ch.peers.find(p => p.sameTab); if (self) { S.myPeer = self.peer; if (me) me.id = self.peer; }
    if (M && !M.solo) { for (const p of ch.joined) syncPeer(p); for (const p of ch.updated) syncPeer(p); for (const p of ch.left) dropPeer(p.peer); }
    // 핑: 관리자가 보낸 번호가 학생 presence에 되돌아오기까지 걸린 왕복 시간
    if (S.admin && S.pn) for (const p of ch.updated.concat(ch.joined)) if (!p.sameTab && p.presence && p.presence.pg === S.pn && S.pingN[p.peer] !== S.pn) { S.pingN[p.peer] = S.pn; const ms = (now() - S.pnT) * 1000; S.ping[p.peer] = Math.round(S.ping[p.peer] == null ? ms : S.ping[p.peer] * .6 + ms * .4); }
    if (!S.admin && S.myPeer) { const hp = ch.peers.find(p => p.peer === S.hostPeer), row = hp && Array.isArray(hp.presence.pm) && hp.presence.pm.find(e => Array.isArray(e) && e[0] === S.myPeer); if (row) S.myPing = +row[1] || 0; }
    S.lobbyDirty = true;
  }, () => { S.room = null; renderLobby(); });
  room.on('state', msg => {
    if (msg.sameTab || S.admin) return; const d = msg.data || {}; S.hostPeer = msg.peer; S.hostSeen = now(); S.hostState = d.ph; if (!S.watch && typeof d.pn === 'number' && d.pn !== S.pg) { S.pg = d.pn; pushPresence(true); }
    if (d.ph === 'run' && typeof d.seed === 'number' && typeof d.t === 'number') {
      if (M && !M.solo && M.id === d.id) { const drift = (now() - d.t) - M.t0; if (Math.abs(drift) > 1.5) M.t0 += drift; }
      else if ((S.watch || S.joined && d.t < 45) && !(RM && RM.busy)) startMatch({ id: d.id, seed: d.seed, t: d.t, nb: clamp(d.nb | 0, 0, 30), ts: clamp(d.ts | 0, 1, 4), tm: Array.isArray(d.tm) ? d.tm.slice(0, 80) : [] });
    } else if (d.ph === 'lobby' && M && !M.solo) backToLobby();
    S.lobbyDirty = true;
  }, () => { });
  // 강퇴: 관리자만 보낼 수 있다. 내보내진 사람은 관리자가 판을 끝내거나 초기화할 때까지 다시 못 들어온다.
  room.on('kick', msg => { if (msg.sameTab || S.admin) return; const d = msg.data || {}; if (d.clear) setKicked(false); else if (d.id && d.id === S.myPeer && !M) { setKicked(true); S.joined = false; S.note = '관리자가 대기실에서 내보냈습니다.'; S.noteT = now() + 8; pushPresence(true); } S.lobbyDirty = true; }, () => { });
  room.on('kill', msg => { if (msg.sameTab || !M || M.solo) return; const d = msg.data || {}; feed(d.kn ? String(d.kn).slice(0, 14) : null, String(d.v).slice(0, 14), String(d.w || '').slice(0, 20)); if (me && d.k === me.id) gotKill(); }, () => { });
  pushPresence(true);
}
setInterval(() => {
  if (S.admin && S.room) { S.pn = (S.pn || 0) + 1; S.pnT = now(); S.room.emit('state', stateMsg()).catch(() => { }); }
  if (!M) { if (S.lobbyDirty || now() - S.hostSeen < 6) renderLobby(); pushPresence(); }
}, 1000);
// 관리자 탭이 가려져도 봇이 멈추지 않게 한다
setInterval(() => { if (M && M.host && !M.solo && now() - lastFrame > .4) { const dt = Math.min(now() - lastFrame, 1.2); lastFrame = now(); M.t = now() - M.t0; M.zone = zoneAt(W, M.t); buildTargets(); for (let s = 0; s < dt; s += .1) updateBots(.1); pushPresence(true); } }, 250);

// ---------- 대기실 ----------
const MAX_WATCH = 10; // 동시 접속 한도를 참가자와 함께 쓰므로 관전자 수를 막아 둔다. shortcut: 화면에서만 막는다, 일부러 넘기는 사람이 생기면 server.js에서 막을 것
function watchers() { return S.peers.filter(p => p.presence && p.presence.r === 's').length; }
function renderLobby() {
  S.lobbyDirty = false; if (M) return;
  const players = S.peers.filter(p => p.kind === 'viewer' && p.presence && p.presence.r === 'p');
  show('lbJoin', (!S.admin || S.hostPlay) && !S.joined); show('lbWait', (!S.admin || S.hostPlay) && S.joined); show('lbAdmin', S.admin);
  const ul = $('lbList'); ul.textContent = '';
  const tsel = S.admin ? clamp(+$('teamN').value | 0, 1, 4) : 1; let pi = 0;
  for (const p of players) { const li = document.createElement('li'); li.textContent = (tsel > 1 ? '[' + (Math.floor(pi++ / tsel) + 1) + '팀] ' : '') + String(p.presence.n || '학생').slice(0, 12) + (p.sameTab ? ' (나)' : '') + (p.presence.solo ? ' · 연습 중' : '') + (S.admin && S.ping[p.peer] != null ? ' · 핑 ' + S.ping[p.peer] + ' ms' : !S.admin && p.sameTab && S.myPing != null ? ' · 핑 ' + S.myPing + ' ms' : ''); if (S.admin && S.room && !p.sameTab) { const k = document.createElement('button'); k.type = 'button'; k.className = 'btn ghost'; k.style.cssText = 'padding:2px 8px;margin-left:8px;font-size:12px'; k.textContent = '강퇴'; k.onpointerdown = () => { S.room.emit('kick', { id: p.peer }).catch(() => { }); S.note = String(p.presence.n || '학생').slice(0, 12) + ' 님을 내보냈습니다.'; S.noteT = now() + 4; S.lobbyDirty = true; }; li.append(k); } ul.append(li); }
  const ws = watchers(); setText('lbCount', players.length + '명' + (ws ? ' · 관전 ' + ws + '명' : '')); show('btnWatch', !!S.room && !S.admin); $('btnWatch').textContent = S.watch ? '관전 취소' : '관전하기';
  let st = '';
  if (!S.netReady) st = '서버에 연결하는 중…'; else if (!S.room) st = '멀티플레이에 연결할 수 없습니다. 혼자 연습은 할 수 있습니다.';
  else if (S.hostPlay) st = S.joined ? '친구가 코드로 들어오면 오른쪽 목록에 나타납니다. 방식과 봇 수를 고르고 게임 시작을 누르세요.' : '닉네임을 정하고 입장한 뒤 게임을 시작하세요.';
  else if (S.admin) st = '학생이 입장하면 오른쪽 목록에 나타납니다. 준비되면 게임 시작을 누르세요.';
  else if (now() - S.hostSeen > 5) st = '관리자 접속 대기 중';
  else if (S.watch) st = S.hostState === 'run' ? '경기 화면을 불러오는 중…' : '관전 대기 중입니다. 경기가 시작되면 관전 화면이 자동으로 열립니다.';
  else if (S.hostState === 'run') st = '게임이 진행 중입니다. 다음 판이 시작되면 자동으로 참가합니다.';
  else st = S.joined ? '관리자가 경기를 시작하면 함께 출발합니다.' : '닉네임을 정하고 입장하세요.';
  if (window.PRACTICE) st = '봇 수와 난이도를 고르고 시작하세요.';
  if (S.note && now() < S.noteT) st = S.note;
  { const be = $('lbBest'); if (be) be.textContent = bestText(); }
  setText('lbStatus', st); $('btnStart').disabled = !S.room; $('btnAdmin').textContent = S.admin ? '학생으로 참가하기' : '관리자 모드';
}
function initLobby() {
  try { $('nick').value = localStorage.getItem('rf_nick') || ''; } catch (e) { }
  $('joinForm').addEventListener('submit', e => {
    e.preventDefault(); if (window.PRACTICE) { $('btnSolo').click(); return; } const n = $('nick').value.replace(/[\u0000-\u001f​-‏‪-‮﻿]/g, '').trim().slice(0, 12); if (!n) { $('nick').focus(); return; }
    if (S.kicked) { S.note = '관리자가 내보냈습니다. 이번 판이 끝난 뒤에 다시 입장할 수 있습니다.'; S.noteT = now() + 6; renderLobby(); return; }
    S.name = n; S.joined = true; S.watch = false; try { localStorage.setItem('rf_nick', n); } catch (e2) { } audio(); renderLobby(); pushPresence(true);
  });
  $('btnSolo').onclick = () => { audio(); if (!S.name) S.name = $('nick').value.trim().slice(0, 12) || '나'; boot(() => startMatch({ id: 1, seed: (Math.random() * 1e9) | 0, t: 0, nb: $('pBots') ? clamp(+$('pBots').value | 0, 1, 39) : 39, df: $('pDiff') ? clamp(+$('pDiff').value, .3, 2) : 1, solo: true })); };
  $('btnStart').onclick = () => { audio(); if (S.hostPlay && !S.joined) { S.note = '먼저 닉네임을 정하고 입장하세요.'; S.noteT = now() + 4; renderLobby(); return; } const nb = clamp(+$('botN').value | 0, 0, 30), ts = clamp(+$('teamN').value | 0, 1, 4); boot(() => { startMatch({ id: (Date.now() % 1e9) | 0, seed: (Math.random() * 1e9) | 0, t: 0, nb, ts, tm: makeTeams(ts) }); S.room.emit('state', stateMsg()).catch(() => { }); }); };
  $('teamN').onchange = renderLobby;
  $('btnWatch').onclick = () => { audio(); if (!S.watch && watchers() >= MAX_WATCH) { S.note = '관전 자리(' + MAX_WATCH + '명)가 가득 찼습니다.'; S.noteT = now() + 5; renderLobby(); return; } S.watch = !S.watch; S.joined = false; S.note = null; renderLobby(); pushPresence(true); };
  $('btnEnd').onclick = () => { if (S.watch) { S.watch = false; backToLobby(); return; } if (S.room) { S.room.emit('state', { ph: 'lobby' }).catch(() => { }); S.room.emit('kick', { clear: 1 }).catch(() => { }); } backToLobby(); };
  // 초기화: 새 맵으로 새 판을 바로 시작한다. 학생은 판 번호가 바뀐 것을 보고 따라온다.
  $('btnReset').onclick = () => { if (!M || !M.spect) return; const nb = M.nb, ts = M.ts; center('게임을 초기화하는 중…', 2); setTimeout(() => { startMatch({ id: (Date.now() % 1e9) | 0, seed: (Math.random() * 1e9) | 0, t: 0, nb, ts, tm: makeTeams(ts) }); if (S.room) { S.room.emit('state', stateMsg()).catch(() => { }); S.room.emit('kick', { clear: 1 }).catch(() => { }); } }, 40); };
  // 관리자 모드는 소유자와 편집자만 켤 수 있다. 시작 신호 전송도 플랫폼이 같은 기준으로 막는다.
  $('btnAdmin').onclick = async () => { if (!S.canAdmin && window.RF_ADMIN_LOGIN) S.canAdmin = await RF_ADMIN_LOGIN(); if (!S.canAdmin) { S.note = window.RF_ADMIN_LOGIN ? '비밀번호가 맞지 않습니다.' : '관리자 모드는 이 페이지의 소유자와 편집자만 쓸 수 있습니다.'; S.noteT = now() + 5; } else { S.admin = !S.admin; S.joined = S.watch = false; S.note = null; } renderLobby(); pushPresence(true); };
  $('btnFree').onclick = () => { spec.target = null; show('spechud', false); };
  $('btnAgain').onclick = () => { if (M && M.solo) $('btnSolo').click(); else backToLobby(); };
  $('btnLobby').onclick = () => { if (M && !M.solo && S.hostPlay) { $('btnEnd').onclick(); return; } if (M && !M.solo && !M.over && me && me.alive) return; if (M && !M.solo) { show('result', false); return; } backToLobby(); };
}
// 대기실의 캐릭터 고르기. 고른 번호는 브라우저에 남고 presence로 다른 참가자에게 전해진다.
async function initChars() {
  if (!RM) return; await RM.wait; if (!RM.ready) return;
  let n = null; try { n = localStorage.getItem('rf_ch'); } catch (e) { } S.ch = n != null && RM.chars[n] ? +n : Math.floor(Math.random() * RM.chars.length);
  const box = document.createElement('div'), name = document.createElement('div'), grid = document.createElement('div'); box.id = 'chars'; name.className = 'chn'; name.setAttribute('aria-live', 'polite'); grid.className = 'chg'; box.append(name, grid);
  const pick = i => { S.ch = i; try { localStorage.setItem('rf_ch', i); } catch (e) { } mark(); pushPresence(true); }, mark = () => { name.textContent = '내 캐릭터 · ' + RM.chars[S.ch].name; [...grid.children].forEach((b, i) => b.setAttribute('aria-pressed', i === S.ch)); };
  RM.chars.forEach((c, i) => { const b = document.createElement('button'); b.type = 'button'; b.title = c.name; b.setAttribute('aria-label', c.name); b.style.backgroundPosition = (i % 10) / 9 * 100 + '% ' + (i > 9 ? 100 : 0) + '%'; b.onclick = () => pick(i); grid.append(b); });
  $('joinForm').after(box); mark(); pushPresence(true);
}
async function boot(fn) { if (boot.on) return; boot.on = true; if (RM && RM.busy) { setText('lbStatus', '캐릭터 모델을 받는 중…'); await RM.wait; } setText('lbStatus', '섬을 만드는 중…'); setTimeout(() => { boot.on = false; fn(); }, 40); }

// ---------- 내 캐릭터 ----------
const curW = () => me.cur >= 0 ? me.weapons[me.cur] : null;
const bagWeight = () => { let w = 0; for (const k in me.bag) w += me.bag[k] * (ITEMS[k].wt || 0); return w; };
const magCap = w => Math.round(ITEMS[w.d].mag * (w.atts.mag != null ? 1.34 : 1));
function setCur(s) { if (s >= 0 && !me.weapons[s]) return; if (s !== me.cur) me.fireT = Math.max(me.fireT, s >= 0 ? .35 : .15); me.cur = s; me.reloadT = 0; me.heal = null; me.ads = false; }
function addBag(def, n) { me.bag[def] = (me.bag[def] || 0) + n; if (me.bag[def] <= 0) delete me.bag[def]; }
function dropWeapon(slot) { const w = me.weapons[slot]; if (!w) return; for (const k in w.atts) if (w.atts[k] != null) dropLocal(w.atts[k], 1); dropLocal(w.d, 1, { mag: w.mag }); me.weapons[slot] = null; if (me.cur === slot) me.cur = -1; }
function pickup(it) {
  const d = ITEMS[it.def];
  if (d.cat === 'weapon') {
    const slot = d.slot === 'side' ? 2 : !me.weapons[0] ? 0 : !me.weapons[1] ? 1 : me.cur === 1 ? 1 : 0;
    if (me.weapons[slot]) dropWeapon(slot); me.weapons[slot] = { d: it.def, mag: it.mag != null ? it.mag : d.mag, atts: {} }; if (me.cur < 0 || me.cur === slot) setCur(slot);
  } else if (d.cat === 'vest' || d.cat === 'helm') {
    const c = me[d.cat]; if (c && (c.lvl > d.lvl || (c.lvl === d.lvl && c.dur >= it.n))) { toast('이미 더 좋은 장비를 착용 중입니다'); return; }
    if (c) dropLocal(c.def, Math.ceil(c.dur)); me[d.cat] = { lvl: d.lvl, dur: it.n, def: it.def };
  } else if (d.cat === 'melee') { if (me.melee != null) dropLocal(me.melee, 1); me.melee = it.def; toast(d.k === 'pan' ? '프라이팬 장착 · 등에 메면 뒤에서, 손에 들면(X) 앞에서 오는 총알을 막습니다' : d.name + ' 장착 · X로 꺼내 휘두릅니다'); }
  else if (d.cat === 'pack') { if (me.pack >= d.lvl) { toast('이미 더 좋은 배낭이 있습니다'); return; } if (me.pack) dropLocal(IDX['pack' + me.pack], 1); me.pack = d.lvl; }
  else {
    const take = Math.min(it.n, Math.floor((PACK_CAP[me.pack] - bagWeight()) / d.wt + 1e-6)); if (take <= 0) { toast('가방이 가득 찼습니다'); return; }
    addBag(it.def, take); if (take < it.n) { it.n -= take; beep(660, .05, .04); return; }
  }
  removeItem(it.id, true); beep(660, .05, .04); if (invOpen) drawInv();
}
function nearItems() { const l = []; if (!me || me.state !== 'ground') return l; for (const it of items.values()) { const dx = it.pos.x - me.pos.x, dz = it.pos.z - me.pos.z, d = dx * dx + dz * dz; if (d < 6.2 && Math.abs(it.pos.y - me.pos.y) < 2.2) l.push([d, it]); } l.sort((a, b) => a[0] - b[0]); return l.map(e => e[1]); }
function startReload() { const w = curW(); if (!w || me.reloadT > 0) return; const a = IDX[ITEMS[w.d].ammo]; if (w.mag >= magCap(w)) return; if (!me.bag[a]) { toast('탄약이 없습니다'); return; } me.reloadT = ITEMS[w.d].reload; me.heal = null; me.ads = false; }
function startHeal(def) {
  const d = ITEMS[def]; if (!me.bag[def] || me.state !== 'ground' && me.state !== 'veh') return;
  if (d.cat === 'heal' && me.hp >= d.max) { toast(d.max < 100 ? '체력 75 이상에서는 사용할 수 없습니다' : '체력이 가득합니다'); return; }
  me.heal = { def, t: d.time, total: d.time }; me.reloadT = 0; me.ads = false;
}
function hurtMe(dmg, head, byId, byName, wname, src) {
  if (me.model) me.model.userData.fl = 1;
  if (!me || !me.alive || me.state === 'plane') return;
  const slot = head ? 'helm' : 'vest', ar = me[slot];
  if (ar) { const ab = dmg * ARMOR_RED[ar.lvl]; ar.dur -= ab; dmg -= ab; if (ar.dur <= 0) { me[slot] = null; toast((head ? '헬멧' : '방탄조끼') + '이(가) 파괴되었습니다'); } }
  me.hp -= dmg; $('hurt').style.opacity = '.55'; if (src) { M.dmgDir = Math.atan2(-(src.x - me.pos.x), -(src.z - me.pos.z)); M.dmgT = 1.2; }
  if (me.hp <= 0) { if (me.state !== 'down' && canDown()) goDown(byId, byName, wname); else dieMe(byId, byName, wname); }
}
function dieMe(byId, byName, wname) {
  me.hp = 0; me.alive = false; me.state = 'dead'; me.model.visible = false; leaveVeh();
  const loot = []; for (const w of me.weapons) if (w) loot.push([w.d, 1]); if (me.melee != null) loot.push([me.melee, 1]); if (me.vest) loot.push([me.vest.def, Math.ceil(me.vest.dur)]); if (me.helm) loot.push([me.helm.def, Math.ceil(me.helm.dur)]); if (me.pack) loot.push([IDX['pack' + me.pack], 1]);
  for (const k in me.bag) if (loot.length < 16) loot.push([+k, me.bag[k]]);
  me.deadT = M.t; me.death = { by: byId, bn: byName, w: wname, loot, t: r1(M.t) }; M.watch = byId; feed(byName, me.name, wname);
  const kb = actorById(byId); if (kb && kb.kind === 'bot' && M.host) kb.kills++;
  endScreen(false, aliveCount() + 1, byName ? byName + '의 ' + wname + '에 탈락' : wname + '에 탈락'); pushPresence(true);
}
// 기록판: 이번 판 참가자 전원의 순위, 킬, 생존 시간. 결과 창 안에 그린다.
function bestText() { try { const b = JSON.parse(localStorage.getItem('rf_best') || '{}'); return b.g ? '내 기록 · ' + b.g + '판 · 우승 ' + (b.w | 0) + '회 · 최고 순위 #' + b.r + ' · 최다 ' + (b.k | 0) + '킬' : ''; } catch (e) { return ''; } }
function drawBoard() {
  let el = $('resBoard'); if (!el) { el = document.createElement('div'); el.id = 'resBoard'; el.style.cssText = 'max-height:36vh;overflow:auto;margin:10px 0;text-align:left;font-variant-numeric:tabular-nums;min-width:min(420px,80vw)'; $('resNote').after(el); }
  const l = []; if (me) l.push(me); for (const a of actors.values()) l.push(a); for (const b of bots) if (b) l.push(b);
  l.sort((a, b) => (b.alive - a.alive) || ((b.deadT || 0) - (a.deadT || 0)));
  const t = document.createElement('table'), cell = (tr, s, al) => { const c = document.createElement('td'); c.textContent = s; c.style.cssText = 'padding:3px 8px;border-top:1px solid rgba(255,255,255,.14);text-align:' + (al || 'left'); tr.append(c); return c; }; t.style.cssText = 'width:100%;border-collapse:collapse;font-size:13px';
  const h = t.insertRow(); for (const s of ['순위', '이름', '킬', '생존']) cell(h, s, s === '이름' ? 'left' : 'right').style.color = '#9fb0ad';
  l.forEach((a, i) => { const r = t.insertRow(); if (a === me) r.style.color = '#ffb629'; cell(r, '#' + (i + 1), 'right'); cell(r, a.name + (a === me ? ' (나)' : '') + (M.ts > 1 ? ' · ' + teamLabel(teamOf(a)) : '')); cell(r, a === me ? M.kills : a.kills != null ? a.kills : '–', 'right'); cell(r, a.alive ? '생존 중' : fmtT(Math.max(0, (a.deadT || M.t) - T_PLANE)), 'right'); });
  const p = document.createElement('p'); p.textContent = bestText(); p.style.cssText = 'margin:8px 0 0;font-size:12px;color:#9fb0ad;text-align:center'; el.replaceChildren(t, p);
}
function endScreen(win, rank, why) {
  if (!M.recDone) { M.recDone = true; try { const b = JSON.parse(localStorage.getItem('rf_best') || '{}'); b.g = (b.g | 0) + 1; if (win) b.w = (b.w | 0) + 1; b.k = Math.max(b.k | 0, M.kills); b.r = Math.min(b.r || 999, rank); localStorage.setItem('rf_best', JSON.stringify(b)); } catch (e) { } }
  M.over = true; if (document.pointerLockElement) document.exitPointerLock(); invOpen = mapOpen = false; show('inv', false); show('bigmap', false);
  setText('resTitle', win ? (M.ts > 1 ? '팀 우승!' : '최후의 생존자!') : '탈락'); setText('resRank', '#' + rank + ' / ' + M.total); setText('resInfo', M.kills + '킬 · 생존 ' + fmtT(Math.max(0, M.t - T_PLANE)) + ' · 피해량 ' + Math.round(M.st.dmg) + ' · 명중률 ' + (M.st.shot ? Math.round(Math.min(1, M.st.hit / M.st.shot) * 100) : 0) + '% · 헤드샷 ' + M.st.hs + (why ? ' · ' + why : ''));
  setText('resNote', M.solo ? '' : S.hostPlay ? 'K를 누르면 이 창을 닫고 계속 지켜볼 수 있습니다.' : '관리자가 다음 판을 시작하면 자동으로 참가합니다. K로 기록판을 다시 엽니다.'); show('btnAgain', M.solo); $('btnLobby').textContent = window.PRACTICE ? '처음 화면으로' : M.solo ? '대기실로' : S.hostPlay ? '판 끝내고 대기실로' : '닫고 지켜보기'; show('result', true); drawBoard();
}
function aliveCount() { let n = me && me.alive ? 1 : 0; for (const a of actors.values()) if (a.alive) n++; for (const b of bots) if (b.alive) n++; return n; }
function buildTargets() { const l = []; if (me && me.alive) l.push(me); for (const a of actors.values()) if (a.alive) l.push(a); for (const b of bots) if (b.alive) l.push(b); M.targets = l; }

const fwdOf = (yaw, pitch, out) => (out || new V3()).set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
function castShot(o, d, maxT) {
  let best = rayWorld(W, o, d, maxT), hit = null, head = false, leg = false, pan = false; // 다리에 맞으면 피해가 줄어든다
  const test = a => {
    if (!a.alive || a === me || a.state === 'plane') return; const dx = a.pos.x - o.x, dz = a.pos.z - o.z; if (dx * dx + dz * dz > (best + 2) * (best + 2)) return;
    const h = a.prone ? .45 : a.crouch ? 1.0 : 1.45, w = a.prone ? .75 : .33, p = a.pos; let t = rayBox(o, d, p.x - w, p.y, p.z - w, p.x + w, p.y + h, p.z + w); if (t < best) { best = t; hit = a; head = false; leg = !a.prone && o.y + d.y * t - p.y < h * .42;
      // 프라이팬: 등에 메고 있으면 뒤에서 허리께로 오는 총알을, 손에 들고 있으면 앞에서 몸통으로 오는 총알을 튕겨 낸다.
      const pn = a.gear && a.gear[3], fd = -(d.x * Math.sin(a.yaw) + d.z * Math.cos(a.yaw)), hy = (o.y + d.y * t - p.y) / h; pan = !!pn && !a.prone && (pn === 1 ? fd > .35 && hy > .42 && hy < .8 : fd < -.35 && hy > .5); }
    t = rayBox(o, d, p.x - .2, p.y + h, p.z - .2, p.x + .2, p.y + h + .34, p.z + .2); if (t < best) { best = t; hit = a; head = true; leg = false; pan = false; }
  };
  for (const a of actors.values()) test(a); for (const b of bots) test(b);
  let veh = null; for (const v of vehicles) { if (me && me.veh === v) continue; const p = v.pos, t = rayBox(o, d, p.x - 1.5, p.y, p.z - 1.5, p.x + 1.5, p.y + 1.6, p.z + 1.5); if (t < best) { best = t; hit = null; veh = v; } }
  return { t: best, hit, head, veh, leg: !!hit && leg, pan: !!hit && pan };
}
function registerHit(a, dmg, head, wIdx) {
  if (M.ts > 1 && teamOf(a) === M.team) return; // 팀원에게는 피해가 들어가지 않는다
  M.st.dmg += Math.min(dmg, 100); M.st.hit++; if (head) M.st.hs++;
  const hm = $('hitm'); hm.style.opacity = '1'; hm.style.color = head ? '#ff5a4a' : '#fff'; beep(head ? 1500 : 1100, .04, .05);
  if (a.kind === 'bot' && M.host) damageBot(a, dmg, head, me.id, me.name, wIdx);
  else { M.myHits.push([++M.hitSeq, a.id, Math.round(dmg), wIdx, head ? 1 : 0]); if (M.myHits.length > 12) M.myHits.shift(); }
}
// 넘기: 허리~머리 높이의 장애물 앞에서 점프하면 짚고 넘거나 올라선다. 창틀과 낮은 담도 넘는다.
function tryVault(fx, fz) {
  const p = me.pos, top = d => groundAt(W, p.x + fx * d, p.z + fz * d, p.y + 1.3), hh = Math.max(top(.7), top(1.05)) - p.y;
  if (hh < .55 || hh > 1.8) return false;
  const over = top(1.75) < p.y + hh - .4, L = over ? 1.85 : 1.05, b = new V3(p.x + fx * L, 0, p.z + fz * L); b.y = over ? groundAt(W, b.x, b.z, p.y + .8) : p.y + hh;
  const q = b.clone(); if (resolveXZ(W, q, .3, 1.1) && Math.hypot(q.x - b.x, q.z - b.z) > .05) return false;
  if (rayCols(W, new V3(p.x, p.y + hh + .35, p.z), new V3(fx, 0, fz), L) < L) return false; // 위가 막혀 있으면 못 넘는다
  me.vault = { a: p.clone(), b, t: 0, dur: over ? .5 : .55, arc: over ? p.y + hh + .3 - (p.y + b.y) / 2 : hh * .5 + .15 }; me.ads = false; me.heal = null; noise(.04, .12, 400); return true;
}
function tryFire(first) {
  if (!me.alive || (me.state !== 'ground' && !(me.state === 'veh' && me.pass)) || me.swim || me.vault || me.nade || me.fireT > 0 || invOpen || mapOpen) return;
  const w = curW();
  if (!w) { if (!first) return; const ml = me.melee != null ? ITEMS[me.melee] : null; me.fireT = ml ? ml.cd : .45; me.punchT = .2; const o = eyeOf(me), d = fwdOf(me.yaw, me.pitch), r = castShot(o, d, ml ? ml.reach : 2.2); if (r.hit) registerHit(r.hit, ml ? ml.dmg : 18, false, ml ? me.melee : -4); noise(.05, .08, ml ? 300 : 500); return; }
  const def = ITEMS[w.d]; if ((!def.auto || w.single) && !first) return; if (me.reloadT > 0) return;
  if (w.mag <= 0) { if (first) { beep(200, .04, .05); startReload(); } return; }
  w.mag--; me.fireT = 60 / def.rpm; me.heal = null; M.st.shot += def.pellets || 1;
  const moving = Math.hypot(me.vel.x, me.vel.z) > 1.5, o = camera.position.clone(), f = fwdOf(me.yaw + (me.sw ? me.sw[0] : 0), me.pitch + (me.sw ? me.sw[1] : 0)), right = new V3(Math.cos(me.yaw), 0, -Math.sin(me.yaw)), up = new V3().crossVectors(right, f);
  let sp = def.spread * (me.ads ? .3 : 1) * (me.prone ? .55 : me.crouch ? .8 : 1) * (moving ? 1.5 : 1) * (me.onGround ? 1 : 2.5) + me.bloom; if (w.atts.grip != null) sp *= .8; if (w.atts.scope != null && me.ads) sp *= .8; if (w.atts.rail != null && !me.ads) sp *= .6; if (w.atts.muz === IDX.choke) sp *= .65;
  const tan = Math.tan(sp * Math.PI / 180);
  for (let i = 0; i < (def.pellets || 1); i++) { // 탄은 속도를 갖고 날아가며 중력으로 떨어진다
    const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * tan, d = f.clone().addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([o, o]), new THREE.LineBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: .8 })); l.frustumCulled = false; scene.add(l);
    fx.push({ type: 'bullet', m: l, p: o.clone(), v: d.multiplyScalar(VEL[def.type]), t: 3, dist: 0, def, wd: w.d });
  }
  const end = o.clone().addScaledVector(f, Math.min(def.range, rayWorld(W, o, f, def.range)));
  const quiet = w.atts.muz === IDX.supp; shotSound(me.pos, def, quiet); flash(me, quiet); if (def.cat !== 'melee') shell(me); me.shotSeq++; me.lastShot = [r1(end.x), r1(end.y), r1(end.z)];
  const rc = def.recoil * (me.ads ? .8 : 1) * (w.atts.grip != null ? .75 : 1) * (w.atts.muz === IDX.comp ? .72 : 1) * (w.atts.stock != null ? .88 : 1) * (me.prone ? .6 : me.crouch ? .85 : 1); { const kk = rc * .011; me.pitch = Math.min(1.5, me.pitch + kk); me.rcAcc = (me.rcAcc || 0) + kk; me.burst = (me.burst || 0) + 1; me.yaw += (Math.sin(me.burst * .85 + w.d * 1.7) * .65 + (Math.random() - .5) * .5) * rc * .008; M.shake = Math.max(M.shake || 0, .1 + def.recoil * .05); } me.bloom = Math.min(3, me.bloom + def.recoil * (w.atts.stock != null ? .17 : .25));
  if (M.host) alertBots(me, quiet ? 40 : 150);
  if (w.mag <= 0 && me.bag[IDX[def.ammo]]) startReload();
}
const NADEKEY = { KeyG: 'frag', Digit4: 'frag', KeyT: 'smoke', KeyY: 'fire', KeyU: 'flash' };
function aimNade(kind) { if (!me.alive || me.state !== 'ground' || me.vault) return; if (!me.bag[kind]) { toast(ITEMS[kind].name + '이(가) 없습니다'); return; } me.nade = { kind, t0: M.t }; me.heal = null; if (kind === IDX.frag) beep(900, .03, .04); }
function nadeArc() { // 던질 궤적을 미리 보여 준다
  if (!M.arc) { M.arc = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(40 * 3), 3)), new THREE.LineBasicMaterial({ color: 0xffe08a, transparent: true, opacity: .85, fog: false })); M.arc.frustumCulled = false; scene.add(M.arc); }
  M.arc.visible = !!(me && me.alive && me.nade); if (!M.arc.visible) return;
  const pa = M.arc.geometry.attributes.position, q = eyeOf(me), v = fwdOf(me.yaw, me.pitch + .25).multiplyScalar(19); let n = 0;
  for (; n < 40; n++) { pa.setXYZ(n, q.x, q.y, q.z); if (n && q.y < hAt(W, q.x, q.z) + .1) break; v.y -= 15 * .06; q.addScaledVector(v, .06); }
  M.arc.geometry.setDrawRange(0, Math.min(40, n + 1)); pa.needsUpdate = true;
}
function throwNade(kind) {
  const held = me.nade ? M.t - me.nade.t0 : 0; me.nade = null;
  if (!me.alive || me.state !== 'ground') return; if (!me.bag[kind]) { toast(ITEMS[kind].name + '이(가) 없습니다'); return; } addBag(kind, -1);
  const nk = kind === IDX.smoke ? 0 : kind === IDX.fire ? 1 : kind === IDX.flash ? 2 : -1; // -1: 파쇄 수류탄
  const m = new THREE.Mesh(geo(.18, .22, .18), lam([0x4a6b3a, 0x9aa3ab, 0xd9622b, 0xe8e8f0][nk + 1])), f = fwdOf(me.yaw, me.pitch + .25); m.position.copy(eyeOf(me)); scene.add(m);
  fx.push({ type: 'nade', m, v: f.multiplyScalar(19), t: Math.max(.15, [3.2, 2, 6, 1.8][nk + 1] - (nk < 0 ? held : 0)), nk }); toast(ITEMS[kind].name + ' 투척');
}
// 지역 효과(연막 0, 불 1, 섬광 2, 보급 신호 3): 던진 사람의 presence 목록으로 모두에게 전해지고, 피해는 각자 자기 몫만 계산한다.
function addArea(kind, x, y, z, t0, key, mine, byId, byName) {
  if (mine) { M.mySmokes.push([r1(x), r1(y), r1(z), r1(t0), kind]); if (M.mySmokes.length > 6) M.mySmokes.shift(); }
  if (kind === 0) return addSmoke(x, y, z, t0, key);
  if (M.areas.some(q => q.key === key)) return; const q = { kind, x, y, z, t0, key, by: byId, bn: byName, tick: 0 };
  if (kind === 1) { if (M.t - t0 > 9) return; const g = new THREE.Group(), mat = new THREE.MeshBasicMaterial({ color: 0xff7a1e, transparent: true, opacity: .75, depthWrite: false }); const d = new THREE.Mesh(GEOS.fireD || (GEOS.fireD = new THREE.CylinderGeometry(4.5, 4.5, .12, 20)), mat); g.add(d); for (let i = 0; i < 9; i++) { const c = new THREE.Mesh(GEOS.fireC || (GEOS.fireC = new THREE.ConeGeometry(.55, 1.9, 6)), mat), a = i * 2.4, r = i ? 1.2 + (i % 3) * 1.1 : 0; c.position.set(Math.cos(a) * r, .95, Math.sin(a) * r); g.add(c); } g.position.set(x, y + .1, z); scene.add(g); q.m = g; }
  else if (kind === 2) { if (M.t - t0 > 4) return; const p = new V3(x, y + .5, z); boomFx(p); beep(2400, .5, .06);
    if (me && me.alive && !M.spect) { const e = eyeOf(me), d = p.clone().sub(e), len = d.length(); if (len < 18 && rayWorld(W, e, d.clone().divideScalar(len || 1), len) >= len - .6) M.flashT = M.t + (d.divideScalar(len || 1).dot(fwdOf(me.yaw, me.pitch)) > .15 ? 4 : 1.6) * clamp(1.4 - len / 18, .4, 1); }
    if (M.host) for (const b of bots) if (b.alive && b.pos.distanceTo(p) < 15) { b.target = null; b.nextShot = 4.5; }
    return; }
  else if (kind === 3) { const g = new THREE.Group(), b = new THREE.Mesh(geo(1.6, 1.4, 1.6), lam(0xe08a1e)); b.position.y = .7; g.add(b); const s = new THREE.Mesh(new THREE.CylinderGeometry(.5, .5, 120, 6), new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: .35, depthWrite: false })); s.position.y = 60; g.add(s); scene.add(g); q.m = g; if (M.t - t0 < 3 && !mine) toast(byName + ' 님이 보급 상자를 불렀습니다'); }
  M.areas.push(q);
}
function updateAreas(dt) {
  for (let i = M.areas.length - 1; i >= 0; i--) { const q = M.areas[i], age = M.t - q.t0;
    if (q.kind === 1) { if (age > 9) { scene.remove(q.m); M.areas.splice(i, 1); continue; } q.m.scale.set(1, .8 + .3 * Math.sin(M.t * 14 + i), 1); q.tick -= dt; if (q.tick > 0) continue; q.tick = .5;
      const inF = c => c.alive && (c.state === 'ground' || c.state === 'down') && Math.hypot(c.pos.x - q.x, c.pos.z - q.z) < 4.6 && Math.abs(c.pos.y - q.y) < 2.5;
      if (me && inF(me)) hurtMe(13, false, q.by, q.by === me.id ? null : q.bn, '화염병', null);
      if (M.host) for (const b of bots) if (inF(b)) damageBot(b, 13, false, q.by, q.bn, IDX.fire); }
    else if (q.kind === 3) { const y = Math.max(q.y, q.y + 220 - age * 9); q.m.position.set(q.x, y, q.z); if (y <= q.y && !q.done) { q.done = true; spawnLoot('s' + q.key, new V3(q.x + 1.8, q.y, q.z), [[IDX.lynx, 1], [IDX.a762, 40], [IDX.vest3, 250], [IDX.helm3, 230], [IDX.x3, 1], [IDX.comp, 1], [IDX.aid, 2], [IDX.adren, 1]]); } }
  }
  const fl = $('flashfx'); if (fl) fl.style.opacity = M.flashT > M.t ? Math.min(1, (M.flashT - M.t) / 1.2) : 0;
}
// 가방에서 쓰는 도구: 연료통은 타고 있거나 바로 옆의 차량에 연료를 넣고, 보급 신호기는 그 자리로 보급 상자를 부른다.
function useUtil(k) {
  if (!me.alive || !me.bag[k]) return;
  if (k === IDX.fuel) { const v = me.veh || vehicles.find(v => !v.dead && v.pos.distanceTo(me.pos) < 4.5); if (!v) return toast('차량에 타거나 차량 옆에서 사용하세요'); if (v.fuel > 85) return toast('연료가 충분합니다'); v.fuel = Math.min(100, v.fuel + 60); addBag(k, -1); toast('연료를 채웠습니다'); beep(520, .12, .05); }
  else if (k === IDX.signal) { if (me.state !== 'ground') return; if (rayCols(W, new V3(me.pos.x, me.pos.y + 1.9, me.pos.z), UP, 40) < 40) return toast('하늘이 보이는 곳에서 사용하세요'); addBag(k, -1); const t0 = r1(M.t); addArea(3, r1(me.pos.x), r1(hAt(W, me.pos.x, me.pos.z)), r1(me.pos.z), t0, me.id + '_' + t0, true, me.id, me.name); center('보급 신호기 사용! 25초쯤 뒤 이 자리에 상자가 내려옵니다', 4); pushPresence(true); }
}
// 연막: 20초 동안 시야를 가리고 봇의 시선도 막는다. 다른 접속자에게는 presence로 전달된다.
function addSmoke(x, y, z, t0, key, mine) {
  if (M.smokes.some(q => q.key === key) || M.t - t0 > 20) return;
  const g = new THREE.Group(), mat = new THREE.MeshLambertMaterial({ color: 0xc9ced3, transparent: true, opacity: .96 }), sg = GEOS.smoke || (GEOS.smoke = new THREE.SphereGeometry(1, 8, 6));
  for (let i = 0; i < 9; i++) { const o = new THREE.Mesh(sg, mat), a = i * 2.4; o.position.set(Math.cos(a) * (i ? 3 : 0), 1.6 + (i % 3) * 1.1, Math.sin(a) * (i ? 3 : 0)); o.scale.setScalar(2.6 + (i % 2)); g.add(o); }
  g.position.set(x, y, z); scene.add(g); M.smokes.push({ x, y: y + 2, z, t0, key, m: g });
}
// 입자: 부드러운 점 하나를 색·크기·수명만 바꿔 총구 불꽃, 착탄 먼지, 폭발 연기에 쓴다.
let FXT = null;
function puff(p, col, size, life, o) {
  if (fx.length > 240 || p.distanceToSquared(camera.position) > 250000) return; o = o || {};
  if (!FXT) { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.4, 'rgba(255,255,255,.6)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); FXT = new THREE.CanvasTexture(c); }
  const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: FXT, color: col, transparent: true, opacity: o.a || 1, depthWrite: false, blending: o.add ? THREE.AdditiveBlending : THREE.NormalBlending, fog: !o.add })); m.position.copy(p); m.scale.setScalar(size); scene.add(m);
  fx.push({ type: 'spr', m, t: life, life, s: size, g: o.g || 0, a: o.a || 1, v: o.v || new V3(0, o.vy || 0, 0) });
}
const _mz = new V3();
function flash(a, quiet) { // 총구 불꽃
  if (a === me && me.ads) { _mz.copy(camera.position).addScaledVector(fwdOf(me.yaw, me.pitch, _f), 1.5); _mz.y -= .05; me.kick = 1; }
  else { const u = a.model.userData, d = ITEMS[a.wIdx]; if (!u.gun.visible || !d) return; a.model.updateWorldMatrix(true, true); u.gun.localToWorld(_mz.set(0, .02, -gunEnd(d))); }
  if (a.model) a.model.userData.kick = 1; if (quiet) return; if (a !== me && M.shots && a.pos.distanceToSquared(camera.position) < 32400) { M.shots.push([a.pos.x, a.pos.z, M.t]); if (M.shots.length > 12) M.shots.shift(); } puff(_mz, 0xffd27a, a === me ? .42 : .7, .055, { add: 1 }); puff(_mz, 0xfff4d0, a === me ? .2 : .32, .04, { add: 1 });
}
// 쓰러지는 동작: 탈락하면 바로 사라지지 않고 앞으로 쓰러진 뒤 상자만 남는다.
// ---------- 물리 ----------
// 작은 강체(탄피, 파편, 통·고깔·타이어 소품): 중력, 땅과 벽에서 튕김, 마찰, 비탈 구르기.
// shortcut: 접속자마다 따로 계산하는 꾸밈이라 소품 위치는 화면마다 다를 수 있다, 소품이 엄폐물 구실을 하게 되면 동기화할 것
const _bq = new V3(), _ax = new V3(), _dq = new THREE.Quaternion(), _pm = new THREE.Matrix4(), _one = new V3(1, 1, 1);
function bounceXZ(p, v, r, e) { // 벽에 닿으면 밀어내고 속도를 튕긴다
  _bq.copy(p); if (!resolveXZ(W, _bq, r, r * 2)) return false; const nx = _bq.x - p.x, nz = _bq.z - p.z, n = Math.hypot(nx, nz); p.x = _bq.x; p.z = _bq.z;
  if (n > 1e-5) { const d = (v.x * nx + v.z * nz) / n; if (d < 0) { v.x -= (1 + e) * d * nx / n; v.z -= (1 + e) * d * nz / n; } } return true;
}
function stepBody(b, dt) {
  b.v.y -= 15 * dt; b.p.addScaledVector(b.v, dt); bounceXZ(b.p, b.v, b.r, b.e);
  const g = Math.max(groundAt(W, b.p.x, b.p.z, b.p.y + .3), -1.2) + b.r; let on = false;
  if (b.p.y <= g) { on = true; b.p.y = g; if (b.v.y < -1.6) { b.v.y *= -b.e; b.v.x *= .8; b.v.z *= .8; } else b.v.y = 0; }
  const sp = Math.hypot(b.v.x, b.v.z);
  if (on) { if (b.roll) { const sx = hAt(W, b.p.x + .6, b.p.z) - hAt(W, b.p.x - .6, b.p.z), sz = hAt(W, b.p.x, b.p.z + .6) - hAt(W, b.p.x, b.p.z - .6); if (sp > .05 || Math.abs(sx) + Math.abs(sz) > .45) { b.v.x -= sx * 5 * dt; b.v.z -= sz * 5 * dt; } } const k = Math.exp(-b.f * dt); b.v.x *= k; b.v.z *= k; }
  if (sp > .05) { _ax.set(b.v.z, 0, -b.v.x).normalize(); b.q.premultiply(_dq.setFromAxisAngle(_ax, sp * dt / Math.max(b.r, .1) * (on ? 1 : .5))); }
  b.rest = on && sp < .05 && Math.abs(b.v.y) < .05;
}
const PROPS = [() => [cy(0xb5372e, .3, .3, .88, 0, 0, 0, 0, 0, 0, 1, 1, 8), cy(0x7d241f, .315, .315, .05, 0, .2, 0, 0, 0, 0, 1, 1, 8), cy(0x7d241f, .315, .315, .05, 0, -.2, 0, 0, 0, 0, 1, 1, 8), cy(0x2a2c30, .08, .08, .04, .12, .45, 0)],
  () => [cy(0xe8742a, .04, .2, .6, 0, .02, 0, 0, 0, 0, 1, 1, 8), cy(0xf2f0ea, .1, .14, .14, 0, .05, 0, 0, 0, 0, 1, 1, 8), bx(0xd9622b, .46, .04, .46, 0, -.28, 0)],
  () => [cy(0x141518, .34, .34, .22, 0, 0, 0, 0, 0, 0, 1, 1, 8), cy(0x23252a, .2, .2, .23, 0, 0, 0, 0, 0, 0, 1, 1, 8)],
  () => [bx(0x9a7a50, .7, .7, .7, 0, 0, 0), bx(0x6f5536, .74, .1, .74, 0, .26, 0), bx(0x6f5536, .74, .1, .74, 0, -.26, 0), bx(0x6f5536, .1, .74, .74, .3, 0, 0), bx(0x6f5536, .1, .74, .74, -.3, 0, 0)]];
const PROP_R = [.44, .3, .34, .36], PROP_E = [.3, .25, .5, .15], PROP_F = [1.1, 3.5, .9, 4.5];
function spawnProps(seed) {
  const rnd = mulberry32(seed ^ 0x9e37), list = [[], [], [], []], at = (k, x, z) => { if (hAt(W, x, z) < .2) return; const p = new V3(x, 0, z); if (resolveXZ(W, p.set(x, hAt(W, x, z), z), .5, 1)) return; list[k].push(p); };
  W.vehSpots.forEach((s, i) => { const n = 2 + (i % 3); for (let j = 0; j < n; j++) { const a = rnd() * 6.28, d = 3.2 + rnd() * 4; at([1, 2, 0, 1, 3][(i + j) % 5], s[0] + Math.cos(a) * d, s[1] + Math.sin(a) * d); } });
  for (const t of W.towns) { if (t.gas) for (let j = 0; j < 5; j++) at(j < 3 ? 0 : 2, t.gas[0] + 6.5 + rnd() * 2.5, t.gas[1] - 3 + j * 1.3 + rnd() * .4); for (let j = 0; j < 7; j++) { const a = rnd() * 6.28, d = rnd() * t.R; at(j % 4, t.x + Math.cos(a) * d, t.z + Math.sin(a) * d); } }
  M.props = []; M.propMesh = list.map((l, k) => { const m = new THREE.InstancedMesh(mg('prop' + k, PROPS[k]), vcMat('b'), Math.max(1, l.length)); m.userData.vc = 'b'; m.count = l.length; m.frustumCulled = false; m.castShadow = true; scene.add(m);
    l.forEach((p, i) => { const b = { k, i, p, v: new V3(), q: new THREE.Quaternion().setFromAxisAngle(UP, rnd() * 6.28), r: PROP_R[k], e: PROP_E[k], f: PROP_F[k], roll: k !== 3 && k !== 1, rest: true }; p.y += b.r; M.props.push(b); m.setMatrixAt(i, _pm.compose(p, b.q, _one)); }); return m; });
}
function kick(b, x, z, s, up) { b.v.x += x * s; b.v.z += z * s; b.v.y += up; b.rest = false; }
function updateProps(dt) {
  if (!M.props) return; const cp = camera.position, dirty = [0, 0, 0, 0];
  for (const b of M.props) {
    const dx = b.p.x - cp.x, dz = b.p.z - cp.z; if (dx * dx + dz * dz > 32400) continue;
    for (const v of vehicles) { if (v.dead || !(Math.abs(v.es || 0) > 1.5)) continue; const ex = b.p.x - v.pos.x, ez = b.p.z - v.pos.z, d2 = ex * ex + ez * ez; if (d2 < 4.4 && Math.abs(b.p.y - v.pos.y) < 2.2) { const d = Math.sqrt(d2) || 1, s = Math.abs(v.es), fx_ = -Math.sin(v.yaw) * Math.sign(v.es), fz = -Math.cos(v.yaw) * Math.sign(v.es); if (b.v.x * fx_ + b.v.z * fz < s) { b.v.x = fx_ * s * 1.05 + ex / d * s * .3; b.v.z = fz * s * 1.05 + ez / d * s * .3; b.v.y = Math.min(7, 1.5 + s * .22); b.rest = false; if (me && me.veh === v && !me.pass) v.speed *= .94; noise(clamp(1 - Math.hypot(dx, dz) / 60, 0, 1) * .12, .08, 700); } } }
    for (const a of M.targets) { if (!a.alive || a.state !== 'ground') continue; const ex = b.p.x - a.pos.x, ez = b.p.z - a.pos.z, d2 = ex * ex + ez * ez; if (d2 < (b.r + .34) * (b.r + .34) && Math.abs(b.p.y - b.r - a.pos.y) < 1.2) { const d = Math.sqrt(d2) || 1; kick(b, ex / d, ez / d, 9 * dt + (b.r + .34 - d) * 6, 0); } }
    if (b.rest) continue; stepBody(b, dt); M.propMesh[b.k].setMatrixAt(b.i, _pm.compose(b.p, b.q, _one)); dirty[b.k] = 1;
  }
  dirty.forEach((d, k) => { if (d) M.propMesh[k].instanceMatrix.needsUpdate = true; });
  for (let i = M.bodies.length - 1; i >= 0; i--) { const b = M.bodies[i]; b.t -= dt; if (!b.rest) stepBody(b, dt); b.m.position.copy(b.p); b.m.quaternion.copy(b.q); if (b.t <= 0) { scene.remove(b.m); M.bodies.splice(i, 1); } }
  for (let i = M.scorch.length - 1; i >= 0; i--) { const s = M.scorch[i]; s.t -= dt; s.m.material.opacity = Math.min(.75, s.t / 8); if (s.t <= 0) { scene.remove(s.m); s.m.material.dispose(); M.scorch.splice(i, 1); } }
}
let SHELLG = null, SHELLM = null, CHUNKG = null, CHUNKM = null;
function addBody(mesh, p, v, r, life) { if (M.bodies.length > 40) return; mesh.position.copy(p); scene.add(mesh); M.bodies.push({ m: mesh, p: p.clone(), v, q: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, 0)), r, e: .45, f: 5, t: life, rest: false }); }
function shell(a) { // 탄피: 총 오른쪽으로 튀어 나가 땅에서 구른다
  if (a.pos.distanceToSquared(camera.position) > 900) return; SHELLG = SHELLG || new THREE.CylinderGeometry(.012, .012, .05, 5); SHELLM = SHELLM || lam(0xd9a441);
  const rx = Math.cos(a.yaw), rz = -Math.sin(a.yaw), e = eyeOf(a); e.x += rx * .28 - Math.sin(a.yaw) * .35; e.z += rz * .28 - Math.cos(a.yaw) * .35; e.y -= .12;
  addBody(new THREE.Mesh(SHELLG, SHELLM), e, new V3(rx * (2 + Math.random()) + (Math.random() - .5), 2.2 + Math.random(), rz * (2 + Math.random()) + (Math.random() - .5)), .03, 1.6);
}
// 폭발: 소품과 파편이 날아가고, 가까이 있으면 나도 밀려난다. 땅에는 그을음이 남는다.
function blast(p) {
  if (M.props) for (const b of M.props) { const d = b.p.distanceTo(p); if (d < 12) { const k = (1 - d / 12) * 16; kick(b, (b.p.x - p.x) / (d || 1), (b.p.z - p.z) / (d || 1), k, k * .55 + 2); } }
  if (p.distanceToSquared(camera.position) < 40000) {
    CHUNKG = CHUNKG || geo(.22, .14, .18); CHUNKM = CHUNKM || lam(0x3a3632);
    for (let i = 0; i < 6; i++) { const a = Math.random() * 6.28, s = 5 + Math.random() * 9; addBody(new THREE.Mesh(CHUNKG, CHUNKM), _bq.set(p.x, p.y + .4, p.z), new V3(Math.cos(a) * s, 6 + Math.random() * 7, Math.sin(a) * s), .1, 3.5); }
    const gy = groundAt(W, p.x, p.z, p.y + .5); if (Math.abs(gy - p.y) < 3 && gy > -.3 && M.scorch.length < 8) { const m = new THREE.Mesh(BLOBG, new THREE.MeshBasicMaterial({ map: makeTextures().blob, color: 0x000000, transparent: true, opacity: .75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 })); m.position.set(p.x, gy + .08, p.z); m.scale.set(4.5, 1, 4.5); scene.add(m); M.scorch.push({ m, t: 45 }); }
  }
  if (me && me.alive && (me.state === 'ground' || me.state === 'down')) { const d = me.pos.distanceTo(p); if (d < 11) { const k = (1 - d / 11) * 11; me.kb.x += (me.pos.x - p.x) / (d || 1) * k; me.kb.z += (me.pos.z - p.z) / (d || 1) * k; if (me.onGround && k > 3 && !me.vault) { me.onGround = false; me.vel.y = k * .45; } } }
}
// 쓰러짐(래그돌): 맞은 방향으로 몸이 밀려 넘어지고, 팔다리는 힘이 풀려 출렁인다. 벽과 땅에 걸린다.
function fall(a, by, big) {
  if (a.state !== 'ground' && a.state !== 'down') { a.model.visible = false; return; }
  const src = by != null ? actorById(by) : null, R = a.rag = { t: 0, o: new V3(), v: new V3(), tilt: 0, w: 0, roll: 0, spin: (Math.random() - .5) * 3, lim: [0, 1, 2, 3].map(() => [0, 0, (Math.random() - .3) * 2.2]) };
  let dx = Math.random() - .5, dz = Math.random() - .5; if (src && src !== a) { dx = a.pos.x - src.pos.x; dz = a.pos.z - src.pos.z; } const n = Math.hypot(dx, dz) || 1, s = big ? 7.5 : 2.4; R.v.set(dx / n * s, big ? 5.5 : 1.6, dz / n * s);
  R.dir = (dx / n * -Math.sin(a.yaw) + dz / n * -Math.cos(a.yaw)) > 0 ? -1 : 1; R.rt = (Math.random() - .5) * .9; // 밀린 쪽이 앞이면 엎어지고, 뒤면 뒤로 넘어간다
  a.fallT = 7; M.fallers.push(a);
}
function updateFallers(dt) {
  for (let i = M.fallers.length - 1; i >= 0; i--) {
    const a = M.fallers[i], u = a.model.userData, R = a.rag; a.fallT -= dt;
    if (a.fallT <= 0 || a.alive) { if (!a.alive) a.model.visible = false; else { a.model.position.copy(a.pos); u.body.rotation.z = 0; } M.fallers.splice(i, 1); continue; }
    R.t += dt; R.v.y -= 15 * dt; R.o.addScaledVector(R.v, dt); _ax.copy(a.pos).add(R.o);
    if (bounceXZ(_ax, R.v, .35, .2)) { R.o.x = _ax.x - a.pos.x; R.o.z = _ax.z - a.pos.z; }
    const g = Math.max(groundAt(W, _ax.x, _ax.z, _ax.y + .5), -1.3); if (_ax.y <= g) { R.o.y = g - a.pos.y; R.v.y = R.v.y < -3 ? -R.v.y * .25 : 0; const k = Math.exp(-7 * dt); R.v.x *= k; R.v.z *= k; R.spin *= k; }
    R.w += ((1.5 * R.dir - R.tilt) * 34 - R.w * 5.5) * dt; R.tilt += R.w * dt; R.roll += (R.rt - R.roll) * Math.min(1, 5 * dt);
    const e = Math.min(1, Math.abs(R.tilt) / 1.5); a.model.position.set(a.pos.x + R.o.x, a.pos.y + R.o.y, a.pos.z + R.o.z); a.model.rotation.y += R.spin * dt;
    u.body.rotation.x = R.tilt; u.body.rotation.z = R.roll * e; u.body.position.y = lerp(u.body.position.y, .2, e * Math.min(1, 10 * dt));
    [u.aL, u.aR, u.lL, u.lR].forEach((j, n) => { const L = R.lim[n]; L[1] += ((L[2] - L[0]) * 30 - L[1] * 4) * dt; L[0] += L[1] * dt; j.rotation.set(n < 2 ? 1.2 * e + L[0] : L[0] * .35, 0, (n % 2 ? -1 : 1) * (.25 + Math.abs(L[0]) * .3) * e); });
    u.kL.rotation.x = -.5 * e * Math.abs(R.lim[2][0]); u.kR.rotation.x = -.5 * e * Math.abs(R.lim[3][0]); u.gun.visible = u.chute.visible = false; if (u.blob) u.blob.visible = false;
  }
}
let ENG = null;
function engineSound() { // 내가 모는 탈것의 엔진 소리: 속도에 따라 높아진다
  const on = me && me.alive && me.state === 'veh' && !me.pass && me.veh, a = AC; if (!on && !ENG) return; if (!a) return;
  if (!ENG) { const o = a.createOscillator(), f = a.createBiquadFilter(), g = a.createGain(); o.type = 'sawtooth'; f.type = 'lowpass'; f.frequency.value = 420; g.gain.value = 0; o.connect(f); f.connect(g); g.connect(a.destination); o.start(); ENG = { o, g }; }
  const v = on ? me.veh : null; ENG.g.gain.setTargetAtTime(v ? (v.vt.boat ? .03 : .04) : 0, a.currentTime, .08); if (v) ENG.o.frequency.setTargetAtTime(42 + Math.abs(v.speed) * 5.5 + (v.thr ? 12 : 0), a.currentTime, .1);
}
function boomFx(p) {
  blast(p);
  M.shake = Math.max(M.shake || 0, clamp(1 - p.distanceTo(camera.position) / 45, 0, 1) * 2.4);
  puff(p, 0xfff0c0, 13, .14, { add: 1 });
  for (let i = 0; i < 6; i++) puff(_mz.set(p.x + (Math.random() - .5) * 3, p.y + .8 + Math.random() * 1.5, p.z + (Math.random() - .5) * 3), i % 2 ? 0xff8a2a : 0xffc04a, 3 + Math.random() * 2, .35 + Math.random() * .25, { add: 1, g: 1.2, vy: 3 });
  for (let i = 0; i < 8; i++) puff(_mz.set(p.x + (Math.random() - .5) * 4, p.y + 1 + Math.random() * 2, p.z + (Math.random() - .5) * 4), i % 2 ? 0x3a3a3a : 0x5c5852, 4 + Math.random() * 3, 1.6 + Math.random() * 1.2, { a: .7, g: 1.6, v: new V3((Math.random() - .5) * 2, 2 + Math.random() * 2.5, (Math.random() - .5) * 2) });
  for (let i = 0; i < 6; i++) puff(p, 0x6a5a44, .5, .7 + Math.random() * .4, { v: new V3((Math.random() - .5) * 16, 7 + Math.random() * 8, (Math.random() - .5) * 16), g: 1 });
  const s = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffa23a, transparent: true, opacity: .8 })); s.position.copy(p); scene.add(s); fx.push({ type: 'boom', m: s, t: .45 });
  noise(Math.pow(clamp(1 - p.distanceTo(camera.position) / 500, 0, 1), 2) * .6, .7, 500);
}
// 포격 구역: 시드와 시간으로만 정해지므로 모든 접속자가 같은 곳에 같은 포탄을 본다. 지붕 아래는 안전하다.
const BZ_T0 = 210, BZ_EVERY = 140, BZ_R = 140, UP = new THREE.Vector3(0, 1, 0);
function bombard() {
  const n = Math.floor((M.t - BZ_T0) / BZ_EVERY), tn = BZ_T0 + n * BZ_EVERY;
  if (n < 0 || M.t - tn > 34) { M.bz = null; return; }
  if (!M.bz || M.bz.n !== n) {
    const z = zoneAt(W, tn); if (z.r < 220) { M.bz = null; return; }
    const a = hash2(n, 11, M.seed) * 6.283, d = Math.sqrt(hash2(n, 12, M.seed)) * z.r * .75;
    M.bz = { n, x: z.x + Math.cos(a) * d, z: z.z + Math.sin(a) * d, k: Math.max(0, Math.ceil((M.t - tn - 4) / .5)) };
    if (M.t - tn < 4) { center('포격 경보! 지도의 붉은 원에서 벗어나거나 건물 안으로 피하세요', 4); beep(440, .4, .08); }
  }
  const b = M.bz;
  if (me && me.alive && !M.spect && Math.hypot(me.pos.x - b.x, me.pos.z - b.z) < BZ_R && M.t - (b.warn || 0) > 5) { b.warn = M.t; toast('포격 구역 안입니다! 건물 안이나 붉은 원 밖으로 피하세요'); }
  while (b.k < 58 && tn + 4 + b.k * .5 <= M.t) {
    const a = hash2(n * 100 + b.k, 13, M.seed) * 6.283, d = Math.sqrt(hash2(n * 100 + b.k, 14, M.seed)) * BZ_R, x = b.x + Math.cos(a) * d, zz = b.z + Math.sin(a) * d, p = new V3(x, hAt(W, x, zz), zz); b.k++;
    if (p.y < -2) continue; boomFx(p);
    const hit = c => { const dd = c.pos.distanceTo(p); return c.alive && dd < 10 && (c.state === 'ground' || c.state === 'veh') && rayCols(W, new V3(c.pos.x, c.pos.y + 1.9, c.pos.z), UP, 14) >= 14 ? (1 - dd / 10) * 110 : 0; };
    if (me) { const dm = hit(me); if (dm > 0) hurtMe(dm, false, null, null, '포격', p); }
    if (M.host) for (const bt of bots) { const dm = hit(bt); if (dm > 0) damageBot(bt, dm, false, null, null, -5); }
  }
}
function explode(p) {
  boomFx(p);
  const dm = a => clamp(1 - a.pos.distanceTo(p) / 9, 0, 1) * 130;
  for (const a of actors.values()) if (a.alive && dm(a) > 1) registerHit(a, dm(a), false, -3); for (const b of bots) if (b.alive && dm(b) > 1) registerHit(b, dm(b), false, -3);
  if (me.alive && dm(me) > 1) hurtMe(dm(me), false, me.id, null, '수류탄', p);
  for (const v of vehicles) if (v.pos.distanceTo(p) < 6) v.dmgMine += 70;
}
function tracer(a, b) {
  const g = new THREE.BufferGeometry().setFromPoints([a, b]), l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: .8 })); l.frustumCulled = false; scene.add(l); fx.push({ type: 'line', m: l, t: .07 });
}
function interact() {
  if (!me || !me.alive) return;
  if (me.state === 'plane') { if (M.t > T_PLANE + 1) jumpOut(); return; }
  if (me.state === 'fall') { me.state = 'chute'; return; }
  if (me.state === 'veh') { if (Math.abs(me.veh.speed) > 12) { toast('속도를 줄여야 내릴 수 있습니다'); return; } const v = me.veh; me.pos.x += Math.cos(v.yaw) * 2.2; me.pos.z -= Math.sin(v.yaw) * 2.2; me.pos.y = hAt(W, me.pos.x, me.pos.z) + .2; if (!me.pass) { v.driver = null; v.speed = 0; } me.veh = null; me.pass = false; me.state = 'ground'; me.onGround = false; return; }
  if (me.state !== 'ground' || downedMate()) return;
  const near = nearItems(); if (near.length) { pickup(near[0]); return; }
  const di = nearDoor(me.pos, 2.1); if (di >= 0) { toggleDoor(di); return; }
  for (const v of vehicles) if (!v.driver && !v.dead && v.pos.distanceTo(me.pos) < 4.5) { v.driver = me.id; v.tpos = null; me.veh = v; me.pass = false; me.state = 'veh'; me.ads = false; me.heal = null; me.reloadT = 0; return; }
  const tv = mateVeh(); if (tv) { me.veh = tv; me.pass = true; me.state = 'veh'; me.ads = false; me.heal = null; toast('팀원 차에 탔습니다 · 타고 있는 동안에도 쏠 수 있습니다'); }
}
// 팀원이 모는 차에는 옆자리에 함께 탈 수 있다.
function mateVeh() { if (M.ts < 2) return null; for (const v of vehicles) { if (!v.driver || v.driver === me.id || v.dead || v.pos.distanceTo(me.pos) > 4.5) continue; const dr = actors.get(v.driver); if (dr && teamOf(dr) === M.team) return v; } return null; }
// 비행기가 마지막으로 땅 위를 지나는 시각: 그때까지 안 내리면 자동으로 내린다.
function planeLast() { const p = W.plane; if (p.last == null) { p.last = T_PLANE + p.dur - .5; for (let k = 1; k > 0; k -= .01) { if (hAt(W, p.sx + p.dx * p.len * k, p.sz + p.dz * p.len * k) > 3) { p.last = T_PLANE + p.dur * Math.max(.05, k - .02); break; } } } return p.last; }
function jumpOut() { me.state = 'fall'; me.vel.set(W.plane.dx * 30, -5, W.plane.dz * 30); center('F: 낙하산 펼치기 · W: 전진', 4); }

function updateMe(dt) {
  if (!me.alive) return;
  const f = (keys.KeyW || S.auto ? 1 : 0) - (keys.KeyS ? 1 : 0), r = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0), fx_ = -Math.sin(me.yaw), fz = -Math.cos(me.yaw), rx = Math.cos(me.yaw), rz = -Math.sin(me.yaw), p = me.pos;
  if (me.state === 'down') me.prone = true; else if (me.state !== 'ground') me.prone = false;
  for (const a of actors.values()) if (a.rv && a.rv[0] === me.id && a.rv[1] > (me.rvSeen[a.id] || 0)) { me.rvSeen[a.id] = a.rv[1]; if (me.state === 'down' && teamOf(a) === M.team) { me.state = 'ground'; me.hp = 10; me.prone = false; me.onGround = true; center('팀원이 살려 주었습니다', 3); } }
  me.lean = lerp(me.lean || 0, me.state === 'ground' ? (keys.KeyE ? 1 : 0) - (keys.KeyQ ? 1 : 0) : 0, 1 - Math.exp(-12 * dt));
  me.fireT -= dt; me.punchT -= dt; me.bloom = Math.max(0, me.bloom - dt * 4);
  if (me.fireT < -.12 && me.rcAcc > 0) { const d = Math.min(me.rcAcc, dt * (.25 + me.rcAcc * 7)); me.pitch -= d * .65; me.rcAcc -= d; if (me.rcAcc <= 0) me.burst = 0; } // 사격을 멈추면 총구가 얼마쯤 제자리로 돌아온다
  if (me.nade) { if (me.state !== 'ground') me.nade = null; else if (me.nade.kind === IDX.frag && M.t - me.nade.t0 > 3.2) { addBag(IDX.frag, -1); me.nade = null; toast('수류탄을 너무 오래 쥐고 있었습니다'); explode(eyeOf(me)); } }
  if (me.state === 'plane') { planePos(M.t, p); if (M.t >= planeLast()) { jumpOut(); toast('섬을 벗어나기 전에 자동으로 낙하했습니다'); } }
  else if (me.state === 'fall' || me.state === 'chute') {
    const ch = me.state === 'chute', k = 1 - Math.exp(-(ch ? 3 : 1.4) * dt), tx = fx_ * f * (ch ? 14 : 32) + rx * r * (ch ? 10 : 18), tz = fz * f * (ch ? 14 : 32) + rz * r * (ch ? 10 : 18);
    me.vel.x += (tx - me.vel.x) * k; me.vel.z += (tz - me.vel.z) * k; me.vel.y += ((ch ? (f > 0 ? -9 : f < 0 ? -4.5 : -7) : (me.pitch < -.7 ? -75 : -50)) - me.vel.y) * k;
    p.addScaledVector(me.vel, dt); p.x = clamp(p.x, -1590, 1590); p.z = clamp(p.z, -1590, 1590);
    const g = Math.max(groundAt(W, p.x, p.z, p.y), -1.3); if (!ch && p.y - g < 100) me.state = 'chute';
    if (p.y <= g) { p.y = g; me.state = 'ground'; me.onGround = true; me.vel.set(0, 0, 0); }
  } else if (me.state === 'veh') {
    if (me.pass) { const v = me.veh; p.set(v.pos.x + Math.cos(v.yaw) * .6, v.pos.y, v.pos.z - Math.sin(v.yaw) * .6); if (mouseL && locked) tryFire(false); if (me.reloadT > 0) { me.reloadT -= dt; if (me.reloadT <= 0) { const w = curW(); if (w) { const a = IDX[ITEMS[w.d].ammo], take = Math.min(magCap(w) - w.mag, me.bag[a] || 0); w.mag += take; addBag(a, -take); } } } } else {
    // Space 손브레이크(급히 서고 더 꺾인다), Shift 가속(더 빠르지만 연료를 많이 쓴다)
    const v = me.veh, ff = v.fuel > 0 ? f : 0, hb = !!keys.Space, boat = !!v.vt.boat, air = (v.air || 0) > .12, bo = keys.ShiftLeft && ff > 0 && !boat, s0 = Math.sin(v.yaw), c0 = Math.cos(v.yaw), sp0 = v.speed;
    let acc = air ? 0 : hb ? -Math.sign(v.speed) * 24 : ff > 0 ? v.vt.acc * (bo ? 1.35 : 1) : ff < 0 ? -12 : -Math.sign(v.speed) * 5, top = boat ? v.vt.max : hAt(W, v.pos.x, v.pos.z) < -.6 ? 3 : v.vt.max * (W.noGrass(v.pos.x, v.pos.z) ? 1.15 : 1) * (bo ? 1.22 : 1);
    if (!boat && !air) { const sl = (hAt(W, v.pos.x - s0 * 1.5, v.pos.z - c0 * 1.5) - hAt(W, v.pos.x + s0 * 1.5, v.pos.z + c0 * 1.5)) / 3; acc -= sl * 9; top *= 1 + clamp(-sl, -.3, .5) * .5; } // 비탈: 오르막은 느려지고 내리막은 빨라진다
    v.speed = clamp(v.speed + acc * dt, -9, Math.max(top, air ? v.speed : 0)); if ((!ff || hb) && Math.abs(v.speed) < .4 && !air) v.speed = 0; v.thr = ff > 0;
    v.fuel = Math.max(0, v.fuel - Math.abs(v.speed) * dt * .035 * (bo ? 2.4 : 1));
    if (Math.abs(v.speed) > 7 && !air && (v.dT = (v.dT || 0) - dt) <= 0) { v.dT = .08; const sg = Math.sign(v.speed); puff(_mz.set(v.pos.x + Math.sin(v.yaw) * 1.9 * sg, v.pos.y + .35, v.pos.z + Math.cos(v.yaw) * 1.9 * sg), boat ? 0xffffff : W.noGrass(v.pos.x, v.pos.z) ? 0x9c9c9a : 0xb3a47e, boat ? 1.5 : 1.1, .8, { g: 2.2, a: boat ? .6 : .4, vy: .7 }); } // shortcut: 연료는 접속자마다 따로 센다, 차량을 여럿이 번갈아 타는 일이 중요해지면 동기화할 것
    // 조향과 미끄러짐: 차가 돌아도 속도 방향은 곧바로 따라오지 않는다. 손브레이크를 당기면 접지력이 떨어져 뒤가 흐른다.
    const yr = air ? 0 : r * v.vt.turn * (hb ? 1.5 : 1) * clamp(v.speed / 7, -1, 1), grip = air ? 0 : hb ? 2.2 : boat ? 3 : W.noGrass(v.pos.x, v.pos.z) ? 9 : 6.5; v.yaw -= yr * dt;
    v.slip = clamp(((v.slip || 0) - v.speed * yr * dt * (hb ? .7 : .35)) * Math.exp(-grip * dt), -Math.abs(v.speed), Math.abs(v.speed)); v.steer = lerp(v.steer || 0, -r * .5, Math.min(1, 10 * dt));
    v.lp = clamp((v.speed - sp0) / dt * .006, -.09, .09); v.lr = clamp(v.speed * yr * .004 - v.slip * .008, -.12, .12); // 가속하면 앞이 들리고, 돌면 바깥으로 기운다
    if (Math.abs(v.slip) > 3.5 && !air && !boat && (v.kT = (v.kT || 0) - dt) <= 0) { v.kT = .05; puff(_mz.set(v.pos.x + Math.sin(v.yaw) * 1.4, v.pos.y + .2, v.pos.z + Math.cos(v.yaw) * 1.4), 0xd8d4cc, 1.3, .9, { g: 2.4, a: .35, vy: .5 }); }
    const sy = Math.sin(v.yaw), cyw = Math.cos(v.yaw), q = new V3(v.pos.x + (-sy * v.speed + cyw * v.slip) * dt, v.pos.y, v.pos.z + (-cyw * v.speed - sy * v.slip) * dt), bx = q.x, bz = q.z;
    if (resolveXZ(W, q, 1.3, 1.6) && Math.hypot(q.x - bx, q.z - bz) > .02) { if (Math.abs(v.speed) > 14) { v.dmgMine += (Math.abs(v.speed) - 14) * 3; hurtMe((Math.abs(v.speed) - 14) * 2, false, me.id, null, '충돌', null); } if (Math.abs(v.speed) > 6) { M.shake = Math.max(M.shake, Math.abs(v.speed) * .06); noise(.25, .15, 300); } v.speed *= -.25; v.slip *= .3; }
    for (const o of vehicles) { if (o === v) continue; const ex = q.x - o.pos.x, ez = q.z - o.pos.z, d = Math.hypot(ex, ez); if (d < 2.7 && d > .01 && Math.abs(o.pos.y - q.y) < 2) { q.x = o.pos.x + ex / d * 2.7; q.z = o.pos.z + ez / d * 2.7; if (Math.abs(v.speed) > 4) { if (Math.abs(v.speed) > 12) { v.dmgMine += (Math.abs(v.speed) - 12) * 3; o.dmgMine += (Math.abs(v.speed) - 12) * 3; } noise(.25, .15, 300); v.speed *= -.2; v.slip *= .3; } } } // 다른 차와 부딪힘
    q.x = clamp(q.x, -1585, 1585); q.z = clamp(q.z, -1585, 1585);
    if (boat) { if (hAt(W, q.x, q.z) > -.55) { q.x = v.pos.x; q.z = v.pos.z; v.speed *= -.2; } q.y = -.25; } else {
      // 수직 운동: 땅이 차보다 빨리 꺼지면 공중에 뜬다(언덕 점프). 세게 떨어지면 차와 사람이 다친다.
      const gy = Math.max(hAt(W, q.x, q.z), -1), vy0 = (v.vy || 0) - 18 * dt, yb = v.pos.y + vy0 * dt;
      if (yb > gy + .03) { q.y = yb; v.vy = vy0; v.air = (v.air || 0) + dt; }
      else { const gv = clamp((gy - v.pos.y) / dt, -25, Math.abs(v.speed) * .45); if ((v.air || 0) > .25) { const imp = gv - vy0; v.sq = clamp(imp * .012, 0, .2); if (imp > 6) { M.shake = Math.max(M.shake, imp * .08); noise(.3, .2, 240); for (let i = 0; i < 4; i++) puff(_mz.set(q.x + (Math.random() - .5) * 2.5, gy + .3, q.z + (Math.random() - .5) * 2.5), 0xb3a47e, 1.6, .9, { g: 2.2, a: .4, vy: .6 }); } if (imp > 12) { v.dmgMine += (imp - 12) * 5; hurtMe((imp - 12) * 2.5, false, me.id, null, '충돌', null); } } q.y = gy; v.vy = gv; v.air = 0; }
    }
    v.pos.copy(q); if (me.alive) p.copy(q);
    if (Math.abs(v.speed) > 8) { const t = now(); for (const a of M.targets) if (a !== me && a.alive && a.state === 'ground' && a.pos.distanceTo(q) < 2.2 && t - (a.ranT || 0) > .8) { a.ranT = t; registerHit(a, Math.abs(v.speed) * 3.5, false, -2); } }
    }
  } else if (me.state === 'down') { // 기절: 기어갈 수만 있고, 출혈로 체력이 줄어든다. 쓰러질 때마다 더 빨리 줄어든다.
    const n = Math.hypot(f, r) || 1; p.x = clamp(p.x + (fx_ * f + rx * r) / n * .9 * dt, -1590, 1590); p.z = clamp(p.z + (fz * f + rz * r) / n * .9 * dt, -1590, 1590); resolveXZ(W, p, .38, .6); p.y = Math.max(groundAt(W, p.x, p.z, p.y + .3), -1.3);
    me.hp -= dt * 1.67 * me.downs; if (me.hp <= 0 || !canDown()) dieMe(me.downBy.by, me.downBy.bn, me.downBy.w);
  } else if (me.state === 'ground') {
    const hg = hAt(W, p.x, p.z); me.swim = hg < -1.25; if (me.swim) me.prone = false; me.crouch = !!keys.KeyC && !me.swim && !me.prone;
    let sp = me.swim ? 2.6 : me.prone ? 1.1 : me.crouch ? 2.4 : ((keys.ShiftLeft || S.auto) && f > 0 && !me.ads) ? 6.6 : 4.3; if (me.boost > 50) sp *= 1.06; if (me.heal) sp = Math.min(sp, 2.2); if (me.ads) sp = Math.min(sp, 3);
    if (me.vault) { const v = me.vault; v.t += dt / v.dur; const k = Math.min(1, v.t), e = k * k * (3 - 2 * k); p.lerpVectors(v.a, v.b, e); p.y += Math.sin(k * Math.PI) * v.arc; me.vel.set(0, 0, 0); if (k >= 1) { me.vault = null; me.onGround = true; } } else {
    const n = Math.hypot(f, r) || 1, k = 1 - Math.exp(-12 * dt); me.vel.x += ((fx_ * f + rx * r) / n * sp - me.vel.x) * k; me.vel.z += ((fz * f + rz * r) / n * sp - me.vel.z) * k;
    p.x = clamp(p.x + (me.vel.x + me.kb.x) * dt, -1590, 1590); p.z = clamp(p.z + (me.vel.z + me.kb.z) * dt, -1590, 1590); me.kb.multiplyScalar(Math.exp(-3.5 * dt)); resolveXZ(W, p, .38, me.prone ? .6 : me.crouch ? 1.2 : 1.75);
    const g = Math.max(groundAt(W, p.x, p.z, p.y), -1.3);
    if (me.onGround) { if (keys.Space && !me.swim && !me.crouch && !me.prone) { if (!tryVault(fx_, fz)) { me.vel.y = 5.3; me.onGround = false; } } else if (p.y - g > .6) { me.onGround = false; me.vel.y = 0; } else p.y = g; }
    if (!me.onGround) { me.vel.y -= 15 * dt; p.y += me.vel.y * dt; if (p.y <= g) { if (me.vel.y < -14 && !me.swim) hurtMe((-me.vel.y - 14) * 6, false, me.id, null, '추락', null); if (me.vel.y < -6 && !me.swim) puff(p, 0xb3a47e, .9, .5, { g: 2, a: .4, vy: .4 }); p.y = g; me.vel.y = 0; me.onGround = true; } }
    }
    // 조준경 흔들림: 3배율 이상에서 숨(Shift)을 참으면 잠깐 멎는다. 오래 참으면 숨이 차서 더 흔들린다.
    { const zz = zoomOf(); if (me.breath == null) me.breath = 1; const hold = me.ads && zz >= 3 && keys.ShiftLeft && me.breath > 0 && !me.gasp;
      if (hold) { me.breath -= dt / 5; if (me.breath <= 0) me.gasp = true; } else { me.breath = Math.min(1, me.breath + dt / 7); if (me.breath > .4) me.gasp = false; }
      const sa = me.ads && zz >= 3 ? (hold ? .1 : me.gasp ? 1.7 : 1) * (me.prone ? .45 : me.crouch ? .75 : 1) : 0; me.hold = hold; me.sw = [(Math.sin(M.t * 1.3) * .0042 + Math.sin(M.t * 2.9) * .0014) * sa, Math.cos(M.t * .9) * .0034 * sa]; }
    // 내 총에 맞는 탄약은 지나가면 저절로 줍는다(내가 버린 것은 빼고).
    if ((me.apT = (me.apT || 0) - dt) <= 0) { me.apT = .3; for (const it of nearItems()) { const d = ITEMS[it.def]; if (d.cat === 'ammo' && it.id[0] !== 'L' && me.weapons.some(w => w && IDX[ITEMS[w.d].ammo] === it.def) && PACK_CAP[me.pack] - bagWeight() >= d.wt && it.pos.distanceToSquared(p) < 3) { pickup(it); break; } } }
    if (mouseL && locked) tryFire(false);
    const dn = downedMate(); if (dn && keys.KeyF) { me.rvT = (me.rvT || 0) + dt; if (me.rvT >= 6) { me.rvT = 0; me.rvSeq = (me.rvSeq || 0) + 1; me.rv = [dn.id, me.rvSeq]; toast(dn.name + ' 소생 완료'); pushPresence(true); } } else me.rvT = 0;
    if (me.reloadT > 0) { me.reloadT -= dt; if (me.reloadT <= 0) { const w = curW(); if (w) { const a = IDX[ITEMS[w.d].ammo], take = Math.min(magCap(w) - w.mag, me.bag[a] || 0); w.mag += take; addBag(a, -take); } } }
  }
  if (me.heal) { me.heal.t -= dt; if (me.heal.t <= 0) { const d = ITEMS[me.heal.def]; if (me.bag[d.i]) { addBag(d.i, -1); if (d.cat === 'heal') me.hp = Math.min(d.max, d.set ? d.heal : me.hp + d.heal); else me.boost = Math.min(100, me.boost + d.boost); } me.heal = null; } }
  if (me.boost > 0) { me.boost = Math.max(0, me.boost - dt * .55); me.hp = Math.min(100, me.hp + dt * .7); }
  const z = M.zone; M.outside = me.state !== 'plane' && Math.hypot(p.x - z.x, p.z - z.z) > z.r;
  if (M.outside && me.alive) { me.hp -= z.dmg * (1 + clamp((Math.hypot(p.x - z.x, p.z - z.z) - z.r) / 200, 0, 1)) * dt; if ((me.windT = (me.windT || 0) - dt) <= 0) { me.windT = 1.1; noise(.045, .9, 260); } if (me.hp <= 0) dieMe(null, null, '폭풍'); }
  const w = me.alive && me.state !== 'down' ? curW() : null; me.wIdx = w ? w.d : -1; me.gear = [me.helm ? me.helm.lvl : 0, me.vest ? me.vest.lvl : 0, me.pack, me.melee === IDX.pan ? (me.cur < 0 && me.state === 'ground' ? 2 : 1) : 0];
}
const zoomLv = z => z >= 8 ? [8, 4, 2] : z >= 6 ? [6, 3] : z >= 3 ? [3, 1.5] : [z];
function zoomOf() { const w = curW(); if (!w || !me.ads) return 1; const d = ITEMS[w.d]; if (w.atts.scope == null) return d.zoom || 1.3; const l = zoomLv(ITEMS[w.atts.scope].zoom); return l[(w.zi || 0) % l.length]; }

function watchList() { return [...actors.values(), ...bots].filter(a => a.alive).sort((a, b) => (teamOf(b) === M.team) - (teamOf(a) === M.team)); }
function watchTarget() { let a = actorById(M.watch); if (!a || a === me || !a.alive) { a = watchList()[0]; M.watch = a ? a.id : null; } return a; }

// 조준 시점의 총: 배율 조준경이 아닐 때 화면 아래에 내 총과 두 손이 보이고, 쏘면 뒤로 튄다.
let fpGun = null;
const FPARMS = [sp(0x2b2d30, .042, 0, -.07, .045, .8, 1.25, 1), cy(0x3b4252, .036, .046, .44, .075, -.3, .06, -.1, 0, .32, 1, 1, 10), sp(0x2b2d30, .042, 0, -.035, -.3, 1.05, .8, 1.3), cy(0x3b4252, .036, .046, .44, -.11, -.25, -.27, -.1, 0, -.5, 1, 1, 10)];
function fpUpdate(on, dt) {
  if (!fpGun) { fpGun = vmesh(gunGeo(0), 'b'); fpGun.castShadow = false; fpGun.userData.gw = -1; }
  if (fpGun.parent !== camera) camera.add(fpGun);
  const w = on ? curW() : null; fpGun.visible = !!w; if (!w) return;
  if (fpGun.userData.gw !== w.d) { fpGun.userData.gw = w.d; const cd = core(ITEMS[w.d]), ci = me.model.userData.core, cg = cd && ci != null, fk = 'fp' + w.d + (cg ? '_' + ci : ''), g = fpGun.geometry = cg ? MG[fk] || (MG[fk] = RM.join([[RM.gun(ITEMS[w.d].k, true)], [RM.hand('r', ci)]].concat(cd.grip ? [[RM.hand('l', ci), 0, 0, cd.grip]] : []))) : mg(fk, () => gunParts(ITEMS[w.d]).concat(ITEMS[w.d].slot === 'side' ? FPARMS.slice(0, 2) : FPARMS)); setVc(fpGun, cg ? 'c' : 'b'); if (!g.boundingBox) { const gg = gunGeo(w.d, true); gg.computeBoundingBox(); g.userData.top = gg.boundingBox.max.y; } fpGun.userData.top = g.userData.top; }
  const k = me.kick = Math.max(0, (me.kick || 0) - dt * 9), mv = Math.min(1, Math.hypot(me.vel.x, me.vel.z) / 4);
  fpGun.position.set(Math.sin(M.t * 7) * .004 * mv, -fpGun.userData.top - .014 + Math.abs(Math.cos(M.t * 7)) * .005 * mv - k * .004, -.62 + k * .045); fpGun.rotation.x = k * .035;
}
// ---------- 카메라 ----------
const _f = new V3(), _e = new V3(), _o = new V3();
function placeCam(a, yaw, pitch, dist, fpp) {
  _e.set(a.pos.x, a.pos.y + (a.prone ? .5 : a.crouch ? 1.15 : 1.6), a.pos.z); fwdOf(yaw, pitch, _f); camera.rotation.set(pitch, yaw, 0, 'YXZ');
  if (fpp) { camera.position.copy(_e).addScaledVector(_f, .15); return; }
  _o.copy(_f).multiplyScalar(-dist); _o.x += Math.cos(yaw) * .72; _o.z -= Math.sin(yaw) * .72; _o.y += .25; const len = _o.length(); _o.divideScalar(len);
  const t = Math.min(len, rayWorld(W, _e, _o, len) - .25); camera.position.copy(_e).addScaledVector(_o, Math.max(.3, t));
  const h = hAt(W, camera.position.x, camera.position.z) + .3; if (camera.position.y < h) camera.position.y = h;
}
function updateCamera(dt) {
  let fov = BASE_FOV;
  if (M.spect) {
    const a = spec.target && (actors.get(spec.target) || bots.find(b => b.id === spec.target));
    if (a && a.alive) { placeCam(a, a.yaw, a.pitch || 0, a.state === 'plane' ? 40 : a.state === 'veh' ? 8 : a.state === 'ground' ? 3.6 : 7, false); fov = a.fov || BASE_FOV; spec.pos.copy(camera.position); spec.yaw = a.yaw; spec.pitch = a.pitch || 0; /* 자유 시점으로 바꾸거나 탈락하면 그 자리에서 이어 본다 */ }
    else {
      const sp = (keys.ShiftLeft ? 220 : 60) * dt, f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), r = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0); fwdOf(spec.yaw, spec.pitch, _f);
      spec.pos.addScaledVector(_f, f * sp); spec.pos.x += Math.cos(spec.yaw) * r * sp; spec.pos.z -= Math.sin(spec.yaw) * r * sp; spec.pos.y += ((keys.Space ? 1 : 0) - (keys.KeyC ? 1 : 0)) * sp;
      spec.pos.y = Math.max(spec.pos.y, hAt(W, spec.pos.x, spec.pos.z) + 2); camera.position.copy(spec.pos); camera.rotation.set(spec.pitch, spec.yaw, 0, 'YXZ');
    }
  } else if (!me.alive) { // 탈락 후에는 살아 있는 다른 참가자를 따라가며 본다
    fpUpdate(false, dt); const a = watchTarget(); if (a) placeCam(a, a.yaw, a.pitch || 0, a.state === 'plane' ? 40 : a.state === 'ground' ? 3.6 : 7, false); show('scope', false);
  } else {
    const z = zoomOf(), fpp = me.ads && me.state === 'ground', fl = M.fl || (M.fl = [0, 0]), sw = me.sw || [0, 0]; fov = BASE_FOV / z + (me.state === 'ground' && !me.ads && Math.hypot(me.vel.x, me.vel.z) > 5.5 ? 5 : 0);
    if (!keys.AltLeft || fpp) { const q = Math.exp(-dt * 10); fl[0] *= q; fl[1] *= q; }
    placeCam(me, me.yaw + fl[0] + sw[0], clamp(me.pitch + fl[1] + sw[1], -1.5, 1.5), me.state === 'plane' ? 42 : me.state === 'veh' ? 8.5 : me.state === 'ground' ? 3.6 : 7, fpp);
    me.model.visible = me.alive && !fpp && me.state !== 'plane'; show('scope', fpp && z >= 3); fpUpdate(fpp && z < 3, dt);
    if (Math.abs(me.lean) > .01) { camera.position.x += Math.cos(me.yaw) * me.lean * .45; camera.position.z -= Math.sin(me.yaw) * me.lean * .45; camera.rotation.z = -me.lean * .1; }
  }
  if (M.shake > .002) { camera.rotation.x += (Math.random() - .5) * .014 * M.shake; camera.rotation.y += (Math.random() - .5) * .014 * M.shake; M.shake *= Math.exp(-dt * 9); } // 사격·폭발의 흔들림
  if (Math.abs(camera.fov - fov) > .05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 14); camera.updateProjectionMatrix(); }
}

// ---------- 프레임 ----------
function frame() {
  requestAnimationFrame(frame); if (!M || !W) return;
  const t = now(), raw = t - lastFrame, dt = Math.min(.05, raw); lastFrame = t; M.t = t - M.t0; M.zone = zoneAt(W, M.t); buildTargets();
  if (me) updateMe(dt); if (M.host) updateBots(dt);
  // 원격 플레이어와 봇 보간
  const k = 1 - Math.exp(-12 * dt);
  for (const a of actors.values()) { if (!a.alive) continue; const ox = a.pos.x, oz = a.pos.z; a.pos.lerp(a.tpos, k); if (a.tyaw != null) { let d = a.tyaw - a.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); a.yaw += d * k; } a.spd = lerp(a.spd, Math.hypot(a.pos.x - ox, a.pos.z - oz) / dt, .2); a.model.visible = a.state !== 'plane'; footstep(a, dt); if (a.tag) a.tag.visible = a.id !== spec.target; animHuman(a, dt, a.spd); }
  for (const b of bots) { if (!b.alive) continue; if (!M.host) { const ox = b.pos.x, oz = b.pos.z; b.pos.lerp(b.tpos, k); let d = b.tyaw - b.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); b.yaw += d * k; b.spd = lerp(b.spd, Math.hypot(b.pos.x - ox, b.pos.z - oz) / dt, .2); } b.model.visible = b.state !== 'plane' && b.pos.distanceToSquared(camera.position) < Math.min(640000, scene.fog.far ** 2); if (b.model.visible) { animHuman(b, dt, b.spd); footstep(b, dt); } }
  if (me && me.alive) { animHuman(me, dt, me.state === 'ground' ? Math.hypot(me.vel.x, me.vel.z) : 0); }
  for (const v of vehicles) {
    if (!v.dead) { let h = v.vt.hp - v.dmgMine; for (const k in v.dmgBy) h -= v.dmgBy[k]; v.hp = h; if (h <= 0) { v.dead = true; v.speed = 0; boomFx(new V3(v.pos.x, v.pos.y + 1, v.pos.z)); { const bp = v.pos; if (me && me.alive && me.veh !== v) { const d = me.pos.distanceTo(bp); if (d < 8) hurtMe((1 - d / 8) * 100, false, null, null, '차량 폭발', bp); } if (M.host) for (const b of bots) { const d = b.pos.distanceTo(bp); if (b.alive && d < 8) damageBot(b, (1 - d / 8) * 100, false, null, null, -5); } } v.mesh.userData.vc = 0; v.mesh.material = lam(0x1a1a1a); for (const wm of v.mesh.userData.wh) { wm.userData.vc = 0; wm.material = v.mesh.material; } if (!v.vt.boat) { v.vy = 8.5; v.fz = (v.id % 2 ? 1 : -1) * (2.2 + (v.id % 3) * .5); } if (me && me.veh === v) { me.veh = null; me.pass = false; v.driver = null; me.state = 'ground'; me.onGround = false; hurtMe(150, false, null, null, '차량 폭발', null); } } }
    if (v.tpos && v.driver && (!me || me.veh !== v || me.pass)) { v.pos.lerp(v.tpos, k); let d = v.tyaw - v.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); v.yaw += d * k; } const s = Math.sin(v.yaw), c = Math.cos(v.yaw), u = v.mesh.userData, loc = me && me.veh === v && !me.pass, gy = v.vt.boat ? -.25 : Math.max(hAt(W, v.pos.x, v.pos.z), -1);
    if (v.px != null && dt > 0) v.es = lerp(v.es || 0, ((v.pos.x - v.px) * -s + (v.pos.z - v.pz) * -c) / dt, .3); v.px = v.pos.x; v.pz = v.pos.z; // 화면에서 본 전진 속도(바퀴와 소품 충돌에 쓴다)
    if (v.dead && v.vy != null) { v.vy -= 18 * dt; v.pos.y += v.vy * dt; v.mesh.rotation.z += v.fz * dt; v.mesh.rotation.x += v.fz * .4 * dt; if (v.pos.y <= gy) { v.pos.y = gy + (Math.abs(Math.sin(v.mesh.rotation.z)) > .6 ? .7 : 0); v.vy = null; puff(v.pos, 0x5c5852, 4, 1.4, { g: 1.6, a: .6, vy: 1.5 }); } } // 터진 차는 튀어 올라 뒤집힌다
    else if (!v.dead) {
      if (!loc) { v.lp = v.lr = 0; v.steer = 0; }
      v.sp = lerp(v.sp || 0, v.lp || 0, Math.min(1, 6 * dt)); v.sr = lerp(v.sr || 0, v.lr || 0, Math.min(1, 6 * dt)); v.sq = (v.sq || 0) * Math.exp(-6 * dt);
      if (v.vt.boat) { v.mesh.rotation.x = Math.sin(M.t * 1.7 + v.id) * .03 + v.sp * 1.2; v.mesh.rotation.z = Math.sin(M.t * 1.1 + v.id) * .03 + v.sr * 1.6; }
      else if (v.pos.y < gy + .3) { const k = Math.min(1, 12 * dt); v.mesh.rotation.x = lerp(v.mesh.rotation.x, Math.atan2(hAt(W, v.pos.x - s * 1.5, v.pos.z - c * 1.5) - hAt(W, v.pos.x + s * 1.5, v.pos.z + c * 1.5), 3) + v.sp, k); v.mesh.rotation.z = lerp(v.mesh.rotation.z, Math.atan2(hAt(W, v.pos.x + c * .9, v.pos.z - s * .9) - hAt(W, v.pos.x - c * .9, v.pos.z + s * .9), 1.8) + v.sr, k); }
      else v.mesh.rotation.x -= dt * .25; // 공중에서는 앞이 서서히 숙여진다
    }
    v.mesh.position.set(v.pos.x, v.pos.y - (v.sq || 0), v.pos.z); v.mesh.rotation.y = v.yaw;
    const nearV = v.pos.distanceToSquared(camera.position) < 19600; // 먼 차는 바퀴와 그림자를 그리지 않는다(드로 콜 절약)
    for (const wm of u.wh) { wm.visible = nearV; wm.rotation.x -= (v.es || 0) * dt / wm.userData.r; if (wm.userData.fr) wm.rotation.y = v.steer || 0; }
    if (u.sh) { u.sh.visible = nearV && !Q.hi && !v.dead; u.sh.position.y = .1 - Math.max(0, v.pos.y - gy); }
    if (LAMPS[v.vt.k] && (v.driver != null) !== !!u.lamp) { if (v.driver != null && !v.dead) { if (!FXT) puff(v.pos, 0, 0, 0); u.lamp = [-1, 1].map(sx => { const L = LAMPS[v.vt.k], sm = new THREE.Sprite(new THREE.SpriteMaterial({ map: FXT, color: 0xfff1c4, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); sm.position.set(L[0] * sx, L[1], L[2]); sm.scale.setScalar(M.wx && M.wx.dc ? 1.5 : .8); v.mesh.add(sm); return sm; }); } else if (u.lamp) { for (const sm of u.lamp) { v.mesh.remove(sm); sm.material.dispose(); } u.lamp = null; } } }
  // 수송기, 폭풍 벽, 보급
  spinProps(M.plane,M.t);
  planePos(M.t, M.plane.position); M.plane.visible = M.t < T_PLANE + W.plane.dur + 6; if (M.t > T_PLANE + W.plane.dur) M.plane.position.addScaledVector(new V3(W.plane.dx, 0, W.plane.dz), (M.t - T_PLANE - W.plane.dur) * 70);
  const z = M.zone; M.wallU.t.value = M.t; M.wall.position.set(z.x, 100, z.z); M.wall.scale.set(Math.max(z.r, .1), 1, Math.max(z.r, .1)); M.wall.visible = z.r > 1;
  W.drops.forEach((d, i) => { if (M.t < d.t) return; const g = M.dropMesh[i], y = Math.max(d.y, d.y + 260 - (M.t - d.t) * 9); g.visible = true; g.position.set(d.x, y, d.z); if (!M.drops[i]) { M.drops[i] = true; center('보급품 투하! 지도에서 빨간 표시를 확인하세요', 4); } if (y <= d.y && M.drops[i] !== 2) { M.drops[i] = 2; spawnLoot('a' + i, new V3(d.x + 1.8, d.y, d.z), i % 2 ? [[IDX.titan, 1], [IDX.a762, 40], [IDX.vest3, 250], [IDX.helm3, 230], [IDX.x8, 1], [IDX.medkit, 2], [IDX.pill, 2], [IDX.pack3, 1]] : [[IDX.volk, 1], [IDX.a762, 90], [IDX.vest3, 250], [IDX.helm3, 230], [IDX.x3, 1], [IDX.comp, 1], [IDX.extmag, 1], [IDX.adren, 2], [IDX.signal, 1], [IDX.fire, 2]]); } });
  bombard(); updateAreas(dt); nadeArc(); engineSound();
  if (M.motes) { const pa = M.motes.geometry.attributes.position, a = pa.array, c = camera.position; for (let i = 0; i < a.length; i += 3) { a[i] += (1.1 + Math.sin(M.t * .7 + i) * .5) * dt; a[i + 1] += Math.sin(M.t * .9 + i * 1.7) * .25 * dt; a[i + 2] += Math.cos(M.t * .5 + i) * .4 * dt; if (a[i] - c.x > 28) a[i] -= 56; else if (a[i] - c.x < -28) a[i] += 56; if (a[i + 2] - c.z > 28) a[i + 2] -= 56; else if (a[i + 2] - c.z < -28) a[i + 2] += 56; if (a[i + 1] - c.y > 8) a[i + 1] -= 16; else if (a[i + 1] - c.y < -8) a[i + 1] += 16; } pa.needsUpdate = true; }
  if (frame.n % 12 === 5) { const c = camera.position, f = scene.fog.far * 1.02, sm = Q.hi ? 1.3 : 1; for (const q of W.cull) q[0].layers.set(Math.hypot(q[1] - c.x, q[2] - c.y, q[3] - c.z) - q[4] > Math.min(f, (q[5] || 1e9) * sm) ? 1 : 0); } // 안개에 완전히 묻힌 건물·나무 묶음은 건너뛴다
  updateFallers(dt); updateProps(dt); W.windU.value = M.t * (M.outside ? 2.2 : 1);
  if (frame.n % 22 === 3) W.drops.forEach((d, i) => { if (M.drops[i] === 2 && M.t - d.t < 190) puff(_mz.set(d.x + (Math.random() - .5), d.y + 2.2, d.z + (Math.random() - .5)), 0xd8403a, 2.4, 3.2, { g: 2, a: .6, v: new V3(.5, 3.2, .2) }); }); // 내려앉은 보급품의 붉은 연기
  for (let i = M.smokes.length - 1; i >= 0; i--) { const q = M.smokes[i], age = M.t - q.t0; if (age > 20) { scene.remove(q.m); M.smokes.splice(i, 1); continue; } q.m.scale.setScalar(Math.max(.01, Math.min(1, age / 2) * (age > 17 ? (20 - age) / 3 : 1))); }
  // 효과
  for (let i = fx.length - 1; i >= 0; i--) {
    const e = fx[i]; e.t -= dt;
    if (e.type === 'bullet') {
      const sp = e.v.length(), len = sp * dt, d = _f.copy(e.v).divideScalar(sp), res = castShot(e.p, d, len), tail = Math.min(e.dist, 14), pa = e.m.geometry.attributes.position;
      pa.setXYZ(0, e.p.x - d.x * tail, e.p.y - d.y * tail, e.p.z - d.z * tail); e.p.addScaledVector(d, res.t); pa.setXYZ(1, e.p.x, e.p.y, e.p.z); pa.needsUpdate = true; e.dist += res.t; e.v.y -= 9.8 * dt;
      if (res.t < len) { e.t = 0; if (res.pan) { res.hit = null; puff(e.p, 0xfff0c0, .5, .1, { add: 1 }); for (let i = 0; i < 3; i++) puff(e.p, 0xffd27a, .12, .3, { add: 1, g: 1, v: new V3((Math.random() - .5) * 8, 2 + Math.random() * 4, (Math.random() - .5) * 8) }); beep(2600, .07, .08 * clamp(1 - e.p.distanceTo(camera.position) / 150, .1, 1)); toast('프라이팬에 막혔습니다'); } if (res.hit) puff(e.p, 0xc8322e, .34, .22, { g: 1.5, a: .9 }); else if (e.p.y < .05 && hAt(W, e.p.x, e.p.z) < -.2) { puff(e.p, 0xffffff, .5, .45, { g: 3, a: .8, vy: 2.5 }); puff(e.p, 0xdff2ff, .25, .5, { g: 1, a: .9, vy: 5 }); } else { puff(e.p, 0xbdb3a0, .32, .5, { g: 3, a: .75, vy: .7 }); puff(e.p, 0xfff0c0, .16, .06, { add: 1 }); } const dm = e.def.dmg * clamp(1.25 - e.dist / e.def.range * .5, .5, 1); if (res.hit) registerHit(res.hit, dm * (res.head ? (e.def.head || 2) : res.leg ? .6 : 1), res.head, e.wd); else if (res.veh) res.veh.dmgMine += dm * .6; }
      else if (e.dist > e.def.range * 1.6) e.t = 0;
    } else if (e.type === 'nade') { e.v.y -= 15 * dt; e.m.position.addScaledVector(e.v, dt); bounceXZ(e.m.position, e.v, .12, .45); e.m.rotation.x += dt * 9; const g = Math.max(groundAt(W, e.m.position.x, e.m.position.z, e.m.position.y + .3), -1.2) + .1; if (e.m.position.y < g) { e.m.position.y = g; e.v.y *= -.35; e.v.x *= .6; e.v.z *= .6; if (e.nk === 1) e.t = 0; } if (e.t <= 0) { const q = e.m.position, t0 = r1(M.t); if (e.nk < 0) explode(q.clone()); else addArea(e.nk, r1(q.x), r1(q.y), r1(q.z), t0, me.id + '_' + t0, true, me.id, me.name); } }
    else if (e.type === 'spr') { e.m.position.addScaledVector(e.v, dt); if (e.g) e.v.y -= (e.s < 1 ? 20 : 1.2) * dt; const k = Math.max(0, e.t / e.life); e.m.scale.setScalar(e.s * (1 + (1 - k) * e.g)); e.m.material.opacity = e.a * k; }
    else if (e.type === 'boom') { const s = 1 + (.45 - e.t) * 18; e.m.scale.setScalar(s); e.m.material.opacity = Math.max(0, e.t * 1.8); }
    if (e.t <= 0) { scene.remove(e.m); if (e.type === 'spr') e.m.material.dispose(); else if (e.type !== 'nade') { e.m.geometry.dispose(); e.m.material.dispose(); } fx.splice(i, 1); }
  }
  // 마우스: 플레이 중에는 커서를 숨기고, 고정이 풀렸으면 안내를 띄운다. 고정이 막힌 환경에서는 화면 가장자리에 대면 계속 돈다.
  if (!S.ing) { S.ing = true; document.body.classList.add('ing'); } const play = !invOpen && !mapOpen && $('result').hidden; if (play !== S.play) { S.play = play; document.body.classList.toggle('play', play); }
  const hint = play && !locked && (M.spect ? !spec.target : me.alive) ? (S.noLock ? '마우스 고정이 막혀 있습니다 · P를 눌러 전체 화면으로 하세요 · 화면 끝에 커서를 대면 계속 돕니다' : '화면을 클릭하면 조작이 시작됩니다 · P 전체 화면') : ''; setText('clickhint', hint); show('clickhint', !!hint);
  if (S.noLock && !locked && play && S.mx != null) { const o = M.spect ? spec : me, ex = S.mx < .07 ? S.mx / .07 - 1 : S.mx > .93 ? (S.mx - .93) / .07 : 0, ey = S.my < .07 ? S.my / .07 - 1 : S.my > .93 ? (S.my - .93) / .07 : 0; o.yaw -= ex * 2.4 * dt; o.pitch = clamp(o.pitch - ey * 1.6 * dt, -1.5, 1.5); }
  updateCamera(dt);
  if (frame.n % 12 === 5) { beam('me', M.mark, 0xffd23a); if (M.ts > 1 && !M.spect) for (const a of actors.values()) if (teamOf(a) === M.team) beam(a.id, a.mk, 0x6fd6ff); for (const a of actors.values()) if (!a.alive && a.deadT == null) a.deadT = M.t; for (const b of bots) if (b && !b.alive && b.deadT == null) b.deadT = M.t; if (frame.n % 60 === 5 && !$('result').hidden) drawBoard(); }
  if ((frame.n = (frame.n || 0) + 1) % 12 === 0) { const c = camera.position, far2 = Q.hi ? 10000 : 3025; for (const it of items.values()) { const d2 = it.pos.distanceToSquared(c); it.mesh.visible = d2 < far2; if (core(ITEMS[it.def]) && it.near !== d2 < 80) { it.near = d2 < 80; it.mesh.geometry = coreItem(ITEMS[it.def], it.near); } if (d2 < 64) { if (!it.label) it.mesh.add(it.label = itemLabel(it.def)); it.label.visible = true; } else if (it.label) it.label.visible = false; } }
  const ac = aliveCount(); if (ac > M.total) M.total = ac;
  if (me && !M.won && M.t > 75 && M.total > 1 && (M.host || M.nb === 0 || M.botsSynced)) { const tl = new Set(); for (const a of M.targets) if (a.alive) tl.add(teamOf(a)); if (tl.size === 1 && tl.has(M.team)) { M.won = true; if (me.alive) { if (me.state === 'down') { me.state = 'ground'; me.hp = 10; } endScreen(true, 1, ''); beep(660, .3, .1); setTimeout(() => beep(990, .5, .1), 250); } else center('우리 팀이 우승했습니다!', 10); } }
  drawHud(dt, ac); if (frame.n % 5 === 0) drawMini(); if (mapOpen && frame.n % 6 === 0) drawBig(); if (M.spect && frame.n % 20 === 0) drawAdmin(ac);
  // 그림자는 카메라 주변만 그린다. 느린 기기에서는 자동으로 끈다.
  sky.position.copy(camera.position); M.cloud.position.y = 760 - camera.position.y; M.cloudU.t.value = M.t; if (M.rain) M.rain.position.set(camera.position.x, camera.position.y - 15 - (M.t * 26) % 30, camera.position.z); sun.target.position.copy(camera.position); sun.position.copy(camera.position).addScaledVector(SUN_DIR, 300);
  adapt(raw); if (Q.hi && frame.n % 2 === 0) renderer.shadowMap.needsUpdate = true; // 그림자는 두 프레임에 한 번
  updateGrass(); W.waterU.t.value = M.t;
  pushPresence(); renderer.render(scene, camera);
}

// ---------- HUD ----------
function drawHud(dt, ac) {
  const z = M.zone; setText('alive', '생존 ' + ac); setText('zoneinfo', M.t < T_PLANE ? '출발까지 ' + Math.ceil(T_PLANE - M.t) + '초' : z.i >= PHASES.length ? '폭풍이 섬을 덮었습니다' : (z.shr ? '폭풍 수축 중 ' : '폭풍 수축까지 ') + fmtT(z.left) + ' · ' + (z.i + 1) + '단계');
  $('hitm').style.opacity = Math.max(0, +$('hitm').style.opacity - dt * 5); $('hurt').style.opacity = Math.max(0, +$('hurt').style.opacity - dt * 1.5);
  if (M.spect) { const a = spec.target && actors.get(spec.target); show('spechud', !!a); if (a) { setText('specName', a.name + (a.alive ? '' : ' (탈락)')); $('specHp').style.width = clamp(a.hp, 0, 100) + '%'; setText('specInfo', (a.wIdx >= 0 ? ITEMS[a.wIdx].name : '맨손') + ' · ' + a.kills + '킬'); } return; }
  let tl = ''; if (M.ts > 1) for (const a of actors.values()) if (teamOf(a) === M.team) tl += a.name + '   ' + (!a.alive ? '탈락' : a.state === 'down' ? '기절!' : 'HP ' + Math.ceil(a.hp)) + '\n'; setText('team', tl);
  if (frame.n % 30 === 0) fpsT = ' · ' + Math.round(1 / avgF) + ' fps'; setText('kills', M.kills + '킬' + fpsT + (!M.solo && S.myPing != null ? ' · 핑 ' + S.myPing + ' ms' : '')); $('hp').style.width = clamp(me.hp, 0, 100) + '%'; $('hp').style.background = me.hp < 30 ? '#e5484d' : me.hp < 75 ? '#f2e9d8' : '#fff'; $('boost').style.width = me.boost + '%';
  const w = me.alive ? curW() : null; setText('wname', w ? ITEMS[w.d].name + (ITEMS[w.d].auto ? (w.single ? ' · 단발' : ' · 연사') : '') : me.melee != null ? ITEMS[me.melee].name : '맨손'); setText('ammo', w ? w.mag + ' / ' + (me.bag[IDX[ITEMS[w.d].ammo]] || 0) : '');
  let s = ''; me.weapons.forEach((x, i) => { s += (i + 1) + ' ' + (x ? ITEMS[x.d].name : '-') + (i === me.cur ? ' ◂' : '') + '\n'; }); s += 'X ' + (me.melee != null ? ITEMS[me.melee].name : '맨손') + (me.cur < 0 ? ' ◂' : '') + '\n4/G 수류탄 ×' + (me.bag[IDX.frag] || 0) + '  T 연막탄 ×' + (me.bag[IDX.smoke] || 0) + '\nY 화염병 ×' + (me.bag[IDX.fire] || 0) + '  U 섬광탄 ×' + (me.bag[IDX.flash] || 0) + '\n5 붕대 ×' + (me.bag[IDX.bandage] || 0) + '  6 구급 ×' + (me.bag[IDX.aid] || 0) + '  7 키트 ×' + (me.bag[IDX.medkit] || 0) + '\n8 음료 ×' + (me.bag[IDX.drink] || 0) + '  9 진통제 ×' + (me.bag[IDX.pill] || 0); setText('slots', s);
  { const gt = '<b>' + Math.max(0, Math.ceil(me.hp)) + '</b> HP · 헬멧 ' + (me.helm ? 'Lv.' + me.helm.lvl : '-') + ' · 조끼 ' + (me.vest ? 'Lv.' + me.vest.lvl + ' (' + Math.ceil(me.vest.dur) + ')' : '-') + ' · 배낭 ' + (me.pack ? 'Lv.' + me.pack : '-'); if (gt !== drawHud.g) { drawHud.g = gt; $('gear').innerHTML = gt; } }
  const cast = me.rvT > 0 ? ['팀원 소생 중', me.rvT / 6] : me.heal ? [ITEMS[me.heal.def].name + ' 사용 중', 1 - me.heal.t / me.heal.total] : me.reloadT > 0 && w ? ['재장전', 1 - me.reloadT / ITEMS[w.d].reload] : null; show('cast', !!cast); if (cast) { setText('castTxt', cast[0]); $('castBar').style.width = cast[1] * 100 + '%'; }
  let pr = '';
  if (me.state === 'plane') pr = M.t > T_PLANE + 1 ? 'F 낙하' : ''; else if (me.state === 'fall') pr = 'F 낙하산 펼치기'; else if (me.state === 'veh') pr = me.veh.vt.n + ' · F 내리기 · ' + Math.round(Math.abs(me.veh.speed) * 3.6) + ' km/h · 연료 ' + Math.ceil(me.veh.fuel) + '% · 내구 ' + Math.max(0, Math.ceil(me.veh.hp / me.veh.vt.hp * 100)) + '%' + (me.veh.fuel <= 0 ? '\n연료가 떨어졌습니다' : '');
  else if (me.state === 'down') pr = '기절 상태입니다 · WASD로 기어서 팀원에게 가세요';
  else if (me.state === 'ground') { const near = nearItems(); if (downedMate()) pr = 'F 길게 눌러 팀원 소생'; else if (near.length) pr = near.slice(0, 4).map((it, i) => (i ? '   ' : 'F ') + ITEMS[it.def].name + (it.n > 1 && !/vest|helm/.test(ITEMS[it.def].cat) ? ' ×' + it.n : '')).join('\n'); else { const di = nearDoor(me.pos, 2.1); if (di >= 0) pr = W.doors[di].open ? 'F 문 닫기' : 'F 문 열기'; else { const v = vehicles.find(v => !v.driver && !v.dead && v.pos.distanceTo(me.pos) < 4.5); if (v) pr = 'F ' + v.vt.n + ' 탑승'; else if (mateVeh()) pr = 'F 팀원 차에 함께 타기'; } } }
  if (!me.alive) { const a = watchTarget(); pr = a ? '관전 중: ' + a.name + '   (← → 로 전환)' : ''; }
  setText('prompt', pr); show('zonefx', !!M.outside); show('cross', me.alive && !(me.ads && zoomOf() >= 3));
  const hd = ((-me.yaw * 180 / Math.PI) % 360 + 360) % 360; setText('compass', ['북', '북동', '동', '남동', '남', '남서', '서', '북서'][Math.round(hd / 45) % 8] + ' ' + Math.round(hd) + '°' + (M.mark ? ' · 표시 ' + Math.round(Math.hypot(M.mark[0] - me.pos.x, M.mark[1] - me.pos.z)) + ' m' : ''));
  if (M.dmgT > 0) { M.dmgT -= dt; $('dmgdir').style.opacity = Math.min(1, M.dmgT); $('dmgdir').style.transform = 'translate(-50%,-50%) rotate(' + ((me.yaw - M.dmgDir) * 180 / Math.PI) + 'deg)'; } else $('dmgdir').style.opacity = 0;
}
function mapDraw(x, cx, cz, span, size, big) {
  const sc = size / span, tx = wx => (wx - cx) * sc + size / 2, tz = wz => (wz - cz) * sc + size / 2;
  x.fillStyle = '#1d4f5e'; x.fillRect(0, 0, size, size); x.imageSmoothingEnabled = true;
  x.drawImage(W.map, tx(-HALF), tz(-HALF), MAP * sc, MAP * sc);
  const z = M.zone; x.lineWidth = 2; x.strokeStyle = '#fff'; x.beginPath(); x.arc(tx(z.next.x), tz(z.next.z), Math.max(1, z.next.r * sc), 0, 7); x.stroke();
  x.strokeStyle = '#c77dff'; x.lineWidth = 3; x.beginPath(); x.arc(tx(z.x), tz(z.z), Math.max(1, z.r * sc), 0, 7); x.stroke();
  if (M.t < T_PLANE + W.plane.dur + 5) { const p = W.plane; x.strokeStyle = 'rgba(255,255,255,.7)'; x.setLineDash([6, 6]); x.beginPath(); x.moveTo(tx(p.sx), tz(p.sz)); x.lineTo(tx(p.sx + p.dx * p.len), tz(p.sz + p.dz * p.len)); x.stroke(); x.setLineDash([]); const pp = M.plane.position; x.fillStyle = '#fff'; x.fillRect(tx(pp.x) - 3, tz(pp.z) - 3, 6, 6); }
  W.drops.forEach((d, i) => { if (M.drops[i]) { x.fillStyle = '#ff4040'; x.fillRect(tx(d.x) - 4, tz(d.z) - 4, 8, 8); } });
  if (M.bz) { x.fillStyle = 'rgba(229,72,77,.3)'; x.strokeStyle = '#e5484d'; x.lineWidth = 2; x.beginPath(); x.arc(tx(M.bz.x), tz(M.bz.z), BZ_R * sc, 0, 7); x.fill(); x.stroke(); }
  if (!M.spect) for (const q of M.shots) { const age = M.t - q[2]; if (age > 3) continue; x.strokeStyle = 'rgba(255,150,60,' + (1 - age / 3).toFixed(2) + ')'; x.lineWidth = 2; x.beginPath(); x.arc(tx(q[0]), tz(q[1]), 4 + age * 4, 0, 7); x.stroke(); } // 가까운 총소리가 난 곳
  if (M.mark) { x.fillStyle = '#ffd23a'; x.beginPath(); x.arc(tx(M.mark[0]), tz(M.mark[1]), 5, 0, 7); x.fill(); }
  if (!M.spect && M.ts > 1) { x.font = '11px sans-serif'; x.textAlign = 'left'; for (const a of actors.values()) if (a.mk && teamOf(a) === M.team) { x.fillStyle = '#6fd6ff'; x.beginPath(); x.arc(tx(a.mk[0]), tz(a.mk[1]), 5, 0, 7); x.fill(); if (big) x.fillText(a.name, tx(a.mk[0]) + 7, tz(a.mk[1]) + 4); } }
  if (big) { x.font = '600 13px sans-serif'; x.textAlign = 'center'; x.lineWidth = 3; for (const t of W.towns.concat(W.marks)) { x.strokeStyle = 'rgba(0,0,0,.7)'; x.strokeText(t.name, tx(t.x), tz(t.z) - 8); x.fillStyle = '#fff'; x.fillText(t.name, tx(t.x), tz(t.z) - 8); } }
  if (M.spect) { x.font = '12px sans-serif'; x.textAlign = 'left'; for (const a of actors.values()) if (a.alive) { x.fillStyle = a.id === spec.target ? '#ffd23a' : '#ff6b4a'; x.beginPath(); x.arc(tx(a.pos.x), tz(a.pos.z), 4, 0, 7); x.fill(); if (big) { x.fillStyle = '#fff'; x.fillText(a.name, tx(a.pos.x) + 6, tz(a.pos.z) + 4); } } x.fillStyle = '#b9c0c7'; for (const b of bots) if (b.alive) x.fillRect(tx(b.pos.x) - 2, tz(b.pos.z) - 2, 4, 4); }
  if (!M.spect && M.ts > 1) { x.fillStyle = '#4ade80'; for (const a of actors.values()) if (a.alive && teamOf(a) === M.team) { x.beginPath(); x.arc(tx(a.pos.x), tz(a.pos.z), 4, 0, 7); x.fill(); } }
  const pp_ = M.spect ? camera.position : me.pos, yaw = M.spect ? camera.rotation.y : me.yaw, px = tx(pp_.x), pz = tz(pp_.z);
  x.save(); x.translate(px, pz); x.rotate(-yaw); x.fillStyle = '#ffd23a'; x.strokeStyle = '#000'; x.lineWidth = 1; x.beginPath(); x.moveTo(0, -8); x.lineTo(5.5, 6); x.lineTo(0, 3); x.lineTo(-5.5, 6); x.closePath(); x.fill(); x.stroke(); x.restore();
}
function drawMini() { const c = $('mini'), p = M.spect ? camera.position : me.pos; mapDraw(c.getContext('2d'), p.x, p.z, me && (me.state === 'plane' || me.state === 'fall') || M.spect ? 1600 : 520, c.width, false); }
function drawBig() { const c = $('bigc'); mapDraw(c.getContext('2d'), 0, 0, MAP, c.width, true); }
function drawAdmin(ac) {
  setText('adInfo', '경과 ' + fmtT(M.t) + ' · 생존 ' + ac + ' · 참가자 ' + actors.size + '명' + (watchers() ? ' · 관전 ' + watchers() + '명' : '')); const ul = $('adList'); ul.textContent = '';
  const list = [...actors.values()].sort((a, b) => (b.alive - a.alive) || b.kills - a.kills);
  for (const a of list) { const b = document.createElement('button'); b.type = 'button'; b.className = (a.alive ? '' : 'dead ') + (a.id === spec.target ? 'sel' : ''); const n = document.createElement('span'); n.textContent = (M.ts > 1 && M.teams[a.id] != null ? '[' + M.teams[a.id] + '팀] ' : '') + a.name; const i = document.createElement('i'); i.textContent = (a.alive ? (a.state === 'down' ? '기절' : 'HP ' + Math.ceil(a.hp)) + ' · ' + a.kills + '킬' : '탈락 · ' + a.kills + '킬') + (S.ping[a.id] != null ? ' · 핑 ' + S.ping[a.id] + ' ms' : ''); b.append(n, i); b.onclick = () => { spec.target = a.id; drawAdmin(aliveCount()); pushPresence(true); }; const li = document.createElement('li'); li.append(b); ul.append(li); }
  if (!list.length) { const li = document.createElement('li'); li.textContent = '참가자가 없습니다'; ul.append(li); }
  if (M.t > 75 && !M.over && M.total > 1 && (M.host || M.nb === 0 || M.botsSynced)) { const tl = new Set(); for (const a of M.targets) if (a.alive) tl.add(teamOf(a)); if (tl.size === 1) { M.over = true; center('우승: ' + (M.ts > 1 ? teamLabel([...tl][0]) : M.targets.find(a => a.alive).name), 20); } }
}

// ---------- 인벤토리 ----------
function row(par, text, sub, onL, onR) { const b = document.createElement('button'); b.type = 'button'; const s = document.createElement('span'); s.textContent = text; b.append(s); if (sub) { const i = document.createElement('i'); i.textContent = sub; b.append(i); } if (onL) b.onclick = onL; b.oncontextmenu = e => { e.preventDefault(); if (onR) onR(); }; par.append(b); return b; }
function drawInv() {
  const g = $('invGround'), b = $('invBag'), e = $('invEquip'); g.textContent = b.textContent = e.textContent = '';
  for (const it of nearItems()) row(g, ITEMS[it.def].name, it.n > 1 ? '×' + it.n : '', () => pickup(it));
  if (!g.children.length) g.textContent = '주변에 아이템이 없습니다';
  setText('invCap', Math.round(bagWeight()) + ' / ' + PACK_CAP[me.pack]);
  for (const k in me.bag) {
    const d = ITEMS[k], n = me.bag[k]; let act = null, hint = '×' + n;
    if (d.cat === 'heal' || d.cat === 'boost') act = () => { startHeal(+k); toggleInv(false); };
    else if (d.cat === 'util') { act = () => { useUtil(+k); toggleInv(false); }; hint += ' · 클릭해 사용'; }
    else if (d.cat === 'att') { act = () => { const w = curW(); if (!w) return toast('무기를 먼저 드세요'); if (!d.fit.includes(ITEMS[w.d].type)) return toast('이 무기에는 장착할 수 없습니다'); if (w.atts[d.as] != null) addBag(w.atts[d.as], 1); w.atts[d.as] = +k; addBag(+k, -1); drawInv(); }; hint += ' · 클릭해 장착'; }
    row(b, d.name, hint, act, () => { dropLocal(+k, n); delete me.bag[k]; drawInv(); });
  }
  if (!b.children.length) b.textContent = '가방이 비어 있습니다';
  me.weapons.forEach((w, i) => {
    const r = row(e, (i + 1) + '. ' + (w ? ITEMS[w.d].name : '빈 슬롯'), w ? w.mag + '발' + (i === me.cur ? ' · 사용 중' : '') : '', w ? () => { setCur(i); drawInv(); } : null, w ? () => { dropWeapon(i); drawInv(); } : null);
    if (w) for (const s in w.atts) if (w.atts[s] != null) { const c = document.createElement('em'); c.textContent = ITEMS[w.atts[s]].name + ' ✕'; c.onclick = ev => { ev.stopPropagation(); addBag(w.atts[s], 1); delete w.atts[s]; if (s === 'mag') w.mag = Math.min(w.mag, magCap(w)); drawInv(); }; r.append(c); }
  });
  row(e, '근접 무기', me.melee != null ? ITEMS[me.melee].name : '없음', null, me.melee != null ? () => { dropLocal(me.melee, 1); me.melee = null; drawInv(); } : null); row(e, '헬멧', me.helm ? 'Lv.' + me.helm.lvl + ' · 내구도 ' + Math.ceil(me.helm.dur) : '없음'); row(e, '방탄조끼', me.vest ? 'Lv.' + me.vest.lvl + ' · 내구도 ' + Math.ceil(me.vest.dur) : '없음'); row(e, '배낭', me.pack ? 'Lv.' + me.pack : '없음');
}
function toggleInv(on) { if (!me || !me.alive || M.spect) return; invOpen = on; show('inv', on); if (on) { if (document.pointerLockElement) document.exitPointerLock(); drawInv(); } else lock(); }
function toggleMap(on) { mapOpen = on; show('bigmap', on); if (on) { if (document.pointerLockElement) document.exitPointerLock(); drawBig(); } else if (!M.spect) lock(); }
function lock() { if (S.touch) return; const c = $('c'); try { const p = c.requestPointerLock && c.requestPointerLock(); if (p && p.catch) p.catch(() => { S.noLock = true; }); } catch (e) { S.noLock = true; } }

// ---------- 입력 ----------
function initInput() {
  const c = $('c');
  document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === c || !!S.touch; if (locked) S.noLock = false; });
  document.addEventListener('pointerlockerror', () => { S.noLock = true; });
  c.addEventListener('mousedown', e => {
    audio(); if (!M) return; if (!locked) { lock(); if (!S.noLock && !M.spect) return; } // 고정이 풀려 있으면 클릭할 때마다 다시 시도한다
    if (M.spect || !me) return; if (e.button === 0) { mouseL = true; tryFire(true); } else if (e.button === 2 && curW() && me.state === 'ground' && me.reloadT <= 0) me.ads = true;
  });
  addEventListener('mouseup', e => { if (e.button === 0) mouseL = false; else if (e.button === 2 && me) me.ads = false; });
  c.addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('mousemove', e => {
    S.mx = e.clientX / innerWidth; S.my = e.clientY / innerHeight;
    if (!M || !(locked || (S.noLock && e.target === c)) || invOpen || mapOpen) return; const o = M.spect ? spec : me; if (!o) return;
    const s = .0023 * camera.fov / BASE_FOV; if (o === me && keys.AltLeft && me.alive && !me.ads) { const l = M.fl || (M.fl = [0, 0]); l[0] -= e.movementX * s; l[1] = clamp(l[1] - e.movementY * s, -1, 1); return; } // Alt: 몸은 그대로 두고 둘러보기
    o.yaw -= e.movementX * s; o.pitch = clamp(o.pitch - e.movementY * s, -1.5, 1.5);
  });
  addEventListener('wheel', e => { if (!me || !me.alive || !locked) return; const have = [0, 1, 2].filter(i => me.weapons[i]); if (!have.length) return; const i = have.indexOf(me.cur); setCur(have[(i + (e.deltaY > 0 ? 1 : have.length - 1) + (i < 0 ? 1 : 0)) % have.length]); }, { passive: true });
  addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') return; keys[e.code] = true; if (!M) return; if (e.code === 'AltLeft') e.preventDefault();
    if (e.code === 'Tab') { e.preventDefault(); toggleInv(!invOpen); return; }
    if (e.code === 'KeyM') { toggleMap(!mapOpen); return; }
    if (e.code === 'KeyO' && !e.repeat) { setQ(!Q.hi, true); return; }
    if (e.code === 'KeyP' && !e.repeat) { if (document.fullscreenElement) document.exitFullscreen(); else { const q = document.documentElement.requestFullscreen && document.documentElement.requestFullscreen(); if (q && q.catch) q.catch(() => toast('전체 화면을 켤 수 없습니다')); lock(); } return; }
    if (e.code === 'KeyK' && !e.repeat && (M.spect || !me || !me.alive || M.over)) { // 기록판
      if ($('result').hidden) { if (M.spect) { setText('resTitle', '기록판'); setText('resRank', '생존 ' + aliveCount() + '명'); setText('resInfo', ''); setText('resNote', 'K로 닫습니다.'); show('btnAgain', false); $('btnLobby').textContent = '닫기'; } if (document.pointerLockElement) document.exitPointerLock(); show('result', true); drawBoard(); } else show('result', false); return; }
    if (!locked && !invOpen && !mapOpen && !e.repeat && /^Key[WASD]$/.test(e.code)) lock();
    if (e.repeat) return;
    if (M.spect) { const ids = [...actors.values()].filter(a => a.alive).map(a => a.id); if ((e.code === 'BracketRight' || e.code === 'ArrowRight') && ids.length) spec.target = ids[(ids.indexOf(spec.target) + 1) % ids.length]; else if ((e.code === 'BracketLeft' || e.code === 'ArrowLeft') && ids.length) spec.target = ids[(ids.indexOf(spec.target) + ids.length - 1 + (spec.target ? 0 : 1)) % ids.length]; else if (e.code === 'KeyV') spec.target = null; else if (e.code === 'KeyH') { const a = actorById(M.lastHit); if (a && a.alive) spec.target = a.id; else toast('방금 피격된 참가자가 없습니다'); } return; }
    if (me && !me.alive) { const l = watchList(), dir = e.code === 'ArrowRight' ? 1 : e.code === 'ArrowLeft' ? l.length - 1 : 0; if (l.length && dir) M.watch = l[(Math.max(0, l.findIndex(a => a.id === M.watch)) + dir) % l.length].id; return; }
    if (!me || !me.alive) return;
    switch (e.code) {
      case 'KeyZ': if (me.state === 'ground' && !me.swim) me.prone = !me.prone; break; case 'KeyC': me.prone = false; break;
      case 'KeyB': { const w = curW(); if (w && ITEMS[w.d].auto) { w.single = !w.single; toast(w.single ? '단발 모드' : '연사 모드'); } break; }
      case 'KeyF': interact(); break; case 'KeyR': startReload(); break; case 'KeyG': case 'Digit4': case 'KeyT': case 'KeyY': case 'KeyU': aimNade(IDX[NADEKEY[e.code]]); break;
      case 'Equal': S.auto = !S.auto; toast(S.auto ? '자동 달리기 켬' : '자동 달리기 끔'); break; case 'KeyW': case 'KeyS': S.auto = false; break; case 'KeyX': setCur(-1); break;
      case 'KeyN': { const w = curW(); if (w && w.atts.scope != null) { const l = zoomLv(ITEMS[w.atts.scope].zoom); w.zi = ((w.zi || 0) + 1) % l.length; toast(l.length > 1 ? '배율 ' + l[w.zi] + '배' : '이 조준경은 배율이 하나입니다'); } else toast('조준경이 없습니다'); break; }
      case 'KeyV': { const d = camera.getWorldDirection(new V3()), t = rayWorld(W, camera.position, d, 700); if (t < 700) { M.mark = null; setMark(camera.position.x + d.x * t, camera.position.z + d.z * t); toast('조준한 곳에 표시했습니다'); } else toast('표시할 곳이 너무 멉니다'); break; }
      case 'Digit1': setCur(0); break; case 'Digit2': setCur(1); break; case 'Digit3': setCur(2); break;
      case 'Digit5': startHeal(IDX.bandage); break; case 'Digit6': startHeal(IDX.aid); break; case 'Digit7': startHeal(IDX.medkit); break; case 'Digit8': startHeal(IDX.drink); break; case 'Digit9': startHeal(IDX.pill); break;
      case 'Space': e.preventDefault(); me.prone = false; break;
    }
  });
  addEventListener('keyup', e => { keys[e.code] = false; if (M && me && me.nade && NADEKEY[e.code] && IDX[NADEKEY[e.code]] === me.nade.kind) throwNade(me.nade.kind); });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouseL = false; });
  $('bigc').addEventListener('click', e => { if (!M) return; const r = e.target.getBoundingClientRect(); setMark((e.clientX - r.left) / r.width * MAP - HALF, (e.clientY - r.top) / r.height * MAP - HALF); drawBig(); });
  // ---- 터치 조작: 대기실에서 고른다. 버튼은 기존 키 입력을 그대로 흉내 낸다. ----
  {
    const lab = document.createElement('label'); lab.className = 'rowx'; lab.innerHTML = '조작 방식 <select id="ctl"><option value="kb">키보드·마우스</option><option value="touch">터치 화면</option></select>'; (document.querySelector('.lb-main') || document.body).append(lab);
    const fl = document.createElement('div'); fl.id = 'flashfx'; fl.style.cssText = 'position:fixed;inset:0;background:#fff;opacity:0;pointer-events:none;z-index:8;transition:opacity .12s'; document.body.append(fl);
    const lbB = document.createElement('p'); lbB.id = 'lbBest'; lbB.style.cssText = 'margin:0;color:var(--dim);font-size:13px'; (document.querySelector('.lb-main') || document.body).append(lbB);
    const st = document.createElement('style'); st.textContent = '#touch{display:none}body.ing.touch #touch{display:block}#touch button{position:fixed;z-index:30;width:60px;height:60px;border-radius:50%;border:1px solid rgba(255,255,255,.4);background:rgba(14,24,27,.45);color:#fff;font-size:13px;font-weight:600;padding:0;touch-action:none;-webkit-tap-highlight-color:transparent}#touch button.on{background:rgba(255,182,41,.55)}#ttop{position:fixed;left:10px;top:10px;z-index:30;display:flex;gap:6px;flex-wrap:wrap;max-width:calc(50vw - 110px)}#touch #ttop button{position:static;width:50px;height:44px;border-radius:8px;font-size:12px}#tstick{position:fixed;z-index:29;width:124px;height:124px;margin:-62px;border-radius:50%;border:2px solid rgba(255,255,255,.4);pointer-events:none;display:none}#tstick i{position:absolute;left:50%;top:50%;width:52px;height:52px;margin:-26px;border-radius:50%;background:rgba(255,255,255,.45)}body.touch #c{touch-action:none}body.touch #weapon{bottom:auto;top:250px}body.touch #feed{top:116px}';
    document.head.append(st);
    { const v = document.createElement('div'); v.id = 'vig'; $('c').after(v); }
    const st2 = document.createElement('style'); st2.textContent = "#vig{position:fixed;inset:0;pointer-events:none;z-index:1;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 52%,rgba(0,0,0,.34) 100%)}#vitals{width:min(420px,62vw);bottom:16px;padding:8px 12px 6px;background:linear-gradient(180deg,rgba(10,18,20,0),rgba(10,18,20,.6));border-radius:12px}.bar{height:18px;border-radius:9px;background:rgba(0,0,0,.55);border:1px solid rgba(255,255,255,.24);box-shadow:0 2px 8px rgba(0,0,0,.35)}.bar i{border-radius:9px;transition:width .15s}#boostw{height:6px;border-radius:3px}#gear{color:#d5dfdc;font-size:12.5px}#gear b{color:#fff;font-size:15px;font-variant-numeric:tabular-nums}#mini{border-radius:14px;border:2px solid rgba(255,255,255,.3);box-shadow:0 6px 18px rgba(0,0,0,.45)}#bigc{border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.6)}#stats span{border-radius:999px;padding:5px 13px}#feed li{background:rgba(10,18,20,.58);border-radius:6px;padding:3px 9px;margin-bottom:3px;width:fit-content}#weapon{right:8px;bottom:16px;padding:10px 14px 10px 46px;border-radius:12px;background:linear-gradient(270deg,rgba(10,18,20,.74),rgba(10,18,20,0))}#wname{font-weight:600;font-size:15px;color:var(--amber)}#ammo{font-size:42px;line-height:1.05}#slots{color:#d5dfdc;font-size:12px}#prompt{background:rgba(10,18,20,.62);border:1px solid var(--line);border-radius:8px;padding:6px 12px}#prompt:empty,#team:empty,#center:empty{display:none}#topbar{background:rgba(10,18,20,.5);border-radius:999px;padding:4px 18px}#team{background:rgba(10,18,20,.5);border-radius:8px;padding:6px 10px}#toast{border-radius:999px;padding:6px 16px}#cross{width:22px;height:22px;margin:-11px;mix-blend-mode:normal;opacity:.95;background:linear-gradient(#fff,#fff) top center/2px 7px no-repeat,linear-gradient(#fff,#fff) bottom center/2px 7px no-repeat,linear-gradient(#fff,#fff) left center/7px 2px no-repeat,linear-gradient(#fff,#fff) right center/7px 2px no-repeat,radial-gradient(circle,#fff 0 1.2px,transparent 1.6px);filter:drop-shadow(0 0 1px #000) drop-shadow(0 0 1px #000)}.panel{border-radius:10px}.btn{border-radius:8px;transition:transform .08s,filter .12s}.btn:hover:not(:disabled){filter:brightness(1.1);transform:translateY(-1px)}input,select{border-radius:8px}#result div.panel,#result>div{border-radius:16px}#inv{border-radius:14px}#inv button,#adList button{border-radius:8px}"; document.head.append(st2); // 화면 디자인 덮어쓰기: 세 index.html을 따로 고치지 않으려고 여기서 넣는다
    const T = document.createElement('div'), top = document.createElement('div'), ring = document.createElement('div'), knob = document.createElement('i'); T.id = 'touch'; top.id = 'ttop'; ring.id = 'tstick'; ring.append(knob); T.append(top, ring); document.body.append(T);
    const mk = (k, label, css) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.k = k; b.textContent = label; if (css) { b.style.cssText = css; T.append(b); } else top.append(b); };
    mk('fire', '발사', 'right:26px;bottom:70px;width:86px;height:86px;font-size:15px'); mk('ads', '조준', 'right:126px;bottom:36px'); mk('KeyR', '장전', 'right:196px;bottom:24px'); mk('Space', '점프', 'right:30px;bottom:172px');
    mk('KeyC', '앉기', 'right:122px;bottom:106px'); mk('KeyZ', '엎드림', 'right:194px;bottom:94px'); mk('KeyF', 'F', 'right:102px;bottom:178px');
    for (const [k, l] of [['Tab', '가방'], ['KeyM', '지도'], ['next', '무기'], ['KeyX', '근접'], ['KeyG', '수류탄'], ['KeyT', '연막'], ['heal', '치료'], ['KeyP', '전체'], ['ArrowLeft', '◀'], ['ArrowRight', '▶'], ['KeyH', '피격'], ['KeyY', '화염'], ['KeyU', '섬광'], ['KeyK', '기록'], ['KeyN', '배율'], ['KeyV', '핑']]) mk(k, l);
    const sel = $('ctl'), setCtl = v => { S.touch = v === 'touch'; document.body.classList.toggle('touch', S.touch); locked = document.pointerLockElement === c || S.touch; try { localStorage.setItem('rf_ctl', v); } catch (e) { } };
    try { sel.value = localStorage.getItem('rf_ctl') === 'touch' ? 'touch' : 'kb'; } catch (e) { } setCtl(sel.value); sel.onchange = () => setCtl(sel.value);
    const key = (code, down) => dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, cancelable: true }));
    const press = (b, down) => {
      if (b === 'fire') { if (down && !M.spect && me) { mouseL = true; tryFire(true); } else mouseL = false; }
      else if (b === 'KeyP') { if (!down) { key(b, true); key(b, false); } } // 전체 화면은 손을 뗄 때만 허용된다
      else if (!down) { if (!['ads', 'next', 'heal', 'KeyC'].includes(b)) key(b, false); }
      else if (b === 'ads') { if (me && me.alive) me.ads = !me.ads && !!curW() && me.state === 'ground' && me.reloadT <= 0; }
      else if (b === 'next') dispatchEvent(new WheelEvent('wheel', { deltaY: 1 }));
      else if (b === 'heal') { if (me && me.alive) { const k = (me.hp < 50 ? ['aid', 'medkit', 'bandage'] : ['bandage', 'aid', 'medkit']).concat('drink', 'pill').find(k => me.bag[IDX[k]]); if (k) startHeal(IDX[k]); else toast('치료 아이템이 없습니다'); } }
      else if (b === 'KeyC') key(b, !keys.KeyC); // 앉기는 누를 때마다 바뀐다
      else key(b, true);
    };
    const tch = {}; let stick = false;
    const setStick = (dx, dy) => { const d = Math.hypot(dx, dy), on = d > 14, k = Math.min(1, 62 / (d || 1)); keys.KeyW = on && dy < -d * .38; keys.KeyS = on && dy > d * .38; keys.KeyA = on && dx < -d * .38; keys.KeyD = on && dx > d * .38; keys.ShiftLeft = d > 58 && keys.KeyW; knob.style.transform = 'translate(' + dx * k + 'px,' + dy * k + 'px)'; };
    addEventListener('touchstart', e => {
      if (!S.touch || !M) return;
      for (const t of e.changedTouches) { const el = t.target, b = el.dataset && el.dataset.k, x = t.clientX, y = t.clientY;
        if (b) { e.preventDefault(); audio(); tch[t.identifier] = { b, x, y, el }; el.classList.add('on'); press(b, true); }
        else if (el === c) { e.preventDefault(); audio(); if (!stick && x < innerWidth * .38 && y > innerHeight * .3) { stick = true; tch[t.identifier] = { stick: 1, x, y }; ring.style.cssText = 'display:block;left:' + x + 'px;top:' + y + 'px'; setStick(0, 0); } else tch[t.identifier] = { x, y }; } }
    }, { passive: false });
    addEventListener('touchmove', e => {
      for (const t of e.changedTouches) { const o = tch[t.identifier]; if (!o) continue; e.preventDefault();
        if (o.stick) setStick(t.clientX - o.x, t.clientY - o.y);
        else if (!o.b || o.b === 'fire') { const a = M && (M.spect ? spec : me); if (a && !invOpen && !mapOpen) { const q = .0048 * camera.fov / BASE_FOV; a.yaw -= (t.clientX - o.x) * q; a.pitch = clamp(a.pitch - (t.clientY - o.y) * q, -1.5, 1.5); } o.x = t.clientX; o.y = t.clientY; } }
    }, { passive: false });
    const end = e => { for (const t of e.changedTouches) { const o = tch[t.identifier]; if (!o) continue; delete tch[t.identifier]; if (o.stick) { stick = false; setStick(0, 0); ring.style.display = 'none'; } else if (o.b) { if (o.b !== 'KeyC' || !keys.KeyC) o.el.classList.remove('on'); if (M) press(o.b, false); else mouseL = false; } } };
    addEventListener('touchend', end); addEventListener('touchcancel', end);
  }
  addEventListener('resize', resize);
}
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
function init() {
  renderer = new THREE.WebGLRenderer({ canvas: $('c'), alpha:true, antialias: Q.hi, powerPreference: 'high-performance' }); renderer.debug.checkShaderErrors = location.hostname === 'localhost'; // 배포판에서는 셰이더를 만들 때마다 멈춰 기다리지 않는다
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.outputEncoding = THREE.sRGBEncoding; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .95;
  camera = new THREE.PerspectiveCamera(BASE_FOV, 1, .25, 4500); resize(); initInput(); initLobby(); initChars(); renderLobby(); initNet(); requestAnimationFrame(frame);
}
window.addEventListener('error', e => { const el = $('err'); if (el) { el.hidden = false; el.textContent = '오류: ' + e.message; } });
window.__G = { makeHuman, animHuman, vcMat, itemMesh, ITEMS, IDX, get scene() { return scene; }, get camera() { return camera; }, get renderer() { return renderer; }, get vehicles() { return vehicles; }, S, Q, setQ, get M() { return M; }, get me() { return me; }, get bots() { return bots; }, actors, items, get W() { return W; }, spec, keys };
init();
