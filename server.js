// SPACE DISASTER - خادم بدون أي مكتبات خارجية (Node.js فقط)
// بيخدم اللعبة (index.html) وبيشغّل الغرف عبر WebSocket، ومناسب للرفع على استضافة على النت.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), os = require('os');
const L = require('./layout.js');
const makeCore = require('./core.js');
const PORT = Number(process.env.PORT) || 3000;
const HOSTED = !!(process.env.RENDER || process.env.PUBLIC_URL || process.env.HOSTED);

function lanIPs() {
  if (HOSTED) return []; // على النت: الواجهة بتعرض رابط الصفحة نفسه
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  return out;
}
const core = makeCore(L, { ips: lanIPs, port: PORT });
const INDEX = path.join(__dirname, 'index.html');

// ---------------- HTTP ----------------
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (u === '/info') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ ips: lanIPs(), port: PORT })); }
  if (u === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
  if (u !== '/' && u !== '/index.html') { res.writeHead(404); return res.end('Not found'); }
  fs.readFile(INDEX, (err, data) => {
    if (err) { res.writeHead(500); return res.end('index.html missing'); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// ---------------- WebSocket (تنفيذ ذاتي حسب RFC 6455) ----------------
class Conn {
  constructor(sock) {
    this.s = sock; this.buf = Buffer.alloc(0); this.open = true;
    sock.setNoDelay(true);
    sock.on('data', d => this.data(d));
    sock.on('close', () => this.close());
    sock.on('error', () => this.close());
  }
  data(d) {
    this.buf = Buffer.concat([this.buf, d]);
    while (this.buf.length >= 2) {
      const op = this.buf[0] & 15, masked = this.buf[1] & 128;
      let len = this.buf[1] & 127, off = 2;
      if (len === 126) { if (this.buf.length < 4) return; len = this.buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (this.buf.length < 10) return; len = Number(this.buf.readBigUInt64BE(2)); off = 10; }
      const mOff = off; if (masked) off += 4;
      if (this.buf.length < off + len) return;
      let p = Buffer.from(this.buf.subarray(off, off + len));
      if (masked) { const m = this.buf.subarray(mOff, mOff + 4); for (let i = 0; i < p.length; i++) p[i] ^= m[i & 3]; }
      this.buf = this.buf.subarray(off + len);
      if (op === 8) return this.close();
      if (op === 9) { this.frame(10, p); continue; }
      if (op === 1 && this.onmsg) { let m; try { m = JSON.parse(p.toString()); } catch (e) { continue; } try { this.onmsg(m); } catch (e) { console.error(e); } }
    }
  }
  frame(op, payload) {
    if (!this.open) return;
    const n = payload.length; let h;
    if (n < 126) { h = Buffer.alloc(2); h[1] = n; }
    else if (n < 65536) { h = Buffer.alloc(4); h[1] = 126; h.writeUInt16BE(n, 2); }
    else { h = Buffer.alloc(10); h[1] = 127; h.writeBigUInt64BE(BigInt(n), 2); }
    h[0] = 0x80 | op;
    try { this.s.write(Buffer.concat([h, payload])); } catch (e) { this.close(); }
  }
  send(obj) { this.frame(1, Buffer.from(JSON.stringify(obj))); }
  close() { if (!this.open) return; this.open = false; try { this.s.destroy(); } catch (e) { } if (this.onclose) this.onclose(); }
}

server.on('upgrade', (req, sock) => {
  if ((req.headers.upgrade || '').toLowerCase() !== 'websocket') return sock.destroy();
  const acc = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acc + '\r\n\r\n');
  const c = new Conn(sock);
  c.sendRaw = t => c.frame(1, Buffer.from(t));
  const ka = setInterval(() => c.frame(9, Buffer.alloc(0)), 25000); // ping عشان الاستضافة ما تقطع الاتصال
  const oc = () => clearInterval(ka); sock.on('close', oc); sock.on('error', oc);
  core.onConnection(c);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('SPACE DISASTER شغّال على المنفذ ' + PORT);
  if (!HOSTED) for (const ip of lanIPs()) console.log('  http://' + ip + ':' + PORT);
});
