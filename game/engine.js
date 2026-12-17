'use strict';
// محرك اللعبة — كل المنطق السري يعمل هنا على السيرفر فقط.
const crypto = require('crypto');
const { ROLES, SPECIAL_ORDER } = require('./roles');

const DEFAULT_SETTINGS = {
  maxPlayers: 16,
  mafiaCount: 2,
  roles: { doctor: true, detective: true, bodyguard: false, sniper: false, mayor: false, joker: false },
  durations: { reveal: 8, night: 40, dawn: 7, discussion: 120, voting: 45, verdict: 7 },
  tieRule: 'none',            // none | random | revote
  revealRoleOnDeath: true,
  voiceEnabled: true,
  mafiaNightVoice: true,
  deadCanTalk: true,
  botDifficulty: 'medium',
};

function rnd(n) { return crypto.randomInt(n); }
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function sanitizeSettings(input, prev) {
  const s = JSON.parse(JSON.stringify(prev || DEFAULT_SETTINGS));
  if (!input || typeof input !== 'object') return s;
  if (Number.isFinite(input.maxPlayers)) s.maxPlayers = clamp(Math.round(input.maxPlayers), 4, 20);
  if (Number.isFinite(input.mafiaCount)) s.mafiaCount = clamp(Math.round(input.mafiaCount), 1, 6);
  if (input.roles && typeof input.roles === 'object') {
    for (const k of SPECIAL_ORDER) if (typeof input.roles[k] === 'boolean') s.roles[k] = input.roles[k];
  }
  if (input.durations && typeof input.durations === 'object') {
    const lim = { reveal: [3, 30], night: [10, 180], dawn: [3, 20], discussion: [15, 600], voting: [10, 180], verdict: [3, 20] };
    for (const k of Object.keys(lim)) {
      const v = Number(input.durations[k]);
      if (Number.isFinite(v)) s.durations[k] = clamp(v, lim[k][0], lim[k][1]);
    }
  }
  if (['none', 'random', 'revote'].includes(input.tieRule)) s.tieRule = input.tieRule;
  for (const k of ['revealRoleOnDeath', 'voiceEnabled', 'mafiaNightVoice', 'deadCanTalk']) if (typeof input[k] === 'boolean') s[k] = input[k];
  if (['easy', 'medium', 'hard', 'expert'].includes(input.botDifficulty)) s.botDifficulty = input.botDifficulty;
  return s;
}

class Game {
  /**
   * @param {object} settings
   * @param {Array<{id,name,isBot,difficulty}>} roster
   * @param {object} hooks { onChange(), onPhase(phase) }
   * @param {object} opts { timeScale }
   */
  constructor(settings, roster, hooks = {}, opts = {}) {
    this.settings = settings;
    this.hooks = hooks;
    this.timeScale = opts.timeScale || 1;
    this.players = new Map();
    for (const p of roster) {
      this.players.set(p.id, {
        id: p.id, name: p.name, isBot: !!p.isBot, difficulty: p.difficulty || null,
        role: null, alive: true, deathRound: null, deathRole: null,
        claim: null, mayorRevealed: false,
        // صلاحيات خاصة
        lastProtect: null, selfSaveUsed: false, bullets: 1, lastGuard: null,
        investigations: [], // [{target, isMafia, round}]
      });
    }
    this.phase = 'setup';
    this.round = 0;
    this.endsAt = null;
    this.paused = false;
    this.pauseRemaining = 0;
    this.timer = null;
    this.night = null;
    this.votes = new Map();      // voterId -> targetId | 'skip'
    this.revoteCandidates = null;
    this.marks = new Map();      // `${from}>${to}` -> 'accuse' | 'trust'  (لهذا اليوم فقط)
    this.winner = null;          // { team, ids, reason }
    this.log = [];               // أحداث عامة
    this.history = { rounds: [] }; // سجل عام يستخدمه البوتات (معلومات عامة فقط)
    this.lastNight = null;
  }

