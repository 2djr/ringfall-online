// 링폴 온라인 서버: 게임 파일을 내려 주고, 접속자끼리 상태를 중계한다.
// 게임 판정은 각 브라우저가 하고 서버는 전달만 한다. 관리자만 시작/종료 신호를 보낼 수 있다.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 10000, ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const MAX_PEERS = 80, MAX_MSG = 8192, TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
// 내려 줄 파일은 시작할 때 읽어 둔 목록뿐이다(경로 조작 방지).
const FILES = {};
for (const f of fs.readdirSync(path.join(__dirname, 'public'))) FILES['/' + f] = { body: fs.readFileSync(path.join(__dirname, 'public', f)), type: TYPES[path.extname(f)] || 'application/octet-stream' };
if (!ADMIN_PASSWORD) console.warn('ADMIN_PASSWORD 환경 변수가 없어 관리자 모드를 쓸 수 없습니다.');

const server = http.createServer((req, res) => {
  const p = req.url.split('?')[0];
  if (p === '/healthz') { res.writeHead(200).end('ok'); return; }
  const f = FILES[p === '/' ? '/index.html' : p];
  if (!f) { res.writeHead(404).end('not found'); return; }
  res.writeHead(200, { 'content-type': f.type, 'cache-control': 'no-cache' }).end(f.body);
});

const wss = new WebSocketServer({ server, maxPayload: MAX_MSG });
const banned = new Set(), peers = new Map(), dirty = new Set(); // id -> { ws, pr, admin, tries }
const sendAll = (msg, except) => { const s = JSON.stringify(msg); for (const p of peers.values()) if (p !== except && p.ws.readyState === 1) p.ws.send(s); };
const samePw = pw => { const a = crypto.createHash('sha256').update(String(pw)).digest(), b = crypto.createHash('sha256').update(ADMIN_PASSWORD).digest(); return !!ADMIN_PASSWORD && crypto.timingSafeEqual(a, b); };

wss.on('connection', ws => {
  let me = null;
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    if (!me) {
      // 첫 메시지는 자기 id. 다시 접속한 사람은 같은 id로 돌아온다.
      if (m.t !== 'hi' || typeof m.id !== 'string' || !/^[a-z0-9]{8,16}$/.test(m.id)) { ws.close(); return; }
      const old = peers.get(m.id);
      if (!old && peers.size >= MAX_PEERS) { ws.send(JSON.stringify({ t: 'full' })); ws.close(); return; }
      if (old) old.ws.close();
      me = { id: m.id, ws, pr: old ? old.pr : {}, admin: false, tries: 0 }; peers.set(me.id, me);
      ws.send(JSON.stringify({ t: 'hello', peers: [...peers.values()].filter(p => p !== me).map(p => [p.id, p.pr]) }));
      return;
    }
    if (m.t === 'pres' && m.pr && typeof m.pr === 'object' && !Array.isArray(m.pr)) { if (banned.has(me.id) && m.pr.r === 'p') m.pr.r = '-'; me.pr = m.pr; dirty.add(me.id); } // 강퇴된 사람은 참가자로 표시되지 않는다
    else if (m.t === 'admin') {
      if (++me.tries > 5) { ws.close(); return; } // 비밀번호 무작위 대입 방지
      me.admin = samePw(m.pw); ws.send(JSON.stringify({ t: 'admin', ok: me.admin }));
    }
    else if (m.t === 'emit' && me.admin && typeof m.topic === 'string' && m.topic.length <= 16) {
      if (m.topic === 'kick' && m.data && typeof m.data === 'object') { if (m.data.clear) banned.clear(); else if (typeof m.data.id === 'string') { banned.add(m.data.id); const p = peers.get(m.data.id); if (p) { p.pr = Object.assign({}, p.pr, { r: '-' }); dirty.add(p.id); } } }
      sendAll({ t: 'emit', peer: me.id, topic: m.topic, data: m.data }, me);
    }
  });
  ws.on('close', () => { if (me && peers.get(me.id) === me) { peers.delete(me.id); dirty.delete(me.id); sendAll({ t: 'left', peer: me.id }); } });
  ws.on('error', () => { });
});
// 상태 변화는 50ms마다 묶어서 보낸다.
setInterval(() => { if (!dirty.size) return; const u = []; for (const id of dirty) { const p = peers.get(id); if (p) u.push([id, p.pr]); } dirty.clear(); const s = JSON.stringify({ t: 'pres', u }); for (const p of peers.values()) if (p.ws.readyState === 1) p.ws.send(s); }, 50);

server.listen(PORT, () => console.log('링폴 서버 시작: 포트 ' + PORT));
