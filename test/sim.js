'use strict';
// محاكاة ألعاب كاملة بالبوتات فقط + فحص تسرب الأدوار
const { Game, sanitizeSettings } = require('../game/engine');
const { BotManager } = require('../game/bots');
const assert = require('assert');

function runGame(n, difficulty, rolesOn, tieRule) {
  return new Promise((resolve, reject) => {
    const roster = Array.from({ length: n }, (_, i) => ({ id: 'b' + i, name: 'بوت' + i, isBot: true, difficulty: Array.isArray(difficulty) ? difficulty[i % difficulty.length] : difficulty }));
    const settings = sanitizeSettings({ mafiaCount: n >= 9 ? 3 : 2, roles: rolesOn, tieRule });
    let bots;
    const phases = [];
    const g = new Game(settings, roster, {
      onPhase: ph => {
        phases.push(ph);
        // فحص التسرب في كل مرحلة
        for (const p of roster) {
          const v = g.viewFor(p.id);
          const meRole = g.p(p.id).role;
          for (const q of v.players) {
            if (q.id === p.id || !q.role || g.phase === 'ended') continue;
            const real = g.p(q.id);
            const legit = (!real.alive && settings.revealRoleOnDeath) || (meRole === 'mafia' && real.role === 'mafia') || real.mayorRevealed;
            if (!legit) return reject(new Error(`تسرب دور: ${p.id} يرى دور ${q.id}`));
          }
          if (meRole !== 'mafia' && v.me.mafiaVotes) return reject(new Error('تسرب أصوات المافيا'));
        }
        bots.onPhase(ph);
        if (ph === 'ended') { bots.destroy(); resolve({ winner: g.winner.team, rounds: g.round, phases }); }
      },
    }, { timeScale: 0.004 });
    bots = new BotManager(g, roster);
    g.start();
    setTimeout(() => { bots.destroy(); g.destroy(); reject(new Error('لعبة لم تنتهِ: ' + g.phase + ' r' + g.round)); }, 60000);
  });
}

(async () => {
  const allRoles = { doctor: true, detective: true, bodyguard: true, sniper: true, mayor: true, joker: true };
  const configs = [
    [5, 'easy', { doctor: true, detective: true }, 'none'],
    [7, 'medium', allRoles, 'random'],
    [10, 'hard', allRoles, 'revote'],
    [15, 'expert', allRoles, 'none'],
    [8, ['easy', 'medium', 'hard', 'expert'], allRoles, 'revote'],
  ];
  const stats = {};
  let games = 0;
  for (const [n, d, r, t] of configs) {
    const key = `${n}p-${Array.isArray(d) ? 'mixed' : d}`;
    stats[key] = { town: 0, mafia: 0, joker: 0, rounds: 0 };
    const batch = await Promise.all(Array.from({ length: 12 }, () => runGame(n, d, r, t)));
    for (const res of batch) { stats[key][res.winner]++; stats[key].rounds += res.rounds; games++; }
    stats[key].rounds = +(stats[key].rounds / batch.length).toFixed(1);
  }
  console.table(stats);
  console.log('✅ اكتملت', games, 'لعبة بدون أخطاء أو تسرب أدوار');
  process.exit(0);
})().catch(e => { console.error('❌', e); process.exit(1); });
