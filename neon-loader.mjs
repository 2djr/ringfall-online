// Neon에 한 번만 올리는 파일(index.mjs로 압축). 켜질 때 GitHub Pages에 올라간 서버(neon-server.js)를 내려받아 돌린다.
// 아무도 없으면 Neon이 서버를 끄므로, 서버를 고쳐 main에 합치면 다음에 켜질 때 새것으로 돈다.
import { Module, createRequire } from 'node:module';
let app = null;
const load = async () => {
  const r = await fetch('https://2djr.github.io/ringfall-online/neon-server.js?' + Date.now()); if (!r.ok) throw new Error('neon-server.js ' + r.status);
  const m = new Module('/ringfall/neon-server.js'); m.filename = m.id; m.require = createRequire(import.meta.url); m._compile(await r.text(), m.id); return m.exports;
};
export default { async fetch(req) { app ||= load(); try { return await (await app)(req); } catch (e) { app = null; throw e; } } };
