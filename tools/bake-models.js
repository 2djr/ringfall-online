// 코어록(2djr/corelock)의 캐릭터 20명과 총을 링폴 뼈대에 맞춰 public/models.bin.br로 굽고, 대기실에 쓸 얼굴 그림 public/chars.webp를 찍는다. 게임을 돌릴 때는 필요 없다.
// 쓰는 법: npm i --no-save three@0.187.0 playwright 한 뒤  node tools/bake-models.js <corelock 폴더>
// 파일 형식: "RFM1", 머리말 길이(uint32), 머리말 JSON, 자료. 정점은 위치 int16*3, 법선 int8*3, 색 uint8*3(제곱근으로 저장), 뼈 uint8, 빛남 uint8.
const fs = require('fs'), path = require('path'), { chromium } = require('playwright');
const src = path.resolve(process.argv[2] || '../corelock'), out = path.join(__dirname, '../public/models.bin.br');
// 링폴 총 -> [코어록 총, 몸통 색, 띠 색]. 색이 없으면 코어록 색 그대로.
const GUNS = {
  p9: ['pistol'], rex: ['magnum'], vex: ['smg'], wasp: ['smg', '#c9a13a', '#ff5f3a'], kara: ['carbine'], volk: ['rifle'], hammer: ['shotgun'],
  lynx: ['dmr'], falcon: ['sniper'], titan: ['sniper', '#8a2430', '#ffc94a'], drum: ['lmg'], blade: ['knife', null, null, 1.35],
};
const inPage = GUNS => {
  const { THREE, richModel, bakeParts, gunModel, makeHeldModel, SUIT, SCULPT, CHARS, series, GUNX, COL } = window.__X, S = .0455, ARM = 1.12, HEAD = .9;
  const meta = { chars: [], guns: {}, hands: {} }, chunks = []; let off = 0; COL[0] = '#3d4450'; // 팀 완장은 쓰지 않으므로 무채색
  const pack = (geo, map, flag) => { // flag: 뼈 번호 자리에 다른 표시를 적을 때 (1인칭 팔의 소매 1, 띠 2)
    const { position: P, normal: N, color: C, gloss: G, skinIndex: B } = geo.attributes, n = P.count, pos = new Float32Array(n * 3), nor = new Int8Array(n * 3), v = new THREE.Vector3(); let max = 0;
    for (let i = 0; i < n; i++) { const b = B ? B.getX(i) : 0; map(v.fromBufferAttribute(P, i), b, 1).toArray(pos, i * 3); map(v.fromBufferAttribute(N, i), b, 0).normalize(); nor.set([v.x, v.y, v.z].map(q => Math.round(q * 127)), i * 3); }
    for (const q of pos) max = Math.max(max, Math.abs(q));
    // 같은 정점은 하나로 합친다
    const col = i => [C.getX(i), C.getY(i), C.getZ(i)].map(q => Math.round(Math.sqrt(Math.max(0, Math.min(1, q))) * 255)), seen = new Map(), re = [], keep = [];
    const ip = Int16Array.from(pos, q => Math.round(q / max * 32767));
    for (let i = 0; i < n; i++) { const g = G.getX(i), rec = [ip[i * 3], ip[i * 3 + 1], ip[i * 3 + 2], nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2], ...col(i), flag ? flag(col(i)) : B ? B.getX(i) : 0, g < 0 ? 255 : Math.round(g * 200)], k = rec.join(); if (!seen.has(k)) { seen.set(k, keep.length); keep.push(rec); } re.push(seen.get(k)); }
    const idx = []; for (let i = 0; i < geo.index.count; i += 3) { const [a, b, c] = [0, 1, 2].map(k => re[geo.index.getX(i + k)]); if (a !== b && b !== c && a !== c) idx.push(a, b, c); }
    const m = keep.length; if (m > 65535) throw new Error('정점이 너무 많다: ' + m);
    const part = (T, k, w) => { const a = new T(m * w); keep.forEach((r, i) => { for (let j = 0; j < w; j++) a[i * w + j] = r[k + j]; }); return new Uint8Array(a.buffer); };
    const e = { o: off, n: m, i: idx.length, s: max };
    for (const a of [part(Int16Array, 0, 3), new Uint8Array(new Uint16Array(idx).buffer), part(Int8Array, 3, 3), part(Uint8Array, 6, 3), part(Uint8Array, 9, 1), part(Uint8Array, 10, 1)]) { chunks.push(a); off += a.length; }
    if (off % 2) { chunks.push(new Uint8Array(1)); off++; }
    return e;
  };
  const char = (c, fine, min) => {
    const g = richModel({ c, t: 0 }, fine), u = g.userData, hd = u.ub.children.find(o => o.isGroup && Math.abs(o.position.y - 14.1) < 1e-6), he = hd.children[0], cap = new THREE.Group(), skin = new THREE.Color(SCULPT[c].skin).getHex();
    hd.rotation.set(0, 0, 0); hd.add(cap); cap.position.copy(he.position); g.updateMatrixWorld(true);
    // 헬멧을 쓰면 감출 것: 이마 위로 올라오는 머리카락, 모자, 고글
    const inv = new THREE.Matrix4().copy(he.matrixWorld).invert();
    for (const o of [...he.children]) { const b = new THREE.Box3().setFromObject(o).applyMatrix4(inv); if (b.max.y > 1.75 && !(o.isMesh && o.material.color.getHex() === skin)) cap.add(o); }
    const [l0, l1] = u.legs, [a0, a1] = u.arms, bones = [u.body, u.ub, hd, cap, l0, l0.userData.kn, l1, l1.userData.kn, a0, a0.userData.el, a1, a1.userData.el];
    const geo = bakeParts(u.body, bones, u.gun, min);
    const map = (v, b, len) => { const { x, y, z } = v; if (b >= 8) v.set(z, -x * (len ? ARM : 1), -y); else v.set(z, y, -x); return len ? v.multiplyScalar(S * (b === 2 || b === 3 ? HEAD : 1)) : v; };
    const e = pack(geo, map);
    return { e, rig: { hip: 19 * S, hx: Math.abs(l0.position.z) * S, kn: 8.6 * S, up: 20 * S, sx: Math.abs(a0.position.z) * S, sy: 10.75 * S, el: 5.4 * S * ARM, neck: 14.1 * S, nz: .35 * S, cap: [0, 2.9 * S * HEAD, -.35 * S * HEAD] } };
  };
  for (const c of Object.keys(SCULPT)) {
    Object.assign(SCULPT[c].p, { hip: [0, 0], kn: [0, 0], lean: 0, sway: 0, twist: 0, out: 0, wide: 0 });
    const near = char(c, true, 0), mid = char(c, false, 1.1), r = near.rig;
    for (const k in r) r[k] = Array.isArray(r[k]) ? r[k].map(q => +q.toFixed(4)) : +r[k].toFixed(4);
    meta.chars.push({ k: c, name: CHARS[c].name, near: near.e, mid: mid.e, rig: r, tw: +((SCULPT[c].b.sh + .8) * S).toFixed(3), td: +((SCULPT[c].b.ch + 1.1 + (SCULPT[c].b.bust || 0) * 1.2) * S).toFixed(3), cloth: SUIT[c][0], trim: SUIT[c][2] });
  }
    for (const k in GUNS) {
    const [w, paint, stripe, big] = GUNS[k], GS = .0714 * (big || 1), old = series[w].slice(); if (paint) { series[w][0] = paint; series[w][1] = stripe; }
    const one = n => { const root = new THREE.Group(); root.add(gunModel(w, n, 0)); return pack(bakeParts(root), (v, b, len) => len ? v.multiplyScalar(GS) : v); };
    meta.guns[k] = { near: one(99), mid: one(4), end: +(-GUNX[w][0] * GS).toFixed(3), grip: +((GUNX[w][1] || 0) * GS).toFixed(3) }; series[w].splice(0, 3, ...old);
  }
  // 조준할 때 보이는 두 손: 소매와 띠 자리를 표시해 두고 게임에서 캐릭터 옷 색을 입힌다
  window.__hands = true;
  [...makeHeldModel('rifle', ['#ff0000', '', '#00ff00'], 0).children].forEach((h, i) => { h.position.z = i ? 0 : h.position.z; const root = new THREE.Group(); root.add(h); meta.hands[i ? 'l' : 'r'] = pack(bakeParts(root), (v, b, len) => len ? v.multiplyScalar(.0714) : v, c => c[0] > 240 && c[1] < 9 ? 1 : c[1] > 240 && c[0] < 9 ? 2 : 0); });
  if (meta.chars.length !== 20 || Object.keys(meta.guns).length !== 12 || !meta.hands.r || !meta.hands.l) throw new Error('빠진 모델이 있다');
  const all = new Uint8Array(off); let p = 0; for (const a of chunks) { all.set(a, p); p += a.length; }
  let s = ''; for (let i = 0; i < all.length; i += 32768) s += String.fromCharCode(...all.subarray(i, i + 32768));
  return { meta, data: btoa(s) };
};
(async () => {
  const three = path.dirname(require.resolve('three')), html = fs.readFileSync(path.join(src, 'public/index.html'), 'utf8').replace(/https:\/\/cdn\.jsdelivr\.net\/npm\/three@[\d.]+\/build\//, '/three/')
    .replace(/\nframe\(\);\s*<\/script>/, '\nwindow.__X = { THREE, richModel, bakeParts, gunModel, makeHeldModel, SUIT, SCULPT, CHARS, series, GUNX, COL };\n</script>').replace('const held = bakeGun(key, k, parts);', 'if (window.__hands) return parts; $&');
  const b = await chromium.launch(), pg = await b.newPage(); pg.on('pageerror', e => console.log('page:', e.message));
  await pg.route('**/*', r => { const p = new URL(r.request().url()).pathname, f = p === '/' ? null : p.startsWith('/three/') ? path.join(three, p.slice(7)) : path.join(src, 'public', p); if (!f) return r.fulfill({ contentType: 'text/html', body: html }); return fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: '' }); });
  await pg.goto('http://corelock.test/'); await pg.waitForFunction(() => window.__X, null, { timeout: 60000 });
  const { meta, data } = await pg.evaluate(inPage, GUNS);
  let head = Buffer.from(JSON.stringify(meta)); head = Buffer.concat([head, Buffer.alloc((4 - head.length % 4) % 4, 32)]);
  const len = Buffer.alloc(4); len.writeUInt32LE(head.length); const z = require('zlib'), K = z.constants; fs.writeFileSync(out, z.brotliCompressSync(Buffer.concat([Buffer.from('RFM1'), len, head, Buffer.from(data, 'base64')]), { params: { [K.BROTLI_PARAM_QUALITY]: 11, [K.BROTLI_PARAM_LGWIN]: 24 } }));
  // 얼굴 그림: 게임 화면을 띄워 실제 모델을 96칸씩 가로 10, 세로 2로 찍는다
  const pub = path.join(__dirname, '../public'), pg2 = await b.newPage(); pg2.on('pageerror', e => console.log('page:', e.message));
  await pg2.route('**/*', r => { const p = new URL(r.request().url()).pathname, f = path.join(pub, p === '/' ? 'index.html' : p); return fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: '' }); });
  await pg2.goto('http://ringfall.test/'); await pg2.waitForFunction(() => window.__G && !RF_MODELS.busy);
  const url = await pg2.evaluate(() => {
    const N = 96, cv = document.createElement('canvas'), x = cv.getContext('2d'), R = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }), cam = new THREE.PerspectiveCamera(16, 1, .1, 20), sc = new THREE.Scene(), sun = new THREE.DirectionalLight(0xfff0d8, 2.2); cv.width = N * 10; cv.height = N * 2;
    __G.Q.hi = false; R.setSize(N * 2, N * 2); R.outputEncoding = THREE.sRGBEncoding; R.toneMapping = THREE.ACESFilmicToneMapping; sun.position.set(-2, 3, -4); sc.add(sun, new THREE.HemisphereLight(0xd6e8ff, 0x8a8068, 1.1)); cam.position.set(-.75, 1.72, -1.75); cam.lookAt(0, 1.63, 0);
    RF_MODELS.chars.forEach((c, i) => { const m = __G.makeHuman(0, i, i), u = m.userData; for (const k of ['gun', 'vest', 'helm', 'pack', 'chute', 'blob']) u[k].visible = false; sc.add(m); R.render(sc, cam); x.drawImage(R.domElement, (i % 10) * N, Math.floor(i / 10) * N, N, N); sc.remove(m); });
    return cv.toDataURL('image/webp', .9);
  });
  fs.writeFileSync(path.join(pub, 'chars.webp'), Buffer.from(url.split(',')[1], 'base64')); await b.close();
  for (const c of meta.chars) console.log(c.k, c.name, '삼각형', c.near.i / 3, c.mid.i / 3, '몸통', c.tw, c.td);
  for (const k in meta.guns) console.log(k, meta.guns[k].near.i / 3, meta.guns[k].mid.i / 3);
  console.log(out, fs.statSync(out).size);
})();
