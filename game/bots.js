'use strict';
// ذكاء البوتات: لا تتكلم ولا ترسل رسائل — تحلل الأحداث العامة وتتخذ قرارات داخل اللعبة فقط.
// كل بوت يرى فقط ما يراه لاعب بنفس دوره: game.viewFor(botId) + السجل العام game.history.
const crypto = require('crypto');

const LEVELS = {
  easy:   { noise: 0.9, depth: 1, logic: 0.45, markRate: 0.35, sniperBar: 99, mistakes: 0.30, deception: 0.0 },
  medium: { noise: 0.45, depth: 2, logic: 0.75, markRate: 0.55, sniperBar: 3.2, mistakes: 0.12, deception: 0.3 },
  hard:   { noise: 0.22, depth: 4, logic: 1.0, markRate: 0.7, sniperBar: 2.4, mistakes: 0.04, deception: 0.6 },
  expert: { noise: 0.1, depth: 99, logic: 1.15, markRate: 0.8, sniperBar: 2.0, mistakes: 0.0, deception: 0.9 },
};
const PERSONAS = {
  analyst:    { crowd: 0.15, aggression: 0.4, stubborn: 0.7, revenge: 0.1 },
  aggressive: { crowd: 0.1,  aggression: 0.9, stubborn: 0.5, revenge: 0.5 },
  cautious:   { crowd: 0.3,  aggression: 0.2, stubborn: 0.5, revenge: 0.1 },
  follower:   { crowd: 0.7,  aggression: 0.3, stubborn: 0.2, revenge: 0.2 },
  contrarian: { crowd: -0.3, aggression: 0.6, stubborn: 0.8, revenge: 0.3 },
};
const PERSONA_KEYS = Object.keys(PERSONAS);
const UNIQUE_TOWN = ['doctor', 'detective', 'sniper', 'bodyguard', 'mayor'];

function hashNoise(...parts) {
  // ضجيج ثابت لكل (بوت، هدف، جولة) حتى لا يتقلب القرار كل ثانية
  const h = crypto.createHash('sha1').update(parts.join('|')).digest();
  const u1 = (h.readUInt32BE(0) + 1) / 4294967297, u2 = (h.readUInt32BE(4) + 1) / 4294967297;
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}
function pick(arr) { return arr[crypto.randomInt(arr.length)]; }
function chance(p) { return Math.random() < p; }
function argmax(entries) { let best = null; for (const e of entries) if (!best || e[1] > best[1]) best = e; return best; }

class Brain {
  constructor(id, difficulty, seed) {
    this.id = id;
    this.level = LEVELS[difficulty] || LEVELS.medium;
    this.difficulty = difficulty;
    this.personaName = PERSONA_KEYS[crypto.randomInt(PERSONA_KEYS.length)];
    this.persona = PERSONAS[this.personaName];
    this.seed = seed;
    this.memory = new Map(); // ذاكرة الشك عبر الجولات
  }
}

class BotManager {
  constructor(game, bots) {
    this.game = game;
    this.brains = new Map();
    const seed = crypto.randomBytes(6).toString('hex');
    for (const b of bots) this.brains.set(b.id, new Brain(b.id, b.difficulty || 'medium', seed));
    this.timers = new Set();
    this.mafiaPlan = null; // تنسيق سري بين بوتات المافيا
    this.dead = false;
  }
  destroy() { this.dead = true; for (const t of this.timers) clearTimeout(t); this.timers.clear(); }
  later(fraction, fn) {
    const g = this.game;
    const remaining = Math.max(200, (g.endsAt || Date.now()) - Date.now());
    const ms = Math.max(30, remaining * fraction);
    const t = setTimeout(() => { this.timers.delete(t); if (!this.dead && !g.paused) { try { fn(); } catch (e) { console.error('bot error', e); } } else if (!this.dead && g.paused) this.retry(fn); }, ms);
    this.timers.add(t);
  }
  retry(fn) { const t = setTimeout(() => { this.timers.delete(t); if (this.dead) return; if (this.game.paused) return this.retry(fn); try { fn(); } catch (e) { console.error(e); } }, 500); this.timers.add(t); }

