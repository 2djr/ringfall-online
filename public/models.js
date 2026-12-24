'use strict';
// 코어록에서 가져온 캐릭터와 총 모델(models.bin.gz)을 읽는다. 만드는 법은 tools/bake-models.js에 있다.
// 파일이 없거나 읽지 못하면 ready가 false로 남고, 게임은 예전 모델을 그대로 쓴다.
const RF_MODELS = (() => {
  const R = { ready: false, busy: true, chars: [], guns: {}, wait: null }, geos = {}, BALL = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.9), LIN = Uint16Array.from({ length: 256 }, (_, i) => Math.round((i / 255) ** 2 * 65535));
  let buf = null, base = 0, meta = null;
  R.wait = (async () => {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 25000);
    try {
      const r = await fetch('models.bin.gz', { signal: stop.signal }); if (!r.ok) throw new Error('models.bin.gz ' + r.status);
      buf = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); if (new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== 'RFM1') throw new Error('models.bin 형식이 다르다');
      const n = new DataView(buf).getUint32(4, true); meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))); base = 8 + n; R.chars = meta.chars; R.guns = meta.guns; R.ready = true;
    } catch (e) { console.warn('코어록 모델을 읽지 못해 기본 모델을 씁니다:', e.message); }
    clearTimeout(timer); R.busy = false;
  })();
  // 처음 쓸 때 한 번만 풀어서 그래픽 카드용 자료로 만든다.
  function geo(e, skinned, tint) {
    const n = e.n, g = new THREE.BufferGeometry(); let o = base + e.o;
    const ip = new Int16Array(buf, o, n * 3); o += n * 6; const idx = new Uint16Array(buf, o, e.i); o += e.i * 2; const nor = new Int8Array(buf, o, n * 3); o += n * 3; const cb = new Uint8Array(buf, o, n * 3); o += n * 3; const bone = new Uint8Array(buf, o, n); o += n; const glow = new Uint8Array(buf, o, n);
    const P = new Float32Array(n * 3), C = new Uint16Array(n * 3), k = e.s / 32767; for (let i = 0; i < n * 3; i++) { P[i] = ip[i] * k; C[i] = LIN[cb[i]]; }
    if (tint) for (let i = 0; i < n; i++) if (bone[i]) { const c = tint[bone[i] - 1]; C[i * 3] = c.r * 65535; C[i * 3 + 1] = c.g * 65535; C[i * 3 + 2] = c.b * 65535; }
    g.setIndex(new THREE.BufferAttribute(idx, 1)); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3, true)); g.setAttribute('color', new THREE.BufferAttribute(C, 3, true)); g.setAttribute('glo', new THREE.BufferAttribute(glow, 1, true));
    if (skinned) { const I = new Uint8Array(n * 4), w = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { I[i * 4] = bone[i]; w[i * 4] = 255; } g.setAttribute('skinIndex', new THREE.BufferAttribute(I, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4, true)); g.boundingSphere = BALL; } else g.computeBoundingSphere();
    return g;
  }
  const get = (k, f) => geos[k] || (geos[k] = f());
  R.body = (i, near) => get('c' + i + near, () => geo(meta.chars[i][near ? 'near' : 'mid'], true));
  R.gun = (k, near) => get('g' + k + near, () => geo(meta.guns[k][near ? 'near' : 'mid']));
  R.hand = (side, i) => get('h' + side + i, () => geo(meta.hands[side], false, [meta.chars[i].cloth, meta.chars[i].trim].map(c => new THREE.Color(parseInt(c.slice(1), 16)))));
  // 여러 조각 [지오메트리, x, y, z]을 하나로 잇는다. 색인이 없는 옛 부품(merged)도 받는다.
  R.join = list => {
    let n = 0, m = 0; for (const [g] of list) { n += g.attributes.position.count; m += g.index ? g.index.count : g.attributes.position.count; }
    const P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3), G = new Float32Array(n), I = new Uint16Array(m); let o = 0, q = 0;
    for (const [g, x, y, z] of list) {
      const { position: p, normal: r, color: c, glo } = g.attributes, cnt = p.count, kn = r.normalized ? 1 / 127 : 1, kc = c.normalized ? 1 / 65535 : 1;
      for (let i = 0; i < cnt; i++) { const a = (o + i) * 3; P[a] = p.array[i * 3] + (x || 0); P[a + 1] = p.array[i * 3 + 1] + (y || 0); P[a + 2] = p.array[i * 3 + 2] + (z || 0); for (let j = 0; j < 3; j++) { N[a + j] = r.array[i * 3 + j] * kn; C[a + j] = c.array[i * 3 + j] * kc; } G[o + i] = glo ? glo.array[i] / 255 : .2; }
      if (g.index) for (let i = 0; i < g.index.count; i++) I[q++] = g.index.array[i] + o; else for (let i = 0; i < cnt; i++) I[q++] = o + i; o += cnt;
    }
    const g = new THREE.BufferGeometry(); g.setIndex(new THREE.BufferAttribute(I, 1)); for (const [k, a, w] of [['position', P, 3], ['normal', N, 3], ['color', C, 3], ['glo', G, 1]]) g.setAttribute(k, new THREE.BufferAttribute(a, w)); g.computeBoundingSphere(); return g;
  };
  return R;
})();
window.RF_MODELS = RF_MODELS;
