// 온라인 서버 연결. 게임이 쓰는 방(room) 기능을 웹소켓으로 제공한다.
(() => {
  let id; try { id = sessionStorage.getItem('rf_id'); } catch (e) { }
  if (!id) { id = Array.from(crypto.getRandomValues(new Uint8Array(10)), b => (b % 36).toString(36)).join(''); try { sessionStorage.setItem('rf_id', id); } catch (e) { } }
  // 연습 방: 주소의 ?room=코드. 코드가 없으면 수업 방이다.
  const rc = (new URLSearchParams(location.search).get('room') || '').toUpperCase(), roomCode = /^[A-Z0-9]{4,6}$/.test(rc) ? rc : '';
  window.RF_ROOM = { code: roomCode };
  const peers = new Map(), peerHs = new Set(), tops = {}; let ws = null, mine = {}, open = false, admin = false, adminWait = null, firstOpen;
  const ready = new Promise(r => { firstOpen = r; });
  const mk = (pid, pr) => ({ peer: pid, isMe: pid === id, sameTab: pid === id, kind: 'viewer', presence: pr || {} });
  const fire = (j, u, l) => { const list = [...peers.values()]; for (const h of peerHs) h({ peers: list, joined: j, updated: u, left: l }); };
  const send = m => { if (open) ws.send(JSON.stringify(m)); };
  const getPw = () => { try { return sessionStorage.getItem('rf_pw'); } catch (e) { return null; } };
  const auth = pw => new Promise(res => { adminWait = res; send({ t: 'admin', pw }); setTimeout(() => res(false), 5000); });
  // 게임 서버: 화면은 GitHub Pages, 서버는 Neon에 있다(neon.js). 다른 곳에서는 화면을 준 서버가 게임 서버다
  const SRV = location.hostname === '2djr.github.io' ? 'https://br-dawn-cake-bigye5lq-ringfall.compute.c-5.ap-southeast-1.aws.neon.tech' : location.origin;
  function connect() {
    const zip = self.DecompressionStream, s = ws = new WebSocket(SRV.replace(/^http/, 'ws') + (zip ? '/?z' : '/'));
    ws.onopen = () => { open = true; ws.send(JSON.stringify({ t: 'hi', id, room: roomCode })); };
    const got = async t => {
      const m = JSON.parse(t);
      if (m.t === 'hello') {
        const left = [...peers.values()].filter(p => p.peer !== id && !m.peers.some(q => q[0] === p.peer)); for (const p of left) peers.delete(p.peer);
        const j = []; for (const [pid, pr] of m.peers) { if (!peers.has(pid)) j.push(mk(pid, pr)); peers.set(pid, mk(pid, pr)); }
        peers.set(id, mk(id, mine)); fire(j, [], left);
        if (roomCode) admin = !!m.owner; // 연습 방은 만든 사람이 방장
        const pw = getPw(); if (pw && !roomCode) admin = await auth(pw); // 새로고침이나 재접속 뒤에도 관리자 유지
        send({ t: 'pres', pr: mine }); firstOpen();
      } else if (m.t === 'pres') { const j = [], u = []; for (const [pid, d] of m.u) { if (pid === id) continue; const old = peers.get(pid), pr = Object.assign({}, old && old.presence); for (const k in d) { if (d[k] === null) delete pr[k]; else pr[k] = d[k]; } const p = mk(pid, pr); /* 바뀐 항목만 온다 */ (peers.has(pid) ? u : j).push(p); peers.set(pid, p); } if (j.length || u.length) fire(j, u, []); }
      else if (m.t === 'left') { const p = peers.get(m.peer); if (p) { peers.delete(m.peer); fire([], [], [p]); } }
      else if (m.t === 'emit') { for (const f of tops[m.topic] || []) f({ peer: m.peer, sameTab: false, topic: m.topic, data: m.data }); }
      else if (m.t === 'admin') { if (adminWait) adminWait(!!m.ok); adminWait = null; }
      else if (m.t === 'shut') { ws.onclose = null; open = false; alert('지금은 온라인 게임이 열려 있지 않습니다. 혼자 연습은 할 수 있습니다.'); }
      else if (m.t === 'full') alert('서버 정원이 가득 찼습니다.');
    };
    ws.onmessage = e => got(e.data);
    if (zip) { // 서버가 압축해 보낸 것을 푼다. 메시지 하나가 한 줄. 정원 초과와 닫힘 안내만 압축 없이 온다
      const d = new DecompressionStream('deflate'), w = d.writable.getWriter(), r = d.readable.getReader(), td = new TextDecoder(); let buf = ''; s.binaryType = 'arraybuffer';
      s.onmessage = e => { if (typeof e.data === 'string') got(e.data); else w.write(e.data).catch(() => s.close()); };
      (async () => { for (;;) { const { value, done } = await r.read(); if (done || s !== ws) return; buf += td.decode(value, { stream: true }); const rows = buf.split('\n'); buf = rows.pop(); rows.forEach(got); } })().catch(() => s.close());
    }
    ws.onclose = () => { open = false; setTimeout(connect, 2000); }; // 끊기면 같은 id로 다시 접속
  }
  connect();
  const room = {
    emit: async (topic, data) => { if (!admin) throw new Error('not_permitted'); send({ t: 'emit', topic, data }); },
    on: (t, f) => { (tops[t] = tops[t] || []).push(f); return () => { }; },
    presence: async patch => { const n = Object.assign({}, mine); for (const k in patch) { if (patch[k] === null) delete n[k]; else n[k] = patch[k]; } mine = n; const p = mk(id, n); peers.set(id, p); fire([], [p], []); send({ t: 'pres', pr: n }); },
    onPeers: f => { peerHs.add(f); setTimeout(() => f({ peers: [...peers.values()], joined: [...peers.values()], updated: [], left: [] }), 0); return () => peerHs.delete(f); },
  };
  const wait = Promise.race([ready, new Promise(r => setTimeout(r, 8000))]);
  window.claude = { use: async n => { await wait; return n === 'room' ? (open ? room : null) : n === 'user' ? { canEdit: async () => admin } : null; } };
  // 대기실에 연습 방 만들기/입장 칸을 붙인다.
  addEventListener('DOMContentLoaded', () => {
    const box = document.createElement('div'); box.className = 'rowx'; const host = document.querySelector('.lb-main'); if (!host) return;
    if (roomCode) {
      box.innerHTML = '<b>친구와 팀 연습 방 · 코드 <span style="color:var(--amber);font-size:20px;letter-spacing:.12em">' + roomCode + '</span></b><span style="color:var(--dim)">친구에게 이 코드를 알려 주세요. 방을 만든 사람이 시작합니다.</span><button class="btn ghost" type="button" id="rfLeave">수업 방으로 돌아가기</button>';
      host.append(box); box.querySelector('#rfLeave').onclick = () => { location.search = ''; }; const ba = document.getElementById('btnAdmin'); if (ba) ba.hidden = true;
    } else {
      box.innerHTML = '<button class="btn ghost" type="button" id="rfMake">친구와 연습방 만들기</button><input id="rfCode" maxlength="6" placeholder="방 코드" aria-label="방 코드" autocomplete="off" style="width:110px;text-transform:uppercase"><button class="btn ghost" type="button" id="rfJoin">코드로 입장</button>';
      host.append(box);
      box.querySelector('#rfMake').onclick = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; location.search = '?room=' + Array.from(crypto.getRandomValues(new Uint8Array(5)), b => A[b % A.length]).join(''); };
      const go = () => { const v = box.querySelector('#rfCode').value.trim().toUpperCase(); if (/^[A-Z0-9]{4,6}$/.test(v)) location.search = '?room=' + v; else box.querySelector('#rfCode').focus(); };
      box.querySelector('#rfJoin').onclick = go; box.querySelector('#rfCode').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    }
  });
  // 관리자 모드 버튼을 누르면 비밀번호를 묻는다.
  window.RF_ADMIN_LOGIN = async () => {
    const pw = prompt('관리자 비밀번호를 입력하세요'); if (!pw) return false;
    admin = await auth(pw); if (admin) { try { sessionStorage.setItem('rf_pw', pw); } catch (e) { } } return admin;
  };
})();