  onPhase(phase) {
    if (this.dead) return;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    const g = this.game;
    const bots = [...this.brains.keys()].filter(id => g.p(id) && g.p(id).alive);
    if (phase === 'night') {
      this.mafiaPlan = null;
      for (const id of bots) this.later(0.15 + Math.random() * 0.45, () => this.actNight(id));
    } else if (phase === 'discussion') {
      for (const id of bots) {
        this.later(0.1 + Math.random() * 0.35, () => this.actDiscussion(id, 1));
        this.later(0.5 + Math.random() * 0.35, () => this.actDiscussion(id, 2));
      }
    } else if (phase === 'voting') {
      for (const id of bots) {
        this.later(0.15 + Math.random() * 0.45, () => this.actVote(id, false));
        this.later(0.72 + Math.random() * 0.12, () => this.actVote(id, true));
      }
    } else if (phase === 'dawn' || phase === 'reveal') {
      for (const id of bots) this.later(0.6, () => this.maybeRevealMayor(id));
    }
  }

  // ---------- المعرفة ----------
  // ما يعرفه البوت عن أدوار الآخرين (مسموح له فقط)
  knowledge(id) {
    const g = this.game;
    const view = g.viewFor(id);
    const known = new Map(); // id -> 'mafia' | 'town' | 'joker'
    for (const p of view.players) {
      if (p.id === id) continue;
      if (p.role === 'mafia') known.set(p.id, 'mafia');
      else if (p.role === 'joker') known.set(p.id, 'joker');
      else if (p.role) known.set(p.id, 'town');
    }
    if (view.me.investigations) for (const x of view.me.investigations) known.set(x.target, x.isMafia ? 'mafia' : 'notmafia');
    return { view, known };
  }

