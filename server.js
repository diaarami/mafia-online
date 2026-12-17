'use strict';
// Mafia Online — السيرفر الرئيسي (بدون مكتبات خارجية)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { attach } = require('./ws');
const { Game, DEFAULT_SETTINGS, sanitizeSettings } = require('./game/engine');
const { BotManager } = require('./game/bots');

const PORT = Number(process.env.PORT) || 3000;
const TIME_SCALE = Number(process.env.TIME_SCALE) || 1; // للاختبارات فقط
const MAX_ROOMS = 500;
const PUBLIC = path.join(__dirname, 'public');
const BOT_NAMES = ['سليم', 'ريم', 'فارس', 'ليان', 'نادر', 'هبة', 'يزن', 'سارة', 'كريم', 'جود', 'مالك', 'تالا', 'عمر', 'دانة', 'زياد', 'لمى', 'باسل', 'رهف'];
const COLORS = ['#e0475b', '#d9822b', '#c9a227', '#4caf7a', '#2bb3a3', '#3d8bd9', '#7a5cd6', '#c454b8', '#8a9aa8', '#b5654a', '#5a9e3c', '#d95f8a'];

// خوادم ICE: STUN مجاني دائماً + TURN اختياري من متغيرات البيئة (لا مفاتيح في الكود الأمامي)
function iceServers() {
  if (process.env.ICE_SERVERS) { try { return JSON.parse(process.env.ICE_SERVERS); } catch (e) { console.error('ICE_SERVERS ليس JSON صالحاً'); } }
  const list = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  if (process.env.TURN_URL) list.push({ urls: process.env.TURN_URL.split(','), username: process.env.TURN_USERNAME || '', credential: process.env.TURN_CREDENTIAL || '' });
  return list;
}

const id = (n = 9) => crypto.randomBytes(n).toString('base64url');
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  for (;;) { let c = ''; for (let i = 0; i < 5; i++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]; if (!rooms.has(c)) return c; }
}
function cleanName(n) {
  return String(n || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 18);
}

const rooms = new Map();

