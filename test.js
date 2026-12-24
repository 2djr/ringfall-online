// 시험: _site의 서버를 neon-loader.mjs로 켜서(Neon 흉내) 두 사람이 압축된 연결로 상태와 관리자 신호를 주고받는지 본다. node build-site.js 뒤에 node test.js
const assert = require('assert'), http = require('http'), fs = require('fs'), zlib = require('zlib'), { WebSocketServer, WebSocket } = require('ws');
process.env.ADMIN_PASSWORD = 'test'; const wss = new WebSocketServer({ noServer: true });
globalThis.fetch = async () => new Response(fs.readFileSync(__dirname + '/_site/neon-server.js'));
// Neon의 upgradeWebSocket: 응답을 돌려준 뒤에야 연결이 열리는 소켓을 준다
const pend = new Map(); globalThis[Symbol.for('neon.websocket.bridge')] = { upgrade(req) { const socket = { readyState: 0 }, response = {}; pend.set(response, socket); return { socket, response }; } };
const join = async (port, id, room = '') => {
  const ws = new WebSocket('ws://127.0.0.1:' + port + '/?z'), got = [], z = zlib.createInflate(); let buf = '';
  z.on('data', b => { buf += b; const rows = buf.split('\n'); buf = rows.pop(); for (const r of rows) got.push(JSON.parse(r)); });
  ws.on('message', (d, bin) => bin ? z.write(d) : got.push(JSON.parse(d))); await new Promise(ok => ws.on('open', ok));
  const say = m => ws.send(JSON.stringify(m)), see = async f => { for (let i = 0; i < 100; i++) { const m = got.find(f); if (m) return m; await new Promise(ok => setTimeout(ok, 30)); } assert.fail(id + '이(가) 기다리던 메시지가 안 왔다: ' + f); };
  say({ t: 'hi', id, room }); await see(m => m.t === 'hello'); return { ws, say, see };
};
(async () => {
  const app = (await import('./neon-loader.mjs')).default;
  assert.equal((await app.fetch(new Request('http://x/?room=ABCD'))).headers.get('location'), 'https://2djr.github.io/ringfall-online/?room=ABCD');
  const srv = http.createServer().on('upgrade', async (q, sock, head) => {
    const res = await app.fetch(new Request('http://x' + q.url, { headers: { upgrade: 'websocket' } })), s = pend.get(res);
    wss.handleUpgrade(q, sock, head, ws => { s.readyState = 1; s.send = d => ws.send(d); s.close = () => { s.readyState = 3; ws.close(); }; ws.on('message', (d, bin) => s.onmessage({ data: bin ? d : d.toString() })).on('close', () => { s.readyState = 3; s.onclose(); }); });
  });
  await new Promise(ok => srv.listen(0, ok)); const port = srv.address().port, a = await join(port, 'aaaaaaaa'), b = await join(port, 'bbbbbbbb');
  a.say({ t: 'pres', pr: { n: '가', x: 1 } }); await b.see(m => m.t === 'pres' && m.u.some(([id, d]) => id === 'aaaaaaaa' && d.n === '가'));
  a.say({ t: 'pres', pr: { n: '가', x: 2 } }); assert.deepEqual((await b.see(m => m.t === 'pres' && m.u.some(([, d]) => d.x === 2))).u, [['aaaaaaaa', { x: 2 }]]); // 바뀐 것만
  b.say({ t: 'admin', pw: 'no' }); assert.equal((await b.see(m => m.t === 'admin')).ok, false);
  a.say({ t: 'admin', pw: 'test' }); assert.equal((await a.see(m => m.t === 'admin')).ok, true);
  a.say({ t: 'emit', topic: 'state', data: 7 }); assert.equal((await b.see(m => m.t === 'emit')).data, 7);
  process.env.OPEN = '2020-01-01T00:00+09:00/2020-01-02T00:00+09:00'; const c = new WebSocket('ws://127.0.0.1:' + port + '/?z'); c.on('open', () => c.send(JSON.stringify({ t: 'hi', id: 'cccccccc', room: '' })));
  assert.equal(await new Promise(ok => c.on('message', d => ok(String(d)))), '{"t":"shut"}'); process.env.OPEN = ''; // 여는 때가 아니면 닫혔다고 알린다
  a.ws.close(); await b.see(m => m.t === 'left' && m.peer === 'aaaaaaaa');
  console.log('통과'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