  // درجة الشك لكل لاعب حي من وجهة نظر البوت (من منظور "مواطن" إن كان asTown=true)
  suspicion(id, asTown = false) {
    const g = this.game;
    const brain = this.brains.get(id);
    const L = brain.level, P = brain.persona;
    const { view, known: realKnown } = this.knowledge(id);
    const myRole = view.me.role;
    // المافيا عند محاكاة تفكير المدينة لا تستخدم معرفتها السرية
    const known = new Map();
    for (const [k, v] of realKnown) {
      const p = view.players.find(x => x.id === k);
      if (asTown && myRole === 'mafia' && v === 'mafia' && p && p.alive) continue;
      known.set(k, v);
    }
    const isTownKnown = x => ['town', 'notmafia'].includes(known.get(x));
    const isMafiaKnown = x => known.get(x) === 'mafia';
    const alive = view.players.filter(p => p.alive && p.id !== id).map(p => p.id);
    const s = new Map(alive.map(x => [x, 0]));
    const add = (x, v) => { if (s.has(x)) s.set(x, s.get(x) + v * L.logic); };
    const rounds = g.history.rounds.slice(-L.depth);
    const voteHistory = new Map(); // من -> قائمة أهداف عبر الجولات

    for (const r of rounds) {
      const firstVotes = new Map();
      for (const v of r.votes) {
        if (!voteHistory.has(v.from)) voteHistory.set(v.from, []);
        voteHistory.get(v.from).push(v.to);
        firstVotes.set(v.from, v.to);
        if (v.to === 'skip') { add(v.from, 0.12); continue; }
        if (isTownKnown(v.to)) add(v.from, 0.55);
        if (isMafiaKnown(v.to)) add(v.from, -0.7);
        if (v.to === id && !asTown) add(v.from, 0.35 * P.revenge);
      }
      // تغيير الصوت المفاجئ
      for (const c of r.voteChanges) {
        add(c.from, 0.12);
        if (r.eliminated && c.to === r.eliminated.id && r.eliminated.role && r.eliminated.role !== 'mafia') add(c.from, 0.3);
      }
      // الاتهامات والثقة مقارنة بالأفعال
      for (const m of r.marks) {
        if (m.kind === 'accuse') {
          if (isMafiaKnown(m.to)) add(m.from, -0.6);
          if (isTownKnown(m.to)) add(m.from, 0.4);
          const voted = firstVotes.get(m.from);
          if (voted && voted !== m.to && voted !== 'skip' && s.has(m.to)) add(m.from, 0.25); // تناقض: اتهم شخصاً وصوّت لغيره
          if (m.to === id && !asTown) add(m.from, 0.3 * P.revenge);
        } else {
          if (isMafiaKnown(m.to)) add(m.from, 1.0);
          if (isTownKnown(m.to)) add(m.from, -0.1);
          if (firstVotes.get(m.from) === m.to) add(m.from, 0.35); // وثق به ثم صوّت ضده
        }
      }
      // ضحايا الليل كانوا يشكون بمن؟ (المافيا تقتل من يقترب منها)
      for (const d of r.deaths) {
        const prev = g.history.rounds.find(x => x.n === r.n - 1);
        if (prev) for (const m of prev.marks) if (m.from === d.id && m.kind === 'accuse') add(m.to, 0.25);
      }
    }
    // نمط تصويت ثابت ثم تغير مفاجئ
    for (const [from, list] of voteHistory) {
      if (list.length >= 3) {
        const a = list[list.length - 3], b = list[list.length - 2], c = list[list.length - 1];
        if (a === b && c !== b && s.has(b)) add(from, 0.2);
      }
    }
    // ادعاءات الأدوار والتناقضات
    const claims = new Map();
    for (const p of view.players) if (p.claim && p.alive) { if (!claims.has(p.claim)) claims.set(p.claim, []); claims.get(p.claim).push(p.id); }
    for (const [role, ids] of claims) {
      if (!UNIQUE_TOWN.includes(role)) continue;
      const deadWithRole = view.players.some(p => !p.alive && p.role === role);
      for (const x of ids) {
        if (x === id) continue;
        if (!asTown && myRole === role) add(x, 3.0); // أنا صاحب الدور الحقيقي — هذا كاذب
        else if (deadWithRole) add(x, 2.0);
        else if (ids.length > 1) add(x, 0.5);
        else add(x, -0.35); // ادعاء غير متنازع عليه يمنح بعض الثقة
      }
    }
    // الاتهامات الحالية (تأثير الجماعة)
    const accusedNow = new Map();
    for (const m of view.marks) if (m.kind === 'accuse') accusedNow.set(m.to, (accusedNow.get(m.to) || 0) + 1);
    for (const [x, n] of accusedNow) add(x, 0.15 * n * (1 + P.crowd));
    // معرفة مؤكدة
    for (const x of alive) {
      if (isMafiaKnown(x)) s.set(x, s.get(x) + 10);
      if (isTownKnown(x)) s.set(x, s.get(x) - 10);
      const p = view.players.find(q => q.id === x);
      if (p && p.mayorRevealed) s.set(x, s.get(x) - 8);
    }
    // الذاكرة: دمج الشك السابق حتى لا تبدأ كل جولة من الصفر
    const memKey = asTown ? 'town' : 'self';
    const prev = brain.memory.get(memKey) || new Map();
    const out = new Map();
    for (const [x, v] of s) {
      const noise = hashNoise(brain.seed, id, x, g.round, memKey) * L.noise;
      const blended = 0.65 * (v + noise) + 0.35 * (prev.get(x) || 0);
      out.set(x, blended);
    }
    brain.memory.set(memKey, out);
    return out;
  }

