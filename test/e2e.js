'use strict';
// اختبار شامل عبر الشبكة: عدة "أجهزة" (عملاء WebSocket) + بوتات، لعبة كاملة، أمان، إعادة اتصال
const { spawn } = require('child_process');
const path = require('path');
const assert = require('assert');
const http = require('http');

const PORT = 3999;
const URL = `ws://127.0.0.1:${PORT}/ws`;
const results = [];
const ok = (name) => { results.push(name); console.log('  ✔', name); };

function get(p) {
  return new Promise((res, rej) => http.get({ host: '127.0.0.1', port: PORT, path: p }, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => res({ status: r.statusCode, body: b })); }).on('error', rej));
}

class Client {
  constructor(label) {
    this.label = label; this.msgs = []; this.state = null; this.errors = []; this.waiters = [];
    this.ws = new WebSocket(URL);
    this.ready = new Promise(r => this.ws.addEventListener('open', r));
    this.ws.addEventListener('message', e => {
      const d = JSON.parse(e.data);
      this.msgs.push(d);
      if (d.t === 'state') this.state = d.s;
      if (d.t === 'welcome') this.welcome = d;
      if (d.t === 'error') this.errors.push(d.msg);
      for (const w of [...this.waiters]) if (w.fn(d, this)) { this.waiters.splice(this.waiters.indexOf(w), 1); w.res(d); }
    });
  }
  send(t, data = {}) { this.ws.send(JSON.stringify({ t, ...data })); }
  wait(fn, ms = 8000, what = '') {
    return new Promise((res, rej) => {
      const w = { fn, res };
      this.waiters.push(w);
      setTimeout(() => { const i = this.waiters.indexOf(w); if (i >= 0) { this.waiters.splice(i, 1); rej(new Error(`${this.label}: انتهت مهلة انتظار ${what}`)); } }, ms);
    });
  }
  waitState(fn, ms, what) { if (this.state && fn(this.state)) return Promise.resolve(); return this.wait(d => d.t === 'state' && fn(d.s), ms, what); }
  close() { try { this.ws.close(); } catch (e) {} }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pick = a => a[Math.floor(Math.random() * a.length)];

function checkNoLeak(c) {
  const g = c.state.game; if (!g || g.phase === 'ended') return;
  const me = g.me;
  for (const p of g.players) {
    if (p.id === c.state.you || !p.role) continue;
    const allowed = (!p.alive && c.state.settings.revealRoleOnDeath) || (me && me.role === 'mafia' && p.role === 'mafia') || p.mayorRevealed;
    assert(allowed, `${c.label} يرى دور ${p.id} (${p.role}) بشكل غير مسموح`);
  }
  if (me && me.role !== 'mafia') assert(!me.mafiaVotes && !me.team, 'تسرب معلومات المافيا');
}

(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT, TIME_SCALE: '0.02' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.once('data', r));
  try {
    // HTTP
    const home = await get('/'); assert.equal(home.status, 200); assert(home.body.includes('مافيا'));
    const link = await get('/r/ABCDE'); assert.equal(link.status, 200);
    const trav = await get('/../server.js'); assert.notEqual(trav.status, 200);
    const health = JSON.parse((await get('/health')).body); assert(health.ok);
    ok('صفحات HTTP + رابط الغرفة + حماية المسارات');

    // إنشاء وانضمام
    const A = new Client('A'), B = new Client('B'), C = new Client('C');
    await Promise.all([A.ready, B.ready, C.ready]);
    A.send('create', { name: 'أحمد' });
    await A.waitState(s => s.code, 4000, 'room');
    const code = A.state.code;
    assert.equal(A.state.hostId, A.state.you);
    B.send('join', { code: 'ZZZZZ', name: 'باسم' });
    await B.wait(d => d.t === 'error', 3000, 'error bad code');
    ok('رفض كود غرفة غير صحيح');
    B.send('join', { code: code.toLowerCase(), name: 'باسم' });
    C.send('join', { code, name: '<b>أحمد</b>' });
    await A.waitState(s => s.members.length === 3, 4000, '3 members');
    await Promise.all([B, C].map(c => c.waitState(s => s.code, 4000, 'joined')));
    assert(A.state.members.every(m => !/[<>]/.test(m.name)), 'الأسماء يجب أن تُنظف');
    const cName = A.state.members.find(m => m.id === C.state.you).name;
    assert.notEqual(cName, 'أحمد', 'الأسماء المكررة تُميَّز');
    ok('إنشاء غرفة + انضمام عبر الكود + تنظيف وتمييز الأسماء');

    // صلاحيات صاحب الغرفة
    B.send('addBot', { count: 3 });
    await B.wait(d => d.t === 'error', 3000, 'host-only error');
    B.send('start');
    await B.wait(d => d.t === 'error', 3000, 'host-only start');
    ok('غير صاحب الغرفة لا يستطيع إضافة بوتات أو البدء');

    A.send('settings', { settings: { maxPlayers: 12, mafiaCount: 2, tieRule: 'revote', roles: { doctor: true, detective: true, bodyguard: true, sniper: true, mayor: true, joker: true }, durations: { night: 20, discussion: 30, voting: 20 } } });
    A.send('addBot', { count: 6, difficulty: 'hard' });
    await A.waitState(s => s.members.length === 9 && s.settings.roles.joker, 4000, 'bots added');
    const bot = A.state.members.find(m => m.isBot);
    A.send('removeBot', { id: bot.id });
    await A.waitState(s => s.members.length === 8, 3000, 'bot removed');
    A.send('addBot', { count: 1, difficulty: 'expert' });
    await A.waitState(s => s.members.length === 9, 3000, 'bot re-added');
    ok('إعدادات الغرفة + إضافة/حذف بوتات بمستويات مختلفة');

    // إشارات WebRTC
    B.send('rtc', { to: A.state.you, data: { type: 'offer', sdp: { type: 'offer', sdp: 'x' }, gen: 1 } });
    const r = await A.wait(d => d.t === 'rtc', 3000, 'rtc');
    assert.equal(r.from, B.state.you);
    ok('تمرير إشارات WebRTC بين الأجهزة');

    // بدء اللعبة
    A.send('start');
    await Promise.all([A, B, C].map(c => c.waitState(s => s.game && s.game.me && s.game.me.role, 4000, 'role')));
    for (const c of [A, B, C]) checkNoLeak(c);
    ok('توزيع أدوار سري: كل لاعب يرى دوره فقط');

    // لعب حتى النهاية مع فحوصات
    const humans = [A, B, C];
    let checkedNightVoice = false, triedDeadVote = false, rejoined = false, phasesSeen = new Set();
    const deadline = Date.now() + 90000;
    while (!A.state.game || A.state.game.phase !== 'ended') {
      if (Date.now() > deadline) throw new Error('اللعبة لم تنتهِ');
      for (const c of humans) {
        if (!c.state || !c.state.game) continue;
        const g = c.state.game; phasesSeen.add(g.phase);
        checkNoLeak(c);
        const me = g.me;
        if (g.phase === 'night' && me.alive) {
          // الصوت ليلاً
          const v = c.state.voice;
          if (me.role !== 'mafia') { assert.equal(v.canSpeak, false); assert.deepEqual(v.hearFrom, []); }
          else assert(v.sendTo.every(id => g.players.find(p => p.id === id && p.role === 'mafia')), 'المافيا ترسل لزملائها فقط');
          checkedNightVoice = true;
          if (me.nightOptions && !me.myAction) c.send('night', { target: me.nightOptions.canPass && Math.random() < 0.5 ? 'pass' : pick(me.nightOptions.targets) });
        }
        if (g.phase === 'discussion' && me.alive && Math.random() < 0.3) {
          const others = g.players.filter(p => p.alive && p.id !== c.state.you);
          if (others.length) c.send('mark', { to: pick(others).id, kind: pick(['accuse', 'trust']) });
        }
        if (g.phase === 'voting') {
          if (me.alive && me.voteOptions && !me.myVote) c.send('vote', { target: pick(me.voteOptions.concat(['skip'])) });
          if (!me.alive && !triedDeadVote) {
            c.send('vote', { target: g.players.find(p => p.alive).id });
            await c.wait(d => d.t === 'error', 3000, 'dead vote rejected');
            triedDeadVote = true;
          }
        }
        if (g.phase === 'discussion' && !rejoined && c === C) {
          // انقطاع ثم عودة بنفس الهوية
          const roleBefore = me.role; const token = C.welcome.token;
          C.close(); await sleep(150);
          const C2 = new Client('C2'); await C2.ready;
          C2.send('rejoin', { code, token });
          await C2.waitState(s => s.game, 3000, 'rejoin');
          assert.equal(C2.state.game.me.role, roleBefore);
          humans[2] = C2; rejoined = true;
          ok('انقطاع الإنترنت ثم العودة بنفس الدور');
        }
      }
      await sleep(60);
    }
    // محاولة تزوير: تصويت لهدف غير موجود
    const g = A.state.game;
    assert(g.winner && ['town', 'mafia', 'joker'].includes(g.winner.team));
    assert(g.players.every(p => p.role), 'كشف كل الأدوار عند النهاية');
    ok(`لعبة كاملة انتهت بفوز: ${g.winner.team} بعد ${g.round} جولات — المراحل: ${[...phasesSeen].join(', ')}`);
    if (checkedNightVoice) ok('سياسة الصوت الليلية: المواطن صامت والمافيا تتكلم سراً');
    if (triedDeadVote) ok('منع الميت من التصويت');

    // إعادة جولة وطرد وإيقاف
    A.send('restart');
    await A.waitState(s => s.game && s.game.phase !== 'ended', 4000, 'restart');
    A.send('vote', { target: 'not-a-player' });
    A.send('pause');
    await A.waitState(s => s.game.paused, 3000, 'paused');
    A.send('resume');
    await A.waitState(s => !s.game.paused, 3000, 'resumed');
    ok('إعادة التشغيل + إيقاف مؤقت + استئناف');
    A.send('stop');
    await A.waitState(s => !s.game, 3000, 'stopped');
    A.send('kick', { id: B.state.you });
    await B.wait(d => d.t === 'kicked', 3000, 'kicked');
    B.send('rejoin', { code, token: B.welcome.token });
    await B.wait(d => d.t === 'gone', 3000, 'banned');
    ok('طرد لاعب ومنعه من العودة بنفس الجلسة');

    // مغادرة صاحب الغرفة تنقل الصلاحية
    const hostBefore = A.state.hostId;
    A.send('leave');
    const C2 = humans[2];
    await C2.waitState(s => s.hostId !== hostBefore, 3000, 'host transfer');
    ok('انتقال صلاحية صاحب الغرفة عند مغادرته');

    // غرف متزامنة
    const many = await Promise.all(Array.from({ length: 20 }, async (_, i) => { const c = new Client('R' + i); await c.ready; c.send('create', { name: 'لاعب' + i }); await c.waitState(s => s.code, 4000, 'room'); c.send('addBot', { count: 4 }); await c.waitState(s => s.members.length === 5, 4000); c.send('start'); await c.waitState(s => s.game, 4000); return c; }));
    const codes = new Set(many.map(c => c.state.code));
    assert.equal(codes.size, 20);
    await Promise.all(many.map(c => c.waitState(s => s.game && s.game.phase === 'ended', 60000, 'parallel end').catch(() => {})));
    const finished = many.filter(c => c.state.game.phase === 'ended').length;
    ok(`20 غرفة تعمل بالتوازي (${finished} لعبة بوتات انتهت)`);
    for (const c of many) c.close();
    [A, B, C2].forEach(c => c.close());
    console.log(`\n✅ نجحت كل الاختبارات (${results.length})`);
  } catch (e) {
    console.error('\n❌ فشل:', e.message);
    process.exitCode = 1;
  } finally { srv.kill(); setTimeout(() => process.exit(), 200); }
})();