class Room {
  constructor(code) {
    this.code = code;
    this.hostId = null;
    this.members = new Map(); // id -> member
    this.settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    this.game = null;
    this.bots = null;
    this.lastActive = Date.now();
    this.pending = false;
    this.banned = new Set();
    this.colorIdx = 0;
  }
  humans() { return [...this.members.values()].filter(m => !m.isBot); }
  inGame(mid) { return !!(this.game && this.game.p(mid)); }
  uniqueName(name) {
    const names = new Set([...this.members.values()].map(m => m.name));
    if (!names.has(name)) return name;
    for (let i = 2; ; i++) if (!names.has(name + ' ' + i)) return name + ' ' + i;
  }
  addMember(name, isBot = false, difficulty = null) {
    const m = { id: id(6), name: this.uniqueName(name), token: isBot ? null : id(18), isBot, difficulty, connected: isBot, ws: null, mic: false, color: COLORS[this.colorIdx++ % COLORS.length], joinedAt: Date.now() };
    this.members.set(m.id, m);
    if (!isBot && !this.hostId) this.hostId = m.id;
    return m;
  }
  ensureHost() {
    const h = this.members.get(this.hostId);
    if (h && h.connected) return;
    const next = this.humans().filter(m => m.connected).sort((a, b) => a.joinedAt - b.joinedAt)[0];
    if (next && next.id !== this.hostId) { this.hostId = next.id; if (this.game) this.game.emit(`👑 ${next.name} أصبح صاحب الغرفة`, 'system'); }
  }
  // بث الحالة لكل لاعب بشكل مخصص (لا أحد يستلم دوراً لا يخصه)
  schedule() {
    this.lastActive = Date.now();
    if (this.pending) return;
    this.pending = true;
    setImmediate(() => { this.pending = false; this.broadcast(); });
  }
  broadcast() {
    for (const m of this.humans()) if (m.ws && m.ws.open) m.ws.send({ t: 'state', s: this.stateFor(m) });
  }
  stateFor(m) {
    const g = this.game;
    const base = {
      code: this.code, hostId: this.hostId, you: m.id, settings: this.settings,
      members: [...this.members.values()].map(x => ({ id: x.id, name: x.name, isBot: x.isBot, difficulty: x.isBot && x.id === m.id ? x.difficulty : (x.isBot ? x.difficulty : null), connected: x.connected, mic: x.mic, color: x.color, inGame: this.inGame(x.id) })),
      game: g ? g.viewFor(g.p(m.id) ? m.id : '__spectator__') : null,
    };
    base.voice = this.voiceFor(m);
    return base;
  }
  sendToFor(m) {
    const humanIds = new Set(this.humans().filter(h => h.connected).map(h => h.id));
    const g = this.game;
    if (!g || ['ended', 'reveal'].includes(g.phase)) return { canSpeak: true, sendTo: [...humanIds].filter(x => x !== m.id) };
    if (!g.p(m.id)) return { canSpeak: false, sendTo: [], spectator: true };
    const pol = g.voicePolicy(m.id);
    let send = pol.sendTo === '*' ? [...humanIds] : pol.sendTo.filter(x => humanIds.has(x));
    // النهار: المشاهدون يسمعون الأحياء أيضاً
    if (!pol.night && !pol.dead) send = send.concat(this.humans().filter(h => h.connected && !g.p(h.id)).map(h => h.id));
    return { ...pol, sendTo: [...new Set(send)].filter(x => x !== m.id) };
  }
  voiceFor(m) {
    if (!this.settings.voiceEnabled) return { enabled: false, canSpeak: false, sendTo: [], hearFrom: [] };
    const pol = this.sendToFor(m);
    // ممن أسمع؟ (دفاع مزدوج: المستقبل يكتم أي صوت غير مسموح)
    const hearFrom = this.humans().filter(h => h.id !== m.id && h.connected).filter(h => { const p = this.sendToFor(h); return p.canSpeak && p.sendTo.includes(m.id); }).map(h => h.id);
    return { enabled: true, ...pol, hearFrom };
  }
  newGame() {
    const roster = [...this.members.values()].map(m => ({ id: m.id, name: m.name, isBot: m.isBot, difficulty: m.difficulty }));
    if (roster.length < 4) throw new Error('يلزم 4 لاعبين على الأقل (يمكنك إضافة بوتات)');
    if (roster.length > this.settings.maxPlayers) throw new Error('عدد اللاعبين أكبر من الحد المسموح في الإعدادات');
    this.endGame();
    const game = new Game(this.settings, roster, {
      onChange: () => this.schedule(),
      onPhase: ph => { if (this.bots) this.bots.onPhase(ph); this.schedule(); },
    }, { timeScale: TIME_SCALE });
    const botList = roster.filter(r => r.isBot);
    this.game = game;
    this.bots = new BotManager(game, botList);
    game.start();
  }
  endGame() {
    if (this.bots) this.bots.destroy();
    if (this.game) this.game.destroy();
    this.game = null; this.bots = null;
  }
  destroy() { this.endGame(); for (const m of this.humans()) if (m.ws) m.ws.close(); }
}

// ---------- معالجة الرسائل ----------
function send(ws, obj) { if (ws && ws.open) ws.send(obj); }
function err(ws, msg) { send(ws, { t: 'error', msg }); }

function bind(ws, room, m) {
  if (m.ws && m.ws !== ws) { send(m.ws, { t: 'replaced' }); m.ws.close(); }
  m.ws = ws; m.connected = true;
  ws.room = room; ws.member = m;
  room.ensureHost();
  send(ws, { t: 'welcome', code: room.code, you: m.id, token: m.token, ice: iceServers() });
  room.schedule();
}

