'use strict';
// ===== 링폴 비주얼: 질감, 땅·건물·풀·나무 셰이더, 구운 그림자 =====
// 크롬북 기준으로 만든다: 후처리와 실시간 그림자 없이, 미리 구운 그림 한 장과 가벼운 셰이더로 분위기를 낸다.
const VIS = { bake: { value: null }, hi: { value: 0 }, rLeaf: { value: 62 }, wind: { value: 0 }, rim: { value: .3 }, cam: { value: new THREE.Vector3() } }; // cam: 카메라 자리(r128의 Lambert 재질은 cameraPosition을 받지 못한다)
// 안개는 화면 깊이가 아니라 실제 거리로 계산한다(고개를 돌려도 안개 경계가 움직이지 않는다).
THREE.ShaderChunk.fog_vertex = THREE.ShaderChunk.fog_vertex.replace('- mvPosition.z', 'length( mvPosition.xyz )');

const BAKE_N = 2048;
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
// 이어 붙여도 끊기지 않는 잡음(0~1). per는 한 변의 칸 수.
function tileNoise(n, per, oct, seed) {
  const out = new Float32Array(n * n);
  let amp = 1, sum = 0;
  for (let o = 0, p = per; o < oct; o++, p *= 2, amp *= .5) {
    sum += amp;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = i / n * p, y = j / n * p, a = Math.floor(x), b = Math.floor(y), fx = x - a, fy = y - b, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), h = (q, w) => hash2(q % p, w % p, seed + o * 57);
      const t = h(a, b), t2 = h(a, b + 1); out[j * n + i] += amp * lerp(t + (h(a + 1, b) - t) * u, t2 + (h(a + 1, b + 1) - t2) * u, v);
    }
  }
  for (let i = 0; i < out.length; i++) out[i] /= sum;
  return out;
}

