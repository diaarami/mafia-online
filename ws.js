'use strict';
// خادم WebSocket خفيف بدون مكتبات خارجية (RFC 6455)
const crypto = require('crypto');
const { EventEmitter } = require('events');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD = 64 * 1024;

class Socket extends EventEmitter {
  constructor(sock, ip) {
    super();
    this.sock = sock;
    this.ip = ip;
    this.buf = Buffer.alloc(0);
    this.frag = null;
    this.open = true;
    this.alive = true;
    sock.setNoDelay(true);
    sock.on('data', d => this.onData(d));
    sock.on('close', () => this.finish());
    sock.on('error', () => this.finish());
  }
  finish() { if (!this.open) return; this.open = false; this.emit('close'); }
  onData(d) {
    this.buf = Buffer.concat([this.buf, d]);
    if (this.buf.length > MAX_PAYLOAD * 2) return this.terminate();
    while (this.open) {
      const b = this.buf;
      if (b.length < 2) return;
      const fin = (b[0] & 0x80) !== 0, op = b[0] & 0x0f, masked = (b[1] & 0x80) !== 0;
      let len = b[1] & 0x7f, off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (b.length < 10) return; const hi = b.readUInt32BE(2); len = b.readUInt32BE(6); if (hi) return this.terminate(); off = 10; }
      if (len > MAX_PAYLOAD || !masked) return this.terminate();
      if (b.length < off + 4 + len) return;
      const mask = b.subarray(off, off + 4);
      const payload = Buffer.from(b.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      this.buf = b.subarray(off + 4 + len);
      this.frame(fin, op, payload);
    }
  }
  frame(fin, op, payload) {
    if (op === 0x8) { this.writeFrame(0x8, Buffer.alloc(0)); this.sock.end(); return this.finish(); }
    if (op === 0x9) return this.writeFrame(0xA, payload);
    if (op === 0xA) { this.alive = true; return; }
    if (op === 0x1 || op === 0x2) { this.frag = [payload]; }
    else if (op === 0x0 && this.frag) this.frag.push(payload);
    else return;
    if (fin) {
      const all = Buffer.concat(this.frag);
      this.frag = null;
      if (all.length > MAX_PAYLOAD) return this.terminate();
      this.emit('message', all.toString('utf8'));
    }
  }
  writeFrame(op, data) {
    if (!this.open || this.sock.destroyed) return;
    const len = data.length;
    let head;
    if (len < 126) head = Buffer.from([0x80 | op, len]);
    else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | op; head[1] = 126; head.writeUInt16BE(len, 2); }
    else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = 127; head.writeUInt32BE(0, 2); head.writeUInt32BE(len, 6); }
    this.sock.write(Buffer.concat([head, data]));
  }
  send(obj) { this.writeFrame(0x1, Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj))); }
  close() { try { this.writeFrame(0x8, Buffer.alloc(0)); this.sock.end(); } catch (e) {} this.finish(); }
  terminate() { try { this.sock.destroy(); } catch (e) {} this.finish(); }
}

function attach(server, path, onConnection) {
  const sockets = new Set();
  server.on('upgrade', (req, sock) => {
    const url = (req.url || '').split('?')[0];
    const key = req.headers['sec-websocket-key'];
    if (url !== path || !key || (req.headers.upgrade || '').toLowerCase() !== 'websocket') { sock.destroy(); return; }
    const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
    sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
    const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress;
    const ws = new Socket(sock, ip);
    sockets.add(ws);
    ws.on('close', () => sockets.delete(ws));
    onConnection(ws, req);
  });
  // نبضات للحفاظ على الاتصال واكتشاف الانقطاع
  const hb = setInterval(() => {
    for (const ws of sockets) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false;
      ws.writeFrame(0x9, Buffer.alloc(0));
    }
  }, 20000);
  hb.unref();
  return { sockets };
}

module.exports = { attach };