const handlers = {
  create(ws, d) {
    const name = cleanName(d.name);
    if (!name) return err(ws, 'اكتب اسماً مستعاراً');
    if (rooms.size >= MAX_ROOMS) return err(ws, 'السيرفر ممتلئ حالياً، حاول لاحقاً');
    const room = new Room(newCode());
    rooms.set(room.code, room);
    const m = room.addMember(name);
    bind(ws, room, m);
  },
  join(ws, d) {
    const name = cleanName(d.name);
    const room = rooms.get(String(d.code || '').toUpperCase().trim());
    if (!room) return err(ws, 'الغرفة غير موجودة. تأكد من الكود');
    if (!name) return err(ws, 'اكتب اسماً مستعاراً');
    if (room.members.size >= Math.max(room.settings.maxPlayers, 20) + 4) return err(ws, 'الغرفة ممتلئة');
    const m = room.addMember(name);
    if (room.game) room.game.emit(`👀 ${m.name} انضم كمشاهد`, 'system');
    bind(ws, room, m);
  },
  rejoin(ws, d) {
    const room = rooms.get(String(d.code || '').toUpperCase().trim());
    if (!room) return send(ws, { t: 'gone' });
    const m = [...room.members.values()].find(x => x.token && x.token === d.token);
    if (!m || room.banned.has(d.token)) return send(ws, { t: 'gone' });
    bind(ws, room, m);
  },
  leave(ws) {
    const { room, member: m } = ws;
    if (!room) return;
    if (room.inGame(m.id) && room.game.phase !== 'ended') {
      // يبقى دوره في اللعبة لكنه يُعتبر غادر (يموت)
      removeFromGame(room, m, 'غادر اللعبة');
    }
    room.members.delete(m.id);
    m.ws = null; ws.room = null; ws.member = null;
    if (room.hostId === m.id) { room.hostId = null; room.ensureHost(); }
    send(ws, { t: 'left' });
    if (!room.humans().length) { room.destroy(); rooms.delete(room.code); return; }
    room.schedule();
  },
  settings(ws, d) {
    const room = hostOnly(ws); if (!room) return;
    if (room.game && room.game.phase !== 'ended') return err(ws, 'لا يمكن تغيير الإعدادات أثناء اللعب');
    room.settings = sanitizeSettings(d.settings, room.settings);
    // تطبيق مستوى ذكاء البوتات العام إن طُلب
    if (d.applyBotDifficulty) for (const m of room.members.values()) if (m.isBot) m.difficulty = room.settings.botDifficulty;
    room.schedule();
  },
  addBot(ws, d) {
    const room = hostOnly(ws); if (!room) return;
    if (room.game && room.game.phase !== 'ended') return err(ws, 'أضف البوتات قبل بداية اللعبة');
    const count = Math.max(1, Math.min(14, Number(d.count) || 1));
    const bots = [...room.members.values()].filter(m => m.isBot).length;
    const diff = ['easy', 'medium', 'hard', 'expert'].includes(d.difficulty) ? d.difficulty : room.settings.botDifficulty;
    for (let i = 0; i < count; i++) {
      if (bots + i >= 14) return room.schedule(), err(ws, 'الحد الأقصى 14 بوت');
      if (room.members.size >= room.settings.maxPlayers) return room.schedule(), err(ws, 'وصلت للحد الأقصى من اللاعبين — زِد العدد من الإعدادات');
      const used = new Set([...room.members.values()].map(m => m.name));
      const name = BOT_NAMES.find(n => !used.has(n)) || 'بوت';
      room.addMember(name, true, diff);
    }
    room.schedule();
  },
  removeBot(ws, d) {
    const room = hostOnly(ws); if (!room) return;
    if (room.game && room.game.phase !== 'ended') return err(ws, 'لا يمكن حذف البوتات أثناء اللعب');
    const m = room.members.get(d.id);
    if (m && m.isBot) room.members.delete(m.id);
    room.schedule();
  },
  botDifficulty(ws, d) {
    const room = hostOnly(ws); if (!room) return;
    if (room.game && room.game.phase !== 'ended') return;
    const m = room.members.get(d.id);
    if (m && m.isBot && ['easy', 'medium', 'hard', 'expert'].includes(d.difficulty)) m.difficulty = d.difficulty;
    room.schedule();
  },
  kick(ws, d) {
    const room = hostOnly(ws); if (!room) return;
    const m = room.members.get(d.id);
    if (!m || m.id === room.hostId) return;
    if (room.inGame(m.id) && room.game.phase !== 'ended') removeFromGame(room, m, 'طُرد من الغرفة');
    room.members.delete(m.id);
    if (m.token) room.banned.add(m.token);
    if (m.ws) { send(m.ws, { t: 'kicked' }); m.ws.room = null; m.ws.member = null; }
    room.schedule();
  },
  start(ws) {
    const room = hostOnly(ws); if (!room) return;
    if (room.game && room.game.phase !== 'ended') return err(ws, 'اللعبة جارية بالفعل');
    try { room.newGame(); } catch (e) { return err(ws, e.message); }
  },
  restart(ws) {
    const room = hostOnly(ws); if (!room) return;
    try { room.newGame(); } catch (e) { return err(ws, e.message); }
  },
  stop(ws) {
    const room = hostOnly(ws); if (!room) return;
    room.endGame();
    room.schedule();
  },
  pause(ws) { const room = hostOnly(ws); if (room && room.game) room.game.pause(); },
  resume(ws) { const room = hostOnly(ws); if (room && room.game) room.game.resume(); },
  skip(ws) {
    // صاحب الغرفة ينهي المرحلة الحالية مبكراً
    const room = hostOnly(ws); if (!room || !room.game) return;
    const g = room.game;
    if (g.paused || !g.timerFn || ['ended', 'setup'].includes(g.phase)) return;
    g.setTimer(0.05, g.timerFn);
  },
  night(ws, d) { const r = player(ws); if (r) reply(ws, r.game.nightAction(ws.member.id, String(d.target))); },
  vote(ws, d) { const r = player(ws); if (r) reply(ws, r.game.vote(ws.member.id, String(d.target))); },
  mark(ws, d) { const r = player(ws); if (r) reply(ws, r.game.mark(ws.member.id, String(d.to), String(d.kind))); },
  claim(ws, d) { const r = player(ws); if (r) reply(ws, r.game.claim(ws.member.id, String(d.role))); },
  revealMayor(ws) { const r = player(ws); if (r) reply(ws, r.game.revealMayor(ws.member.id)); },
  mic(ws, d) { if (!ws.member) return; ws.member.mic = !!d.on; ws.room.schedule(); },
  // إشارات WebRTC — تُمرَّر فقط بين لاعبين حقيقيين في نفس الغرفة
  rtc(ws, d) {
    const room = ws.room; if (!room) return;
    const to = room.members.get(d.to);
    if (!to || to.isBot || !to.ws) return;
    const s = JSON.stringify(d.data || null);
    if (s.length > 20000) return;
    send(to.ws, { t: 'rtc', from: ws.member.id, data: d.data });
  },
  ping(ws) { send(ws, { t: 'pong', now: Date.now() }); },
};