  // ---------- أدوات ----------
  get alive() { return [...this.players.values()].filter(p => p.alive); }
  p(id) { return this.players.get(id); }
  isMafia(id) { const p = this.p(id); return !!p && p.role === 'mafia'; }
  emit(text, type = 'info', extra = {}) {
    this.log.push({ t: Date.now(), round: this.round, type, text, ...extra });
    if (this.log.length > 200) this.log.shift();
  }
  changed() { this.hooks.onChange && this.hooks.onChange(); }
  curRound() {
    let r = this.history.rounds[this.history.rounds.length - 1];
    if (!r || r.n !== this.round) { r = { n: this.round, deaths: [], votes: [], voteChanges: [], marks: [], claims: [], eliminated: null, noKill: false }; this.history.rounds.push(r); }
    return r;
  }

  setTimer(sec, fn) {
    clearTimeout(this.timer);
    const ms = Math.max(50, sec * 1000 * this.timeScale);
    this.endsAt = Date.now() + ms;
    this.timerFn = fn;
    this.timer = setTimeout(() => { this.timer = null; if (!this.paused) fn(); }, ms);
  }
  pause() {
    if (this.paused || ['setup', 'ended'].includes(this.phase)) return false;
    this.paused = true;
    this.pauseRemaining = Math.max(0, this.endsAt - Date.now());
    clearTimeout(this.timer);
    this.emit('أوقف صاحب الغرفة اللعبة مؤقتاً', 'system');
    this.changed();
    return true;
  }
  resume() {
    if (!this.paused) return false;
    this.paused = false;
    const fn = this.timerFn;
    const ms = this.pauseRemaining;
    this.endsAt = Date.now() + ms;
    this.timer = setTimeout(() => { this.timer = null; if (!this.paused) fn(); }, ms);
    this.emit('استُؤنفت اللعبة', 'system');
    this.changed();
    return true;
  }
  destroy() { clearTimeout(this.timer); this.timer = null; this.phase = 'ended'; }

  // ---------- البداية ----------
  assignRoles() {
    const ids = shuffle([...this.players.keys()]);
    const n = ids.length;
    const mafiaN = clamp(this.settings.mafiaCount, 1, Math.max(1, Math.floor((n - 1) / 3)));
    const roles = Array(mafiaN).fill('mafia');
    for (const r of SPECIAL_ORDER) {
      if (this.settings.roles[r] && roles.length < n - 1) roles.push(r); // يبقى مواطن واحد على الأقل
    }
    while (roles.length < n) roles.push('citizen');
    shuffle(roles);
    ids.forEach((id, i) => { this.p(id).role = roles[i]; });
  }

  start() {
    if (this.players.size < 4) throw new Error('يلزم 4 لاعبين على الأقل');
    this.assignRoles();
    this.phase = 'reveal';
    this.emit('بدأت اللعبة! كل لاعب يرى دوره السري الآن', 'system');
    this.setTimer(this.settings.durations.reveal, () => this.startNight());
    this.onPhase();
  }
  onPhase() { this.hooks.onPhase && this.hooks.onPhase(this.phase); this.changed(); }

  // ---------- الليل ----------
  startNight() {
    this.round += 1;
    this.curRound();
    this.phase = 'night';
    this.night = { mafiaVotes: new Map(), save: undefined, investigate: undefined, shoot: undefined, guard: undefined };
    this.marks.clear();
    this.emit(`🌙 حلّ الليل ${this.round}. المدينة نائمة...`, 'night');
    this.setTimer(this.settings.durations.night, () => this.resolveNight());
    this.onPhase();
  }

  // ما هي أهداف الليل المسموحة لهذا اللاعب؟
  nightOptions(id) {
    const o = this._nightOptions(id);
    return o && (o.targets.length || o.canPass) ? o : null;
  }
  _nightOptions(id) {
    const me = this.p(id);
    if (!me || !me.alive || this.phase !== 'night') return null;
    const alive = this.alive;
    switch (me.role) {
      case 'mafia': return { action: 'kill', targets: alive.filter(p => p.role !== 'mafia').map(p => p.id), canPass: false };
      case 'doctor': return { action: 'save', targets: alive.filter(p => p.id !== me.lastProtect && !(p.id === me.id && me.selfSaveUsed)).map(p => p.id), canPass: false };
      case 'detective': return { action: 'investigate', targets: alive.filter(p => p.id !== me.id && !me.investigations.some(x => x.target === p.id)).map(p => p.id), canPass: false };
      case 'sniper': return me.bullets > 0 ? { action: 'shoot', targets: alive.filter(p => p.id !== me.id).map(p => p.id), canPass: true } : null;
      case 'bodyguard': return { action: 'guard', targets: alive.filter(p => p.id !== me.id && p.id !== me.lastGuard).map(p => p.id), canPass: false };
      default: return null;
    }
  }

