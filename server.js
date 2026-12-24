// 링폴 온라인 서버: 게임 파일을 내려 주고, 접속자끼리 상태를 중계한다.
// 게임 판정은 각 브라우저가 하고 서버는 전달만 한다. 관리자만 시작/종료 신호를 보낼 수 있다.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');
const { WebSocketServer } = require('ws');
// 게임은 GitHub Pages와 Neon으로 옮겼다(neon.js). 옛 주소(Render)로 온 사람은 새 주소로 보내기만 한다
if (process.env.RENDER) return http.createServer((req, res) => res.writeHead(302, { location: 'https://2djr.github.io/ringfall-online/' + (/\?.*/.exec(req.url)?.[0] || '') }).end()).listen(process.env.PORT);

const PORT = process.env.PORT || 10000, ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const MAX_PEERS = 80, MAX_MSG = 8192, TYPES = { '.png': 'image/png', '.webp': 'image/webp', '.bin': 'application/octet-stream', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
// 내려 줄 파일은 시작할 때 읽어 둔 목록뿐이다(경로 조작 방지). Neon에서는 화면을 GitHub Pages가 내려 주므로 public이 없다.
const FILES = {}, PUB = path.join(__dirname, 'public');
for (const f of fs.existsSync(PUB) ? fs.readdirSync(PUB) : []) {
  const body = fs.readFileSync(path.join(PUB, f)), ext = path.extname(f);
  FILES['/' + f] = { body, type: TYPES[ext] || 'application/octet-stream', gz: /^\.(js|html|ttf)$/.test(ext) ? zlib.gzipSync(body) : null, tag: '"' + crypto.createHash('sha1').update(body).digest('hex').slice(0, 16) + '"' };
}
if (!ADMIN_PASSWORD) console.warn('ADMIN_PASSWORD 환경 변수가 없어 관리자 모드를 쓸 수 없습니다.');

const server = http.createServer((req, res) => {
  const p = req.url.split('?')[0];
  if (p === '/healthz') { res.writeHead(200).end('ok'); return; }
  const f = FILES[p === '/' ? '/index.html' : p];
  if (!f) { res.writeHead(404).end('not found'); return; }
  // 바뀌지 않은 파일은 다시 보내지 않는다. 압축 여부에 따라 앞단이 W/를 붙일 수 있어 값만 비교한다.
  const h = { 'content-type': f.type, 'cache-control': 'no-cache', etag: f.tag, vary: 'accept-encoding' };
  if ((req.headers['if-none-match'] || '').includes(f.tag)) { res.writeHead(304, h).end(); return; }
  const ae = req.headers['accept-encoding'] || '', enc = f.gz && /\bgzip\b/.test(ae) ? 'gzip' : ''; if (enc) h['content-encoding'] = enc;
  res.writeHead(200, h).end(enc ? f.gz : f.body);
});

const wss = new WebSocketServer({ server, maxPayload: MAX_MSG });
// 압축: Neon이 한 달에 보내 주는 양이 5GB라서. 연결마다 하나의 압축 흐름(메시지마다 줄바꿈으로 끝남)이라 앞과 같은 부분은 거의 안 보낸다. 화면이 주소에 ?z를 붙여야 켜진다
const send = (ws, s) => { if (!ws.z) ws.send(s); else if (!ws.z.destroyed) { ws.z.write(s + '\n'); ws.z.flush(zlib.constants.Z_SYNC_FLUSH); } };
// 방: ''는 수업 방(관리자 = 비밀번호). 그 밖의 코드는 학생이 만든 연습 방으로, 처음 들어온 사람이 방장이 되어 시작 신호를 보낼 수 있다.
const MAX_ROOMS = 60, MAX_ROOM_PEERS = 16, rooms = new Map();
const newRoom = () => ({ peers: new Map(), dirty: new Set(), banned: new Set(), owner: null }); // peers: id -> { ws, pr, sent, admin, tries }. sent는 모두에게 마지막으로 알린 상태
rooms.set('', newRoom());
const sendAll = (R, msg, except) => { const s = JSON.stringify(msg); for (const p of R.peers.values()) if (p !== except && p.ws.readyState === 1) send(p.ws, s); };
// 여는 때: OPEN="시작/끝"(예: 2026-12-28T00:00+09:00/2026-12-29T00:00+09:00). 비어 있으면 늘 열려 있다
const shut = () => { const [a, b] = (process.env.OPEN || '').split('/').map(Date.parse), t = Date.now(); return t < a || t >= b; };
const samePw = pw => { const a = crypto.createHash('sha256').update(String(pw)).digest(), b = crypto.createHash('sha256').update(ADMIN_PASSWORD).digest(); return !!ADMIN_PASSWORD && crypto.timingSafeEqual(a, b); };

wss.on('connection', (ws, req) => {
  if (req.url.startsWith('/?z')) { ws.z = zlib.createDeflate({ level: 1 }); ws.z.on('data', b => ws.send(b)).on('error', () => ws.close()); ws.on('close', () => ws.z.destroy()); }
  let me = null, R = null, code = '';
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    if (!me) {
      // 첫 메시지는 자기 id와 방 코드. 다시 접속한 사람은 같은 id로 돌아온다.
      if (m.t !== 'hi' || typeof m.id !== 'string' || !/^[a-z0-9]{8,16}$/.test(m.id)) { ws.close(); return; }
      if (shut()) { ws.send(JSON.stringify({ t: 'shut' })); ws.close(); return; }
      code = typeof m.room === 'string' && /^[A-Z0-9]{4,6}$/.test(m.room) ? m.room : '';
      R = rooms.get(code);
      if (!R) { if (rooms.size >= MAX_ROOMS) { ws.send(JSON.stringify({ t: 'full' })); ws.close(); return; } R = newRoom(); R.owner = m.id; rooms.set(code, R); }
      const old = R.peers.get(m.id);
      if (!old && R.peers.size >= (code ? MAX_ROOM_PEERS : MAX_PEERS)) { ws.send(JSON.stringify({ t: 'full' })); ws.close(); return; }
      if (old) old.ws.close();
      me = { id: m.id, ws, pr: old ? old.pr : {}, sent: old && old.sent, admin: !!code && R.owner === m.id, tries: 0 }; R.peers.set(me.id, me);
      send(ws, JSON.stringify({ t: 'hello', owner: me.admin, peers: [...R.peers.values()].filter(p => p !== me && p.sent).map(p => [p.id, p.sent]) }));
      return;
    }
    if (m.t === 'pres' && m.pr && typeof m.pr === 'object' && !Array.isArray(m.pr)) { if (R.banned.has(me.id) && m.pr.r === 'p') m.pr.r = '-'; me.pr = m.pr; R.dirty.add(me.id); } // 강퇴된 사람은 참가자로 표시되지 않는다
    else if (m.t === 'admin') {
      if (code) { send(ws, JSON.stringify({ t: 'admin', ok: me.admin })); return; } // 연습 방에서는 비밀번호가 통하지 않는다
      if (++me.tries > 5) { ws.close(); return; } // 비밀번호 무작위 대입 방지
      me.admin = samePw(m.pw); send(ws, JSON.stringify({ t: 'admin', ok: me.admin }));
    }
    else if (m.t === 'emit' && me.admin && typeof m.topic === 'string' && m.topic.length <= 16) {
      if (m.topic === 'kick' && m.data && typeof m.data === 'object') { if (m.data.clear) R.banned.clear(); else if (typeof m.data.id === 'string') { R.banned.add(m.data.id); const p = R.peers.get(m.data.id); if (p) { p.pr = Object.assign({}, p.pr, { r: '-' }); R.dirty.add(p.id); } } }
      sendAll(R, { t: 'emit', peer: me.id, topic: m.topic, data: m.data }, me);
    }
  });
  ws.on('close', () => { if (me && R.peers.get(me.id) === me) { R.peers.delete(me.id); R.dirty.delete(me.id); sendAll(R, { t: 'left', peer: me.id }); if (code && !R.peers.size) setTimeout(() => { if (!R.peers.size && rooms.get(code) === R) rooms.delete(code); }, 30000); } }); // 방장이 새로고침해도 30초 안에 돌아오면 방이 남는다
  ws.on('error', () => { });
});
// 상태에서 바뀐 항목만 고른다. 없어진 항목은 null. 처음 알리는 사람이면 전부.
const diff = (a, b) => { const d = {}; for (const k in b) if (!a || JSON.stringify(a[k]) !== JSON.stringify(b[k])) d[k] = b[k]; for (const k in a) if (!(k in b)) d[k] = null; return d; };
// 상태 변화는 100ms마다 묶어서, 바뀐 것만 보낸다. 게임도 100ms마다 보내므로 더 자주 돌려도 새 내용이 없다.
setInterval(() => { for (const R of rooms.values()) { if (!R.dirty.size) continue; const u = []; for (const id of R.dirty) { const p = R.peers.get(id); if (!p) continue; const d = diff(p.sent, p.pr); if (!p.sent || Object.keys(d).length) u.push([id, d]); p.sent = p.pr; } R.dirty.clear(); if (!u.length) continue; const s = JSON.stringify({ t: 'pres', u }); for (const p of R.peers.values()) if (p.ws.readyState === 1) send(p.ws, s); } }, 100);

server.listen(PORT, () => console.log('링폴 서버 시작: 포트 ' + PORT));
module.exports = server; // neon.js가 쓴다