  // ---------- الليل ----------
  actNight(id) {
    const g = this.game;
    const view = g.viewFor(id);
    const opt = view.me.nightOptions;
    if (!opt || !opt.targets.length) { if (opt && opt.canPass) this.game.nightAction(id, 'pass'); return; }
    const brain = this.brains.get(id);
    const L = brain.level;
    let target = null;
    if (opt.action === 'kill') target = this.mafiaKillTarget(id, opt.targets, view);
    else if (opt.action === 'investigate') {
      const s = this.suspicion(id);
      const cands = opt.targets.map(t => [t, (s.get(t) || 0)]);
      target = chance(L.mistakes) ? pick(opt.targets) : argmax(cands)[0];
    } else if (opt.action === 'save' || opt.action === 'guard') target = this.protectTarget(id, opt, view);
    else if (opt.action === 'shoot') {
      const s = this.suspicion(id);
      const ranked = opt.targets.map(t => [t, s.get(t) || 0]).sort((a, b) => b[1] - a[1]);
      const gap = ranked.length > 1 ? ranked[0][1] - ranked[1][1] : ranked[0][1];
      const aliveN = view.players.filter(p => p.alive).length;
      const urgency = aliveN <= 5 ? 0.6 : 0; // في نهاية اللعبة يصبح أكثر جرأة
      target = ranked.length && ranked[0][1] >= L.sniperBar - urgency && gap >= 0.6 ? ranked[0][0] : 'pass';
      if (brain.difficulty === 'easy' && chance(0.15)) target = pick(opt.targets);
    }
    if (!target) target = opt.canPass ? 'pass' : pick(opt.targets);
    g.nightAction(id, target);
  }

  mafiaKillTarget(id, targets, view) {
    const g = this.game;
    const brain = this.brains.get(id);
    // إن اختار زميل بشري هدفاً، البوتات الذكية تتعاون معه
    const humanPick = (view.me.mafiaVotes || []).find(v => !this.brains.has(v.from));
    if (humanPick && targets.includes(humanPick.to) && brain.difficulty !== 'easy') return humanPick.to;
    if (this.mafiaPlan && targets.includes(this.mafiaPlan)) return this.mafiaPlan;
    // تقييم استراتيجي للأهداف
    const townView = this.suspicion(id, true); // من تشك فيه المدينة — نتركه كبش فداء
    const team = new Set(view.me.team || []);
    const score = new Map(targets.map(t => [t, 0]));
    const add = (t, v) => { if (score.has(t)) score.set(t, score.get(t) + v); };
    for (const p of view.players) {
      if (!p.alive || !score.has(p.id)) continue;
      if (p.claim === 'detective') add(p.id, 3.2);
      if (p.claim === 'doctor') add(p.id, 2.4);
      if (p.claim === 'bodyguard') add(p.id, 1.6);
      if (p.claim === 'sniper') add(p.id, 2.2);
      if (p.mayorRevealed) add(p.id, 2.6);
    }
    for (const r of g.history.rounds.slice(-3)) {
      for (const m of r.marks) if (m.kind === 'accuse' && team.has(m.to)) add(m.from, 1.3);
      for (const v of r.votes) if (team.has(v.to)) add(v.from, 0.8);
      if (r.eliminated && r.eliminated.role && r.eliminated.role !== 'mafia') for (const v of r.votes) if (v.to === r.eliminated.id) add(v.from, -0.2);
    }
    for (const [t, v] of townView) if (score.has(t)) add(t, -0.45 * Math.max(0, v)); // المشتبه بهم مفيدون لنا أحياء
    for (const t of targets) add(t, hashNoise(brain.seed, 'kill', t, g.round) * brain.level.noise);
    const best = argmax([...score]);
    this.mafiaPlan = best ? best[0] : pick(targets);
    return this.mafiaPlan;
  }

  protectTarget(id, opt, view) {
    const g = this.game;
    const brain = this.brains.get(id);
    const s = this.suspicion(id);
    const score = new Map(opt.targets.map(t => [t, 0]));
    const add = (t, v) => { if (score.has(t)) score.set(t, score.get(t) + v); };
    for (const p of view.players) {
      if (!p.alive) continue;
      if (p.claim === 'detective') add(p.id, 3);
      if (p.mayorRevealed) add(p.id, 2.2);
      if (p.claim === 'doctor' && p.id !== id) add(p.id, 1);
    }
    // من يقترب من كشف المافيا معرض للقتل
    const last = g.history.rounds[g.history.rounds.length - 1];
    if (last) for (const m of last.marks) if (m.kind === 'accuse' && (s.get(m.to) || 0) > 0.8) add(m.from, 1.1);
    for (const t of opt.targets) add(t, -0.6 * Math.max(0, s.get(t) || 0)); // لا تحمِ المشتبه بهم
    if (score.has(id)) add(id, 1.2 + (view.players.filter(p => p.alive).length <= 5 ? 1 : 0));
    for (const t of opt.targets) add(t, hashNoise(brain.seed, 'save', t, g.round) * (0.4 + brain.level.noise));
    if (chance(brain.level.mistakes)) return pick(opt.targets);
    return argmax([...score])[0];
  }