  nightAction(id, target) {
    const opt = this.nightOptions(id);
    if (!opt || this.paused) return { ok: false, error: 'لا يمكنك تنفيذ إجراء الآن' };
    if (target === 'pass') {
      if (!opt.canPass) return { ok: false, error: 'يجب اختيار هدف' };
    } else if (!opt.targets.includes(target)) return { ok: false, error: 'هدف غير مسموح' };
    const me = this.p(id);
    const n = this.night;
    switch (opt.action) {
      case 'kill': n.mafiaVotes.set(id, target); break;
      case 'save': n.save = target; break;
      case 'investigate': n.investigate = target; break;
      case 'shoot': n.shoot = target; break;
      case 'guard': n.guard = target; break;
    }
    n['by_' + opt.action] = id;
    this.changed();
    if (this.nightComplete()) this.setTimer(1.5, () => this.resolveNight());
    return { ok: true, action: opt.action, role: me.role };
  }

  nightComplete() {
    for (const p of this.alive) {
      const opt = this.nightOptions(p.id);
      if (!opt) continue;
      if (opt.action === 'kill' && !this.night.mafiaVotes.has(p.id)) return false;
      if (opt.action === 'save' && this.night.save === undefined) return false;
      if (opt.action === 'investigate' && this.night.investigate === undefined) return false;
      if (opt.action === 'shoot' && this.night.shoot === undefined) return false;
      if (opt.action === 'guard' && this.night.guard === undefined) return false;
    }
    return true;
  }

  mafiaTarget() {
    const tally = new Map();
    for (const t of this.night.mafiaVotes.values()) tally.set(t, (tally.get(t) || 0) + 1);
    if (!tally.size) return null;
    const max = Math.max(...tally.values());
    const top = [...tally.keys()].filter(k => tally.get(k) === max);
    return top[rnd(top.length)];
  }

  kill(id, cause) {
    const p = this.p(id);
    if (!p || !p.alive) return false;
    p.alive = false;
    p.deathRound = this.round;
    p.deathCause = cause;
    p.deathRole = p.role;
    return true;
  }

  resolveNight() {
    if (this.phase !== 'night') return;
    const n = this.night;
    const role = r => this.alive.find(p => p.role === r);
    const doctor = role('doctor'), detective = role('detective'), sniper = role('sniper'), guard = role('bodyguard');
    // تحديث قيود الأدوار
    if (doctor && n.save) { doctor.lastProtect = n.save; if (n.save === doctor.id) doctor.selfSaveUsed = true; }
    if (guard && n.guard) guard.lastGuard = n.guard;
    // المحقق
    if (detective && n.investigate) {
      detective.investigations.push({ target: n.investigate, isMafia: this.isMafia(n.investigate), round: this.round });
    }
    const deaths = [];
    let saved = false;
    const attacks = [];
    const mt = this.mafiaTarget();
    if (mt) attacks.push({ target: mt, by: 'mafia' });
    if (sniper && n.shoot && n.shoot !== 'pass') {
      sniper.bullets = 0;
      attacks.push({ target: n.shoot, by: 'sniper' });
    }
    for (const a of attacks) {
      const t = this.p(a.target);
      if (!t || !t.alive || deaths.includes(t.id)) continue;
      if (doctor && n.save === t.id) { saved = true; continue; }
      if (a.by === 'mafia' && guard && guard.alive && n.guard === t.id && guard.id !== t.id) {
        if (doctor && n.save === guard.id) { saved = true; continue; }
        this.kill(guard.id, 'guard'); deaths.push(guard.id); continue;
      }
      this.kill(t.id, a.by); deaths.push(t.id);
    }
    // عقوبة القناص إذا أطلق على بريء
    if (sniper && n.shoot && n.shoot !== 'pass' && !this.isMafia(n.shoot) && sniper.alive) {
      this.kill(sniper.id, 'guilt'); deaths.push(sniper.id);
    }
    const rec = this.curRound();
    rec.deaths = deaths.map(id => ({ id, role: this.settings.revealRoleOnDeath ? this.p(id).role : null }));
    rec.noKill = deaths.length === 0;
    rec.saved = saved;
    this.lastNight = { deaths: [...deaths], saved };
    this.phase = 'dawn';
    if (!deaths.length) this.emit(saved ? '☀️ طلع النهار... حاولوا القتل لكن أحدهم نجا بأعجوبة!' : '☀️ طلع النهار... لم يمت أحد الليلة', 'day');
    for (const id of deaths) {
      const p = this.p(id);
      this.emit(`☠️ ${p.name} وُجد ميتاً هذا الصباح${this.settings.revealRoleOnDeath ? ' — كان ' + ROLES[p.role].name : ''}`, 'death', { who: id });
    }
    if (this.checkWin()) return;
    this.setTimer(this.settings.durations.dawn, () => this.startDiscussion());
    this.onPhase();
  }

