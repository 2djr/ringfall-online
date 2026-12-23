'use strict';
// ===== 공용 유틸 / 아이템 정의 / 월드 생성 (시드 기반: 모든 접속자가 같은 맵을 만든다) =====
const MAP = 3200, HALF = 1600, GN = 256, CS = MAP / GN, CELL = 16;
// 색은 선형 공간에서 계산하고 화면에 낼 때 sRGB로 바꾼다. 16진수 색은 여기서 한 번에 선형으로 변환한다.
{ const sh = THREE.Color.prototype.setHex; THREE.Color.prototype.setHex = function (h) { sh.call(this, h); return this.convertSRGBToLinear(); }; }
const lin = v => Math.pow(v, 2.2);
// 절차적 질감: 외부 그림 파일 없이 캔버스로 만든다.
let TEX = null;
// 길 재질: 흰 줄, 점선, 갓길, 바퀴 자국을 셰이더로 그린다.
function roadMat(m) {
  m.onBeforeCompile = s => {
    s.vertexShader = 'attribute vec4 rd; varying vec4 vRd;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vRd = rd;');
    // vRd: 가운데에서의 거리(m), 길이(m), 교차로 밖이면 1, 길 반너비. 흰 줄과 갓길, 바퀴 자국을 여기서 그린다.
    s.fragmentShader = 'varying vec4 vRd;\n' + s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n float au = abs(vRd.x), ed = vRd.w - au, aa = fwidth(vRd.x) + .01, gr = .65 + diffuseColor.g * 1.6; diffuseColor.rgb *= 1. - .22 * vRd.z * (1. - smoothstep(.1, .55, abs(au - vRd.w * .42)));\n float ln = smoothstep(.3 - aa, .3 + aa, ed) * (1. - smoothstep(.58 - aa, .58 + aa, ed)), ds = (1. - smoothstep(.13 - aa, .13 + aa, au)) * step(fract(vRd.y / 8.), .46) * step(.99, vRd.z) * min(1., .26 / aa);\n diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(.26, .25, .21) * gr, 1. - smoothstep(.0, .3, ed)), vec3(.72, .71, .66) * min(gr, 1.), max(ln, ds) * .9);');
  }; return m;
}
function makeTextures() {
  if (TEX) return TEX;
  const mk = (n, fn, srgb) => { const c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d'), im = x.createImageData(n, n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const v = fn(i, j, n), k = (j * n + i) * 4; im.data[k] = v[0]; im.data[k + 1] = v[1]; im.data[k + 2] = v[2]; im.data[k + 3] = 255; } x.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.encoding = THREE.sRGBEncoding; return t; };
  const r = mulberry32(4242), wv = (i, j, n, a, b) => Math.sin(i / n * 6.283 * a) * Math.sin(j / n * 6.283 * b);
  // 붓으로 그리는 질감: 큰 얼룩(이어 붙여도 끊기지 않게 9번 찍는다) 위에 잔 무늬를 얹는다.
  const cv = (n, draw) => { const c = document.createElement('canvas'); c.width = c.height = n; draw(c.getContext('2d'), n); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; t.encoding = THREE.sRGBEncoding; return t; };
  const blots = (x, n, cnt, r0, r1, dark, light) => { for (let i = 0; i < cnt; i++) { const px = r() * n, py = r() * n, rad = r0 + r() * (r1 - r0), col = r() < .5 ? dark : light; for (const dx of [-n, 0, n]) for (const dy of [-n, 0, n]) { if (px + dx + rad < 0 || px + dx - rad > n || py + dy + rad < 0 || py + dy - rad > n) continue; const g = x.createRadialGradient(px + dx, py + dy, 0, px + dx, py + dy, rad); g.addColorStop(0, col); g.addColorStop(1, 'rgba(128,128,128,0)'); x.fillStyle = g; x.fillRect(px + dx - rad, py + dy - rad, rad * 2, rad * 2); } } };
  const specks = (x, n, cnt, a) => { for (let i = 0; i < cnt; i++) { x.fillStyle = r() < .5 ? `rgba(20,20,16,${a * (.4 + r() * .6)})` : `rgba(255,255,245,${a * (.4 + r() * .6)})`; x.fillRect(r() * n, r() * n, 1 + r() * 1.6, 1 + r() * 1.6); } };
  TEX = {
    ground: cv(512, (x, n) => {
      x.fillStyle = '#bcbcb4'; x.fillRect(0, 0, n, n); blots(x, n, 60, 40, 120, 'rgba(70,76,58,.2)', 'rgba(250,255,236,.2)'); blots(x, n, 160, 6, 22, 'rgba(60,62,50,.2)', 'rgba(255,255,240,.16)');
      for (let i = 0; i < 12000; i++) { const px = r() * n, py = r() * n, l = 3 + r() * 8, a = (r() - .5) * 1.3; x.strokeStyle = r() < .5 ? `rgba(38,46,28,${.1 + r() * .28})` : `rgba(250,255,222,${.08 + r() * .24})`; x.lineWidth = 1; x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.sin(a) * l, py - Math.cos(a) * l); x.stroke(); }
      specks(x, n, 900, .3);
    }),
    wall: cv(512, (x, n) => {
      x.fillStyle = '#e4e2dc'; x.fillRect(0, 0, n, n); blots(x, n, 26, 50, 150, 'rgba(90,84,70,.16)', 'rgba(255,255,250,.2)');
      for (let j = 0; j < n; j += 64) { const g = x.createLinearGradient(0, j, 0, j + 64); g.addColorStop(0, 'rgba(255,255,255,.12)'); g.addColorStop(.85, 'rgba(0,0,0,.05)'); g.addColorStop(1, 'rgba(0,0,0,.2)'); x.fillStyle = g; x.fillRect(0, j, n, 64); x.fillStyle = 'rgba(40,36,30,.38)'; x.fillRect(0, j + 62, n, 2); for (let k = 0; k < 3; k++) { x.fillStyle = 'rgba(40,36,30,.22)'; x.fillRect(Math.floor(r() * n), j, 1.5, 62); } }
      for (let i = 0; i < 260; i++) { const px = r() * n, py = r() * n, l = 10 + r() * 50; x.fillStyle = `rgba(60,54,44,${.03 + r() * .06})`; x.fillRect(px, py, 1 + r() * 2, l); }
      specks(x, n, 5000, .12);
    }),
    leaf: cv(256, (x, n) => {
      x.fillStyle = '#a9b59a'; x.fillRect(0, 0, n, n); blots(x, n, 40, 14, 44, 'rgba(34,52,28,.4)', 'rgba(236,255,200,.34)');
      for (let i = 0; i < 2600; i++) { const px = r() * n, py = r() * n, a = r() * 6.283, l = 2 + r() * 4; x.fillStyle = r() < .55 ? `rgba(30,50,26,${.2 + r() * .3})` : `rgba(240,255,205,${.15 + r() * .3})`; x.beginPath(); x.ellipse(px, py, l, l * .45, a, 0, 6.283); x.fill(); }
    }),
    bark: cv(128, (x, n) => { x.fillStyle = '#b8a894'; x.fillRect(0, 0, n, n); for (let i = 0; i < 500; i++) { const px = r() * n; x.fillStyle = r() < .6 ? `rgba(40,28,18,${.15 + r() * .3})` : `rgba(255,240,220,${.1 + r() * .2})`; x.fillRect(px, r() * n, 1 + r() * 2, 8 + r() * 40); } }),
    water: mk(256, (i, j, n) => { const h = (x, y) => wv(x, y, n, 3, 2) + .6 * wv(x + 30, y, n, 5, 7) + .35 * wv(x, y + 17, n, 11, 9), dx = h(i + 1, j) - h(i - 1, j), dy = h(i, j + 1) - h(i, j - 1); return [128 + dx * 420, 128 + dy * 420, 255]; }, false),
    // 부드러운 원형 그림자(나무·사람 발밑)와 건물 둘레 그림자
    blob: (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(0,0,0,.62)'); g.addColorStop(.55, 'rgba(0,0,0,.3)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })(),
    skirt: (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); x.filter = 'blur(5px)'; x.fillStyle = 'rgba(0,0,0,.6)'; x.fillRect(9, 9, 46, 46); return new THREE.CanvasTexture(c); })(),
  };
  return TEX;
}
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hash2(ix, iz, seed) { let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ seed; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; }
function vnoise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed), c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z, seed, oct) { let s = 0, a = .5, f = 1, n = 0; for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, z * f, seed + i * 101); n += a; a *= .5; f *= 2; } return s / n; }

