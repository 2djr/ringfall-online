// Neon Functions에서 도는 게임 서버: server.js를 이 안에서 켜고, 밖에서 온 WebSocket을 그대로 이어 준다. 화면은 GitHub Pages가 내려 준다
process.env.PORT = '0'; // 빈 포트 아무거나
const { upgradeWebSocket } = require('@neon/functions'), server = require('./server'), { WebSocket } = require('ws');
const up = new Promise(ok => server.listening ? ok() : server.once('listening', ok));
module.exports = async req => {
  await up; const u = new URL(req.url);
  if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return Response.redirect('https://2djr.github.io/ringfall-online/' + u.search, 302);
  const { socket: out, response } = upgradeWebSocket(req), wait = [], ws = new WebSocket('ws://127.0.0.1:' + server.address().port + u.pathname + u.search);
  out.onmessage = e => { if (ws.readyState === 1) ws.send(e.data); else wait.push(e.data); }; ws.on('open', () => { for (const d of wait) ws.send(d); });
  ws.on('message', (d, bin) => { if (out.readyState === 1) out.send(bin ? d : d.toString()); });
  out.onclose = out.onerror = () => ws.terminate(); ws.on('close', () => out.close()).on('error', () => out.close());
  return response;
};