// ---------- 질감 ----------
// 땅 무늬 한 장에 풀(R)·흙(G)·바위(B)를 나눠 담는다. 0.5가 "변화 없음".
function splatTexture() {
  const n = 512, r = mulberry32(90210), wrap = (x, px, py, m, f) => { for (const dx of [-n, 0, n]) for (const dy of [-n, 0, n]) if (px + dx > -m && px + dx < n + m && py + dy > -m && py + dy < n + m) { x.save(); x.translate(px + dx, py + dy); f(); x.restore(); } };
  const lay = f => { const x = canvasOf(n, n).getContext('2d', { willReadFrequently: true }); x.fillStyle = '#808080'; x.fillRect(0, 0, n, n); f(x); return x.getImageData(0, 0, n, n).data; };
  const N = tileNoise(n, 6, 5, 71), N2 = tileNoise(n, 4, 5, 172);
  const grass = lay(x => {
    for (let i = 0; i < 9000; i++) { const l = 6 + r() * 13, a = (r() - .5) * 1.7, d = r() < .52, al = .1 + r() * .3, w = 1 + r() * 1.4; wrap(x, r() * n, r() * n, 20, () => { x.strokeStyle = d ? `rgba(24,26,20,${al})` : `rgba(226,230,206,${al})`; x.lineWidth = w; x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(Math.sin(a) * l * .3, -l * .6, Math.sin(a) * l, -Math.cos(a) * l); x.stroke(); }); }
  });
  const soil = lay(x => {
    for (let i = 0; i < 9000; i++) { const v = r() < .5 ? 60 : 200; x.fillStyle = `rgba(${v},${v},${v},${.06 + r() * .16})`; x.fillRect(r() * n, r() * n, 1 + r() * 2, 1 + r() * 2); }
    for (let i = 0; i < 260; i++) { const q = 1.5 + r() * r() * 6, a = r() * 6.3, v = 130 + r() * 80 | 0; wrap(x, r() * n, r() * n, 12, () => { x.rotate(a); x.fillStyle = 'rgba(20,18,16,.35)'; x.beginPath(); x.ellipse(1, 1.6, q * 1.1, q * .85, 0, 0, 6.3); x.fill(); x.fillStyle = `rgb(${v},${v},${v})`; x.beginPath(); x.ellipse(0, 0, q, q * .75, 0, 0, 6.3); x.fill(); }); }
  });
  const d = new Uint8Array(n * n * 4);
  for (let k = 0; k < n * n; k++) {
    const crack = Math.abs(N2[k] - .5) * 9, ridge = Math.abs(((N2[k] * 7) % 1) - .5);
    d[k * 4] = clamp(grass[k * 4] + (N[k] - .5) * 150, 0, 255); d[k * 4 + 1] = clamp(soil[k * 4] + (N[k] - .5) * 130, 0, 255);
    d[k * 4 + 2] = clamp((.32 + .3 * ridge + .5 * (N[k] - .5) + .16 * Math.min(1, crack)) * 255, 0, 255); d[k * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}

// 건물 겉면 여덟 가지. 텍스처 배열 하나라서 재질과 드로 콜이 늘지 않는다.
const LY = { plaster: 0, brick: 1, siding: 2, roof: 3, concrete: 4, wood: 5, metal: 6, stone: 7 };
const LAYER_OF = new Map([[0xd9cbb0, 0], [0xd6d0c4, 0], [0xc7b7a0, 7], [0xc9a48a, 1], [0xb9c4c9, 2], [0xa8b59a, 2], [0x9c3b2e, 2], [0x8a5a4a, 1], [0x8a5a48, 1], [0x5a3a30, 1],
  [0x8d8a80, 7], [0x827f76, 7], [0x6f6c64, 7], [0x7d7a72, 7], [0x9a7b4f, 5], [0x7b6547, 5], [0x5b4a36, 5], [0x6f5a41, 5], [0x7d6f5c, 5], [0x8f8371, 5], [0x5f5a52, 5],
  [0x8e989c, 6], [0xb5523b, 6], [0x3f6f8f, 6], [0x4f7a52, 6], [0xc79a3a, 6], [0x55603f, 6], [0x6b6f5a, 6], [0x3f4a3a, 6], [0x6b6f73, 6], [0xece6da, 0], [0xf0f0f0, 0]]);
const layerOf = col => { const l = LAYER_OF.get(col); return l === undefined ? LY.concrete : l; };
function surfaceTexture() {
  const n = 512, r = mulberry32(5150), data = new Uint8Array(n * n * 4 * 8), g = (v, a) => `rgba(${v},${v},${v},${a})`;
  const cloud = tileNoise(n, 4, 5, 33);
  const grime = (x, cnt, a) => { for (let i = 0; i < cnt; i++) { x.fillStyle = g(r() < .6 ? 30 : 255, a * (.3 + r() * .7)); x.fillRect(r() * n, r() * n, 1 + r() * 2, 1 + r() * 2); } };
  const drips = (x, cnt) => { for (let i = 0; i < cnt; i++) { const l = 30 + r() * 120, y = r() * n, gr = x.createLinearGradient(0, y, 0, y + l); gr.addColorStop(0, g(40, .13)); gr.addColorStop(1, g(40, 0)); x.fillStyle = gr; x.fillRect(r() * n, y, 1 + r() * 4, l); } };
  const paint = [
    x => { x.fillStyle = g(214, 1); x.fillRect(0, 0, n, n); grime(x, 9000, .07); drips(x, 40); x.strokeStyle = g(60, .22); for (let i = 0; i < 5; i++) { let a = r() * n, b = r() * n; x.beginPath(); x.moveTo(a, b); for (let k = 0; k < 9; k++) x.lineTo(a += (r() - .5) * 26, b += 5 + r() * 12); x.stroke(); } },
    x => { x.fillStyle = g(208, 1); x.fillRect(0, 0, n, n); const H = 32, W_ = 64; for (let j = 0; j < 16; j++) for (let i = -1; i < 8; i++) { const v = 142 + r() * 62 | 0, X = i * W_ + (j % 2 ? 32 : 0), Y = j * H; for (const ox of i < 0 ? [0, n] : [0]) { x.fillStyle = g(v, 1); x.fillRect(X + ox + 2, Y + 2, W_ - 4, H - 4); x.fillStyle = g(255, .16); x.fillRect(X + ox + 2, Y + 2, W_ - 4, 3); x.fillStyle = g(20, .24); x.fillRect(X + ox + 2, Y + H - 6, W_ - 4, 4); } } grime(x, 9000, .12); },
    x => { for (let j = 0; j < 8; j++) { const Y = j * 64, v = 204 + r() * 22 | 0; x.fillStyle = g(v, 1); x.fillRect(0, Y, n, 64); const gr = x.createLinearGradient(0, Y, 0, Y + 64); gr.addColorStop(0, g(20, .42)); gr.addColorStop(.16, g(20, .06)); gr.addColorStop(.9, g(255, .12)); gr.addColorStop(1, g(255, .3)); x.fillStyle = gr; x.fillRect(0, Y, n, 64); x.fillStyle = g(30, .4); x.fillRect(r() * n | 0, Y, 2, 64); for (let i = 0; i < 26; i++) { x.fillStyle = g(50, .06 + r() * .08); x.fillRect(r() * n, Y + r() * 62, 30 + r() * 120, 1); } } grime(x, 3000, .08); },
    x => { x.fillStyle = g(70, 1); x.fillRect(0, 0, n, n); for (let j = 0; j < 9; j++) for (let i = -1; i < 8; i++) { const v = 150 + r() * 70 | 0, X = i * 64 + (j % 2 ? 32 : 0), Y = (j - 1) * 64; for (const ox of i < 0 ? [0, n] : [0]) { const gr = x.createLinearGradient(0, Y, 0, Y + 78); gr.addColorStop(0, g(v * .5 | 0, 1)); gr.addColorStop(.55, g(v, 1)); gr.addColorStop(1, g(Math.min(255, v * 1.15) | 0, 1)); x.fillStyle = gr; x.beginPath(); x.moveTo(X + ox + 2, Y); x.lineTo(X + ox + 62, Y); x.lineTo(X + ox + 62, Y + 62); x.quadraticCurveTo(X + ox + 32, Y + 80, X + ox + 2, Y + 62); x.fill(); x.strokeStyle = g(20, .5); x.lineWidth = 2; x.stroke(); } } grime(x, 6000, .1); },
    x => { x.fillStyle = g(204, 1); x.fillRect(0, 0, n, n); grime(x, 14000, .1); drips(x, 30); x.fillStyle = g(30, .3); for (const p of [0, 256]) { x.fillRect(p, 0, 2, n); x.fillRect(0, p, n, 2); } x.fillStyle = g(40, .4); for (const a of [40, 216, 296, 472]) for (const b of [40, 216, 296, 472]) { x.beginPath(); x.arc(a, b, 4, 0, 6.3); x.fill(); } },
    x => { for (let i = 0; i < 8; i++) { const v = 172 + r() * 52 | 0; x.fillStyle = g(v, 1); x.fillRect(i * 64, 0, 64, n); for (let k = 0; k < 46; k++) { x.fillStyle = g(r() < .7 ? 50 : 255, .05 + r() * .1); x.fillRect(i * 64 + r() * 62, r() * n, 1 + r() * 1.5, 40 + r() * 200); } x.fillStyle = g(15, .6); x.fillRect(i * 64, 0, 3, n); x.fillStyle = g(255, .14); x.fillRect(i * 64 + 3, 0, 2, n); const Y = r() * n | 0; x.fillStyle = g(15, .5); x.fillRect(i * 64, Y, 64, 3); } },
    x => { for (let i = 0; i < 16; i++) { const gr = x.createLinearGradient(i * 32, 0, i * 32 + 32, 0); gr.addColorStop(0, g(108, 1)); gr.addColorStop(.35, g(226, 1)); gr.addColorStop(.6, g(206, 1)); gr.addColorStop(1, g(108, 1)); x.fillStyle = gr; x.fillRect(i * 32, 0, 32, n); } drips(x, 90); grime(x, 5000, .12); x.fillStyle = g(30, .35); x.fillRect(0, 0, n, 4); },
    x => { x.fillStyle = g(96, 1); x.fillRect(0, 0, n, n); for (let j = 0; j < 8; j++) { let X = -(r() * 60) | 0; const X0 = X; while (X < n + X0) { const w = Math.min(46 + r() * 70 | 0, n + X0 - X), v = 158 + r() * 62 | 0; for (const ox of [0, n]) { x.fillStyle = g(v, 1); x.fillRect(X + ox + 2, j * 64 + 2, w - 4, 60); x.fillStyle = g(255, .2); x.fillRect(X + ox + 2, j * 64 + 2, w - 4, 5); x.fillStyle = g(10, .26); x.fillRect(X + ox + 2, j * 64 + 54, w - 4, 8); } X += w; } } grime(x, 16000, .14); }];
  paint.forEach((f, l) => {
    const x = canvasOf(n, n).getContext('2d', { willReadFrequently: true }); f(x); const s = x.getImageData(0, 0, n, n).data, o = l * n * n * 4;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = ((n - 1 - j) * n + i) * 4, b = o + (j * n + i) * 4, k = .91 + .18 * cloud[j * n + i]; data[b] = clamp(s[a] * k, 0, 255); data[b + 1] = clamp(s[a + 1] * k * .995, 0, 255); data[b + 2] = clamp(s[a + 2] * k * .98, 0, 255); data[b + 3] = 255; }
  });
  const t = new THREE.DataTexture2DArray(data, n, n, 8); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}

// 잎 그림: 왼쪽 위 활엽 잎 뭉치, 오른쪽 위 침엽 가지, 아래는 나무껍질
function leafTexture() {
  const n = 512, h = 256, c = canvasOf(n, n), x = c.getContext('2d'), r = mulberry32(616);
  const leaf = (px, py, a, l, v) => { x.save(); x.translate(px, py); x.rotate(a); x.fillStyle = `rgb(${v},${v},${v})`; x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(l * .42, -l * .5, 0, -l); x.quadraticCurveTo(-l * .42, -l * .5, 0, 0); x.fill(); x.strokeStyle = 'rgba(20,20,20,.28)'; x.lineWidth = 1; x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -l * .9); x.stroke(); x.restore(); };
  for (let i = 0; i < 330; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * 98 * (.8 + .2 * Math.sin(a * 5)), k = i / 330; leaf(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, a + 1.57 + (r() - .5) * 1.6, 20 + r() * 15, 105 + k * 105 + r() * 40 | 0); }
  x.save(); x.beginPath(); x.rect(h + 2, 0, h - 4, h); x.clip(); x.lineCap = 'round';
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < 46; i++) { const k = i / 46, bx = h + 6 + k * 236, w = (1 - k * .78) * 112; for (const s of [-1, 1]) for (let q = 0; q < 6; q++) { const v = 90 + pass * 60 + r() * 80 | 0, l = w * (.55 + r() * .45); x.strokeStyle = `rgb(${v},${v},${v})`; x.lineWidth = 3.2 + r() * 2; x.beginPath(); x.moveTo(bx, 128 + s * r() * 10); x.quadraticCurveTo(bx + l * .3, 128 + s * l * .5, bx + l * .34 + r() * 14, 128 + s * l); x.stroke(); } }
  x.restore();
  x.fillStyle = '#b4b4b4'; x.fillRect(0, h, n, h); for (let i = 0; i < 1500; i++) { x.fillStyle = r() < .6 ? `rgba(20,20,20,${.1 + r() * .3})` : `rgba(255,255,255,${.08 + r() * .2})`; x.fillRect(r() * n, h + r() * h, 2 + r() * 4, 14 + r() * 60); }
  // 투명한 곳에도 잎 색을 채워 둔다(축소될 때 가장자리에 검은 테가 끼지 않게).
  const d = x.getImageData(0, 0, n, n).data, o = new Uint8Array(n * n * 4); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = ((n - 1 - j) * n + i) * 4, b = (j * n + i) * 4, z = d[a + 3] < 24; for (let e = 0; e < 3; e++) o[b + e] = z ? 118 : d[a + e]; o[b + 3] = d[a + 3]; }
  const t = new THREE.DataTexture(o, n, n, THREE.RGBAFormat); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; t.encoding = THREE.sRGBEncoding; t.anisotropy = 2; return t;
}