// ---------- 아이템 ----------
const ITEMS = [
  { k: 'p9', name: 'P9 권총', cat: 'weapon', type: 'pistol', slot: 'side', ammo: 'a9', dmg: 24, rpm: 360, mag: 15, auto: 0, spread: 1.6, recoil: .9, range: 60, reload: 1.6, len: .3 },
  { k: 'vex', name: '벡스 기관단총', cat: 'weapon', type: 'smg', slot: 'main', ammo: 'a9', dmg: 21, rpm: 820, mag: 30, auto: 1, spread: 1.8, recoil: .55, range: 70, reload: 2.0, len: .55 },
  { k: 'kara', name: '카라 돌격소총', cat: 'weapon', type: 'ar', slot: 'main', ammo: 'a556', dmg: 31, rpm: 700, mag: 30, auto: 1, spread: 1.3, recoil: .6, range: 180, reload: 2.3, len: .8 },
  { k: 'volk', name: '볼크 돌격소총', cat: 'weapon', type: 'ar', slot: 'main', ammo: 'a762', dmg: 37, rpm: 600, mag: 30, auto: 1, spread: 1.5, recoil: .85, range: 170, reload: 2.5, len: .8 },
  { k: 'hammer', name: '해머 산탄총', cat: 'weapon', type: 'sg', slot: 'main', ammo: 'a12', dmg: 11, pellets: 9, rpm: 75, mag: 5, auto: 0, spread: 4.5, recoil: 2.5, range: 30, reload: 3.0, len: .75 },
  { k: 'lynx', name: '링크스 지정사수소총', cat: 'weapon', type: 'dmr', slot: 'main', ammo: 'a762', dmg: 54, rpm: 280, mag: 10, auto: 0, spread: .9, recoil: 1.4, range: 350, reload: 2.6, len: .95 },
  { k: 'falcon', name: '팔콘 저격소총', cat: 'weapon', type: 'sr', slot: 'main', ammo: 'a762', dmg: 92, rpm: 42, mag: 5, auto: 0, spread: .6, recoil: 2.6, range: 500, reload: 3.2, len: 1.1, head: 2.5, zoom: 2 },
  { k: 'titan', name: '타이탄 저격소총 (보급)', cat: 'weapon', type: 'sr', slot: 'main', ammo: 'a762', dmg: 135, rpm: 38, mag: 5, auto: 0, spread: .5, recoil: 3, range: 600, reload: 3.4, len: 1.2, head: 2.5, zoom: 2 },
  { k: 'a9', name: '9mm 탄약', cat: 'ammo', wt: .4, col: 0xe8b84a },
  { k: 'a556', name: '5.56mm 탄약', cat: 'ammo', wt: .5, col: 0x58c26a },
  { k: 'a762', name: '7.62mm 탄약', cat: 'ammo', wt: .6, col: 0xd9774a },
  { k: 'a12', name: '12게이지 탄약', cat: 'ammo', wt: 1, col: 0xd04a4a },
  { k: 'bandage', name: '붕대', cat: 'heal', wt: 2, heal: 15, max: 75, time: 3 },
  { k: 'aid', name: '구급상자', cat: 'heal', wt: 10, heal: 75, max: 75, time: 6, set: 1 },
  { k: 'medkit', name: '의료 키트', cat: 'heal', wt: 18, heal: 100, max: 100, time: 8, set: 1 },
  { k: 'drink', name: '에너지 음료', cat: 'boost', wt: 4, boost: 40, time: 4 },
  { k: 'pill', name: '진통제', cat: 'boost', wt: 5, boost: 60, time: 6 },
  { k: 'vest1', name: '방탄조끼 Lv.1', cat: 'vest', lvl: 1, dur: 200 }, { k: 'vest2', name: '방탄조끼 Lv.2', cat: 'vest', lvl: 2, dur: 220 }, { k: 'vest3', name: '방탄조끼 Lv.3', cat: 'vest', lvl: 3, dur: 250 },
  { k: 'helm1', name: '헬멧 Lv.1', cat: 'helm', lvl: 1, dur: 80 }, { k: 'helm2', name: '헬멧 Lv.2', cat: 'helm', lvl: 2, dur: 150 }, { k: 'helm3', name: '헬멧 Lv.3', cat: 'helm', lvl: 3, dur: 230 },
  { k: 'pack1', name: '배낭 Lv.1', cat: 'pack', lvl: 1 }, { k: 'pack2', name: '배낭 Lv.2', cat: 'pack', lvl: 2 }, { k: 'pack3', name: '배낭 Lv.3', cat: 'pack', lvl: 3 },
  { k: 'reddot', name: '레드 도트 조준기', cat: 'att', as: 'scope', zoom: 1.5, wt: 4, fit: ['pistol', 'smg', 'ar', 'sg', 'dmr', 'sr'] },
  { k: 'x3', name: '3배율 조준경', cat: 'att', as: 'scope', zoom: 3, wt: 5, fit: ['smg', 'ar', 'dmr', 'sr'] },
  { k: 'x6', name: '6배율 조준경', cat: 'att', as: 'scope', zoom: 6, wt: 6, fit: ['ar', 'dmr', 'sr'] },
  { k: 'extmag', name: '대용량 탄창', cat: 'att', as: 'mag', wt: 4, fit: ['pistol', 'smg', 'ar', 'dmr', 'sr'] },
  { k: 'supp', name: '소음기', cat: 'att', as: 'muz', wt: 4, fit: ['pistol', 'smg', 'ar', 'dmr', 'sr'] },
  { k: 'grip', name: '수직 손잡이', cat: 'att', as: 'grip', wt: 4, fit: ['smg', 'ar', 'dmr'] },
  { k: 'frag', name: '파쇄 수류탄', cat: 'nade', wt: 10 },
  { k: 'smoke', name: '연막탄', cat: 'nade', wt: 8 },
  // 근접 무기: 총을 들지 않았을 때(X) 주먹 대신 휘두른다.
  { k: 'pan', name: '프라이팬', cat: 'melee', dmg: 55, cd: .65, reach: 2.4 },
  { k: 'blade', name: '벌목도', cat: 'melee', dmg: 45, cd: .45, reach: 2.6 },
  { k: 'bar', name: '쇠지렛대', cat: 'melee', dmg: 50, cd: .55, reach: 2.9 },
  // 투척 무기: 화염병은 불바다를 남기고, 섬광탄은 가까이서 본 사람의 눈을 멀게 한다.
  { k: 'fire', name: '화염병', cat: 'nade', wt: 9 },
  { k: 'flash', name: '섬광탄', cat: 'nade', wt: 7 },
  { k: 'x2', name: '2배율 조준경', cat: 'att', as: 'scope', zoom: 2, wt: 4, fit: ['smg', 'ar', 'sg', 'dmr', 'sr'] },
  { k: 'comp', name: '보정기', cat: 'att', as: 'muz', wt: 4, fit: ['smg', 'ar', 'dmr', 'sr'] },
  { k: 'choke', name: '산탄 조임쇠', cat: 'att', as: 'muz', wt: 4, fit: ['sg'] },
  { k: 'laser', name: '레이저 조준기', cat: 'att', as: 'rail', wt: 3, fit: ['pistol', 'smg', 'ar', 'sg'] },
  { k: 'stock', name: '견착 개머리판', cat: 'att', as: 'stock', wt: 5, fit: ['smg', 'ar', 'sg', 'dmr', 'sr'] },
  { k: 'fuel', name: '연료통', cat: 'util', wt: 14 },
  { k: 'signal', name: '보급 신호기', cat: 'util', wt: 8 },
  { k: 'adren', name: '각성 주사', cat: 'boost', wt: 6, boost: 100, time: 5 },
  { k: 'x8', name: '8배율 조준경', cat: 'att', as: 'scope', zoom: 8, wt: 7, fit: ['dmr', 'sr'] },
  // 추가 총기: 연사가 빠른 기관단총, 탄창이 큰 경기관총, 한 발이 묵직한 리볼버
  { k: 'wasp', name: '와스프 기관단총', cat: 'weapon', type: 'smg', slot: 'main', ammo: 'a9', dmg: 18, rpm: 1050, mag: 25, auto: 1, spread: 2.2, recoil: .5, range: 55, reload: 1.7, len: .5 },
  { k: 'drum', name: '드럼 경기관총', cat: 'weapon', type: 'ar', slot: 'main', ammo: 'a556', dmg: 30, rpm: 780, mag: 75, auto: 1, spread: 1.9, recoil: .78, range: 200, reload: 4.6, len: .95 },
  { k: 'rex', name: '렉스 리볼버', cat: 'weapon', type: 'pistol', slot: 'side', ammo: 'a762', dmg: 58, rpm: 110, mag: 6, auto: 0, spread: 1.2, recoil: 2, range: 90, reload: 2.8, len: .36 },
];
const IDX = {}; ITEMS.forEach((d, i) => { d.i = i; IDX[d.k] = i; });
const PACK_CAP = [120, 270, 370, 470], ARMOR_RED = [0, .3, .4, .55];
function wpick(rnd, arr) { let s = 0; for (const a of arr) s += a[1]; let r = rnd() * s; for (const a of arr) { r -= a[1]; if (r <= 0) return a[0]; } return arr[0][0]; }
function rollLoot(rnd) {
  const r = rnd(), lv = () => wpick(rnd, [[1, 55], [2, 32], [3, 13]]);
  if (r < .04) return [IDX[wpick(rnd, [['pan', 2], ['blade', 1], ['bar', 1]])], 1];
  if (r < .20) return [IDX[wpick(rnd, [['p9', 18], ['vex', 16], ['kara', 18], ['volk', 14], ['hammer', 12], ['lynx', 8], ['falcon', 6], ['wasp', 10], ['drum', 5], ['rex', 9]])], 1];
  if (r < .40) { const a = wpick(rnd, [['a9', 3], ['a556', 3], ['a762', 3], ['a12', 1.5]]); return [IDX[a], a === 'a12' ? 10 : 30]; }
  if (r < .58) { const h = wpick(rnd, [['bandage', 50], ['aid', 35], ['medkit', 15]]); return [IDX[h], h === 'bandage' ? 3 : 1]; }
  if (r < .67) return [IDX[wpick(rnd, [['drink', 55], ['pill', 35], ['fuel', 16], ['adren', 4]])], 1];
  if (r < .75) { const d = ITEMS[IDX['vest' + lv()]]; return [d.i, d.dur]; }
  if (r < .83) { const d = ITEMS[IDX['helm' + lv()]]; return [d.i, d.dur]; }
  if (r < .89) return [IDX['pack' + lv()], 1];
  if (r < .97) return [IDX[wpick(rnd, [['reddot', 25], ['x3', 20], ['x6', 8], ['x8', 3], ['extmag', 20], ['supp', 12], ['grip', 15], ['x2', 15], ['comp', 12], ['choke', 5], ['laser', 13], ['stock', 13]])], 1];
  return [IDX[wpick(rnd, [['frag', 38], ['smoke', 30], ['fire', 18], ['flash', 12], ['signal', 3]])], 1];
}