  // ---------- النهار: إشارات بدون كلام ----------
  actDiscussion(id, wave) {
    const g = this.game;
    if (!['discussion', 'voting'].includes(g.phase)) return;
    const me = g.p(id);
    if (!me || !me.alive) return;
    const brain = this.brains.get(id);
    const L = brain.level, P = brain.persona;
    const view = g.viewFor(id);
    const role = view.me.role;

    if (role === 'joker') return this.jokerDay(id, view, wave);

    if (role === 'mafia') {
      const town = this.suspicion(id, true);
      const team = new Set(view.me.team);
      const cands = [...town].filter(([t]) => !team.has(t)).sort((a, b) => b[1] - a[1]);
      // الدفاع عن النفس: إن اتهمه أحد، يرد باتهامه (بلا كلام)
      const accuser = view.marks.find(m => m.kind === 'accuse' && m.to === id && !team.has(m.from));
      if (accuser && chance(0.5 + P.aggression * 0.4)) return g.mark(id, accuser.from, 'accuse');
      // ادعاء مضاد ضد محقق يكشف المافيا
      const det = view.players.find(p => p.alive && p.claim === 'detective' && !team.has(p.id));
      const detAccusesTeam = det && view.marks.some(m => m.from === det.id && m.kind === 'accuse' && team.has(m.to));
      if (det && detAccusesTeam && wave === 1 && chance(L.deception * 0.7) && !me.claim) {
        g.claim(id, 'detective');
        return g.mark(id, det.id, 'accuse');
      }
      if (cands.length && chance(L.markRate * (0.5 + P.aggression))) g.mark(id, cands[0][0], 'accuse');
      return;
    }

    // مواطنون (بما فيهم الأدوار الخاصة)
    const s = this.suspicion(id);
    const ranked = [...s].sort((a, b) => b[1] - a[1]);
    if (role === 'detective') {
      const found = (view.me.investigations || []).filter(x => x.isMafia && g.p(x.target).alive);
      if (found.length) {
        // المحقق الذكي يكشف نفسه عندما يجد مافيا
        if (brain.difficulty !== 'easy' && !me.claim && chance(0.55 + L.deception * 0.3)) g.claim(id, 'detective');
        return g.mark(id, found[0].target, 'accuse');
      }
      const cleared = (view.me.investigations || []).filter(x => !x.isMafia && g.p(x.target).alive);
      if (cleared.length && wave === 2 && chance(0.5)) g.mark(id, cleared[0].target, 'trust');
    }
    if (role === 'doctor' || role === 'bodyguard') {
      // إن ادّعى أحد دوره كذباً — يكشفه
      const fake = view.players.find(p => p.alive && p.id !== id && p.claim === role);
      if (fake && brain.difficulty !== 'easy') { if (!me.claim) g.claim(id, role); return g.mark(id, fake.id, 'accuse'); }
    }
    if (!ranked.length) return;
    const [top, topS] = ranked[0];
    if (topS > 0.35 && chance(L.markRate * (0.6 + P.aggression))) g.mark(id, top, 'accuse');
    else if (wave === 2 && chance(0.25)) {
      const low = ranked[ranked.length - 1];
      if (low[1] < -0.5) g.mark(id, low[0], 'trust');
    }
  }