// ---------- 셰이더 조각 ----------
const BAKE_GLSL = 'uniform sampler2D bake; uniform float uHi; uniform vec3 uCam; varying vec3 vWp;\nfloat bakeSun(float r, float d){ return mix(r, 1., uHi * (1. - smoothstep(78., 106., d))); }\n';
const sunCut = f => f.replace('* getShadowMask()', '* getShadowMask() * bsh').replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directDiffuse *= bsh; reflectedLight.directSpecular *= bsh;');
// 땅: 비탈은 바위, 물가는 모래, 길과 집 둘레는 흙. 가까이서는 잔무늬, 멀리서는 넓은 얼룩만 남겨 바둑판 무늬를 없앤다.
function groundMat(m) {
  m.onBeforeCompile = s => {
    s.uniforms.bake = VIS.bake; s.uniforms.uHi = VIS.hi; s.uniforms.uCam = VIS.cam;
    s.vertexShader = 'attribute vec2 sp; varying vec2 vSp; varying vec3 vWp;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWp = position; vSp = sp;');
    s.fragmentShader = 'varying vec2 vSp;\n' + BAKE_GLSL + sunCut(s.fragmentShader).replace('#include <color_fragment>', '').replace('#include <map_fragment>', `
      vec4 bk = texture2D(bake, vWp.xz / 3200. + .5); float dst = distance(vWp, uCam), bsh = bakeSun(bk.r, dst);
      vec3 de = mix(texture2D(map, vUv).rgb, vec3(.5), smoothstep(25., 190., dst)), mc = mix(texture2D(map, mat2(.21, .13, -.13, .21) * vUv).rgb, vec3(.5), smoothstep(70., 420., dst) * .8);
      float rock = smoothstep(.3, .7, vSp.x + (mc.b - .45) * .9), sand = vSp.y, dirt = smoothstep(.28, .62, bk.b + (mc.g - .5) * .7 + (de.g - .5) * .35) * (1. - rock);
      vec3 gc = vColor * (.5 + bk.g * .5); gc = mix(gc, gc * vec3(1.22, 1.03, .72), smoothstep(.5, .8, bk.g) * (1. - sand) * .7);
      gc = mix(gc, vec3(.2, .135, .078) * (.85 + .3 * bk.g), dirt * .85 * (1. - sand)); gc = mix(gc, vec3(.185, .17, .148), rock);
      float soil = max(dirt, sand), dt = mix(mix(de.r, de.g, soil), de.b * 1.12, rock) * mix(mix(mc.r, mc.g, soil), mc.b * 1.12, rock) * 4.;
      diffuseColor.rgb *= gc * mix(1., dt, .85) * (.62 + .38 * bk.r);`);
  }; return m;
}
// 길: 땅과 같은 그림자를 받는다.
function roadMat(m) {
  m.onBeforeCompile = s => {
    s.uniforms.bake = VIS.bake; s.uniforms.uHi = VIS.hi; s.uniforms.uCam = VIS.cam; s.vertexShader = 'attribute vec4 rd; varying vec4 vRd; varying vec3 vWp;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWp = position; vRd = rd;');
    // vRd: 가운데에서의 거리(m), 길이(m), 교차로 밖이면 1, 길 반너비. 흰 줄과 갓길, 바퀴 자국을 여기서 그린다.
    s.fragmentShader = 'varying vec4 vRd;\n' + BAKE_GLSL + sunCut(s.fragmentShader).replace('#include <map_fragment>', '#include <map_fragment>\n float au = abs(vRd.x), ed = vRd.w - au, aa = fwidth(vRd.x) + .01, gr = .65 + diffuseColor.g * 1.6; diffuseColor.rgb *= 1. - .22 * vRd.z * (1. - smoothstep(.1, .55, abs(au - vRd.w * .42)));\n float ln = smoothstep(.3 - aa, .3 + aa, ed) * (1. - smoothstep(.58 - aa, .58 + aa, ed)), ds = (1. - smoothstep(.13 - aa, .13 + aa, au)) * step(fract(vRd.y / 8.), .46) * step(.99, vRd.z) * min(1., .26 / aa);\n diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(.26, .25, .21) * gr, 1. - smoothstep(.0, .3, ed)), vec3(.72, .71, .66) * min(gr, 1.), max(ln, ds) * .9);\n vec4 bk = texture2D(bake, vWp.xz / 3200. + .5); float bsh = bakeSun(bk.r, distance(vWp, uCam)); diffuseColor.rgb *= (.7 + bk.g * .35) * (.62 + .38 * bk.r);');
  }; return m;
}
// 건물: 정점마다 적힌 번호로 겉면 질감을 고른다.
function surfaceMat(m, tex) {
  if (!tex) return m;
  m.onBeforeCompile = s => {
    s.uniforms.arr = { value: tex }; s.vertexShader = 'attribute float ly; attribute vec2 uw; varying vec3 vUl;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vUl = vec3(uw, ly);');
    s.fragmentShader = 'precision mediump sampler2DArray; uniform sampler2DArray arr; varying vec3 vUl;\n' + s.fragmentShader.replace('#include <map_fragment>', 'vec3 tl = texture(arr, vec3(vUl.xy, floor(vUl.z + .5))).rgb; diffuseColor.rgb *= tl * tl * 1.7;');
  }; return m;
}
// 나무: near=true는 카드 잎(가까이), false는 덩어리 나무(멀리). 거리 rLeaf에서 서로 자리를 바꾼다.
function leafMat(near, tex, k) {
  const m = new THREE.MeshLambertMaterial(near ? { map: tex, vertexColors: true, alphaTest: .42, side: THREE.DoubleSide } : { vertexColors: true });
  m.customProgramCacheKey = () => 'leaf' + near;
  m.onBeforeCompile = s => {
    s.uniforms.wt = VIS.wind; s.uniforms.rl = VIS.rLeaf; s.uniforms.rk = { value: k }; s.uniforms.uCam = VIS.cam;
    s.vertexShader = 'uniform float wt, rl, rk; uniform vec3 uCam;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 io = (modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xyz; float wp = io.x * .37 + io.z * .23, wk = max(0., position.y - 1.) * .022;
      transformed.x += sin(wt * 1.4 + wp + position.y * .6) * wk; transformed.z += cos(wt * 1.1 + wp * 1.3) * wk * .7;
      ${near ? 'transformed += normal * sin(wt * 3.1 + position.x * 4. + position.z * 3.) * .03 * step(.1, uv.y - .5);' : ''}
      if (distance(io.xz, uCam.xz) ${near ? '>=' : '<'} rl * rk) transformed = vec3(0.);`);
    if (near) s.fragmentShader = s.fragmentShader.replace('( gl_FrontFacing ) ? vIndirectFront : vIndirectBack', 'vIndirectFront').replace('( gl_FrontFacing ) ? vLightFront : vLightBack', 'vLightFront');
  }; return m;
}
function grassMat() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = s => {
    s.uniforms.bake = VIS.bake; s.uniforms.wt = VIS.wind;
    s.vertexShader = 'uniform sampler2D bake; uniform float wt;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vec3 io = instanceMatrix[3].xyz; float wk = position.y * position.y * .5; transformed.x += (sin(wt * 1.8 + io.x * .5 + io.z * .3) + .5 * sin(wt * 4.3 + io.x * 2.)) * wk; transformed.z += cos(wt * 1.5 + io.z * .6) * wk;').replace('#include <lights_lambert_vertex>', '#include <lights_lambert_vertex>\n vLightFront *= texture2D(bake, io.xz / 3200. + .5).r;');
    s.fragmentShader = s.fragmentShader.replace('( gl_FrontFacing ) ? vIndirectFront : vIndirectBack', 'vIndirectFront').replace('( gl_FrontFacing ) ? vLightFront : vLightBack', 'vLightFront');
  }; return m;
}

// ---------- 식물 모양 ----------
function geoOf(P, N, C, U, I) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); if (U) g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); if (I) g.setIndex(I); return g;
}
const TRUNK = [.30, .215, .15], PINE = [.085, .15, .07], BROAD = [.165, .24, .065], BUSH = [.125, .2, .06];
function plantGeos() {
  const mk = () => ({ P: [], N: [], C: [], U: [], I: [] });
  const vtx = (o, p, nn, c, u, v) => { const l = Math.hypot(nn[0], nn[1], nn[2]) || 1; o.P.push(p[0], p[1], p[2]); o.N.push(nn[0] / l, nn[1] / l, nn[2] / l); o.C.push(c[0], c[1], c[2]); o.U.push(u, v); };
  const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
  const trunk = (o, seg, r0, r1, h) => { const b = o.P.length / 3; for (let i = 0; i <= seg; i++) { const a = i / seg * 6.283, x = Math.cos(a), z = Math.sin(a); vtx(o, [x * r0, -.4, z * r0], [x, .1, z], mul(TRUNK, .62), i / seg, .02); vtx(o, [x * r1, h, z * r1], [x, .1, z], TRUNK, i / seg, .48); if (i) { const q = b + i * 2; o.I.push(q - 2, q - 1, q, q, q - 1, q + 1); } } };
  // 잎 카드 뭉치: 법선을 뭉치 중심에서 바깥으로 눕혀 둥글게 빛을 받게 한다.
  const puffs = (o, r, cnt, cen, rad, size, col) => {
    for (let i = 0; i < cnt; i++) {
      const y = 1 - (i + .5) / cnt * 1.8, a = i * 2.39996 + r() * .5, q = Math.sqrt(Math.max(0, 1 - y * y)), k = .55 + r() * .22, d = [Math.cos(a) * q, y, Math.sin(a) * q], c = [cen[0] + d[0] * rad[0] * k, cen[1] + d[1] * rad[1] * k, cen[2] + d[2] * rad[2] * k];
      const n = new THREE.Vector3(d[0] + (r() - .5) * .9, d[1] * .8 + (r() - .5) * .9, d[2] + (r() - .5) * .9).normalize(), ux = new THREE.Vector3(r() - .5, r() - .5, r() - .5).cross(n).normalize(), uy = n.clone().cross(ux), s = size * (.8 + r() * .4) / 2, b = o.P.length / 3;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = [0, 1, 2].map(j => c[j] + (ux.getComponent(j) * sx + uy.getComponent(j) * sy) * s), ny = (p[1] - cen[1]) / rad[1]; vtx(o, p, [p[0] - cen[0], (p[1] - cen[1]) * 1.2 + .5, p[2] - cen[2]], mul(col, clamp(.88 + ny * .5, .35, 1.4)), .25 + sx * .235, .75 + sy * .235); }
      o.I.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
  };
  const blob = (o, cen, rad, sd, col, det) => { const g = new THREE.IcosahedronGeometry(1, det || 0), p = g.attributes.position, b = o.P.length / 3; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + (hash2(Math.round(x * 50), Math.round(y * 50) + Math.round(z * 50) * 31, sd) - .5) * .34; const mo = .72 + hash2(i, sd, 77) * .5; vtx(o, [cen[0] + x * rad[0] * k, cen[1] + y * rad[1] * k, cen[2] + z * rad[2] * k], [x, y * 1.1 + .25, z], mul(col, (.8 + y * .45) * mo), 0, 0); o.I.push(b + i); } };
  const done = o => geoOf(o.P, o.N, o.C, o.U, o.I), out = {}; let r = mulberry32(31);
  { // 침엽수
    const o = mk(); trunk(o, 6, .3, .06, 8.6); const L = 8;
    for (let l = 0; l < L; l++) { const k = l / (L - 1), y = lerp(2.1, 8.7, k), len = lerp(2.75, .55, Math.pow(k, .85)), cnt = l < 5 ? 7 : 5;
      for (let i = 0; i < cnt; i++) { const a = (i + r() * .5) / cnt * 6.283 + l * .9, ca = Math.cos(a), sa = Math.sin(a), ll = len * (.85 + r() * .3), dr = ll * (.42 - k * .1), hw = ll * .4, b = o.P.length / 3, y0 = y + .28, sh = .8 + r() * .35;
        // 가지 하나는 지붕처럼 접힌 카드 두 장
        const pt = (u, w) => [ca * ll * u - sa * w * hw, y0 - dr * u - Math.abs(w) * hw * .55, sa * ll * u + ca * w * hw];
        for (const [u, w, c] of [[0, 0, .5], [1, 0, 1.25], [0, -1, .42], [1, -1, 1.05], [0, 1, .42], [1, 1, 1.05]]) vtx(o, pt(u, w), [ca * .8 - sa * w * .3, .75, sa * .8 + ca * w * .3], mul(PINE, c * sh * (.8 + k * .4)), .515 + u * .47, .75 + w * .235);
        o.I.push(b, b + 1, b + 2, b + 2, b + 1, b + 3, b, b + 4, b + 1, b + 4, b + 5, b + 1); } }
    const b = o.P.length / 3; for (const q of [0, 1.57]) { const x = Math.cos(q) * .4, z = Math.sin(q) * .4, e = o.P.length / 3; vtx(o, [-x, 8.1, -z], [0, 1, 0], PINE, .52, .52); vtx(o, [x, 8.1, z], [0, 1, 0], PINE, .52, .98); vtx(o, [0, 9.7, 0], [0, 1, 0], mul(PINE, 1.4), .99, .75); o.I.push(e, e + 1, e + 2); }
    out.pine = done(o);
  }
  { // 활엽수
    const o = mk(); trunk(o, 6, .34, .17, 4.6); puffs(o, r, 22, [0, 5.5, 0], [2.7, 2.1, 2.7], 2.7, BROAD); puffs(o, r, 9, [1.15, 6.8, .5], [1.6, 1.3, 1.6], 1.9, mul(BROAD, 1.1)); puffs(o, r, 7, [-1.2, 5.9, -.7], [1.5, 1.2, 1.5], 1.8, mul(BROAD, .95)); out.broad = done(o);
  }
  { const o = mk(); puffs(o, r, 11, [0, .1, 0], [1.05, .95, 1.05], 1.25, BUSH); out.bush = done(o); }
  { // 멀리 보이는 침엽수: 층마다 처진 원뿔
    const o = mk(); trunk(o, 4, .3, .2, 2.4);
    [[2.0, 2.55, 4.6], [3.9, 2.0, 6.5], [5.8, 1.45, 8.1], [7.5, .85, 9.6]].forEach(([y, R, t], l) => { const seg = 7, b = o.P.length / 3; for (let i = 0; i <= seg; i++) { const a = i / seg * 6.283 + l * .7, q = R * (.86 + (i % 2) * .22), c = Math.cos(a), s = Math.sin(a); vtx(o, [c * q, y - (i % 2) * .3, s * q], [c, .7, s], mul(PINE, .5 + l * .09), 0, 0); vtx(o, [0, t, 0], [c, .9, s], mul(PINE, 1 + l * .1), 0, 0); if (i) { const e = b + i * 2; o.I.push(e - 2, e - 1, e); } } });
    out.pineFar = done(o);
  }
  { const o = mk(); trunk(o, 4, .34, .2, 4); blob(o, [0, 5.5, 0], [2.5, 2.1, 2.5], 5, mul(BROAD, .8), 1); blob(o, [1.2, 6.8, .5], [1.6, 1.35, 1.6], 9, mul(BROAD, .9)); blob(o, [-1.3, 6.1, -.8], [1.5, 1.35, 1.5], 13, mul(BROAD, .8)); blob(o, [.3, 4.9, 1.6], [1.4, 1.1, 1.4], 17, mul(BROAD, .7)); out.broadFar = done(o); }
  { const o = mk(); blob(o, [0, .05, 0], [1.05, .95, 1.05], 7, mul(BUSH, .9)); out.bushFar = done(o); }
  { // 풀 한 포기: 삼각형 잎(투명 판이 아니라서 겹쳐 그려도 싸다)
    const P = [], N = [], C = []; for (let i = 0; i < 15; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * .62, x = Math.cos(a) * d, z = Math.sin(a) * d, h = .13 + r() * .27, w = .012 + r() * .013, b = r() * 6.283, lx = (r() - .5) * .3, lz = (r() - .5) * .3, k = .85 + r() * .4; P.push(x - Math.cos(b) * w, -.04, z - Math.sin(b) * w, x + Math.cos(b) * w, -.04, z + Math.sin(b) * w, x + lx, h, z + lz); N.push(0, 1, 0, 0, 1, 0, 0, 1, 0); C.push(.7, .7, .7, .7, .7, .7, 1.4 * k, 1.36 * k, 1.05 * k); }
    out.grass = geoOf(P, N, C);
  }
  return out;
}

// ---------- 구운 그림 ----------
// R: 햇빛(1)과 그림자(0), G: 넓은 얼룩, B: 흙길. 섬 전체를 한 장에 담아 땅·길·풀이 함께 쓴다.
function bakeGround(W, blds, trees, rocks, bushes, roads, env) {
  const n = BAKE_N, k = n / MAP, c = canvasOf(n, n), x = c.getContext('2d'), X = v => (v + HALF) * k;
  { const m = 256, N = tileNoise(m, 7, 5, W.seed % 9973), s = canvasOf(m, m), q = s.getContext('2d'), im = q.createImageData(m, m); for (let i = 0; i < m * m; i++) { im.data[i * 4] = 255; im.data[i * 4 + 1] = clamp((N[i] - .5) * 2 + .5, 0, 1) * 255; im.data[i * 4 + 2] = 0; im.data[i * 4 + 3] = 255; } q.putImageData(im, 0, 0); x.imageSmoothingQuality = 'high'; for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) x.drawImage(s, a * n / 2, b * n / 2, n / 2, n / 2); }
  // 흙: 길섶, 집 둘레
  x.globalCompositeOperation = 'lighter'; x.lineCap = x.lineJoin = 'round';
  const path = rs => { x.beginPath(); rs.forEach((p, i) => i ? x.lineTo(X(p.x), X(p.z)) : x.moveTo(X(p.x), X(p.z))); x.stroke(); };
  for (const [w, a] of [[15, 46], [11.5, 60], [9, 70]]) { x.lineWidth = w * k; x.strokeStyle = `rgb(0,0,${a})`; roads.forEach(path); }
  for (const b of blds) for (const [e, a] of [[4.2, 40], [2.6, 50], [1.2, 60]]) { x.fillStyle = `rgb(0,0,${a})`; x.fillRect(X(b.x - b.w / 2 - e), X(b.z - b.d / 2 - e), (b.w + e * 2) * k, (b.d + e * 2) * k); }
  // 그림자: 해 방향으로 늘인 모양을 곱한다. 흐린 날은 바로 아래만 옅게.
  x.globalCompositeOperation = 'multiply'; const sx = -env.dir.x / env.dir.y, sz = -env.dir.z / env.dir.y, len = Math.hypot(sx, sz) || 1, cap = env.nosun ? 0 : Math.min(1, 2.1 / len), dx = sx * cap, dz = sz * cap, dark = env.nosun ? 150 : 16;
  const hull = (x0, z0, x1, z1, h, grow) => { // 직사각형을 (dx,dz)*h만큼 끌고 간 자취(육각형)
    const p = [[x0 - grow, z0 - grow], [x1 + grow, z0 - grow], [x1 + grow, z1 + grow], [x0 - grow, z1 + grow]], ox = dx * h, oz = dz * h, q = p.concat(p.map(a => [a[0] + ox, a[1] + oz])).sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = l => { const s = []; for (const a of l) { while (s.length > 1 && cr(s[s.length - 2], s[s.length - 1], a) <= 0) s.pop(); s.push(a); } s.pop(); return s; };
    half(q).concat(half(q.slice().reverse())).forEach((a, i) => i ? x.lineTo(X(a[0]), X(a[1])) : x.moveTo(X(a[0]), X(a[1]))); x.closePath();
  };
  const boxes = grow => { x.beginPath(); for (const b of blds) hull(b.x - b.w / 2, b.z - b.d / 2, b.x + b.w / 2, b.z + b.d / 2, (b.nf > 1 ? b.nf * 3.44 : b.h) + (b.roofH || .6) * .6, grow); for (const s of W.shade) hull(s[0], s[1], s[2], s[3], s[4], grow * .5); x.fill(); };
  x.fillStyle = `rgb(${env.nosun ? 200 : 165},255,255)`; boxes(1.1); x.fillStyle = `rgb(${dark + 30},255,255)`; boxes(.1);
  const spot = canvasOf(32, 32); { const q = spot.getContext('2d'), g = q.createRadialGradient(16, 16, 2, 16, 16, 16); g.addColorStop(0, `rgba(${dark},255,255,.9)`); g.addColorStop(.6, `rgba(${dark},255,255,.6)`); g.addColorStop(1, `rgba(${dark},255,255,0)`); q.fillStyle = g; q.fillRect(0, 0, 32, 32); }
  const ang = Math.atan2(dz, dx), drop = (px, pz, r, h) => { const l = Math.hypot(dx, dz) * h; x.save(); x.translate(X(px + dx * h * .5), X(pz + dz * h * .5)); x.rotate(ang); x.drawImage(spot, -(r + l / 2) * k, -r * k, (r * 2 + l) * k, r * 2 * k); x.restore(); };
  for (const t of trees) { if (t[4] >= .32) drop(t[0], t[2], 3 * t[3], 6.5 * t[3]); else { const h = 5.2 * t[3]; drop(t[0] + dx * h * .6, t[2] + dz * h * .6, 3.9 * t[3], 3 * t[3]); drop(t[0], t[2], .8 * t[3], 3.4 * t[3]); } }
  for (const r of rocks) drop(r[0], r[2], r[3] * 1.3, r[3] * .7); for (const b of bushes) drop(b[0], b[2], b[3] * 1.5, b[3] * .7);
  if (VIS.bake.value) VIS.bake.value.dispose(); const t = new THREE.CanvasTexture(c); t.flipY = false; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; VIS.bake.value = t; return t;
}