  // ---------- النهار ----------
  startDiscussion() {
    this.phase = 'discussion';
    this.emit('🗣️ بدأ النقاش. المايكات مفتوحة للأحياء', 'day');
    this.setTimer(this.settings.durations.discussion, () => this.startVoting());
    this.onPhase();
  }

  // اتهام / ثقة — إشارات علنية داخل اللعبة (البوتات تحللها)
  mark(from, to, kind) {
    const a = this.p(from), b = this.p(to);
    if (!a || !b || !a.alive || !b.alive || from === to) return { ok: false, error: 'غير مسموح' };
    if (!['discussion', 'voting'].includes(this.phase)) return { ok: false, error: 'فقط أثناء النهار' };
    const key = from + '>' + to;
    if (kind === 'clear') this.marks.delete(key);
    else if (kind === 'accuse' || kind === 'trust') {
      if (this.marks.get(key) === kind) return { ok: true };
      this.marks.set(key, kind);
      this.curRound().marks.push({ from, to, kind });
      if (kind === 'accuse') this.emit(`👉 ${a.name} يتهم ${b.name}`, 'mark', { from, to });
      else this.emit(`🤝 ${a.name} يثق بـ ${b.name}`, 'mark', { from, to });
    } else return { ok: false, error: 'نوع غير معروف' };
    this.changed();
    return { ok: true };
  }

  // إعلان دور (قد يكون كذباً)
  claim(from, role) {
    const a = this.p(from);
    if (!a || !a.alive || !['discussion', 'voting'].includes(this.phase)) return { ok: false, error: 'غير مسموح' };
    if (!ROLES[role] || role === 'mafia') return { ok: false, error: 'دور غير صالح' };
    if (a.claim === role) return { ok: true };
    a.claim = role;
    this.curRound().claims.push({ from, role });
    this.emit(`📣 ${a.name} يعلن أنه ${ROLES[role].name}`, 'claim', { from });
    this.changed();
    return { ok: true };
  }

  revealMayor(id) {
    const a = this.p(id);
    if (!a || !a.alive || a.role !== 'mayor' || a.mayorRevealed) return { ok: false, error: 'غير مسموح' };
    if (!['discussion', 'voting', 'dawn'].includes(this.phase)) return { ok: false, error: 'فقط أثناء النهار' };
    a.mayorRevealed = true;
    a.claim = 'mayor';
    this.emit(`🎖️ ${a.name} كشف أنه العمدة! صوته يُحسب بصوتين`, 'claim', { from: id });
    this.changed();
    return { ok: true };
  }

  startVoting(candidates = null) {
    this.phase = 'voting';
    this.votes.clear();
    this.revoteCandidates = candidates;
    this.emit(candidates ? '⚖️ إعادة التصويت بين المتعادلين' : '⚖️ بدأ التصويت! اختر من تشك فيه', 'vote');
    this.setTimer(this.settings.durations.voting, () => this.resolveVotes());
    this.onPhase();
  }

  voteOptions(id) {
    const me = this.p(id);
    if (!me || !me.alive || this.phase !== 'voting') return null;
    const pool = this.revoteCandidates ? this.revoteCandidates : this.alive.map(p => p.id);
    return pool.filter(t => t !== id && this.p(t).alive);
  }