function removeFromGame(room, m, why) {
  const g = room.game;
  const p = g.p(m.id);
  if (p && p.alive) {
    g.kill(m.id, 'left');
    g.emit(`🚪 ${m.name} ${why}`, 'death', { who: m.id });
    if (!['setup', 'reveal'].includes(g.phase)) g.checkWin(); else g.checkWin();
    g.changed();
  }
}
function hostOnly(ws) {
  const room = ws.room;
  if (!room) return null;
  if (room.hostId !== ws.member.id) { err(ws, 'هذا الإجراء لصاحب الغرفة فقط'); return null; }
  return room;
}
function player(ws) {
  const room = ws.room;
  if (!room || !room.game || !room.game.p(ws.member.id)) return null;
  return room;
}
function reply(ws, res) { if (res && !res.ok) err(ws, res.error); }

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.apk': 'application/vnd.android.package-archive' };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: true, rooms: rooms.size })); }
  let file = url === '/' || url.startsWith('/r/') ? '/index.html' : url;
  const full = path.normalize(path.join(PUBLIC, file));
  if (!full.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(full, (e, data) => {
    if (e) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('غير موجود'); }
    res.writeHead(200, {
      'content-type': MIME[path.extname(full)] || 'application/octet-stream',
      'cache-control': (file === '/index.html' || file === '/sw.js' || file.endsWith('.webmanifest')) ? 'no-cache' : 'public, max-age=300',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'permissions-policy': 'microphone=(self)',
      ...(full.endsWith('.apk') ? { 'content-disposition': 'attachment; filename="mafia-online.apk"' } : {}),
    });
    res.end(data);
  });
});

attach(server, '/ws', ws => {
  let count = 0, windowStart = Date.now();
  ws.on('message', raw => {
    const now = Date.now();
    if (now - windowStart > 1000) { windowStart = now; count = 0; }
    if (++count > 60) return; // حماية من الإغراق
    let d;
    try { d = JSON.parse(raw); } catch (e) { return; }
    if (!d || typeof d.t !== 'string' || !Object.prototype.hasOwnProperty.call(handlers, d.t)) return;
    if (!ws.room && !['create', 'join', 'rejoin', 'ping'].includes(d.t)) return err(ws, 'لست في غرفة');
    if (ws.room && ['create', 'join', 'rejoin'].includes(d.t)) return;
    try { handlers[d.t](ws, d); } catch (e) { console.error('handler', d.t, e); err(ws, 'حدث خطأ غير متوقع'); }
  });
  ws.on('close', () => {
    const { room, member: m } = ws;
    if (!room || !m || m.ws !== ws) return;
    m.connected = false; m.ws = null; m.mic = false;
    room.ensureHost();
    room.schedule();
  });
});

// تنظيف الغرف المهجورة
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const anyone = room.humans().some(m => m.connected);
    if (!anyone && now - room.lastActive > 15 * 60 * 1000) { room.destroy(); rooms.delete(code); }
  }
}, 60000).unref();

server.listen(PORT, () => console.log(`🎭 Mafia Online يعمل على المنفذ ${PORT}`));
module.exports = { server, rooms };
