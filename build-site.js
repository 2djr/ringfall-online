// GitHub Pages에 올릴 파일을 _site에 만든다: 화면과 그림은 public 그대로, 게임 서버는 neon-server.js 하나로 묶는다(neon-loader.mjs가 내려받아 돌린다)
const fs = require('fs'), path = require('path'), crypto = require('crypto'), out = path.join(__dirname, '_site');
fs.rmSync(out, { recursive: true, force: true }); fs.cpSync(path.join(__dirname, 'public'), out, { recursive: true });
require('esbuild').buildSync({ entryPoints: [path.join(__dirname, 'neon.js')], bundle: true, platform: 'node', target: 'node24', outfile: path.join(out, 'neon-server.js'), logLevel: 'error' });
// Pages는 파일마다 10분 동안 옛것을 쓰게 한다. 새 화면에 옛 스크립트가 섞이지 않게 주소에 내용 표시를 붙인다
const page = path.join(out, 'index.html'), tag = f => crypto.createHash('sha1').update(fs.readFileSync(path.join(out, f))).digest('hex').slice(0, 8);
fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace(/<script src="([^"]+)">/g, (_, f) => `<script src="${f}?${tag(f)}">`));