  vote(id, target) {
    const opts = this.voteOptions(id);
    if (!opts || this.paused) return { ok: false, error: 'لا يمكنك التصويت الآن' };
    if (target !== 'skip' && !opts.includes(target)) return { ok: false, error: 'تصويت غير صالح' };
    const prev = this.votes.get(id);
    if (prev === target) return { ok: true };
    this.votes.set(id, target);
    const rec = this.curRound();
    if (prev !== undefined) rec.voteChanges.push({ from: id, prev, to: target });
    this.changed();
    // إنهاء مبكر عند تصويت الجميع
    if (this.alive.every(p => this.votes.has(p.id))) this.setTimer(3, () => this.resolveVotes());
    return { ok: true };
  }

  weight(id) { const p = this.p(id); return p && p.role === 'mayor' && p.mayorRevealed ? 2 : 1; }

  tally() {
    const t = {};
    for (const [v, target] of this.votes) {
      if (!this.p(v).alive) continue;
      t[target] = (t[target] || 0) + this.weight(v);
    }
    return t;
  }

  resolveVotes() {
    if (this.phase !== 'voting') return;
    const t = this.tally();
    const rec = this.curRound();
    rec.votes.push(...[...this.votes].map(([from, to]) => ({ from, to, revote: !!this.revoteCandidates })));
    const entries = Object.entries(t);
    let eliminated = null;
    let note = '';
    if (entries.length) {
      const max = Math.max(...entries.map(e => e[1]));
      const top = entries.filter(e => e[1] === max).map(e => e[0]);
      if (top.length === 1 && top[0] !== 'skip') eliminated = top[0];
      else if (top.length === 1 && top[0] === 'skip') note = 'الأغلبية اختارت عدم الإقصاء';
      else {
        const cands = top.filter(x => x !== 'skip');
        if (this.settings.tieRule === 'random' && cands.length) { eliminated = cands[rnd(cands.length)]; note = 'تعادل — تم الاختيار عشوائياً'; }
        else if (this.settings.tieRule === 'revote' && !this.revoteCandidates && cands.length >= 2) {
          this.emit('🤝 تعادل في الأصوات!', 'vote');
          return this.startVoting(cands);
        } else note = 'تعادل — لم يُقصَ أحد';
      }
    } else note = 'لم يصوّت أحد';
    this.phase = 'verdict';
    this.lastVerdict = { tally: t, eliminated, note };
    if (eliminated) {
      const p = this.p(eliminated);
      this.kill(eliminated, 'vote');
      rec.eliminated = { id: eliminated, role: this.settings.revealRoleOnDeath ? p.role : null };
      this.emit(`🔨 أقصت المدينة ${p.name}${this.settings.revealRoleOnDeath ? ' — كان ' + ROLES[p.role].name : ''}${note ? ' (' + note + ')' : ''}`, 'death', { who: eliminated });
      if (p.role === 'joker') return this.end('joker', [p.id], 'الجوكر خدع الجميع ونجح في جعلهم يقصونه!');
    } else this.emit('⚖️ ' + note, 'vote');
    if (this.checkWin()) return;
    this.setTimer(this.settings.durations.verdict, () => this.startNight());
    this.onPhase();
  }

  // ---------- الفوز ----------
  checkWin() {
    const alive = this.alive;
    const mafia = alive.filter(p => p.role === 'mafia').length;
    const others = alive.length - mafia;
    if (mafia === 0) { this.end('town', [...this.players.values()].filter(p => ROLES[p.role].team === 'town').map(p => p.id), 'تم القضاء على كل أفراد المافيا'); return true; }
    if (mafia >= others) { this.end('mafia', [...this.players.values()].filter(p => p.role === 'mafia').map(p => p.id), 'سيطرت المافيا على المدينة'); return true; }
    return false;
  }

  end(team, ids, reason) {
    clearTimeout(this.timer);
    this.timer = null;
    this.phase = 'ended';
    this.endsAt = null;
    this.paused = false;
    this.winner = { team, ids, reason };
    const label = { town: 'المواطنون', mafia: 'المافيا', joker: 'الجوكر' }[team];
    this.emit(`🏆 فاز ${label}! ${reason}`, 'end');
    this.onPhase();
  }