  jokerDay(id, view, wave) {
    const g = this.game;
    const brain = this.brains.get(id);
    // الجوكر يريد أن يبدو مريباً بشكل غير فاضح
    const others = view.players.filter(p => p.alive && p.id !== id);
    if (wave === 1 && brain.difficulty !== 'easy' && chance(0.1 + brain.level.deception * 0.12) && !g.p(id).claim) {
      const contested = others.find(p => p.claim && ['detective', 'doctor'].includes(p.claim));
      g.claim(id, contested ? contested.claim : pick(['detective', 'doctor', 'bodyguard']));
    }
    const victim = pick(others);
    if (victim && chance(0.55)) g.mark(id, victim.id, chance(0.7) ? 'accuse' : 'trust');
  }

  maybeRevealMayor(id) {
    const g = this.game;
    const me = g.p(id);
    if (!me || !me.alive || me.role !== 'mayor' || me.mayorRevealed) return;
    const brain = this.brains.get(id);
    const aliveN = g.alive.length;
    if (g.round >= 2 && (aliveN <= 6 || chance(0.25 + brain.level.deception * 0.2))) g.revealMayor(id);
  }

  // ---------- التصويت ----------
  actVote(id, second) {
    const g = this.game;
    if (g.phase !== 'voting') return;
    const view = g.viewFor(id);
    const opts = view.me.voteOptions;
    if (!opts || !opts.length) return;
    const brain = this.brains.get(id);
    const L = brain.level, P = brain.persona;
    const role = view.me.role;
    if (role === 'mayor' && !g.p(id).mayorRevealed && g.alive.length <= 6) g.revealMayor(id);
    const tally = view.tally || {};
    const current = view.me.myVote;
    let target;

    if (role === 'mafia') {
      const team = new Set(view.me.team);
      const town = this.suspicion(id, true);
      const cand = opts.filter(t => !team.has(t));
      // هل زميل في خطر لا مفر منه؟ (خبير: يضحي به لكسب الثقة)
      const topEntry = argmax(Object.entries(tally).filter(([k]) => k !== 'skip'));
      const aliveN = g.alive.length;
      if (topEntry && team.has(topEntry[0]) && topEntry[1] >= Math.ceil(aliveN / 2) && chance(L.deception * 0.8) && opts.includes(topEntry[0])) target = topEntry[0];
      else {
        const score = cand.map(t => [t, (town.get(t) || 0) + 0.5 * (tally[t] || 0)]);
        // تنسيق: بوتات المافيا تركز على هدف واحد
        if (this.mafiaDayTarget && cand.includes(this.mafiaDayTarget) && g.round === this.mafiaDayRound) target = this.mafiaDayTarget;
        else { target = score.length ? argmax(score)[0] : 'skip'; this.mafiaDayTarget = target; this.mafiaDayRound = g.round; }
      }
    } else if (role === 'joker') {
      // يصوت بشكل غريب: ضد الأقل اشتباهاً أحياناً
      target = chance(0.5) ? pick(opts) : (current || pick(opts));
    } else {
      const s = this.suspicion(id);
      const score = opts.map(t => [t, (s.get(t) || 0) + P.crowd * 0.45 * (tally[t] || 0)]);
      const best = argmax(score);
      if (role === 'detective') {
        const found = (view.me.investigations || []).find(x => x.isMafia && opts.includes(x.target));
        if (found) best[0] = found.target, best[1] = 99;
      }
      const early = g.round <= 1 && brain.difficulty !== 'easy';
      if (best && best[1] < -0.2 && early && chance(0.4)) target = 'skip';
      else target = best ? best[0] : 'skip';
      if (chance(L.mistakes)) target = pick(opts);
      // العناد: لا يغير صوته إلا إن تغير التقييم بوضوح
      if (second && current && current !== 'skip' && current !== target && opts.includes(current)) {
        const curS = (score.find(x => x[0] === current) || [0, -9])[1];
        if (best && best[1] - curS < 0.6 * P.stubborn) target = current;
      }
    }
    if (target && target !== current) g.vote(id, target);
  }
}

module.exports = { BotManager, LEVELS, PERSONAS };