// ---------- 박스 배치 메시 ----------
class Batch {
  constructor() { this.cells = new Map(); }
  // 160 m 칸마다 따로 모은다: 화면 밖이거나 안개 너머인 칸은 그리지 않는다.
  box(cx, cy, cz, sx, sy, sz, col) {
    const ck = Math.floor(cx / 160) * 1000 + Math.floor(cz / 160); let T = this.cells.get(ck); if (!T) this.cells.set(ck, T = { p: [], n: [], c: [], i: [], u: [] });
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
    const r = lin((col >> 16 & 255) / 255), g = lin((col >> 8 & 255) / 255), b = lin((col & 255) / 255);
    const F = [
      [1, 0, 0, .86, x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1], [-1, 0, 0, .8, x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0],
      [0, 1, 0, 1, x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0], [0, -1, 0, .55, x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1],
      [0, 0, 1, .93, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1], [0, 0, -1, .75, x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0]];
    for (const f of F) {
      const base = T.p.length / 3;
      for (let k = 0; k < 4; k++) { T.p.push(f[4 + k * 3], f[5 + k * 3], f[6 + k * 3]); T.n.push(f[0], f[1], f[2]); T.c.push(r * f[3], g * f[3], b * f[3]); const X = f[4 + k * 3], Y = f[5 + k * 3], Z = f[6 + k * 3]; T.u.push((f[0] ? Z : X) / 3, (f[1] ? Z : Y) / 3); }
      T.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  meshes(mat) {
    const out = []; for (const T of this.cells.values()) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(T.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(T.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(T.c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T.u, 2));
    g.setIndex(T.p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(T.i, 1) : T.i);
    const m = new THREE.Mesh(g, mat); m.matrixAutoUpdate = false; g.computeBoundingSphere(); out.push(m); }
    return out;
  }
}

// ---------- 충돌체 ----------
const ckey = (cx, cz) => (cx + 512) * 1024 + (cz + 512);
function addCol(W, x0, y0, z0, x1, y1, z1) {
  const ci = W.col.length; W.col.push([x0, y0, z0, x1, y1, z1]);
  for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
    const k = ckey(cx, cz); let l = W.grid.get(k); if (!l) W.grid.set(k, l = []); l.push(ci);
  }
}
function hAt(W, x, z) {
  let gx = (x + HALF) / CS, gz = (z + HALF) / CS;
  if (gx < 0 || gz < 0 || gx >= GN || gz >= GN) return -30;
  const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j, n1 = GN + 1, hs = W.hs;
  const h00 = hs[j * n1 + i], h10 = hs[j * n1 + i + 1], h01 = hs[(j + 1) * n1 + i], h11 = hs[(j + 1) * n1 + i + 1];
  return fx + fz <= 1 ? h00 + (h10 - h00) * fx + (h01 - h00) * fz : h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
}
function groundAt(W, x, z, y) {
  let g = hAt(W, x, z); const l = W.grid.get(ckey(Math.floor(x / CELL), Math.floor(z / CELL)));
  if (l) for (const ci of l) { const c = W.col[ci]; if (x >= c[0] - .05 && x <= c[3] + .05 && z >= c[2] - .05 && z <= c[5] + .05 && c[4] <= y + .5 && c[4] > g) g = c[4]; }
  return g;
}
function resolveXZ(W, p, r, hgt) {
  let hit = false;
  for (let cx = Math.floor((p.x - r) / CELL); cx <= Math.floor((p.x + r) / CELL); cx++) for (let cz = Math.floor((p.z - r) / CELL); cz <= Math.floor((p.z + r) / CELL); cz++) {
    const l = W.grid.get(ckey(cx, cz)); if (!l) continue;
    for (const ci of l) {
      const c = W.col[ci]; if (p.y + hgt <= c[1] || p.y + .45 >= c[4]) continue;
      const nx = clamp(p.x, c[0], c[3]), nz = clamp(p.z, c[2], c[5]), dx = p.x - nx, dz = p.z - nz, d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue; hit = true;
      if (d2 > 1e-8) { const d = Math.sqrt(d2); p.x = nx + dx / d * r; p.z = nz + dz / d * r; }
      else { const a = p.x - c[0], b = c[3] - p.x, u = p.z - c[2], v = c[5] - p.z, m = Math.min(a, b, u, v); if (m === a) p.x = c[0] - r; else if (m === b) p.x = c[3] + r; else if (m === u) p.z = c[2] - r; else p.z = c[5] + r; }
    }
  }
  return hit;
}
function rayBox(o, d, x0, y0, z0, x1, y1, z1) {
  const ix = 1 / (d.x || 1e-9), iy = 1 / (d.y || 1e-9), iz = 1 / (d.z || 1e-9);
  let a = (x0 - o.x) * ix, b = (x1 - o.x) * ix, tmin = Math.min(a, b), tmax = Math.max(a, b);
  a = (y0 - o.y) * iy; b = (y1 - o.y) * iy; tmin = Math.max(tmin, Math.min(a, b)); tmax = Math.min(tmax, Math.max(a, b));
  a = (z0 - o.z) * iz; b = (z1 - o.z) * iz; tmin = Math.max(tmin, Math.min(a, b)); tmax = Math.min(tmax, Math.max(a, b));
  return tmax >= Math.max(tmin, 0) ? Math.max(tmin, 0) : Infinity;
}
function rayCols(W, o, d, maxT) {
  const stamp = ++W.q; let best = maxT, lastK = -1;
  for (let s = 0; s <= maxT + 4; s += 4) {
    if (s - 4 > best) break;
    const k = ckey(Math.floor((o.x + d.x * s) / CELL), Math.floor((o.z + d.z * s) / CELL)); if (k === lastK) continue; lastK = k;
    const l = W.grid.get(k); if (!l) continue;
    for (const ci of l) { if (W.st[ci] === stamp) continue; W.st[ci] = stamp; const c = W.col[ci], t = rayBox(o, d, c[0], c[1], c[2], c[3], c[4], c[5]); if (t < best) best = t; }
  }
  return best;
}
function rayTerrain(W, o, d, maxT) {
  let prev = 0;
  for (let s = 2; s <= maxT; s += 2 + s * .02) {
    if (o.y + d.y * s < hAt(W, o.x + d.x * s, o.z + d.z * s)) { let a = prev, b = s; for (let i = 0; i < 6; i++) { const m = (a + b) / 2; if (o.y + d.y * m < hAt(W, o.x + d.x * m, o.z + d.z * m)) b = m; else a = m; } return a; }
    prev = s;
  }
  return maxT;
}
function rayWorld(W, o, d, maxT) { return Math.min(rayCols(W, o, d, maxT), rayTerrain(W, o, d, maxT)); }

// ---------- 폭풍(자기장) ----------
const PHASES = [{ wait: 180, shrink: 120, r: 900, dmg: .6 }, { wait: 100, shrink: 80, r: 520, dmg: 1 }, { wait: 80, shrink: 60, r: 300, dmg: 1.6 }, { wait: 60, shrink: 50, r: 160, dmg: 2.5 }, { wait: 50, shrink: 40, r: 80, dmg: 4 }, { wait: 40, shrink: 30, r: 35, dmg: 6 }, { wait: 30, shrink: 30, r: 0, dmg: 9 }];
function zoneAt(W, t) {
  let acc = 0; const C = W.circles;
  for (let i = 0; i < PHASES.length; i++) {
    const p = PHASES[i];
    if (t < acc + p.wait) return { i, x: C[i].x, z: C[i].z, r: C[i].r, next: C[i + 1], left: acc + p.wait - t, shr: false, dmg: p.dmg };
    acc += p.wait;
    if (t < acc + p.shrink) { const k = (t - acc) / p.shrink; return { i, x: lerp(C[i].x, C[i + 1].x, k), z: lerp(C[i].z, C[i + 1].z, k), r: lerp(C[i].r, C[i + 1].r, k), next: C[i + 1], left: acc + p.shrink - t, shr: true, dmg: p.dmg }; }
    acc += p.shrink;
  }
  const L = C[C.length - 1]; return { i: PHASES.length, x: L.x, z: L.z, r: 0, next: L, left: 0, shr: false, dmg: 12 };
}

// ---------- 월드 생성 ----------
const TOWN_NAMES = ['소금항', '은빛마을', '바람언덕', '녹슨공장', '달빛포구', '검은숲', '북쪽기지', '옛성터', '모래톱', '솔밭골', '등대곶', '중앙시장', '안개늪', '채석장', '서리봉', '별내리'];
function terrainColor(W, x, z, h) {
  const n = vnoise(x / 40, z / 40, W.seed + 5);
  let r, g, b;
  if (h < 1.2) { r = .80; g = .74; b = .55; if (h < -3) { r = .5; g = .52; b = .45; } }
  else if (h < 75) { r = lerp(.31, .43, n); g = lerp(.5, .58, n); b = lerp(.2, .27, n); const k = clamp((h - 1.2) / 3, 0, 1); r = lerp(.8, r, k); g = lerp(.74, g, k); b = lerp(.55, b, k); }
  else if (h < 120) { const k = (h - 75) / 45; r = lerp(.36, .5, k); g = lerp(.5, .48, k); b = lerp(.26, .44, k); }
  else if (h < 150) { r = .52; g = .5; b = .47; } else { r = .92; g = .93; b = .96; }
  if (h > 1.6 && h < 120) { // 마른 풀밭과 짙은 풀밭이 섞이고, 가파른 곳은 흙과 바위가 드러난다
    const m = vnoise(x / 150 + 40, z / 150 + 9, W.seed + 61), dry = clamp((m - .6) * 4, 0, 1) * .5, dk = clamp((.36 - m) * 4, 0, 1) * .5;
    r = lerp(lerp(r, .66, dry), .2, dk); g = lerp(lerp(g, .62, dry), .4, dk); b = lerp(lerp(b, .34, dry), .18, dk);
    const sl = Math.max(Math.abs(hAt(W, x + 7, z) - hAt(W, x - 7, z)), Math.abs(hAt(W, x, z + 7) - hAt(W, x, z - 7))) / 14, k = clamp((sl - .42) / .3, 0, 1);
    r = lerp(r, .47, k); g = lerp(g, .43, k); b = lerp(b, .38, k);
  }
  for (const t of W.sites) { const d = Math.hypot(x - t.x, z - t.z); if (d < t.R + 12) { const k = clamp((t.R + 12 - d) / 14, 0, 1) * .8; r = lerp(r, .6, k); g = lerp(g, .55, k); b = lerp(b, .45, k); break; } }
  return [r, g, b];
}
function buildWorld(seed, scene) {
  const rnd = mulberry32(seed), n1 = GN + 1, hs = new Float32Array(n1 * n1);
  const W = { seed, hs, col: [], grid: new Map(), st: [], q: 0, items: [], towns: [], sites: [], vehSpots: [], doors: [], boatSpots: [] };
  for (let j = 0; j < n1; j++) for (let i = 0; i < n1; i++) {
    const x = -HALF + i * CS, z = -HALF + j * CS, d = Math.hypot(x, z) / 1500 * (.85 + .3 * vnoise(x / 900 + 3, z / 900 + 9, seed + 999));
    const e = fbm(x / 650 + 7, z / 650 + 3, seed, 5), v = e * .9 + .3 - d * d * 1.15;
    hs[j * n1 + i] = (v > 0 ? v * v * 150 : v * 60) + (v > .05 ? (fbm(x / 75 + 11, z / 75 + 5, seed + 31, 2) - .5) * 11 * clamp((v - .05) * 8, 0, 1) : 0); // 잔구릉: 먼 시야를 끊는다
  }
  // 마을과 외딴 집 자리
  let tries = 0;
  while (W.towns.length < 15 && tries++ < 6000) {
    const x = (rnd() - .5) * 2700, z = (rnd() - .5) * 2700, h = hAt(W, x, z);
    if (h < 4 || h > 70 || W.towns.some(t => Math.hypot(t.x - x, t.z - z) < 400)) continue;
    W.towns.push({ x, z, h, R: 55 + rnd() * 55, name: TOWN_NAMES[W.towns.length] });
  }
  // 특수 시설 자리(학교, 병원 등)
  const MARKS = [['school', '학교'], ['hospital', '병원'], ['church', '교회'], ['factory', '공장'], ['base', '군사 기지'], ['castle', '옛 성'], ['radio', '송신탑'], ['farm', '농장'], ['stadium', '경기장'], ['plant', '발전소']];
  W.marks = []; tries = 0;
  // 군사 기지 섬: 본섬에서 떨어진 바다 한가운데 자리를 찾는다(땅은 아래 터 고르기에서 솟는다).
  let isl = null; { const a0 = rnd() * 6.283; let bd = 1e9;
    for (let k = 0; k < 32 && bd > 0; k++) { const a = a0 + k / 32 * 6.283, cx = Math.cos(a), cz = Math.sin(a); let dc = 0; for (let d = 300; d < 1500; d += 10) if (hAt(W, cx * d, cz * d) > 0) dc = d;
      for (let D = dc + 250; D <= dc + 450; D += 25) { const x = cx * D, z = cz * D; if (Math.abs(x) > 1340 || Math.abs(z) > 1340) break; let ok = 1; for (let i = -270; i <= 270 && ok; i += 30) for (let j = -270; j <= 270; j += 30) if (i * i + j * j < 72900 && hAt(W, x + i, z + j) > -.5) { ok = 0; break; } if (ok) { isl = { x, z }; bd = 0; break; } }
      if (bd > 0 && dc + 330 < bd) { bd = dc + 330; const D = Math.min(bd, 1340 / Math.max(Math.abs(cx), Math.abs(cz))); isl = { x: cx * D, z: cz * D }; } } }
  while (W.marks.length < MARKS.length && tries++ < 8000) {
    if (MARKS[W.marks.length][0] === 'base') { W.marks.push({ x: isl.x, z: isl.z, h: 6, R: 150, type: 'base', name: '군사 기지 섬' }); continue; }
    const x = (rnd() - .5) * 2600, z = (rnd() - .5) * 2600, h = hAt(W, x, z);
    if (h < 4 || h > 70 || W.towns.some(t => Math.hypot(t.x - x, t.z - z) < t.R + 120) || W.marks.some(t => Math.hypot(t.x - x, t.z - z) < t.R + 186)) continue;
    W.marks.push({ x, z, h, R: 44, type: MARKS[W.marks.length][0], name: MARKS[W.marks.length][1] });
  }
  // ---- 도로망: 마을과 시설을 잇는다 ----
  const nodes = W.towns.map(t => ({ x: t.x, z: t.z, r: t.R + 1 })).concat(W.marks.map(m => ({ x: m.x, z: m.z, r: m.R + 4, isl: m.type === 'base' })));
  const edges = [], inTree = [0], ekey = new Set(), addEdge = (a, b) => { const k = Math.min(a, b) + '_' + Math.max(a, b); if (!ekey.has(k)) { ekey.add(k); edges.push([a, b]); } };
  const nd = (a, b) => Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z);
  while (inTree.length < nodes.length) { let best = null, bd = 1e9; for (const a of inTree) for (let b = 0; b < nodes.length; b++) if (!inTree.includes(b) && nd(a, b) < bd) { bd = nd(a, b); best = [a, b]; } addEdge(best[0], best[1]); inTree.push(best[1]); }
  for (let a = 0; a < nodes.length; a++) { const o = nodes.map((_, b) => b).filter(b => b !== a).sort((p, q) => nd(a, p) - nd(a, q)); for (const b of o.slice(0, 2)) if (nd(a, b) < 650 || nodes[a].isl) addEdge(a, b); }
  // 높은 곳과 물을 피해 휘어 가는 길을 찾는다.
  const plan = (ax, az, bx, bz, depth) => {
    const len = Math.hypot(bx - ax, bz - az); if (depth === 0 || len < 130) return [[ax, az]];
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, px = -(bz - az) / len, pz = (bx - ax) / len, ha = hAt(W, ax, az), hb = hAt(W, bx, bz); let best = null, bc = 1e9;
    for (const o of [-.3, -.15, 0, .15, .3]) {
      const cx = mx + px * o * len, cz = mz + pz * o * len, h = hAt(W, cx, cz); let c = Math.abs(h - (ha + hb) / 2) + Math.abs(o) * len * .06 + (h < 1.5 ? 400 : 0) + (W.sites0.some(s => Math.hypot(s.x - cx, s.z - cz) < s.R + 30) ? 300 : 0);
      for (let k = 1; k < 4; k++) { if (hAt(W, lerp(ax, cx, k / 4), lerp(az, cz, k / 4)) < 1) c += 120; if (hAt(W, lerp(cx, bx, k / 4), lerp(cz, bz, k / 4)) < 1) c += 120; }
      if (c < bc) { bc = c; best = [cx, cz]; }
    }
    return plan(ax, az, best[0], best[1], depth - 1).concat(plan(best[0], best[1], bx, bz, depth - 1));
  };
  W.sites0 = W.towns.concat(W.marks);
  const roads = [], rmask = new Uint8Array(800 * 800), onRoad = (x, z) => rmask[clamp(Math.floor((z + HALF) / 4), 0, 799) * 800 + clamp(Math.floor((x + HALF) / 4), 0, 799)];
  for (const [a, b] of edges) {
    const A = nodes[a], Bn = nodes[b], L = nd(a, b), ux = (Bn.x - A.x) / L, uz = (Bn.z - A.z) / L; if (L < A.r + Bn.r + 20) continue;
    const sx = A.x + ux * A.r, sz = A.z + uz * A.r, ex = Bn.x - ux * Bn.r, ez = Bn.z - uz * Bn.r;
    const brd = A.isl || Bn.isl; let pts;
    if (brd) { // 섬에서는 바다를 곧게 건너 뭍에 닿은 뒤부터 길을 찾는다(다리).
      const ix = A.isl ? sx : ex, iz = A.isl ? sz : ez, ox = A.isl ? ex : sx, oz = A.isl ? ez : sz, n = Math.ceil(Math.hypot(ox - ix, oz - iz) / 8); let lx = ox, lz = oz;
      for (let k = 1; k < n; k++) { const x = lerp(ix, ox, k / n), z = lerp(iz, oz, k / n); if (hAt(W, x, z) > 2.5) { lx = lerp(ix, ox, Math.min(1, (k + 2) / n)); lz = lerp(iz, oz, Math.min(1, (k + 2) / n)); break; } }
      pts = A.isl ? [[sx, sz]].concat(plan(lx, lz, ex, ez, 3), [[ex, ez]]) : plan(sx, sz, lx, lz, 3).concat([[lx, lz], [ex, ez]]);
    } else pts = plan(sx, sz, ex, ez, 3).concat([[ex, ez]]);
    for (let it = 0; it < 2; it++) { const q = [pts[0]]; for (let i = 0; i < pts.length - 1; i++) { const p0 = pts[i], p1 = pts[i + 1]; q.push([p0[0] * .75 + p1[0] * .25, p0[1] * .75 + p1[1] * .25], [p0[0] * .25 + p1[0] * .75, p0[1] * .25 + p1[1] * .75]); } q.push(pts[pts.length - 1]); pts = q; }
    const rs = []; for (let i = 0; i < pts.length - 1; i++) { const p0 = pts[i], p1 = pts[i + 1], n = Math.max(1, Math.round(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / 4)); for (let k = 0; k < n; k++) rs.push({ x: lerp(p0[0], p1[0], k / n), z: lerp(p0[1], p1[1], k / n) }); } rs.push({ x: ex, z: ez });
    let wet = 0, run = 0; for (const p of rs) { if (hAt(W, p.x, p.z) < .5) { run++; wet = Math.max(wet, run); } else run = 0; } if (wet > 55 && !brd) continue; // 바다를 길게 건너는 길은 놓지 않는다(다리는 예외)
    if (brd) { rs.brd = 1; for (const p of rs) p.br = hAt(W, p.x, p.z) < 1.5; }
    roads.push(rs); for (const p of rs) { const ci = Math.floor((p.x + HALF) / 4), cj = Math.floor((p.z + HALF) / 4); for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) if (ci + di >= 0 && ci + di < 800 && cj + dj >= 0 && cj + dj < 800) rmask[(cj + dj) * 800 + ci + di] = 1; }
  }
  W.roads = roads; const roadPts = [].concat(...roads);
  const huts = []; tries = 0;
  while (huts.length < 55 && tries++ < 6000) {
    let x = (rnd() - .5) * 2900, z = (rnd() - .5) * 2900;
    if (huts.length < 42 && roadPts.length) { const i = 1 + Math.floor(rnd() * (roadPts.length - 2)), p = roadPts[i], q = roadPts[i + 1], dl = Math.hypot(q.x - p.x, q.z - p.z) || 1, s = (rnd() < .5 ? -1 : 1) * (15 + rnd() * 9); x = p.x - (q.z - p.z) / dl * s; z = p.z + (q.x - p.x) / dl * s; } // 길가 집
    const h = hAt(W, x, z); if (onRoad(x, z)) continue;
    if (h < 3 || h > 95 || W.towns.some(t => Math.hypot(t.x - x, t.z - z) < t.R + 90) || W.marks.some(t => Math.hypot(t.x - x, t.z - z) < 110) || huts.some(t => Math.hypot(t.x - x, t.z - z) < 48)) continue;
    huts.push({ x, z, h, R: 13, hut: 1 });
  }
  W.sites = W.towns.concat(huts, W.marks);
  for (const s of W.sites) {
    const R = s.R + 60, i0 = Math.max(0, Math.floor((s.x - R + HALF) / CS)), i1 = Math.min(GN, Math.ceil((s.x + R + HALF) / CS)), j0 = Math.max(0, Math.floor((s.z - R + HALF) / CS)), j1 = Math.min(GN, Math.ceil((s.z + R + HALF) / CS));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot(-HALF + i * CS - s.x, -HALF + j * CS - s.z); let k = clamp((R - d) / 50, 0, 1); k = k * k * (3 - 2 * k);
      hs[j * n1 + i] = lerp(hs[j * n1 + i], s.h, k);
    }
  }
  // 길을 따라 땅을 고르고, 얕은 물은 둑길로 메운다.
  for (const rs of roads) {
    const raw = rs.map(p => hAt(W, p.x, p.z)); rs.forEach((p, i) => { let s = 0, n = 0; for (let k = -6; k <= 6; k++) if (raw[i + k] !== undefined) { s += raw[i + k]; n++; } p.h = Math.max(s / n, rs.brd ? 3.2 : 1.9); });
    for (const p of rs) {
      if (W.sites.some(s => Math.hypot(s.x - p.x, s.z - p.z) < s.R + 10)) continue;
      const ro = p.br ? 26 : 17, ri = p.br ? 14 : 9; // 다리 구간은 깊은 물에서도 꺼지지 않게 넓게 돋운다
      const i0 = Math.max(0, Math.floor((p.x - ro + HALF) / CS)), i1 = Math.min(GN, Math.ceil((p.x + ro + HALF) / CS)), j0 = Math.max(0, Math.floor((p.z - ro + HALF) / CS)), j1 = Math.min(GN, Math.ceil((p.z + ro + HALF) / CS));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const d = Math.hypot(-HALF + i * CS - p.x, -HALF + j * CS - p.z); if (d < ro) hs[j * n1 + i] = lerp(hs[j * n1 + i], p.h, d < ri ? 1 : (ro - d) / (ro - ri) * .6); }
    }
  }
  // 지형 메시
  const T = makeTextures(), tuv = new Float32Array(n1 * n1 * 2), pos = new Float32Array(n1 * n1 * 3), colr = new Float32Array(n1 * n1 * 3), idx = new Uint32Array(GN * GN * 6);
  for (let j = 0; j < n1; j++) for (let i = 0; i < n1; i++) {
    const k = j * n1 + i, x = -HALF + i * CS, z = -HALF + j * CS; pos[k * 3] = x; pos[k * 3 + 1] = hs[k]; pos[k * 3 + 2] = z;
    const c = terrainColor(W, x, z, hs[k]); colr[k * 3] = lin(c[0]); colr[k * 3 + 1] = lin(c[1]); colr[k * 3 + 2] = lin(c[2]); tuv[k * 2] = x / 5; tuv[k * 2 + 1] = z / 5;
  }
  let q = 0;
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) { const a = j * n1 + i, b = a + 1, c = a + n1, d = c + 1; idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = b; idx[q++] = c; idx[q++] = d; }
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); tg.setAttribute('color', new THREE.BufferAttribute(colr, 3)); tg.setAttribute('uv', new THREE.BufferAttribute(tuv, 2)); tg.setIndex(new THREE.BufferAttribute(idx, 1)); tg.computeVertexNormals();
  W.cull = []; const culled = m => { const s = m.geometry.boundingSphere; W.cull.push([m, s.center.x + m.position.x, s.center.y, s.center.z + m.position.z, s.radius]); return m; }; // 안개 너머는 그리지 않을 것들
  // 재질은 화질별로 두 벌: [성능 우선, 고화질]
  W.sw = [];
  const dual = (mesh, lo, hi) => { W.sw.push([mesh, lo, hi]); mesh.material = lo; return mesh; };
  // 땅 질감은 가까운 무늬(5 m)와 넓은 얼룩(120 m)을 곱해서 반복 무늬가 보이지 않게 한다.
  const two = m => { m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.rgb *= mapTexelToLinear(texture2D(map, vUv)).rgb * mapTexelToLinear(texture2D(map, vUv * .041)).rgb * 1.95;'); }; return m; };
  // 땅은 200 m 칸으로 나눠, 화면 밖과 안개 너머는 그리지 않는다. 바다 밑 깊은 칸은 만들지 않는다.
  { const lo = two(new THREE.MeshLambertMaterial({ vertexColors: true, map: T.ground })), hi = two(new THREE.MeshStandardMaterial({ vertexColors: true, map: T.ground, roughness: 1, metalness: 0 }));
    for (let cj = 0; cj < GN; cj += 16) for (let ci = 0; ci < GN; ci += 16) { const J = []; let y0 = 1e9, y1 = -1e9;
      for (let j = cj; j < Math.min(GN, cj + 16); j++) for (let i = ci; i < Math.min(GN, ci + 16); i++) { const a = j * n1 + i, o = (j * GN + i) * 6; for (let k = 0; k < 6; k++) J.push(idx[o + k]); y0 = Math.min(y0, hs[a], hs[a + n1 + 1]); y1 = Math.max(y1, hs[a], hs[a + 1], hs[a + n1], hs[a + n1 + 1]); }
      if (y1 < -14) continue; const g = new THREE.BufferGeometry(); for (const k in tg.attributes) g.setAttribute(k, tg.attributes[k]); g.setIndex(J); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(-HALF + (ci + 8) * CS, (y0 + y1) / 2, -HALF + (cj + 8) * CS), Math.hypot(8 * CS * 1.42, (y1 - y0) / 2) + 4);
      const tm = dual(culled(new THREE.Mesh(g)), lo, hi); tm.matrixAutoUpdate = false; tm.receiveShadow = true; scene.add(tm); } }
  // 바다: 깊이 지도로 얕은 곳은 옥빛에 바닥이 비치고, 깊은 곳은 짙푸르다. 물가에는 흰 거품이 인다.
  W.depthTex = new THREE.DataTexture(new Uint8Array(512 * 512), 512, 512, THREE.LuminanceFormat); W.depthTex.magFilter = W.depthTex.minFilter = THREE.LinearFilter;
  W.waterU = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { dmap: { value: null }, nmap: { value: null }, t: { value: 0 }, sunDir: { value: new THREE.Vector3(.5, 1, .3).normalize() }, sunK: { value: 1 }, lit: { value: 1 }, cSky: { value: new THREE.Color(0xc6dcea) } }]); W.waterU.dmap.value = W.depthTex; W.waterU.nmap.value = T.water;
  const water = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.ShaderMaterial({ uniforms: W.waterU, fog: true, transparent: true, depthWrite: false,
    vertexShader: 'varying vec3 vW;\n#include <fog_pars_vertex>\nvoid main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}',
    fragmentShader: 'uniform sampler2D dmap, nmap; uniform float t, sunK, lit; uniform vec3 sunDir, cSky; varying vec3 vW;\n#include <common>\n#include <fog_pars_fragment>\nvoid main(){ vec2 p = vW.xz; float d = texture2D(dmap, p / 3200. + .5).r;\n vec2 n1 = texture2D(nmap, p * .021 + vec2(t * .011, t * .007)).xy * 2. - 1., n2 = texture2D(nmap, vec2(p.x * .0031 + p.y * .0017, p.y * .0031 - p.x * .0017) - vec2(t * .004, -t * .003)).xy * 2. - 1.;\n float nk = exp(-distance(vW, cameraPosition) * .011);\n vec3 n = normalize(vec3((n1.x + n2.x * .6) * nk, 3.4, (n1.y + n2.y * .6) * nk)), v = normalize(cameraPosition - vW);\n float fr = pow(1. - max(dot(n, v), 0.), 4.) * .55 + .04;\n vec3 col = mix(vec3(.08, .50, .50), vec3(.008, .12, .27), smoothstep(0., .8, d)) * lit; col = mix(col, cSky, fr);\n col += vec3(1., .93, .78) * pow(max(dot(reflect(-sunDir, n), v), 0.), 70.) * sunK;\n float foam = smoothstep(.075, .012, d) * (.5 + .5 * sin(p.x * .8 + p.y * .6 + t * 1.5 + n1.x * 5.));\n col = mix(col, vec3(.9) * lit, foam * .75);\n gl_FragColor = vec4(col, max(max(mix(.3, .97, smoothstep(0., .3, d)), fr), foam * .8));\n#include <tonemapping_fragment>\n#include <encodings_fragment>\n#include <fog_fragment>\n}' })); W.waterTex = T.water;
  { // 도로: 테두리(갓길과 흰 줄)를 먼저 깔고 그 위에 아스팔트를 덮는다. 길이 만나는 곳은 아스팔트가 서로의 테두리를 덮어 교차로 하나로 이어진다.
    const gmask = new Uint8Array(1600 * 1600); W.noGrass = (x, z) => gmask[clamp(Math.floor((z + HALF) / 2), 0, 1599) * 1600 + clamp(Math.floor((x + HALF) / 2), 0, 1599)];
    const ribs = [], ribbon = (pts, wd) => { ribs.push({ pts, hw: wd / 2 }); for (const p of pts) { const r = Math.ceil(wd / 4 + 1), ci = Math.floor((p.x + HALF) / 2), cj = Math.floor((p.z + HALF) / 2); for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) if (ci + di >= 0 && ci + di < 1600 && cj + dj >= 0 && cj + dj < 1600) gmask[(cj + dj) * 1600 + ci + di] = 1; } };
    for (const rs of roads) ribbon(rs, 7);
    const ring = (cx, cz, r, wd) => { const n = Math.ceil(r * 6.283 / 4), pts = []; for (let i = 0; i <= n; i++) pts.push({ x: cx + Math.cos(i / n * 6.283) * r, z: cz + Math.sin(i / n * 6.283) * r }); ribbon(pts, wd); };
    for (const t of W.towns) {
      ring(t.x, t.z, t.R + 1, 5); const m = Math.floor((t.R - 8) / 24);
      for (let k = -m - 1; k <= m; k++) { const d = (k + .5) * 24; if (t.R + 1 - Math.abs(d) < 12) continue; // 순환로와 거의 나란히 겹치는 골목은 놓지 않는다
        const L = Math.sqrt((t.R + 1) * (t.R + 1) - d * d), seg = (ax, az, bx, bz) => { const n = Math.ceil(2 * L / 6), pts = []; for (let i = 0; i <= n; i++) pts.push({ x: lerp(ax, bx, i / n), z: lerp(az, bz, i / n) }); ribbon(pts, 3.8); };
        seg(t.x + d, t.z - L, t.x + d, t.z + L); seg(t.x - L, t.z + d, t.x + L, t.z + d); }
    }
    for (const m of W.marks) { ring(m.x, m.z, m.R + 4, 5); if (m.type === 'base') for (const ax of [0, 1]) { const pts = []; for (let i = -154; i <= 154; i += 5.5) pts.push(ax ? { x: m.x + i, z: m.z } : { x: m.x, z: m.z + i }); ribbon(pts, 5); } }
    // 교차로 가까이에서는 가운데 점선을 지운다: 다른 길까지의 거리를 16 m 칸으로 나눠 찾는다.
    const near = new Map(), nk = (i, j) => i * 1000 + j; ribs.forEach((r, id) => r.pts.forEach((p, i) => { const q = r.pts[i + 1]; if (!q) return; const k = nk(Math.floor(p.x / 16), Math.floor(p.z / 16)); if (!near.has(k)) near.set(k, []); near.get(k).push([id, p, q, r.hw]); }));
    const open = (p, id) => { const ci = Math.floor(p.x / 16), cj = Math.floor(p.z / 16); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [o, a, b, hw] of near.get(nk(ci + i, cj + j)) || []) { if (o === id) continue; const dx = b.x - a.x, dz = b.z - a.z, t = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1); if (Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z) < hw + 3) return 0; } return 1; };
    const layer = (cols, off) => { // cols(hw): 가로 위치 짝 [왼쪽, 오른쪽] 목록
      const P = [], U = [], R = [], I = [];
      ribs.forEach((r, id) => { let len = 0; const cs = cols(r.hw).flat(), nc = cs.length, b0 = P.length / 3; r.pts.forEach((p, i) => {
        const a = r.pts[Math.max(0, i - 1)], c = r.pts[Math.min(r.pts.length - 1, i + 1)], dl = Math.hypot(c.x - a.x, c.z - a.z) || 1, nx = -(c.z - a.z) / dl, nz = (c.x - a.x) / dl, hc = hAt(W, p.x, p.z), op = open(p, id); if (i) len += Math.hypot(p.x - r.pts[i - 1].x, p.z - r.pts[i - 1].z);
        const hs = [-1, 1].map(s => Math.max(hc, hAt(W, p.x + nx * s * r.hw, p.z + nz * s * r.hw)));
        for (const u of cs) { const x = p.x + nx * u, z = p.z + nz * u; P.push(x, lerp(hc, hs[u < 0 ? 0 : 1], Math.abs(u) / r.hw) + off, z); U.push(x / 8, z / 8); R.push(u, len, op, r.hw); }
        if (i) for (let k = 0; k < nc; k += 2) { const q = b0 + i * nc + k; I.push(q - nc, q - nc + 1, q, q - nc + 1, q + 1, q); }
      }); });
      return { P, U, R, I };
    };
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'), rr = mulberry32(77);
    x.fillStyle = '#55565a'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) { const v = 40 + rr() * 90; x.fillStyle = `rgba(${v},${v},${v + 4},.5)`; x.fillRect(rr() * 256, rr() * 256, 1 + rr() * 1.5, 1 + rr() * 1.5); }
    for (let i = 0; i < 14; i++) { const g = x.createRadialGradient(0, 0, 0, 0, 0, 30); g.addColorStop(0, rr() < .5 ? 'rgba(20,20,22,.3)' : 'rgba(150,150,150,.16)'); g.addColorStop(1, 'rgba(80,80,80,0)'); x.save(); x.translate(30 + rr() * 196, 72 + rr() * 112); x.scale(1, 2.4); x.fillStyle = g; x.fillRect(-30, -30, 60, 60); x.restore(); }
    x.strokeStyle = 'rgba(18,18,20,.55)'; x.lineWidth = 1; for (let i = 0; i < 5; i++) { let px = 20 + rr() * 216, py = rr() * 256; x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 7; k++) { px += (rr() - .5) * 22; py += 6 + rr() * 12; x.lineTo(px, py); } x.stroke(); }
    const rt = new THREE.CanvasTexture(c); rt.wrapS = rt.wrapT = THREE.RepeatWrapping; rt.encoding = THREE.sRGBEncoding; rt.anisotropy = 4;
    for (const [cols, off, po] of [[h => [[-h, -h + .85], [h - .85, h]], .06, -2], [h => [[-h + .7, 0], [0, h - .7]], .08, -6]]) {
      const { P, U, R, I } = layer(cols, off), rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); rg.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); rg.setAttribute('rd', new THREE.Float32BufferAttribute(R, 4)); rg.setIndex(I); rg.computeVertexNormals();
      const rmat = roadMat(new THREE.MeshLambertMaterial({ map: rt, polygonOffset: true, polygonOffsetFactor: po, polygonOffsetUnits: po })), cells = new Map();
      for (let i = 0; i < I.length; i += 3) { const a = I[i] * 3, k = Math.floor(P[a] / 400) * 100 + Math.floor(P[a + 2] / 400); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(I[i], I[i + 1], I[i + 2]); }
      for (const J of cells.values()) { const g = new THREE.BufferGeometry(); for (const k in rg.attributes) g.setAttribute(k, rg.attributes[k]); g.setIndex(J); const bb = new THREE.Box3(), v = new THREE.Vector3(); for (const e of J) bb.expandByPoint(v.set(P[e * 3], P[e * 3 + 1], P[e * 3 + 2])); g.boundingSphere = bb.getBoundingSphere(new THREE.Sphere()); const rm = culled(new THREE.Mesh(g, rmat)); rm.receiveShadow = true; rm.matrixAutoUpdate = false; scene.add(rm); }
    }
  } water.rotation.x = -Math.PI / 2; water.position.y = 0; scene.add(water);

  // 건물
  const B = new Batch(), Bg = new Batch(), TRIM = 0xece6da, WALLS = [0xd9cbb0, 0xb9c4c9, 0xc9a48a, 0xa8b59a, 0xd6d0c4, 0xc7b7a0], ROOFS = [0x7a4b3a, 0x4d5a66, 0x6b6f5a, 0x8a3d3d];
  const blds = [];
  for (const t of W.towns) {
    const m = Math.floor((t.R - 8) / 24);
    for (let gx = -m; gx <= m; gx++) for (let gz = -m; gz <= m; gz++) {
      const x = t.x + gx * 24 + (rnd() - .5) * 5, z = t.z + gz * 24 + (rnd() - .5) * 5;
      if (rnd() > .78 || Math.hypot(x - t.x, z - t.z) > t.R - 9) continue;
      blds.push({ x, z, w: 8 + Math.floor(rnd() * 7), d: 7 + Math.floor(rnd() * 6), h: rnd() < .2 ? 4.6 : 3.2, base: t.h, town: t }); const nb = blds[blds.length - 1]; nb.nf = nb.w >= 10 && rnd() < .7 ? (nb.w >= 11 && rnd() < .35 ? 3 : 2) : 1; if (rnd() < .09) { nb.ware = 1; nb.nf = 1; nb.w = 18; nb.d = 13; nb.h = 6.2; }
      { // 골목과 순환로를 밟지 않게 블록 안으로 밀어 넣는다
        const fit = (v, h) => clamp(v, -Math.max(0, 9.9 - h), Math.max(0, 9.9 - h)), cx = gx * 24, cz = gz * 24; let ox = fit(x - t.x - cx, nb.w / 2), oz = fit(z - t.z - cz, nb.d / 2);
        const over = Math.hypot(Math.abs(cx + ox) + nb.w / 2, Math.abs(cz + oz) + nb.d / 2) - (t.R - 2); if (over > 0) { const l = Math.hypot(cx, cz) || 1; ox = fit(ox - cx / l * over * 1.3, nb.w / 2); oz = fit(oz - cz / l * over * 1.3, nb.d / 2); }
        nb.x = t.x + cx + ox; nb.z = t.z + cz + oz; }
    }
    const va = rnd() * 6.28; t.va = va; { const gx = t.x + Math.cos(va + .8) * (t.R + 13), gz = t.z + Math.sin(va + .8) * (t.R + 13); t.gas = [gx, gz]; blds.push({ x: gx - 8.5, z: gz, w: 5, d: 5, h: 3.2, base: t.h, nf: 1 }); W.vehSpots.push([gx + 1.5, gz + 6]); }
    W.vehSpots.push([t.x + Math.cos(va) * (t.R + 1), t.z + Math.sin(va) * (t.R + 1)]);
    if (rnd() < .6) W.vehSpots.push([t.x - Math.cos(va) * (t.R + 1), t.z - Math.sin(va) * (t.R + 1)]);
  }
  for (const s of huts) { blds.push({ x: s.x, z: s.z, w: 6 + Math.floor(rnd() * 3), d: 6 + Math.floor(rnd() * 2), h: 3.2, base: s.h }); if (rnd() < .15) W.vehSpots.push([s.x + 9, s.z + 6]); }
  for (const m of W.marks) {
    const P = (dx, dz, o) => blds.push(Object.assign({ x: m.x + dx, z: m.z + dz, base: m.h, h: 3.2, nf: 1, town: m }, o));
    if (m.type === 'school') P(0, -10, { w: 28, d: 11, nf: 2, col: 0xd8c9a3, roof: 0x7a4b3a });
    else if (m.type === 'hospital') P(0, -4, { w: 20, d: 14, nf: 3, col: 0xe9e9e4, roof: 0x9aa3a8 });
    else if (m.type === 'church') P(0, 2, { w: 9, d: 16, h: 6, col: 0xe6dfd0, roof: 0x4d5a66 });
    else if (m.type === 'factory') P(-4, 0, { w: 24, d: 16, h: 6.2, ware: 1 });
    else if (m.type === 'base') { for (let gx = -3; gx <= 3; gx++) for (let gz = -3; gz <= 3; gz++) { if (!gx || !gz) continue; const r = rnd(); if (r < .1) continue; P(gx * 27, gz * 27, r < .3 ? { w: 18, d: 13, h: 6.2, ware: 1 } : r < .56 ? { w: 14, d: 9, nf: 2, col: 0x6f7868, roof: 0x4a5244 } : r < .7 ? { w: 13, d: 10, nf: 3, col: 0x7a7d76, roof: 0x5c5f58 } : { w: 8, d: 7, h: 2.7, col: 0x7a7d76, roof: 0x5c5f58, flat: 1 }); } }
    else if (m.type === 'castle') P(0, 2, { w: 11, d: 10, nf: 2, col: 0x8d8a80, roof: 0x6f6c64, flat: 1 });
    else if (m.type === 'radio') P(9, 4, { w: 6, d: 6, col: 0xb9c4c9, roof: 0x4d5a66, flat: 1 });
    else if (m.type === 'farm') { P(-8, -6, { w: 10, d: 14, h: 4.6, col: 0x9c3b2e, roof: 0x3d3a38 }); P(14, -10, { w: 8, d: 7, col: 0xd6d0c4, roof: 0x7a4b3a }); }
    else if (m.type === 'plant') P(0, 16, { w: 22, d: 14, h: 6.2, ware: 1 });
    if (m.type === 'base') W.vehSpots.push([m.x + 2, m.z + 60], [m.x - 60, m.z + 2], [m.x + 2, m.z - 125]); else W.vehSpots.push([m.x + 30, m.z + 34]);
  }
  const addItem = (def, n, x, y, z) => W.items.push({ id: W.items.length, def, n, x, y, z });
  const loot = (x, y, z) => { const [d, n] = rollLoot(rnd); addItem(d, n, x, y, z); if (ITEMS[d].cat === 'weapon') { const a = IDX[ITEMS[d].ammo]; addItem(a, a === IDX.a12 ? 10 : 30, x + .7, y, z + .3); if (rnd() < .5) addItem(a, a === IDX.a12 ? 10 : 30, x - .5, y, z + .6); } };
  const wall = (alongX, cx, cz, L, y, h, ops, col, bot = -1) => {
    const t = .3; let cur = -L / 2;
    const piece = (a0, a1, y0, y1) => { if (a1 - a0 < .02 || y1 - y0 < .02) return; const m = (a0 + a1) / 2, len = a1 - a0, px = alongX ? cx + m : cx, pz = alongX ? cz : cz + m, sx = alongX ? len : t, sz = alongX ? t : len; B.box(px, y + (y0 + y1) / 2, pz, sx, y1 - y0, sz, col); addCol(W, px - sx / 2, y + y0, pz - sz / 2, px + sx / 2, y + y1, pz + sz / 2); };
    for (const o of ops) {
      piece(cur, o.c - o.w / 2, bot, h); piece(o.c - o.w / 2, o.c + o.w / 2, bot, o.y0); piece(o.c - o.w / 2, o.c + o.w / 2, o.y1, h); cur = o.c + o.w / 2;
      { const ox = alongX ? cx + o.c : cx, oz = alongX ? cz : cz + o.c, oh = o.y1 - o.y0, om = y + (o.y0 + o.y1) / 2;
        if (o.y0 > .1) { Bg.box(ox, om, oz, alongX ? o.w : .04, oh, alongX ? .04 : o.w, 0x9fc4d8); B.box(ox, om, oz, alongX ? .06 : .08, oh, alongX ? .08 : .06, TRIM); }
        else for (const sg of [-1, 1]) B.box(alongX ? ox + sg * (o.w / 2 + .04) : ox, om, alongX ? oz : oz + sg * (o.w / 2 + .04), alongX ? .08 : .4, oh, alongX ? .4 : .08, TRIM); }
      for (const yy of o.y0 > .1 ? [o.y0 - .05, o.y1 + .05] : [o.y1 + .05]) B.box(alongX ? cx + o.c : cx, y + yy, alongX ? cz : cz + o.c, alongX ? o.w + .3 : .5, .1, alongX ? .5 : o.w + .3, 0xece6da); // 창틀
    }
    piece(cur, L / 2, bot, h);
    // 문: 사람 크기 출입구마다 닫힌 문을 단다. 충돌체 번호를 기억해 두고 game.js가 열고 닫는다.
    for (const o of ops) if (!o.y0 && o.w === 1.5) { const px = alongX ? cx + o.c : cx, pz = alongX ? cz : cz + o.c, a = alongX ? .75 : .07, b = alongX ? .07 : .75; W.doors.push({ ci: W.col.length, x: px, y, z: pz, ax: alongX }); addCol(W, px - a, y, pz - b, px + a, y + 2.2, pz + b); }
  };
  const slab = (x0, z0, x1, z1, yb, col) => { B.box((x0 + x1) / 2, yb + .12, (z0 + z1) / 2, x1 - x0, .24, z1 - z0, col); addCol(W, x0, yb, z0, x1, yb + .24, z1); };
  const rail = (x0, z0, x1, z1, yb) => { B.box((x0 + x1) / 2, yb + .45, (z0 + z1) / 2, x1 - x0, .9, z1 - z0, 0x5f5a52); addCol(W, x0, yb, z0, x1, yb + .9, z1); };
  // +x 방향으로 오르는 계단(폭 1.5, 길이 6). 한 단이 0.44보다 낮아야 걸어 오를 수 있다.
  const stairs = (x0, z0, yb, rise, col) => { const n = Math.ceil(rise / .36), sh = rise / n, run = 6 / n; for (let k = 0; k < n; k++) { const xa = x0 + k * run, ht = (k + 1) * sh; B.box(xa + run / 2, yb + ht / 2, z0 + .75, run, ht, 1.5, col); addCol(W, xa, yb - .5, z0, xa + run, yb + ht, z0 + 1.5); } };
  const wins = L => { const n = Math.max(1, Math.floor(L / 4.5)), o = []; for (let i = 0; i < n; i++) o.push({ c: -L / 2 + L * (i + .5) / n, w: 1.6, y0: 1, y1: 2.2 }); return o; };
  for (const b of blds) {
    const { x, z, w, d, base: y } = b, nf = b.nf || 1, H = 3.2, FH = H + .24, h = nf > 1 ? H : b.h, col = b.col || (b.ware ? 0x8e989c : WALLS[Math.floor(rnd() * WALLS.length)]), roof = b.roof || (b.ware ? 0x56626b : ROOFS[Math.floor(rnd() * ROOFS.length)]), door = nf > 1 || b.ware ? 1 + Math.floor(rnd() * 3) : Math.floor(rnd() * 4);
    const top = nf > 1 ? y + nf * FH - .24 : y + h, fl = 0x8f8371, zi = z - d / 2 + .3, xs = x - w / 2 + 1.3, xe = xs + 6, n = 3 + Math.floor(w * d / 45);
    B.box(x, y + .03, z, w + .5, .1, d + .5, 0x8a8378);
    { // 모서리 기둥, 층 사이 띠, 처마 띠, 굴뚝이나 옥상 설비
      const bi = blds.indexOf(b), tc = b.ware ? 0x6b7479 : TRIM; for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.box(x + sx * (w / 2 - .1), (y + top) / 2, z + sz * (d / 2 - .1), .36, top - y, .36, tc);
      B.box(x, top - .13, z, w + .14, .26, d + .14, tc); for (let f = 1; f < nf; f++) B.box(x, y + f * FH - .12, z, w + .1, .2, d + .1, tc);
      if (nf === 3 || b.ware || b.flat) { if (w > 7) { const ux = x + w * .22, uz = z - d * .2; B.box(ux, top + .24 + .35, uz, 1.3, .7, .9, 0x9aa0a6); B.box(ux, top + .24 + .72, uz, .9, .06, .6, 0x4a4f55); addCol(W, ux - .65, top + .24, uz - .45, ux + .65, top + .94, uz + .45); } }
      else if (bi % 3 !== 1) { const ux = x + (bi % 2 ? .12 : -.12) * w, uz = z + d * .22; B.box(ux, top + .9, uz, .6, 1.5, .6, 0x8a5a4a); B.box(ux, top + 1.68, uz, .72, .08, .72, 0x5a3a30); }
    }
    if (nf === 3 || b.ware || b.flat) { slab(x - w / 2 - .3, z - d / 2 - .3, x + w / 2 + .3, z + d / 2 + .3, top, roof); for (const s of [-1, 1]) { rail(x - w / 2 - .3, z + s * (d / 2 + .15) - .15, x + w / 2 + .3, z + s * (d / 2 + .15) + .15, top + .24); rail(x + s * (w / 2 + .15) - .15, z - d / 2, x + s * (w / 2 + .15) + .15, z + d / 2, top + .24); } } // 평지붕과 난간
    else for (let k = 0; k < 3; k++) { const rw = (w + .8) * (1 - k * .34), ry = top + k * .3; B.box(x, ry + .15, z, rw, .3, d + .8, k % 2 ? roof - 0x101010 : roof); addCol(W, x - rw / 2, ry, z - d / 2 - .4, x + rw / 2, ry + .3, z + d / 2 + .4); } // 계단식 박공지붕
    const sidePos = s => [s < 2, s < 2 ? x : (s === 2 ? x - w / 2 + .15 : x + w / 2 - .15), s < 2 ? (s === 0 ? z - d / 2 + .15 : z + d / 2 - .15) : z, s < 2 ? w : d];
    if (b.ware) {
      // 창고: 큰 출입구, 높은 창, 안쪽 다락과 상자
      for (let s = 0; s < 4; s++) { const [ax, cx, cz, L] = sidePos(s); wall(ax, cx, cz, L, y, h, s === 1 ? [{ c: -4, w: 4, y0: 0, y1: 4 }] : s === 0 ? [] : s === door ? [{ c: -2.5, w: 1.5, y0: 0, y1: 2.2 }, { c: 2.5, w: 2.4, y0: 4.3, y1: 5.5 }] : [{ c: -2.5, w: 2.4, y0: 4.3, y1: 5.5 }, { c: 2.5, w: 2.4, y0: 4.3, y1: 5.5 }], col); }
      stairs(xs, zi, y, FH, 0x6b6f73); slab(xe, z - d / 2, x + w / 2, z + d / 2, y + H, 0x6b6f73); rail(xe, zi + 1.7, xe + .15, z + d / 2 - .3, y + FH);
      for (let i = 0; i < 5; i++) { const cx = x - w / 2 + 2 + rnd() * 8, cz = z - 1 + rnd() * (d / 2 - 1.5), s2 = 1.1 + rnd() * .6; B.box(cx, y + s2 / 2, cz, s2, s2, s2, 0x9a7b4f); addCol(W, cx - s2 / 2, y - .2, cz - s2 / 2, cx + s2 / 2, y + s2, cz + s2 / 2); }
      for (let i = 0; i < 6; i++) loot(x - w / 2 + 1.5 + rnd() * 9, y + .12, z + 1 + (rnd() - .5) * (d - 5));
      for (let i = 0; i < 4; i++) loot(xe + 1 + rnd() * (w - 9), y + FH + .12, z + (rnd() - .5) * (d - 3));
    } else for (let f = 0; f < nf; f++) {
      // 층마다 벽을 세우고, 위층이 있으면 계단과 바닥을 놓는다. 계단은 층마다 반대쪽 벽에 붙인다.
      const yb = y + f * FH, up = f < nf - 1, ss = f % 2, hs = (f + 1) % 2; // ss: 이 층 계단 쪽, hs: 아래층 계단이 올라오는 쪽
      for (let s = 0; s < 4; s++) {
        const [ax, cx, cz, L] = sidePos(s); let ops;
        if (f === 0) ops = s === door ? [{ c: (rnd() - .5) * (L - 3.4), w: 1.5, y0: 0, y1: 2.2 }] : nf > 1 && s === 0 ? [] : [{ c: (rnd() - .5) * (L - 3.6), w: 1.8, y0: 1.0, y1: 2.2 }];
        else ops = f === nf - 1 && s === 2 ? [{ c: 0, w: 1.5, y0: 0, y1: 2.2 }] : up && s === ss ? [] : wins(L);
        wall(ax, cx, cz, L, yb, h, ops, col, f ? 0 : -1);
      }
      if (up) {
        const z0 = ss ? z + d / 2 - 1.8 : zi, za = ss ? z - d / 2 : zi + 1.7, zb = ss ? z + d / 2 - 2 : z + d / 2, zc = ss ? zb : z - d / 2, zd = ss ? z + d / 2 : za;
        stairs(xs, z0, yb, FH, 0x7d6f5c); slab(x - w / 2, za, x + w / 2, zb, yb + H, fl); slab(x - w / 2, zc, xs, zd, yb + H, fl); slab(xe, zc, x + w / 2, zd, yb + H, fl);
      }
      if (nf > 1 && (f === 0 || f === nf - 1)) { const sg = f === 0 || hs === 0 ? 1 : -1; wall(false, x + .5, z + sg * 1.2, d - 3, yb, H, [{ c: (rnd() - .5) * (d - 6.4), w: 1.5, y0: 0, y1: 2.2 }], col - 0x0c0c0c, f ? 0 : -1); }
      if (f && f === nf - 1) { const bx = x - w / 2; slab(bx - 1.8, z - 2, bx, z + 2, yb - .24, fl); rail(bx - 1.8, z - 2, bx - 1.65, z + 2, yb); rail(bx - 1.65, z - 2, bx, z - 1.85, yb); rail(bx - 1.65, z + 1.85, bx, z + 2, yb); } // 발코니
      const nl = f ? 2 + Math.floor(w * d / 60) : n;
      for (let i = 0; i < nl; i++) nf > 1 ? loot(x + (rnd() - .5) * (w - 2.6), yb + .12, z + (rnd() - .5) * (d - 5.6)) : loot(x + (rnd() - .5) * (w - 2.6), y + .12, z + (rnd() - .5) * (d - 2.6));
    }
    if (rnd() < .6) { const cx = x + (rnd() < .5 ? -1 : 1) * (w / 2 + 1.6), cz = z + (rnd() - .5) * d; B.box(cx, y + .5, cz, 1.2, 1.4, 1.2, 0x9a7b4f); addCol(W, cx - .6, y - .2, cz - .6, cx + .6, y + 1.2, cz + .6); }
    if (b.town && rnd() < .35) loot(x + (rnd() < .5 ? -1 : 1) * (w / 2 + 2.5), y + .1, z + (rnd() - .5) * d);
  }
  const solid = (cx, y0, cz, sx, sy, sz, col) => { B.box(cx, y0 + sy / 2, cz, sx, sy, sz, col); addCol(W, cx - sx / 2, y0, cz - sz / 2, cx + sx / 2, y0 + sy, cz + sz / 2); };
  const tower = (tx, tz, y) => {
    const py = y + 3.44;
    stairs(tx - 8.5, tz - 2.5, y, 3.44, 0x6f5a41); slab(tx - 2.5, tz - 2.5, tx + 2.5, tz + 2.5, py - .24, 0x7b6547);
    for (const [ox, oz] of [[-2.3, -2.3], [2.3, -2.3], [-2.3, 2.3], [2.3, 2.3]]) { B.box(tx + ox, y + 2.9, tz + oz, .4, 7.4, .4, 0x5b4a36); addCol(W, tx + ox - .2, y - 1, tz + oz - .2, tx + ox + .2, py - .24, tz + oz + .2); }
    rail(tx + 2.35, tz - 2.5, tx + 2.5, tz + 2.5, py); rail(tx - 2.5, tz + 2.35, tx + 2.5, tz + 2.5, py); rail(tx - 2.5, tz - 2.5, tx + 2.5, tz - 2.35, py); rail(tx - 2.5, tz - 1, tx - 2.35, tz + 2.5, py);
    slab(tx - 2.9, tz - 2.9, tx + 2.9, tz + 2.9, py + 2.9, 0x4d5a66);
    loot(tx + .8, py + .12, tz + .6); loot(tx - .6, py + .12, tz + 1.2);
  };
  // 특수 시설의 부속 구조물
  for (const m of W.marks) {
    const X = m.x, Z = m.z, y = m.h, T = m.type, STONE = 0x8d8a80, CONC = 0x9aa0a6;
    const lootN = (n, r, yy) => { for (let i = 0; i < n; i++) loot(X + (rnd() - .5) * r, (yy || y) + .12, Z + (rnd() - .5) * r); };
    if (T === 'school') { // 운동장, 국기 게양대, 농구대
      solid(X - 12, y - 1, Z + 2, .2, 9, .2, 0xd9d9d9); B.box(X - 11.4, y + 7.4, Z + 2, 1.2, .7, .05, 0xc0453a);
      for (const s of [-1, 1]) { rail(X + s * 16 - .1, Z + 4, X + s * 16 + .1, Z + 30, y); solid(X + s * 9, y - 1, Z + 17, .25, 4.2, .25, 0x555a60); B.box(X + s * 8.4, y + 3, Z + 17, .1, 1, 1.6, 0xf0f0f0); }
      rail(X - 16, Z + 29.9, X - 3, Z + 30.1, y); rail(X + 3, Z + 29.9, X + 16, Z + 30.1, y); B.box(X, y + .04, Z + 17, 17, .06, 11, 0xb86a4a); lootN(4, 14);
    } else if (T === 'hospital') { // 옥상 적십자, 헬기장
      const top = y + 3 * 3.44 + .1; B.box(X, top + .4, Z - 4, 5, .3, 1.4, 0xd43b3b); B.box(X, top + .4, Z - 4, 1.4, .3, 5, 0xd43b3b);
      B.box(X, y + .04, Z + 20, 12, .06, 12, 0x4a4f55); B.box(X - 1.6, y + .08, Z + 20, .6, .04, 5, 0xf0f0f0); B.box(X + 1.6, y + .08, Z + 20, .6, .04, 5, 0xf0f0f0); B.box(X, y + .08, Z + 20, 3, .04, .6, 0xf0f0f0);
      solid(X + 13, y - 1, Z + 6, 2.2, 3.2, 5, 0xf2f2ee); B.box(X + 13, y + 1.3, Z + 6, 2.26, .5, 5.06, 0xd43b3b); lootN(5, 20);
    } else if (T === 'church') { // 종탑과 첨탑, 묘지
      solid(X, y - 1, Z - 8.2, 4.6, 15, 4.6, 0xe6dfd0); for (let k = 0; k < 4; k++) B.box(X, y + 14.6 + k * 1.3, Z - 8.2, 4.2 - k, 1.3, 4.2 - k, 0x4d5a66);
      B.box(X, y + 21, Z - 8.2, .25, 2.4, .25, 0xd9c27a); B.box(X, y + 21.4, Z - 8.2, 1.3, .25, .25, 0xd9c27a);
      for (let i = 0; i < 10; i++) solid(X + 10 + (i % 5) * 2.6, y - 1, Z - 4 + Math.floor(i / 5) * 4, .7, 1.9 + rnd() * .4, .25, STONE); lootN(3, 16);
    } else if (T === 'factory') { // 굴뚝과 저장 탱크
      for (const dz of [-5, 3]) { solid(X + 14, y - 1, Z + dz, 2, 23, 2, 0x8a5a48); B.box(X + 14, y + 22.3, Z + dz, 2.4, .8, 2.4, 0x3a3a3a); }
      for (const dx of [-14, -8]) { solid(X + dx, y - 1, Z + 15, 4.4, 6, 4.4, 0xb9bcc0); B.box(X + dx, y + 5.2, Z + 15, 3.4, .5, 3.4, 0x8f9499); }
      for (let i = 0; i < 3; i++) solid(X + 4 + i * 3.4, y - 1, Z + 16, 2.5, 3.6, 6.1, [0xb5523b, 0x3f6f8f, 0x4f7a52][i]); lootN(4, 26);
    } else if (T === 'base') { // 담장과 네 문, 망루, 모래주머니, 헬기장, 다리 난간
      const S = 105, WL = 0x7a7d76, sl = S - 7, so = 7 + sl / 2;
      for (const a of [-1, 1]) for (const e of [-1, 1]) { solid(X + e * so, y - 1, Z + a * S, sl, 4.2, .6, WL); solid(X + a * S, y - 1, Z + e * so, .6, 4.2, sl, WL); tower(X + a * (S - 7), Z + e * (S - 7), y);
        solid(X + e * 6, y - 1, Z + a * (S - 9), 3.2, 2, .8, 0xb5a67c); solid(X + a * (S - 9), y - 1, Z + e * 6, .8, 2, 3.2, 0xb5a67c); }
      B.box(X + 10.5, y + .04, Z + 10.5, 9, .06, 9, 0x4a4f55); B.box(X + 10.5, y + .08, Z + 10.5, .6, .04, 5, 0xf0f0f0); B.box(X + 8.9, y + .08, Z + 10.5, .6, .04, 5, 0xf0f0f0); B.box(X + 12.1, y + .08, Z + 10.5, .6, .04, 5, 0xf0f0f0); B.box(X + 10.5, y + .08, Z + 10.5, 3, .04, .6, 0xf0f0f0);
      for (let i = 0; i < 4; i++) solid(X - 13 + i * 2.2, y - 1, Z - 10, 1.6, 2.3, 1.6, 0x55603f);
      for (let i = 0; i < 3; i++) solid(X - 12, y - 1, Z + 6 + i * 3.4, 6.1, 3.6, 2.5, [0x55603f, 0x6b6f5a, 0x3f4a3a][i]);
      lootN(46, 185);
      for (const rs of W.roads) if (rs.brd) rs.forEach((p, i) => { if (!p.br || !rs[i + 1]) return; const q = rs[i + 1], dl = Math.hypot(q.x - p.x, q.z - p.z) || 1, nx = -(q.z - p.z) / dl, nz = (q.x - p.x) / dl;
        for (const e of [-1, 1]) { const tall = i % 10 === 0; solid(p.x + nx * e * 5, p.h - 1.5, p.z + nz * e * 5, tall ? 1 : .45, tall ? 8 : 2.6, tall ? 1 : .45, tall ? 0x8a8f94 : 0xb9bcc0); } });
    } else if (T === 'castle') { // 성벽(위로 걸어 다닐 수 있음), 모서리 탑, 무너진 구간
      const R = 22, TH = 2.4, HT = 3.44;
      const seg = (cx, cz, sx, sz) => solid(cx, y - 1, cz, sx, HT + 1, sz, STONE);
      seg(X, Z - R, 2 * R, TH); seg(X + R, Z, TH, 2 * R); seg(X - R, Z - 9, TH, 2 * R - 18); seg(X - 13.5, Z + R, 2 * R - 27, TH); seg(X + 13.5, Z + R, 2 * R - 27, TH);
      for (let i = -10; i <= 10; i++) { solid(X + i * 2.1, y + HT, Z - R - .9, 1, .9, .6, STONE); solid(X + R + .9, y + HT, Z + i * 2.1, .6, .9, 1, STONE); }
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { solid(X + sx * R, y - 1, Z + sz * R, 6, 9, 6, 0x827f76); B.box(X + sx * R, y + 8.4, Z + sz * R, 6.8, .8, 6.8, 0x6f6c64); }
      stairs(X - 14, Z - R + TH / 2, y, HT, 0x7d7a72); solid(X - 7, y - 1, Z - R + TH / 2 + .75, 2, HT + 1, 1.5, 0x7d7a72);
      for (let i = 0; i < 7; i++) solid(X - R + (rnd() - .5) * 5, y - 1, Z + 13 + rnd() * 8, 1 + rnd() * 1.5, 1.4 + rnd(), 1 + rnd() * 1.5, STONE); // 무너진 돌무더기
      loot(X + 5, y + HT + .12, Z - R); loot(X + R, y + HT + .12, Z - 6); loot(X + R, y + HT + .12, Z + 8); lootN(4, 26);
    } else if (T === 'radio') { // 철탑
      solid(X, y - 1, Z, .9, 52, .9, 0xc0453a); for (let k = 0; k < 6; k++) { const hh = 6 + k * 8, s = 7 - k; B.box(X, y + hh, Z, s, .25, .25, k % 2 ? 0xf0f0f0 : 0xc0453a); B.box(X, y + hh, Z, .25, .25, s, k % 2 ? 0xf0f0f0 : 0xc0453a); }
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) solid(X + sx * 3.2, y - 1, Z + sz * 3.2, .5, 9, .5, 0x8f9499);
      B.box(X + 1.6, y + 44, Z, 2.4, 2.4, .4, 0xe6e6e6); for (const s of [-1, 1]) { rail(X - 14, Z + s * 14 - .1, X + 14, Z + s * 14 + .1, y); rail(X + s * 14 - .1, Z - 14, X + s * 14 + .1, Z + (s > 0 ? 14 : 8), y); } lootN(4, 18);
    } else if (T === 'farm') { // 사일로, 건초, 울타리
      solid(X - 17, y - 1, Z - 4, 3.6, 12, 3.6, 0xb9bcc0); B.box(X - 17, y + 11.4, Z - 4, 2.6, .9, 2.6, 0x8f9499);
      for (let i = 0; i < 8; i++) solid(X + 2 + (i % 4) * 1.6, y - 1 + (i > 5 ? 1.1 : 0), Z + 14 + Math.floor(i / 4 % 2) * 1.3, 1.5, 2.1, 1.2, 0xd9b84a);
      for (const s of [-1, 1]) { rail(X - 20, Z + 22 + s * 9 - .08, X + 20, Z + 22 + s * 9 + .08, y); rail(X + s * 20 - .08, Z + (s > 0 ? 13 : 17), X + s * 20 + .08, Z + 31, y); }
      solid(X + 16, y - 1, Z + 4, 2.2, 2.6, 4.2, 0x3f7a3a); B.box(X + 16, y + 2.1, Z + 3, 1.8, 1.2, 1.8, 0x2f5c2c); lootN(4, 26); // 트랙터
    } else if (T === 'stadium') { // 잔디 구장, 계단식 관중석(올라갈 수 있음), 골대
      for (let i = 0; i < 6; i++) B.box(X - 20.8 + i * 8.33, y + .04, Z, 8.33, .06, 30, i % 2 ? 0x4f9a48 : 0x5aaa52);
      for (const s of [-1, 1]) {
        for (let k = 0; k < 8; k++) solid(X, y - 1, Z + s * (17.5 + k * 1.1), 50, 1 + (k + 1) * .4, 1.1, k % 2 ? 0x9aa0a6 : 0x8a9096);
        solid(X, y - 1, Z + s * 26.6, 50, 6.2, .5, 0x6f757b);
        for (const pz of [-3.6, 3.6]) solid(X + s * 24.5, y - 1, Z + pz, .2, 3.6, .2, 0xf0f0f0); B.box(X + s * 24.5, y + 2.5, Z, .2, .2, 7.4, 0xf0f0f0);
        loot(X + s * 10, y + 3.32, Z + s * 25.2); loot(X - s * 14, y + 1.72, Z + s * 20.8);
      }
      solid(X - 28, y - 1, Z, 1, 9, 9, 0x2b2f36); B.box(X - 27.45, y + 6, Z, .1, 3, 7.6, 0x1c5a3a); lootN(5, 24);
    } else if (T === 'plant') { // 냉각탑, 송전탑
      for (const dx of [-12, 10]) { [[11, 0xcfd0cc], [9.4, 0xc4c5c1], [8.6, 0xcfd0cc], [9.6, 0xc4c5c1]].forEach(([s, c], k) => solid(X + dx, y - 1 + (k ? 1 : 0) + k * 5, Z - 12, s, k ? 5 : 6, s, c)); }
      for (const dx of [-24, 24]) { solid(X + dx, y - 1, Z + 26, .6, 17, .6, 0x8f9499); B.box(X + dx, y + 13, Z + 26, 6, .25, .25, 0x8f9499); B.box(X + dx, y + 15.6, Z + 26, 4, .25, .25, 0x8f9499); }
      for (const dy of [13, 15.6]) B.box(X, y + dy - .5, Z + 26, 48, .06, .06, 0x333333); lootN(4, 26);
    }
  }
  // 마을마다 망루와 컨테이너 야적장
  const CONT = [0xb5523b, 0x3f6f8f, 0x4f7a52, 0xc79a3a];
  for (const t of W.towns) {
    const a = t.va + 1.6, y = t.h; tower(t.x + Math.cos(a) * (t.R + 9), t.z + Math.sin(a) * (t.R + 9), y);
    for (let k = 0; k < 8; k++) { const la = k / 8 * 6.283 + .3, lx = t.x + Math.cos(la) * (t.R + 4.2), lz = t.z + Math.sin(la) * (t.R + 4.2); solid(lx, y - 1, lz, .16, 6, .16, 0x4a4f55); B.box(lx - Math.cos(la) * .5, y + 4.95, lz - Math.sin(la) * .5, .5, .14, .5, 0xf2e6b0); } // 가로등
    { const [gx, gz] = t.gas; slab(gx - 5, gz - 3.5, gx + 5, gz + 3.5, y + 4.4, 0xd8d2c4); B.box(gx, y + 4.52, gz, 10.3, .5, 7.3, 0xc0453a);
      for (const [ox, oz] of [[-4.4, -2.9], [4.4, -2.9], [-4.4, 2.9], [4.4, 2.9]]) { B.box(gx + ox, y + 1.7, gz + oz, .35, 5.4, .35, 0xe6e1d6); addCol(W, gx + ox - .18, y - 1, gz + oz - .18, gx + ox + .18, y + 4.4, gz + oz + .18); }
      for (const ox of [-2, 2]) { B.box(gx + ox, y + .1, gz, 1.6, .2, 3.4, 0x9a968c); B.box(gx + ox, y + .95, gz, .7, 1.5, .5, 0xc0453a); addCol(W, gx + ox - .35, y - .5, gz - .25, gx + ox + .35, y + 1.7, gz + .25); }
      loot(gx, y + .12, gz + 1.5); loot(gx - 3, y + .12, gz - 1.5); }
    const cxs = t.x - Math.cos(a) * (t.R + 13), czs = t.z - Math.sin(a) * (t.R + 13), nc = 3 + Math.floor(rnd() * 4);
    for (let i = 0; i < nc; i++) {
      const cx = cxs + (i % 3 - 1) * 3.4, cz = czs + Math.floor(i / 3) * 7.2, c = CONT[Math.floor(rnd() * 4)];
      B.box(cx, y + 1.3, cz, 2.5, 2.6, 6.1, c); addCol(W, cx - 1.25, y - 1, cz - 3.05, cx + 1.25, y + 2.6, cz + 3.05);
      if (rnd() < .4) { const c2 = CONT[Math.floor(rnd() * 4)]; B.box(cx, y + 3.9, cz, 2.5, 2.6, 6.1, c2); addCol(W, cx - 1.25, y + 2.6, cz - 3.05, cx + 1.25, y + 5.2, cz + 3.05); }
    }
    loot(cxs + 1.7, y + .12, czs + 3.6); loot(cxs - 1.7, y + .12, czs - 3.4);
  }
  // 들판의 돌담: 지형을 따라 3m씩 이어 놓는다.
  for (let i = 0, n = 0; i < 900 && n < 170; i++) {
    const x = (rnd() - .5) * 2900, z = (rnd() - .5) * 2900, h0 = hAt(W, x, z); if (h0 < 3 || h0 > 100 || W.sites.some(s => Math.hypot(s.x - x, s.z - z) < s.R + 22)) continue; n++;
    const ax = rnd() < .5, len = 3 + Math.floor(rnd() * 5);
    for (let k = 0; k < len; k++) { if (rnd() < .12) continue; const sx = x + (ax ? k * 3 : 0), sz = z + (ax ? 0 : k * 3), h = hAt(W, sx, sz); if (h < 2) break; if (onRoad(sx, sz)) continue; solid(sx, h - 1.2, sz, ax ? 3 : .7, 2.5 + rnd() * .2, ax ? .7 : 3, 0x8d8a80); }
  }
  { const lo = new THREE.MeshLambertMaterial({ vertexColors: true, map: T.wall }), hi = new THREE.MeshStandardMaterial({ vertexColors: true, map: T.wall, roughness: .9, metalness: 0 }), gm = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: .34, depthWrite: false });
    for (const bm of B.meshes(null)) { dual(culled(bm), lo, hi); bm.castShadow = bm.receiveShadow = true; scene.add(bm); } for (const m of Bg.meshes(gm)) scene.add(culled(m)); }
  { // 건물 둘레의 옅은 그림자: 건물이 땅에 붙어 보이게 한다.
    const P = [], U = [], I = []; for (const b of blds) { if (b.base == null) continue; const q = P.length / 3, w = b.w / 2 * 1.42 + .6, d = b.d / 2 * 1.42 + .6, y = b.base + .07; P.push(b.x - w, y, b.z - d, b.x + w, y, b.z - d, b.x + w, y, b.z + d, b.x - w, y, b.z + d); U.push(0, 0, 1, 0, 1, 1, 0, 1); I.push(q, q + 2, q + 1, q, q + 3, q + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: T.skirt, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })); m.matrixAutoUpdate = false; m.frustumCulled = false; scene.add(m);
  }

  // 나무, 바위, 덤불: 엄폐물이자 시야 가림막
  const trees = [], rocks = [], bushes = []; const clear = (x, z, pad) => !onRoad(x, z) && !W.sites.some(s => Math.hypot(s.x - x, s.z - z) < s.R + pad);
  for (let i = 0; i < 9500 && trees.length < 4600; i++) {
    const x = (rnd() - .5) * 3000, z = (rnd() - .5) * 3000, h = hAt(W, x, z);
    if (h < 2.5 || h > 125 || !clear(x, z, 6)) continue;
    if (vnoise(x / 180, z / 180, seed + 77) < .46 && rnd() > .22) continue;
    trees.push([x, h, z, .8 + rnd() * .8, rnd()]);
  }
  for (let i = 0; i < 2600 && rocks.length < 1000; i++) { const x = (rnd() - .5) * 3000, z = (rnd() - .5) * 3000, h = hAt(W, x, z); if (h < 1 || !clear(x, z, 4)) continue; const q = rnd(); rocks.push([x, h, z, 1.2 + q * q * 4.2, rnd() * 6]); }
  for (let i = 0; i < 9000 && bushes.length < 3800; i++) { const x = (rnd() - .5) * 3000, z = (rnd() - .5) * 3000, h = hAt(W, x, z); if (h < 2 || h > 115 || !clear(x, z, 3)) continue; bushes.push([x, h, z, 1 + rnd() * 1.1, rnd()]); }
  const dm = new THREE.Object3D(), cc = new THREE.Color();
  // 맵을 8×8 구역으로 나눠, 화면 밖 구역은 그리지 않는다(저사양 기기용).
  const chunked = (list, geo, mat, place, color, shadow, dist, S = 400) => { // dist: 이 거리(m)보다 먼 묶음은 그리지 않는다
    const groups = new Map(), out = [];
    for (const it of list) { const k = Math.floor((it[0] + HALF) / S) * 16 + Math.floor((it[2] + HALF) / S); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); }
    for (const [k, arr] of groups) {
      let y0 = 1e9, y1 = -1e9; for (const it of arr) { y0 = Math.min(y0, it[1]); y1 = Math.max(y1, it[1]); }
      const cx = (Math.floor(k / 16) + .5) * S - HALF, cz = (k % 16 + .5) * S - HALF, g = geo.clone(); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (y0 + y1) / 2 + 4, 0), Math.hypot(S * .71, (y1 - y0) / 2) + 14);
      const m = new THREE.InstancedMesh(g, mat, arr.length); m.position.set(cx, 0, cz); m.updateMatrix(); m.matrixAutoUpdate = false;
      arr.forEach((it, i) => { place(it); dm.position.x -= cx; dm.position.z -= cz; dm.updateMatrix(); m.setMatrixAt(i, dm.matrix); if (color) m.setColorAt(i, color(it)); });
      m.castShadow = !!shadow; scene.add(m); out.push(culled(m)); W.cull[W.cull.length - 1][5] = dist;
    }
    return out;
  };
  const leafMat = new THREE.MeshLambertMaterial({ color: 0xffffff, map: T.leaf, vertexColors: true });
  W.windU = { value: 0 }; // 바람: 나무·덤불 윗부분이 제자리에서 흔들린다(충돌과는 무관)
  leafMat.onBeforeCompile = s => { s.uniforms.wt = W.windU; s.vertexShader = 'uniform float wt;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef USE_INSTANCING\n float wp = instanceMatrix[3].x * .37 + instanceMatrix[3].z * .23, wk = max(0., position.y + 1.) * .035; transformed.x += sin(wt * 1.4 + wp + position.y) * wk; transformed.z += cos(wt * 1.1 + wp * 1.3) * wk * .7;\n#endif'); };
  // 잎과 바위는 아래쪽·안쪽이 어둡게 물들어 덩어리감이 생긴다.
  const grad = (g, lo, hi) => { const p = g.attributes.position, c = new Float32Array(p.count * 3); g.computeBoundingBox(); const y0 = g.boundingBox.min.y, y1 = g.boundingBox.max.y; for (let i = 0; i < p.count; i++) { const v = lin(lerp(lo, hi, (p.getY(i) - y0) / (y1 - y0))); c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = v; } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; };
  const lump = (g, amt, sd) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + (hash2(Math.round(x * 50), Math.round(y * 50) + Math.round(z * 50) * 31, sd) - .5) * amt; p.setXYZ(i, x * k, y * k, z * k); } g.computeVertexNormals(); return g; };
  chunked(trees, new THREE.CylinderGeometry(.22, .34, 3, 5), new THREE.MeshLambertMaterial({ color: 0x8a6846, map: T.bark }), t => { dm.position.set(t[0], t[1] + 1.5 * t[3], t[2]); dm.scale.setScalar(t[3]); dm.rotation.set(0, t[4] * 6, 0); });
  // 나무 두 종류: 층층이 진 침엽수(회전체 하나)와 둥근 활엽수.
  const pines = trees.filter(t => t[4] >= .32), broad = trees.filter(t => t[4] < .32);
  chunked(pines, grad(new THREE.LatheGeometry([[.25, 2.3], [2.45, 2.3], [.95, 5.3], [1.75, 5.3], [.02, 9.3]].map(p => new THREE.Vector2(p[0], p[1] - 4.9)), 5), .5, 1.12), leafMat, t => { dm.position.set(t[0], t[1] + 4.9 * t[3], t[2]); dm.scale.setScalar(t[3]); dm.rotation.set(0, t[4] * 6, 0); }, t => cc.setRGB(.2 + t[4] * .12, .42 + t[4] * .16, .22 + t[4] * .06).convertSRGBToLinear(), true);
  chunked(broad, grad(lump(new THREE.DodecahedronGeometry(1, 0), .26, 5), .5, 1.2), leafMat, t => { dm.position.set(t[0], t[1] + 5.1 * t[3], t[2]); dm.scale.set(2.6 * t[3], 2.1 * t[3], 2.6 * t[3]); dm.rotation.set(0, t[4] * 20, 0); }, t => cc.setRGB(.34 + t[4] * .5, .52 + t[4] * .3, .2 + t[4] * .1).convertSRGBToLinear(), true);
  W.leaf2 = chunked(broad, grad(lump(new THREE.DodecahedronGeometry(1, 0), .2, 9), .6, 1.15), leafMat, t => { dm.position.set(t[0] + 1.1 * t[3], t[1] + 6.5 * t[3], t[2] + .5 * t[3]); dm.scale.setScalar(1.6 * t[3]); dm.rotation.set(0, t[4] * 9, 0); }, t => cc.setRGB(.38 + t[4] * .5, .56 + t[4] * .3, .22 + t[4] * .1).convertSRGBToLinear());
  // 나무 발밑 그림자(성능 우선 화질에서 진짜 그림자 대신 쓴다). 땅의 기울기에 맞춰 눕힌다.
  { const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); W.blob = chunked(trees, g, new THREE.MeshBasicMaterial({ map: T.blob, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 }), t => { const s = (t[4] >= .32 ? 6 : 8) * t[3]; dm.position.set(t[0], t[1] + .2, t[2]); dm.scale.set(s, 1, s); dm.rotation.set(Math.atan((hAt(W, t[0], t[2] + 2) - hAt(W, t[0], t[2] - 2)) / 4), 0, -Math.atan((hAt(W, t[0] + 2, t[2]) - hAt(W, t[0] - 2, t[2])) / 4)); }, null, false, 90, 267); }
  for (const t of trees) addCol(W, t[0] - .3, t[1] - 1, t[2] - .3, t[0] + .3, t[1] + 4, t[2] + .3);
  chunked(rocks, grad(lump(new THREE.DodecahedronGeometry(1, 0), .3, 3), .55, 1.1), new THREE.MeshLambertMaterial({ color: 0x9c9a94, map: T.ground, vertexColors: true }), r => { dm.position.set(r[0], r[1] + r[3] * .25, r[2]); dm.scale.set(r[3], r[3] * .7, r[3]); dm.rotation.set(0, r[4], 0); }, null, true, 380, 267);
  for (const r of rocks) { const e = r[3] * .7; addCol(W, r[0] - e, r[1] - 1, r[2] - e, r[0] + e, r[1] + r[3] * .75, r[2] + e); }
  // 덤불은 몸을 숨길 수 있지만 총알과 사람은 지나간다.
  chunked(bushes, grad(lump(new THREE.IcosahedronGeometry(1, 0), .3, 7), .5, 1.15), leafMat, s => { dm.position.set(s[0], s[1] + s[3] * .55, s[2]); dm.scale.set(s[3] * 1.35, s[3] * .95, s[3] * 1.35); dm.rotation.set(0, s[4] * 6, 0); }, s => cc.setRGB(.18 + s[4] * .14, .4 + s[4] * .14, .2 + s[4] * .08).convertSRGBToLinear(), false, 280, 267);

  // 차량 추가 자리, 폭풍 원, 수송기 경로, 보급
  for (let i = 0; i < 60 && W.vehSpots.length < 44 && roadPts.length; i++) { const p = roadPts[Math.floor(rnd() * roadPts.length)]; if (!W.vehSpots.some(v => Math.hypot(v[0] - p.x, v[1] - p.z) < 60)) W.vehSpots.push([p.x + 1.6, p.z]); } // 길 위에 세워 둔 차
  const C = [{ x: 0, z: 0, r: 2400 }];
  for (let i = 0; i < PHASES.length; i++) {
    const p = C[i], r = PHASES[i].r; let x = p.x, z = p.z;
    for (let k = 0; k < 30; k++) { const a = rnd() * 6.283, d = Math.sqrt(rnd()) * (i === 0 ? 650 : Math.max(0, p.r - r) * .9); x = p.x + Math.cos(a) * d; z = p.z + Math.sin(a) * d; if (hAt(W, x, z) > 3) break; }
    C.push({ x, z, r });
  }
  W.circles = C;
  const pa = rnd() * 6.283, px = (rnd() - .5) * 700, pz = (rnd() - .5) * 700;
  W.plane = { dx: Math.cos(pa), dz: Math.sin(pa), sx: px - Math.cos(pa) * 1750, sz: pz - Math.sin(pa) * 1750, len: 3500, dur: 50, alt: 430 };
  W.drops = [[0, 150], [1, 280], [2, 430], [3, 600]].map(([ci, t], n) => { const c = C[ci + 1]; let x = c.x, z = c.z; for (let k = 0; k < 20; k++) { const a = rnd() * 6.283, d = rnd() * c.r * .7; x = c.x + Math.cos(a) * d; z = c.z + Math.sin(a) * d; if (hAt(W, x, z) > 2) break; } return { n, t, x, z, y: hAt(W, x, z) }; });

  // 지도 이미지
  const mc = document.createElement('canvas'); mc.width = mc.height = 512; const mx = mc.getContext('2d'), img = mx.createImageData(512, 512);
  for (let j = 0; j < 512; j++) for (let i = 0; i < 512; i++) {
    const x = -HALF + (i + .5) / 512 * MAP, z = -HALF + (j + .5) / 512 * MAP, h = hAt(W, x, z); let c;
    if (h < 0) c = [.18 + h * .002, .5 + h * .004, .62]; else { c = terrainColor(W, x, z, h); const s = clamp(1 + (h - hAt(W, x + 8, z + 8)) * .06, .7, 1.25); c = [c[0] * s, c[1] * s, c[2] * s]; }
    W.depthTex.image.data[j * 512 + i] = clamp(-h / 9, 0, 1) * 255;
    const k = (j * 512 + i) * 4; img.data[k] = clamp(c[0], 0, 1) * 255; img.data[k + 1] = clamp(c[1], 0, 1) * 255; img.data[k + 2] = clamp(c[2], 0, 1) * 255; img.data[k + 3] = 255;
  }
  mx.putImageData(img, 0, 0); mx.fillStyle = '#3a3630';
  mx.strokeStyle = '#d8ccb0'; mx.lineWidth = 1.3; for (const rs of roads) { mx.beginPath(); rs.forEach((p, i) => { const a = (p.x + HALF) / MAP * 512, b = (p.z + HALF) / MAP * 512; i ? mx.lineTo(a, b) : mx.moveTo(a, b); }); mx.stroke(); }
  mx.fillStyle = '#5a4a3a'; for (const m of W.marks) { mx.beginPath(); mx.arc((m.x + HALF) / MAP * 512, (m.z + HALF) / MAP * 512, 3.2, 0, 6.283); mx.fill(); } mx.fillStyle = '#3a3630';
  for (const b of blds) mx.fillRect((b.x - b.w / 2 + HALF) / MAP * 512, (b.z - b.d / 2 + HALF) / MAP * 512, Math.max(1.5, b.w / MAP * 512), Math.max(1.5, b.d / MAP * 512));
  W.depthTex.needsUpdate = true; W.map = mc; W.blds = blds;
  // 보트: 뭍 가까운 얕은 바다에 띄워 둔다. 지형 난수와 섞이지 않게 따로 뽑는다.
  { const br = mulberry32(seed ^ 0xb0a7); for (let i = 0; i < 60000 && W.boatSpots.length < 12; i++) { const x = (br() - .5) * 3000, z = (br() - .5) * 3000, h = hAt(W, x, z); if (h > -.9 || h < -4 || W.boatSpots.some(s => Math.hypot(s[0] - x, s[1] - z) < 160)) continue; let land = false; for (let k = 0; k < 8; k++) if (hAt(W, x + Math.cos(k * .785) * 16, z + Math.sin(k * .785) * 16) > .4 || hAt(W, x + Math.cos(k * .785) * 30, z + Math.sin(k * .785) * 30) > .4) land = true; if (land) W.boatSpots.push([x, z]); } }
  return W;
}