  // ---------- العرض لكل لاعب (لا يُرسل إلا ما يحق له) ----------
  viewFor(id) {
    const me = this.p(id);
    const ended = this.phase === 'ended';
    const myRole = me ? me.role : null;
    const players = [...this.players.values()].map(p => {
      let role = null;
      if (ended) role = p.role;
      else if (me && p.id === me.id) role = p.role;
      else if (!p.alive && this.settings.revealRoleOnDeath) role = p.deathRole;
      else if (myRole === 'mafia' && p.role === 'mafia') role = 'mafia';
      else if (p.mayorRevealed) role = 'mayor';
      return { id: p.id, alive: p.alive, role, claim: p.claim, mayorRevealed: p.mayorRevealed, deathRound: p.deathRound };
    });
    const v = {
      phase: this.phase, round: this.round, endsAt: this.endsAt, paused: this.paused,
      remaining: this.paused ? this.pauseRemaining : (this.endsAt ? Math.max(0, this.endsAt - Date.now()) : 0),
      players, log: this.log.slice(-60), winner: this.winner,
      marks: [...this.marks].map(([k, kind]) => { const [from, to] = k.split('>'); return { from, to, kind }; }),
      lastVerdict: this.phase === 'verdict' ? this.lastVerdict : null,
      lastNight: ['dawn', 'discussion'].includes(this.phase) ? this.lastNight : null,
    };
    if (this.phase === 'voting' || this.phase === 'verdict') {
      v.votes = [...this.votes].map(([from, to]) => ({ from, to }));
      v.tally = this.tally();
      v.revoteCandidates = this.revoteCandidates;
    }
    if (me) {
      const mine = { role: me.role, alive: me.alive };
      if (me.role === 'mafia') mine.team = [...this.players.values()].filter(p => p.role === 'mafia').map(p => p.id);
      if (me.role === 'detective') mine.investigations = me.investigations;
      if (me.role === 'doctor') { mine.lastProtect = me.lastProtect; mine.selfSaveUsed = me.selfSaveUsed; }
      if (me.role === 'sniper') mine.bullets = me.bullets;
      if (me.role === 'bodyguard') mine.lastGuard = me.lastGuard;
      if (this.phase === 'night' && me.alive) {
        mine.nightOptions = this.nightOptions(id);
        const n = this.night;
        if (me.role === 'mafia') { mine.mafiaVotes = [...n.mafiaVotes].map(([from, to]) => ({ from, to })); mine.myAction = n.mafiaVotes.get(id) || null; }
        else if (me.role === 'doctor') mine.myAction = n.save || null;
        else if (me.role === 'detective') mine.myAction = n.investigate || null;
        else if (me.role === 'sniper') mine.myAction = n.shoot || null;
        else if (me.role === 'bodyguard') mine.myAction = n.guard || null;
      }
      if (this.phase === 'voting') { mine.voteOptions = this.voteOptions(id); mine.myVote = this.votes.get(id) || null; }
      v.me = mine;
    }
    return v;
  }

  // سياسة الصوت: لمن يُرسل كل لاعب صوته
  voicePolicy(id) {
    const me = this.p(id);
    const all = [...this.players.values()];
    if (!me) return { canSpeak: true, sendTo: '*' };
    if (['setup', 'ended', 'reveal'].includes(this.phase)) return { canSpeak: true, sendTo: '*' };
    if (!me.alive) {
      const dead = all.filter(p => !p.alive && p.id !== id).map(p => p.id);
      return { canSpeak: this.settings.deadCanTalk && dead.length > 0, sendTo: this.settings.deadCanTalk ? dead : [], dead: true };
    }
    if (this.phase === 'night') {
      if (me.role === 'mafia' && this.settings.mafiaNightVoice) {
        const mates = all.filter(p => p.alive && p.role === 'mafia' && p.id !== id).map(p => p.id);
        return { canSpeak: mates.length > 0, sendTo: mates, night: true };
      }
      return { canSpeak: false, sendTo: [], night: true };
    }
    // النهار: الأحياء يتحدثون للجميع (الأموات يسمعون فقط)
    return { canSpeak: true, sendTo: all.filter(p => p.id !== id).map(p => p.id) };
  }
}

module.exports = { Game, DEFAULT_SETTINGS, sanitizeSettings, ROLES, shuffle, rnd };
