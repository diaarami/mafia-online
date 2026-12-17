'use strict';
(() => {
// ================= أدوات =================
const $ = (s, r = document) => r.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
};

function setHTML(el, html) { if (el && el._h !== html) { el._h = html; el.innerHTML = html; } }
// تحديث البطاقات المتغيرة فقط حتى لا تضيع لمسة اللاعب أثناء التحديثات
function patchList(el, items) {
  const kids = [...el.children];
  items.forEach(([key, html], i) => {
    let node = kids[i];
    if (node && node.dataset.key === key && node._h === html) return;
    const t = document.createElement('template'); t.innerHTML = html.trim();
    const fresh = t.content.firstElementChild; fresh.dataset.key = key; fresh._h = html;
    if (node) el.replaceChild(fresh, node); else el.appendChild(fresh);
  });
  while (el.children.length > items.length) el.lastElementChild.remove();
}
// ================= أيقونات =================
const IC = {
  mafia: '<svg viewBox="0 0 64 64" class="ri"><path fill="currentColor" d="M10 40c0-3 5-5 10-6l3-15c1-5 5-7 9-7s8 2 9 7l3 15c5 1 10 3 10 6 0 4-10 7-22 7S10 44 10 40z"/><path fill="#000" opacity=".35" d="M20 34c3 2 7 3 12 3s9-1 12-3l1 4c-3 2-8 3-13 3s-10-1-13-3z"/></svg>',
  doctor: '<svg viewBox="0 0 64 64" class="ri"><rect x="8" y="8" width="48" height="48" rx="14" fill="currentColor" opacity=".18"/><path fill="currentColor" d="M26 14h12v12h12v12H38v12H26V38H14V26h12z"/></svg>',
  detective: '<svg viewBox="0 0 64 64" class="ri"><circle cx="27" cy="27" r="15" fill="none" stroke="currentColor" stroke-width="6"/><path stroke="currentColor" stroke-width="8" stroke-linecap="round" d="M38 38l14 14"/></svg>',
  citizen: '<svg viewBox="0 0 64 64" class="ri"><circle cx="32" cy="22" r="11" fill="currentColor"/><path fill="currentColor" d="M12 54c0-11 9-18 20-18s20 7 20 18z"/></svg>',
  sniper: '<svg viewBox="0 0 64 64" class="ri"><circle cx="32" cy="32" r="20" fill="none" stroke="currentColor" stroke-width="5"/><circle cx="32" cy="32" r="5" fill="currentColor"/><path stroke="currentColor" stroke-width="5" d="M32 4v14M32 46v14M4 32h14M46 32h14"/></svg>',
  mayor: '<svg viewBox="0 0 64 64" class="ri"><path fill="currentColor" opacity=".5" d="M22 4h8l2 14-6 4zM42 4h-8l-2 14 6 4z"/><circle cx="32" cy="40" r="18" fill="currentColor"/><path fill="#000" opacity=".35" d="M32 28l3.5 7.5 8 1-6 5.5 1.6 8L32 46l-7 4 1.5-8-6-5.5 8-1z"/></svg>',
  bodyguard: '<svg viewBox="0 0 64 64" class="ri"><path fill="currentColor" d="M32 6l22 8v16c0 14-9 24-22 28C19 54 10 44 10 30V14z"/><path fill="#000" opacity=".3" d="M32 14v36c-9-3-15-10-15-20V19z"/></svg>',
  joker: '<svg viewBox="0 0 64 64" class="ri"><path fill="currentColor" d="M8 14c8 2 14 2 24 2s16 0 24-2c0 20-6 36-24 36S8 34 8 14z"/><path fill="#000" opacity=".45" d="M18 24c3-2 7-2 10 1-3 3-7 3-10-1zm28 0c-3-2-7-2-10 1 3 3 7 3 10-1zM20 36c6 6 18 6 24 0-3 7-21 7-24 0z"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  micOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M3 3l18 18"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  head: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="5" height="7" rx="2"/><rect x="16" y="14" width="5" height="7" rx="2"/></svg>',
  headOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="5" height="7" rx="2"/><rect x="16" y="14" width="5" height="7" rx="2"/><path d="M3 3l18 18"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3.2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/></svg>',
  bot: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="8" width="14" height="11" rx="3"/><circle cx="9.5" cy="13" r="1.6" fill="#000"/><circle cx="14.5" cy="13" r="1.6" fill="#000"/><rect x="11" y="3" width="2" height="5"/></svg>',
  crown: '<svg viewBox="0 0 24 24" fill="#e8c46a"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/></svg>',
};
const LOGO = '<svg viewBox="0 0 120 120"><defs><radialGradient id="lg" cx="50%" cy="30%"><stop offset="0" stop-color="#ff5a6e"/><stop offset="1" stop-color="#8a0f22"/></radialGradient></defs><circle cx="60" cy="60" r="56" fill="#140b10" stroke="#e8c46a" stroke-width="3"/><path fill="url(#lg)" d="M22 72c0-5 9-9 18-10l5-26c2-9 9-12 15-12s13 3 15 12l5 26c9 1 18 5 18 10 0 7-17 12-38 12s-38-5-38-12z"/><path fill="#000" opacity=".4" d="M38 62c6 4 13 5 22 5s16-1 22-5l2 6c-6 4-14 6-24 6s-18-2-24-6z"/><circle cx="60" cy="96" r="4" fill="#e8c46a"/></svg>';

const ROLE = {
  mafia: { name: 'المافيا', team: 'mafia', color: '#ff5a6e', desc: 'كل ليلة تختار أنت وزملاؤك ضحية سراً. في النهار تظاهر بالبراءة. تفوزون عندما يتساوى عددكم مع البقية.' },
  doctor: { name: 'الدكتور', team: 'town', color: '#6fe0b0', desc: 'كل ليلة اختر لاعباً لتحميه من القتل. لا يمكنك حماية نفس الشخص ليلتين متتاليتين، ونفسك مرة واحدة فقط.' },
  detective: { name: 'المحقق', team: 'town', color: '#7fb6ff', desc: 'كل ليلة تحقق من لاعب لتعرف إن كان من المافيا. استخدم معلوماتك بذكاء دون أن تكشف نفسك مبكراً.' },
  citizen: { name: 'المواطن', team: 'town', color: '#e7dccf', desc: 'لا قدرات ليلية، لكن صوتك ونقاشك هما السلاح. اكشف المافيا وصوّت ضدها.' },
  sniper: { name: 'القناص', team: 'town', color: '#ffb35a', desc: 'لديك رصاصة واحدة طوال اللعبة تطلقها ليلاً. إن أصبت بريئاً تموت أنت أيضاً من الندم!' },
  mayor: { name: 'العمدة', team: 'town', color: '#e8c46a', desc: 'مواطن مهم. يمكنك كشف نفسك في النهار ليُحسب صوتك بصوتين — لكنك ستصبح هدفاً للمافيا.' },
  bodyguard: { name: 'الحارس الشخصي', team: 'town', color: '#8fd0ff', desc: 'كل ليلة احرس لاعباً. إن هاجمته المافيا تموت أنت بدلاً منه.' },
  joker: { name: 'الجوكر', team: 'joker', color: '#c79bff', desc: 'لا تنتمي لأي فريق. تفوز وحدك إذا نجحت في إقناع المدينة بإقصائك بالتصويت.' },
};
const DIFF = { easy: 'سهل', medium: 'متوسط', hard: 'صعب', expert: 'خبير' };
const PHASE = {
  reveal: ['كشف الأدوار', 'تعرّف على دورك السري'],
  night: ['الليل', 'المدينة نائمة... أصحاب الأدوار يتحركون'],
  dawn: ['الفجر', 'ماذا حدث في الليل؟'],
  discussion: ['النقاش', 'تكلّموا — من هو المافيا؟'],
  voting: ['التصويت', 'اختر من تشك فيه'],
  verdict: ['الحكم', 'نتيجة التصويت'],
  ended: ['انتهت اللعبة', ''],
};
const ACTION_TEXT = {
  kill: ['اختاروا الضحية', 'اضغط على لاعب لتصوّت على قتله. زملاؤك يرون اختيارك. المايك مفتوح بينكم فقط.'],
  save: ['من تحمي الليلة؟', 'اضغط على لاعب لتحميه من القتل.'],
  investigate: ['من تحقق منه؟', 'اضغط على لاعب لتعرف حقيقته عند الفجر.'],
  shoot: ['هل تطلق رصاصتك؟', 'رصاصة واحدة فقط. إن أصبت بريئاً تموت معه.'],
  guard: ['من تحرس؟', 'إن هاجمته المافيا تموت أنت بدلاً منه.'],
};

// ================= الحالة =================
const S = {
  ws: null, open: false, retry: 0, queue: [], state: null, prevPhase: null, endLocal: 0, totalMs: 1,
  session: store.get('mafia.session'), name: store.get('mafia.name') || '', screen: null, sheet: null,
  roleSeenFor: null, connLost: false,
};
const urlCode = (location.pathname.match(/^\/r\/([A-Za-z0-9]{4,8})/) || [])[1];

const voice = new Voice((to, data) => send('rtc', { to, data }), what => { if (what === 'speaking') paintSpeaking(); else renderVoice(); });

// ================= الاتصال =================
function connect() {
  const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  S.ws = ws;
  ws.onopen = () => {
    S.open = true; S.retry = 0; setConn(false);
    const sess = S.session;
    if (sess && (!urlCode || urlCode.toUpperCase() === sess.code)) ws.send(JSON.stringify({ t: 'rejoin', code: sess.code, token: sess.token }));
    for (const m of S.queue.splice(0)) ws.send(m);
  };
  ws.onmessage = e => { let d; try { d = JSON.parse(e.data); } catch (x) { return; } onMsg(d); };
  ws.onclose = () => {
    S.open = false;
    if (S.state) setConn(true);
    const delay = Math.min(8000, 500 * 2 ** S.retry++);
    setTimeout(connect, delay);
  };
}
function send(t, data = {}) {
  const m = JSON.stringify({ t, ...data });
  if (S.open && S.ws.readyState === 1) S.ws.send(m); else if (t !== 'rtc') S.queue.push(m);
}
function setConn(lost) {
  let el = $('.conn');
  if (!el) { el = document.createElement('div'); el.className = 'conn'; el.textContent = 'انقطع الاتصال... جاري إعادة المحاولة'; document.body.appendChild(el); }
  el.classList.toggle('show', lost);
}

function onMsg(d) {
  switch (d.t) {
    case 'welcome':
      S.session = { code: d.code, token: d.token, you: d.you };
      store.set('mafia.session', S.session);
      voice.setIce(d.ice);
      if (location.pathname !== '/r/' + d.code) history.replaceState(null, '', '/r/' + d.code);
      break;
    case 'state': onState(d.s); break;
    case 'error': toast(d.msg, true); break;
    case 'rtc': voice.onSignal(d.from, d.data); break;
    case 'kicked': resetSession(); toast('تم طردك من الغرفة', true); break;
    case 'gone': resetSession(); if (urlCode) toast('انتهت جلستك السابقة. ادخل باسمك من جديد'); break;
    case 'left': store.del('mafia.session'); location.href = '/'; break;
    case 'replaced': toast('فتحت اللعبة في نافذة أخرى', true); break;
  }
}
function resetSession() {
  store.del('mafia.session'); S.session = null; S.state = null; S.screen = null;
  voice.dropAll();
  history.replaceState(null, '', urlCode ? '/r/' + urlCode : '/');
  document.body.className = 'phase-lobby';
  render();
}

function onState(s) {
  const prev = S.state;
  S.state = s;
  const g = s.game;
  const phase = g ? g.phase : 'lobby';
  if (g) { S.endLocal = Date.now() + (g.remaining || 0); if (phase !== S.prevPhase) S.totalMs = Math.max(1000, g.remaining || 1000); }
  if (phase !== S.prevPhase) onPhaseChange(S.prevPhase, phase, g);
  S.prevPhase = phase;
  // الصوت: كل اللاعبين البشر المتصلين
  const humans = s.members.filter(m => !m.isBot && m.connected).map(m => m.id);
  voice.sync(s.you, humans, s.voice);
  // تبليغ السيرفر بحالة المايك
  const micShown = voice.transmitting;
  if (S.lastMic !== micShown) { S.lastMic = micShown; send('mic', { on: micShown }); }
  render();
}

function onPhaseChange(from, to, g) {
  document.body.className = 'phase-' + to;
  if (!from) return;
  if (to === 'reveal') { sfx('night'); openRole(true); }
  if (to === 'night') { closeOverlay(); flash('🌙 الليل', 'night'); sfx('night'); vibrate([60, 40, 60]); }
  if (to === 'dawn') { flash('☀️ النهار', 'day'); sfx('day'); if (g.lastNight && g.lastNight.deaths.length) setTimeout(() => sfx('death'), 900); }
  if (to === 'voting') { sfx('vote'); vibrate(80); }
  if (to === 'verdict' && g.lastVerdict && g.lastVerdict.eliminated) sfx('death');
  if (to === 'ended') {
    const t = g.winner && g.winner.team;
    flash(t === 'mafia' ? 'فازت المافيا' : t === 'joker' ? 'فاز الجوكر' : 'فاز المواطنون', 'end'); sfx('end');
  }
  if (to === 'lobby') closeOverlay();
  closeSheet();
}

// ================= التثبيت كتطبيق =================
let installEvt = null;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (S.screen === 'home') { S.screen = null; render(); } });
addEventListener('appinstalled', () => { installEvt = null; toast('تم تثبيت اللعبة على جهازك'); });
function installBlock() {
  if (isStandalone()) return '';
  return `<button class="btn wide" data-act="install" style="background:transparent;border-style:dashed">ثبّت اللعبة كتطبيق على جهازك</button>`
    + (isIOS() ? '' : `<a class="btn wide" href="/mafia-online.apk" download="mafia-online.apk" style="text-decoration:none;background:#1f8f4e;border-color:transparent;color:#fff">تنزيل تطبيق الأندرويد (APK)</a>`);
}
async function doInstall() {
  if (installEvt) { installEvt.prompt(); const r = await installEvt.userChoice.catch(() => null); if (r && r.outcome === 'accepted') installEvt = null; return; }
  if (isIOS()) return openSheet(`<h3>تثبيت على الآيفون</h3><div class="opts" style="gap:12px">
    <div class="prow"><b style="width:26px;text-align:center">1</b><span>افتح هذا الرابط من متصفح <b>Safari</b></span></div>
    <div class="prow"><b style="width:26px;text-align:center">2</b><span>اضغط زر المشاركة <b>⎋</b> أسفل الشاشة (مربع وسهم للأعلى)</span></div>
    <div class="prow"><b style="width:26px;text-align:center">3</b><span>اختر <b>إضافة إلى الشاشة الرئيسية</b> ثم <b>إضافة</b></span></div>
    <button class="btn ghost wide" data-act="closesheet">تم</button></div>`);
  openSheet(`<h3>تثبيت على الأندرويد</h3><div class="opts" style="gap:12px">
    <div class="prow"><b style="width:26px;text-align:center">1</b><span>افتح هذا الرابط من متصفح <b>Chrome</b></span></div>
    <div class="prow"><b style="width:26px;text-align:center">2</b><span>اضغط النقاط الثلاث <b>⋮</b> أعلى الشاشة</span></div>
    <div class="prow"><b style="width:26px;text-align:center">3</b><span>اختر <b>تثبيت التطبيق</b> أو <b>إضافة إلى الشاشة الرئيسية</b></span></div>
    <button class="btn ghost wide" data-act="closesheet">تم</button></div>`);
}

// ================= المؤثرات =================
let actx;
function ac() { if (!actx) { try { actx = voice.ctx || new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} } return actx; }
function tone(freq, start, dur, type = 'sine', vol = 0.18, slide) {
  const c = ac(); if (!c) return;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, c.currentTime + start);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, c.currentTime + start + dur);
  g.gain.setValueAtTime(0.0001, c.currentTime + start);
  g.gain.exponentialRampToValueAtTime(vol, c.currentTime + start + 0.03);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + start + dur);
  o.connect(g).connect(c.destination); o.start(c.currentTime + start); o.stop(c.currentTime + start + dur + 0.05);
}
function sfx(kind) {
  if (store.get('mafia.mute')) return;
  const c = ac(); if (!c || c.state !== 'running') return;
  if (kind === 'night') { tone(110, 0, 2.2, 'sine', 0.22, 70); tone(220, 0.1, 1.6, 'triangle', 0.06); tone(659, 0.4, 1.8, 'sine', 0.08); }
  if (kind === 'day') { tone(523, 0, 0.5, 'triangle', 0.14); tone(659, 0.15, 0.5, 'triangle', 0.14); tone(784, 0.3, 0.9, 'triangle', 0.16); }
  if (kind === 'vote') { tone(880, 0, 0.12, 'square', 0.06); tone(660, 0.14, 0.18, 'square', 0.06); }
  if (kind === 'death') { tone(90, 0, 0.9, 'sawtooth', 0.12, 40); tone(60, 0.05, 1.2, 'sine', 0.25, 30); }
  if (kind === 'end') { [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.16, 0.7, 'triangle', 0.14)); }
  if (kind === 'tap') tone(700, 0, 0.06, 'sine', 0.05);
}
function vibrate(p) { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} }
function flash(text, kind) {
  const f = $('#flash'); f.className = ''; f.textContent = text; void f.offsetWidth; f.className = kind + ' go';
}
let toastT;
function toast(msg, isErr) {
  const t = $('#toast'); t.textContent = msg; t.className = 'show' + (isErr ? ' err' : '');
  clearTimeout(toastT); toastT = setTimeout(() => { t.className = ''; }, 3200);
}

// ================= العرض =================
function member(id) { return S.state && S.state.members.find(m => m.id === id); }
function nameOf(id) { if (id === 'skip') return 'امتناع'; const m = member(id); return m ? m.name : '؟'; }
function avatar(m, size) {
  const letter = esc((m.name || '?').trim().charAt(0));
  return `<div class="av" style="background:radial-gradient(circle at 35% 30%,${m.color}cc,${m.color}66 70%,#0008);${size ? `width:${size}px;height:${size}px;font-size:${size / 2.2}px` : ''}">${letter}</div>`;
}
function isHost() { return S.state && S.state.hostId === S.state.you; }

function render() {
  const s = S.state;
  const screen = !s ? 'home' : (!s.game ? 'lobby' : 'game');
  if (screen !== S.screen) { S.screen = screen; $('#app').innerHTML = ''; }
  if (screen === 'home') renderHome();
  else if (screen === 'lobby') renderLobby();
  else renderGame();
  renderVoice();
}

// ---------- الرئيسية ----------
function renderHome() {
  const app = $('#app');
  if ($('.home', app)) return;
  app.innerHTML = `
  <section class="home">
    <div class="logo">${LOGO}<h1>مافيا <span>أونلاين</span></h1><p>العب مع أصدقائك بالصوت المباشر، وأكمل العدد ببوتات تفكّر وتشك وتصوّت.</p></div>
    <div class="panel" style="display:grid;gap:14px">
      <div class="field"><label for="name">اسمك المستعار</label><input id="name" type="text" maxlength="18" autocomplete="nickname" placeholder="مثلاً: أبو علي" value="${esc(S.name)}"></div>
      ${urlCode ? `<button class="btn primary wide" data-act="join">الانضمام للغرفة ${esc(urlCode.toUpperCase())}</button><div class="or">أو</div><button class="btn wide" data-act="create">إنشاء غرفة جديدة</button>`
      : `<button class="btn primary wide" data-act="create">إنشاء غرفة جديدة</button>
      <div class="or">أو ادخل بكود</div>
      <div class="row"><input id="code" class="code-input" type="text" maxlength="6" placeholder="ABCDE" autocomplete="off" style="flex:1"><button class="btn" data-act="join">انضمام</button></div>`}
    </div>
    ${installBlock()}
    <p class="muted" style="text-align:center;font-size:14px;margin:0">بدون تسجيل حساب • يعمل على الهاتف والكمبيوتر</p>
  </section>`;
}
function getName() {
  const n = ($('#name') || {}).value?.trim() || '';
  if (!n) { toast('اكتب اسمك المستعار أولاً', true); $('#name')?.focus(); return null; }
  S.name = n; store.set('mafia.name', n);
  return n;
}

// ---------- الردهة ----------
function renderLobby() {
  const app = $('#app');
  const s = S.state;
  const host = isHost();
  if (!$('.lobby', app) || app.dataset.host !== String(host)) {
    app.dataset.host = String(host);
    const link = location.origin + '/r/' + s.code;
    const wa = 'https://wa.me/?text=' + encodeURIComponent('تعال العب مافيا معنا 🎭\nكود الغرفة: ' + s.code + '\n' + link);
    app.innerHTML = `
    <div class="top"><div><div class="muted" style="font-size:13px">كود الغرفة</div><div class="roomcode">${esc(s.code)}</div></div>
      <button class="btn sm ghost" data-act="leave">مغادرة الغرفة</button></div>
    <div class="lobby">
      <div style="display:grid;gap:14px;align-content:start">
        <div class="panel share">
          <h3>ادعُ أصدقاءك</h3>
          <div class="sharebox"><input type="text" readonly value="${esc(link)}" id="link"><button class="btn sm" data-act="copy">نسخ</button></div>
          <a class="btn wide" style="background:#1f8f4e;border-color:transparent;color:#fff;text-decoration:none" href="${esc(wa)}" target="_blank" rel="noopener">مشاركة عبر واتساب</a>
        </div>
        <div class="panel"><div class="row" style="justify-content:space-between;margin-bottom:10px"><h3>اللاعبون</h3><span class="chip" id="count"></span></div><div class="plist" id="plist"></div>
          ${host ? `<div class="row" style="margin-top:12px">
            <select id="botn" style="width:auto">${Array.from({ length: 14 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('')}</select>
            <select id="botd" style="width:auto;flex:1">${Object.entries(DIFF).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
            <button class="btn sm gold" data-act="addbot">إضافة بوتات</button></div>` : ''}
        </div>
      </div>
      <div style="display:grid;gap:14px;align-content:start">
        <div class="panel settings" id="settings">${settingsForm(host)}</div>
        <div id="startbox"></div>
      </div>
    </div>`;
    if (host) $('#botd').value = s.settings.botDifficulty;
  }
  // تحديث الأجزاء المتغيرة فقط (حتى لا تضيع الكتابة)
  const ms = s.members;
  $('#count').textContent = `${ms.length} / ${s.settings.maxPlayers}`;
  setHTML($('#plist'), ms.map(m => `
    <div class="prow">
      <span class="dot ${m.connected ? 'on' : ''}" title="${m.connected ? 'متصل' : 'غير متصل'}"></span>
      ${avatar(m, 34)}
      <span class="nm">${esc(m.name)}${m.id === s.you ? ' <span class="muted">(أنت)</span>' : ''}</span>
      ${m.id === s.hostId ? `<span title="صاحب الغرفة" style="width:20px">${IC.crown}</span>` : ''}
      ${m.isBot ? (host ? `<select data-botdiff="${esc(m.id)}">${Object.entries(DIFF).map(([k, v]) => `<option value="${k}" ${m.difficulty === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <button class="btn sm ghost" data-act="rmbot" data-id="${esc(m.id)}" aria-label="حذف البوت">✕</button>` : `<span class="chip teal">بوت · ${DIFF[m.difficulty] || ''}</span>`)
      : (m.mic ? `<span class="chip teal">يتكلم</span>` : '')}
      ${host && !m.isBot && m.id !== s.you ? `<button class="btn sm ghost" data-act="kick" data-id="${esc(m.id)}">طرد</button>` : ''}
    </div>`).join(''));
  syncSettings();
  const enough = ms.length >= 4;
  setHTML($('#startbox'), host
    ? `<button class="btn primary wide" data-act="start" ${enough ? '' : 'disabled'} style="min-height:58px;font-size:19px">ابدأ اللعبة</button>
       <p class="muted" style="text-align:center;font-size:14px">${enough ? `${ms.filter(m => !m.isBot).length} لاعب حقيقي + ${ms.filter(m => m.isBot).length} بوت` : 'يلزم 4 لاعبين على الأقل — أضف بوتات لإكمال العدد'}</p>`
    : `<div class="panel waiting"><div class="spinner"></div><b>بانتظار صاحب الغرفة ليبدأ اللعبة</b><p class="muted" style="margin:6px 0 0">فعّل المايك من الأسفل وتحدّث مع الموجودين</p></div>`);
}

function settingsForm(host) {
  const dis = host ? '' : 'disabled';
  const roleT = (k) => `<label class="toggle"><span>${ROLE[k].name}</span><input type="checkbox" data-s="roles.${k}" ${dis}></label>`;
  const num = (k, label, min, max) => `<div class="field"><label>${label}</label><input type="number" inputmode="numeric" min="${min}" max="${max}" data-s="${k}" ${dis}></div>`;
  return `
    <div class="row" style="justify-content:space-between"><h3>إعدادات اللعبة</h3>${host ? '' : '<span class="chip">يتحكم بها صاحب الغرفة</span>'}</div>
    <div class="grid2">${num('maxPlayers', 'الحد الأقصى للاعبين', 4, 20)}${num('mafiaCount', 'عدد المافيا', 1, 6)}</div>
    <div><div class="muted" style="font-size:14px;margin-bottom:6px">الأدوار المفعّلة (المافيا والمواطن دائماً)</div><div class="rolechips">${['doctor', 'detective', 'bodyguard', 'sniper', 'mayor', 'joker'].map(roleT).join('')}</div></div>
    <div><div class="muted" style="font-size:14px;margin-bottom:6px">المدد بالثواني</div>
    <div class="grid3">${num('durations.night', 'الليل', 10, 180)}${num('durations.discussion', 'النقاش', 15, 600)}${num('durations.voting', 'التصويت', 10, 180)}</div></div>
    <div class="grid2">
      <div class="field"><label>عند التعادل</label><select data-s="tieRule" ${dis}><option value="none">لا أحد يخرج</option><option value="revote">إعادة تصويت</option><option value="random">اختيار عشوائي</option></select></div>
      <div class="field"><label>ذكاء البوتات</label><select data-s="botDifficulty" ${dis}>${Object.entries(DIFF).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
    </div>
    <label class="toggle"><span>كشف دور اللاعب عند موته</span><input type="checkbox" data-s="revealRoleOnDeath" ${dis}></label>
    <label class="toggle"><span>تفعيل المحادثة الصوتية</span><input type="checkbox" data-s="voiceEnabled" ${dis}></label>
    <label class="toggle"><span>المافيا تتكلم سراً في الليل</span><input type="checkbox" data-s="mafiaNightVoice" ${dis}></label>
    <label class="toggle"><span>الأموات يتكلمون فيما بينهم</span><input type="checkbox" data-s="deadCanTalk" ${dis}></label>`;
}
function getPath(o, p) { return p.split('.').reduce((a, k) => a && a[k], o); }
function syncSettings() {
  const st = S.state.settings;
  document.querySelectorAll('[data-s]').forEach(el => {
    if (el === document.activeElement) return;
    const v = getPath(st, el.dataset.s);
    if (el.type === 'checkbox') el.checked = !!v; else el.value = v;
  });
}
function collectSettings() {
  const out = { roles: {}, durations: {} };
  document.querySelectorAll('[data-s]').forEach(el => {
    const path = el.dataset.s.split('.');
    let v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
    if (path.length === 2) out[path[0]][path[1]] = v; else out[path[0]] = v;
  });
  return out;
}

// ---------- اللعب ----------
function renderGame() {
  const app = $('#app');
  const s = S.state, g = s.game;
  if (!$('.hud', app)) {
    app.innerHTML = `
    <header class="hud" id="hud"></header>
    <div id="unlock"></div>
    <div class="layout">
      <div style="display:grid;gap:12px;align-content:start"><div class="panel action" id="action"></div><div class="board" id="board"></div></div>
      <div style="display:grid;gap:12px;align-content:start"><div class="panel" id="side"></div><div class="panel"><h3 style="font-size:17px;margin-bottom:8px">سجل الأحداث</h3><div class="log" id="log"></div></div></div>
    </div>`;
  }
  const me = g.me;
  const myRole = me ? me.role : null;
  const [title, sub] = PHASE[g.phase] || ['', ''];
  setHTML($('#hud'), `
    ${g.phase === 'ended' ? '' : `<div class="timer" id="timer"><svg viewBox="0 0 60 60"><circle class="bgc" cx="30" cy="30" r="26"/><circle class="fg" cx="30" cy="30" r="26" stroke-dasharray="163.4" stroke-dashoffset="0"/></svg><div class="t"></div></div>`}
    <div class="phase-title"><h2>${esc(title)}${g.round && g.phase !== 'ended' ? ` <span class="muted" style="font-size:15px">· الجولة ${g.round}</span>` : ''}</h2><div class="sub">${g.paused ? '⏸ متوقفة مؤقتاً' : esc(sub)}</div></div>
    ${myRole ? `<button class="mycard" data-act="myrole" style="color:${ROLE[myRole].color}">${IC[myRole]}<span style="color:var(--ink)">${esc(ROLE[myRole].name)}</span></button>` : '<span class="chip">مشاهد</span>'}`);
  tick();
  setHTML($('#unlock'), voice.peers.size && !voice.audioUnlocked ? `<div class="audio-unlock" data-act="unlock">${IC.head.replace('<svg', '<svg width="22" height="22"')}<b>اضغط هنا لتفعيل سماع أصوات اللاعبين</b></div>` : '');
  renderAction(g, me);
  renderBoard(g, me);
  renderSide(g, me);
  const log = $('#log');
  const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  setHTML(log, g.log.map(e => `<div class="${esc(e.type)}">${esc(e.text)}</div>`).join(''));
  if (atBottom || !S.logInit) { log.scrollTop = log.scrollHeight; S.logInit = true; }
}

function targetMode(g, me) {
  if (!me || !me.alive || g.paused) return null;
  if (g.phase === 'night' && me.nightOptions) return { kind: 'night', targets: me.nightOptions.targets, sel: me.myAction };
  if (g.phase === 'voting' && me.voteOptions) return { kind: 'vote', targets: me.voteOptions, sel: me.myVote };
  if (g.phase === 'discussion') return { kind: 'mark', targets: g.players.filter(p => p.alive && p.id !== S.state.you).map(p => p.id), sel: null };
  return null;
}

function renderAction(g, me) {
  const el = $('#action');
  const host = isHost();
  let h = '';
  const dead = me && !me.alive;
  if (dead && g.phase !== 'ended') h += `<div class="dead-banner"><b>لقد خرجت من اللعبة.</b><span class="muted">تشاهد بصمت، ويمكنك التحدث مع الأموات فقط.</span></div>`;
  if (!me && g.phase !== 'ended') h += `<div class="dead-banner"><b>أنت مشاهد.</b><span class="muted">ستشارك في الجولة القادمة عندما يعيد صاحب الغرفة اللعبة.</span></div>`;
  switch (g.phase) {
    case 'reveal':
      h += `<h3>دورك السري جاهز</h3><p class="hint">لا تُظهر شاشتك لأحد. الليل الأول يبدأ بعد لحظات.</p><button class="btn primary" data-act="myrole">اعرض دوري</button>`;
      break;
    case 'night': {
      const opt = me && me.nightOptions;
      if (opt) {
        const [t, hint] = ACTION_TEXT[opt.action];
        h += `<h3>${t}</h3><p class="hint">${hint}</p>`;
        if (opt.action === 'kill' && me.mafiaVotes) h += `<div class="inv">${me.team.filter(x => g.players.find(p => p.id === x && p.alive)).map(x => { const v = me.mafiaVotes.find(z => z.from === x); return `<div><span>${esc(nameOf(x))}</span><b>${v ? esc(nameOf(v.to)) : '<span class="muted">لم يختر بعد</span>'}</b></div>`; }).join('')}</div>`;
        if (opt.action === 'save' && me.selfSaveUsed) h += `<p class="hint">استخدمت حماية نفسك من قبل.</p>`;
        if (me.myAction) h += `<p style="margin:0">اختيارك: <b style="color:var(--gold)">${me.myAction === 'pass' ? 'عدم الإطلاق' : esc(nameOf(me.myAction))}</b> — يمكنك التغيير حتى نهاية الليل</p>`;
        if (opt.canPass) h += `<button class="btn" data-act="pass">لن أطلق الليلة</button>`;
      } else if (me && me.alive) h += `<h3>أغمض عينيك...</h3><p class="hint">ليس لديك عمل الليلة. انتظر الصباح واستمع لما حدث.</p>`;
      break;
    }
    case 'dawn': {
      const ln = g.lastNight;
      h += `<h3>${ln && ln.deaths.length ? 'ليلة دامية' : 'ليلة هادئة'}</h3>`;
      h += ln && ln.deaths.length ? `<div class="inv">${ln.deaths.map(d => { const p = g.players.find(x => x.id === d); return `<div><span>☠️ ${esc(nameOf(d))}</span><b>${p && p.role ? esc(ROLE[p.role].name) : ''}</b></div>`; }).join('')}</div>`
        : `<p class="hint">${ln && ln.saved ? 'حاول أحدهم القتل لكن الضحية نجت!' : 'لم يمت أحد هذه الليلة.'}</p>`;
      break;
    }
    case 'discussion':
      h += `<h3>وقت النقاش</h3><p class="hint">تكلّموا بالمايك. اضغط على أي لاعب لتتهمه أو تعلن ثقتك به — البوتات تحلل هذه الإشارات وتقارنها بتصويتكم.</p>`;
      if (me && me.alive) h += `<div class="btnrow"><button class="btn sm" data-act="claim">أعلن دوري</button>${me.role === 'mayor' && !g.players.find(p => p.id === S.state.you).mayorRevealed ? '<button class="btn sm gold" data-act="mayor">اكشف أنني العمدة</button>' : ''}</div>`;
      break;
    case 'voting':
      h += `<h3>${g.revoteCandidates ? 'إعادة التصويت' : 'صوّت الآن'}</h3><p class="hint">اضغط على اللاعب الذي تشك فيه. يمكنك تغيير صوتك حتى انتهاء الوقت.</p>`;
      if (me && me.alive) h += `<div class="btnrow"><button class="btn sm ${me.myVote === 'skip' ? 'gold' : ''}" data-act="skipvote">امتناع</button>${me.role === 'mayor' && !g.players.find(p => p.id === S.state.you).mayorRevealed ? '<button class="btn sm gold" data-act="mayor">اكشف أنني العمدة (صوتك ×2)</button>' : ''}</div>`;
      if (me && me.myVote) h += `<p style="margin:0">صوتك: <b style="color:var(--gold)">${esc(nameOf(me.myVote))}</b></p>`;
      break;
    case 'verdict': {
      const v = g.lastVerdict;
      h += `<h3>${v && v.eliminated ? 'المدينة قالت كلمتها' : 'لم يخرج أحد'}</h3>`;
      if (v && v.eliminated) { const p = g.players.find(x => x.id === v.eliminated); h += `<p style="margin:0;font-size:18px">خرج <b>${esc(nameOf(v.eliminated))}</b>${p && p.role ? ` — كان <b style="color:${ROLE[p.role].color}">${esc(ROLE[p.role].name)}</b>` : ''}</p>`; }
      else if (v) h += `<p class="hint">${esc(v.note)}</p>`;
      break;
    }
    case 'ended': {
      const w = g.winner || {};
      const label = { town: 'فاز المواطنون', mafia: 'فازت المافيا', joker: 'فاز الجوكر' }[w.team] || 'انتهت';
      const iWon = w.ids && w.ids.includes(S.state.you);
      h += `<div class="winner"><h2>${label}</h2><p class="muted" style="margin:0">${esc(w.reason || '')}</p>${me ? `<b style="font-size:20px;color:${iWon ? 'var(--ok)' : 'var(--blood2)'}">${iWon ? 'مبروك، فزت!' : 'خسرت هذه المرة'}</b>` : ''}</div>
      <div class="reveal-list">${g.players.map(p => `<div class="${w.ids && w.ids.includes(p.id) ? 'won' : ''}"><span style="color:${ROLE[p.role].color}">${IC[p.role]}</span><div><b>${esc(nameOf(p.id))}</b><div class="muted" style="font-size:13px">${esc(ROLE[p.role].name)}${p.alive ? '' : ' · ميت'}</div></div></div>`).join('')}</div>`;
      h += host ? `<div class="btnrow" style="margin-top:6px"><button class="btn primary" data-act="restart">جولة جديدة بنفس اللاعبين</button><button class="btn" data-act="stop">العودة للردهة</button></div>` : `<p class="hint" style="text-align:center">بانتظار صاحب الغرفة لبدء جولة جديدة</p>`;
      break;
    }
  }
  if (host && g.phase !== 'ended') h += `<div class="hostbar" style="border-top:1px solid var(--line);padding-top:10px;margin-top:4px">
    ${g.paused ? '<button class="btn sm gold" data-act="resume">استئناف</button>' : '<button class="btn sm" data-act="pause">إيقاف مؤقت</button>'}
    <button class="btn sm" data-act="skip">إنهاء المرحلة</button><button class="btn sm" data-act="manage">إدارة اللاعبين</button><button class="btn sm ghost" data-act="stopask">إيقاف اللعبة</button></div>`;
  setHTML(el, h);
}

function renderBoard(g, me) {
  const s = S.state;
  const tm = targetMode(g, me);
  const tset = new Set(tm ? tm.targets : []);
  const marksTo = {};
  for (const m of g.marks || []) { (marksTo[m.to] = marksTo[m.to] || { accuse: 0, trust: 0 })[m.kind]++; }
  const myMarks = new Map((g.marks || []).filter(m => m.from === s.you).map(m => [m.to, m.kind]));
  const tally = g.tally || {};
  const votersOf = {};
  for (const v of g.votes || []) (votersOf[v.to] = votersOf[v.to] || []).push(v.from);
  const mafiaPicks = {};
  if (me && me.mafiaVotes) for (const v of me.mafiaVotes) (mafiaPicks[v.to] = mafiaPicks[v.to] || []).push(v.from);
  patchList($('#board'), g.players.map(p => {
    const m = member(p.id) || { name: '؟', color: '#666' };
    const isMe = p.id === s.you;
    const target = tset.has(p.id);
    const sel = tm && tm.sel === p.id;
    const tags = [];
    if (p.role && (!p.alive || isMe || g.phase === 'ended' || p.role === 'mafia' || p.mayorRevealed)) {
      if (!isMe) tags.push(`<span class="chip ${p.role === 'mafia' ? 'red' : p.role === 'mayor' ? 'gold' : ''}">${esc(ROLE[p.role].name)}</span>`);
    }
    if (p.claim && p.alive && !p.mayorRevealed) tags.push(`<span class="chip gold">يدّعي: ${esc(ROLE[p.claim].name)}</span>`);
    const mk = marksTo[p.id];
    if (mk && mk.accuse) tags.push(`<span class="chip red">متهم ×${mk.accuse}</span>`);
    if (mk && mk.trust) tags.push(`<span class="chip teal">موثوق ×${mk.trust}</span>`);
    if (myMarks.get(p.id)) tags.push(`<span class="chip">${myMarks.get(p.id) === 'accuse' ? 'اتهمتَه' : 'وثقتَ به'}</span>`);
    if (mafiaPicks[p.id]) tags.push(`<span class="chip red">هدف: ${mafiaPicks[p.id].map(nameOf).map(esc).join('، ')}</span>`);
    const vcount = tally[p.id];
    const voters = votersOf[p.id];
    const mic = m.isBot ? '' : (m.mic ? `<span class="mic-ico" style="color:var(--ok)">${IC.mic}</span>` : `<span class="mic-ico" style="color:#999">${IC.micOff}</span>`);
    const html = `<div class="pc ${isMe ? 'me' : ''} ${p.alive ? '' : 'dead'} ${m.connected === false ? 'offline' : ''} ${target ? 'target' : ''} ${sel ? 'sel' : ''}" data-pid="${esc(p.id)}" ${target ? 'role="button" tabindex="0"' : ''}>
      <div class="badge">${s.hostId === p.id ? `<span class="b">${IC.crown.replace('<svg', '<svg width="13"')}</span>` : ''}${m.isBot ? `<span class="b" style="color:#9fe3d6">${IC.bot.replace('<svg', '<svg width="13"')}</span>` : ''}</div>
      ${mic}${avatar(m)}
      <div class="nm">${esc(m.name)}${isMe ? ' (أنت)' : ''}</div>
      <div class="tags">${tags.join('')}${!p.alive ? '<span class="chip">ميت</span>' : ''}${m.connected === false && !m.isBot ? '<span class="chip">غير متصل</span>' : ''}</div>
      ${voters && voters.length ? `<div class="voters">${voters.map(nameOf).map(esc).join('، ')}</div>` : ''}
      ${vcount ? `<span class="votes-on">${vcount}</span>` : ''}
    </div>`;
    return [p.id, html];
  }));
  paintSpeaking();
}

function renderSide(g, me) {
  let h = '';
  if (me && me.role) {
    const R = ROLE[me.role];
    h += `<div class="row" style="gap:12px;margin-bottom:8px"><span style="color:${R.color};width:44px">${IC[me.role]}</span><div><div class="muted" style="font-size:13px">دورك</div><h3 style="color:${R.color}">${esc(R.name)}</h3></div></div><p class="muted" style="margin:0 0 10px;font-size:14px">${esc(R.desc)}</p>`;
    if (me.team) h += `<div class="muted" style="font-size:14px">فريق المافيا: <b style="color:#ffb3bd">${me.team.map(nameOf).map(esc).join('، ')}</b></div>`;
    if (me.investigations && me.investigations.length) h += `<h3 style="font-size:16px;margin:10px 0 6px">نتائج تحقيقاتك</h3><div class="inv">${me.investigations.map(x => `<div><span>${esc(nameOf(x.target))} <span class="muted">· ليلة ${x.round}</span></span><b style="color:${x.isMafia ? 'var(--blood2)' : 'var(--ok)'}">${x.isMafia ? 'مافيا!' : 'ليس مافيا'}</b></div>`).join('')}</div>`;
    if (me.role === 'sniper') h += `<p style="margin:8px 0 0">الرصاص المتبقي: <b>${me.bullets}</b></p>`;
  } else h += `<h3>تشاهد اللعبة</h3><p class="muted" style="margin:6px 0 0">ستشارك في الجولة القادمة.</p>`;
  const alive = g.players.filter(p => p.alive).length;
  h += `<div class="row" style="margin-top:12px"><span class="chip">الأحياء: ${alive}</span><span class="chip">الأموات: ${g.players.length - alive}</span></div>`;
  h += `<button class="btn sm ghost" style="margin-top:10px;color:var(--muted)" data-act="leaveask">مغادرة الغرفة</button>`;
  setHTML($('#side'), h);
}

function paintSpeaking() {
  document.querySelectorAll('.pc').forEach(el => el.classList.toggle('speaking', voice.speaking.has(el.dataset.pid)));
}

// ---------- المؤقت ----------
function tick() {
  const g = S.state && S.state.game;
  const el = $('#timer');
  if (!g || !el) return;
  const left = g.paused ? g.remaining : Math.max(0, S.endLocal - Date.now());
  const sec = Math.ceil(left / 1000);
  el.querySelector('.t').textContent = sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : String(sec);
  const frac = Math.min(1, left / S.totalMs);
  el.querySelector('.fg').setAttribute('stroke-dashoffset', String(163.4 * (1 - frac)));
  el.classList.toggle('low', sec <= 10);
}
setInterval(tick, 250);

// ---------- شريط الصوت ----------
function renderVoice() {
  let bar = $('.voicebar');
  const s = S.state;
  if (!s) { if (bar) bar.remove(); return; }
  if (!bar) { bar = document.createElement('div'); bar.className = 'voicebar'; document.body.appendChild(bar); }
  const pol = s.voice || {};
  let status = '', micCls = '', micIc = IC.micOff;
  if (!voice.supported) status = '<b>الصوت غير مدعوم</b>متصفحك لا يدعم المحادثة الصوتية';
  else if (!pol.enabled) status = '<b>الصوت معطّل</b>أوقفه صاحب الغرفة';
  else if (voice.permission === 'denied') status = '<b>تم رفض إذن المايك</b>اسمح بالمايك من إعدادات المتصفح ثم أعد المحاولة';
  else if (!voice.track) { status = '<b>المايك غير مفعّل</b>اضغط زر المايك للتحدث'; }
  else if (!pol.canSpeak) {
    micCls = 'locked'; micIc = IC.lock;
    const g = s.game;
    status = pol.spectator ? '<b>أنت مشاهد</b>لا يمكنك التحدث' : pol.dead ? '<b>أنت ميت</b>لا يوجد أموات آخرون للتحدث معهم' : (g && g.phase === 'night') ? '<b>المايك مغلق في الليل</b>انتظر الصباح' : '<b>المايك مغلق</b>';
  } else if (voice.micOn) {
    micCls = 'on'; micIc = IC.mic;
    status = pol.dead ? '<b>تتحدث مع الأموات فقط</b>' : (s.game && s.game.phase === 'night') ? '<b>المافيا: قناة سرية</b>يسمعك زملاؤك فقط' : '<b>المايك مفتوح</b>الجميع يسمعك';
  } else { micCls = 'off'; status = '<b>المايك مكتوم</b>اضغط للتحدث'; }
  const connected = [...voice.peers.values()].filter(p => p.pc.connectionState === 'connected').length;
  const total = s.members.filter(m => !m.isBot && m.connected && m.id !== s.you).length;
  if (pol.enabled && voice.supported && total) status += `<span class="muted" style="display:block;font-size:12px">متصل صوتياً بـ ${connected} من ${total}</span>`;
  setHTML(bar, `<div class="in">
    <button class="vbtn ${micCls}" data-act="mic" aria-label="المايك">${micIc}</button>
    <div class="vstatus">${status}</div>
    <button class="vbtn ${voice.deaf ? 'off' : ''}" data-act="deaf" aria-label="كتم الصوت">${voice.deaf ? IC.headOff : IC.head}</button>
    <button class="vbtn" data-act="devices" aria-label="إعدادات الصوت">${IC.gear}</button></div>`);
  if (S.screen === 'game') { const u = $('#unlock'); if (u) setHTML(u, voice.peers.size && !voice.audioUnlocked ? `<div class="audio-unlock" data-act="unlock">${IC.head.replace('<svg', '<svg width="22" height="22"')}<b>اضغط هنا لتفعيل سماع أصوات اللاعبين</b></div>` : ''); }
}

// ---------- النوافذ ----------
function openRole(auto) {
  const g = S.state && S.state.game;
  if (!g || !g.me) return;
  const r = g.me.role, R = ROLE[r];
  const teamTxt = g.me.team ? `<p style="color:#ffb3bd">زملاؤك: ${g.me.team.filter(x => x !== S.state.you).map(nameOf).map(esc).join('، ') || 'أنت وحدك'}</p>` : '';
  closeOverlay();
  const o = document.createElement('div');
  o.className = 'overlay'; o.id = 'overlay';
  o.innerHTML = `<div><div class="rolecard ${auto ? '' : 'flipped'}" data-act="flip"><div class="inner">
      <div class="face front"><div class="q">؟</div><b>اضغط لكشف دورك</b><span class="muted" style="font-size:13px">تأكد أن لا أحد يرى شاشتك</span></div>
      <div class="face back ${R.team}"><span style="color:${R.color}">${IC[r]}</span><h2 style="color:${R.color}">${esc(R.name)}</h2><p>${esc(R.desc)}</p>${teamTxt}</div>
    </div></div><div class="closehint"><button class="btn sm" data-act="closeov">إغلاق</button></div></div>`;
  document.body.appendChild(o);
}
function closeOverlay() { const o = $('#overlay'); if (o) o.remove(); }

function openSheet(html) {
  closeSheet();
  $('#sheet-root').innerHTML = `<div class="sheet-bg" data-act="closesheet"></div><div class="sheet" role="dialog">${html}</div>`;
}
function closeSheet() { $('#sheet-root').innerHTML = ''; }

function markSheet(pid) {
  const g = S.state.game;
  const mine = (g.marks || []).find(m => m.from === S.state.you && m.to === pid);
  openSheet(`<h3>${esc(nameOf(pid))}</h3><div class="opts">
    <button class="btn primary wide" data-act="mk" data-k="accuse" data-id="${esc(pid)}">أتهمه — أشك أنه مافيا</button>
    <button class="btn wide" style="background:#164a42;border-color:transparent" data-act="mk" data-k="trust" data-id="${esc(pid)}">أثق به</button>
    ${mine ? `<button class="btn ghost wide" data-act="mk" data-k="clear" data-id="${esc(pid)}">إلغاء إشارتي</button>` : ''}
    <button class="btn ghost wide" data-act="closesheet">رجوع</button></div>`);
}
function claimSheet() {
  openSheet(`<h3>أعلن دورك</h3><p class="muted" style="margin-top:-6px">يمكنك قول الحقيقة... أو الكذب. الجميع سيرى إعلانك.</p><div class="opts">
    ${['citizen', 'doctor', 'detective', 'bodyguard', 'sniper'].map(r => `<button class="btn wide" data-act="doclaim" data-r="${r}"><span style="color:${ROLE[r].color};width:26px">${IC[r]}</span>${ROLE[r].name}</button>`).join('')}
    <button class="btn ghost wide" data-act="closesheet">رجوع</button></div>`);
}
function manageSheet() {
  const s = S.state;
  openSheet(`<h3>إدارة اللاعبين</h3><div class="opts">${s.members.filter(m => m.id !== s.you).map(m => `<div class="prow"><span class="dot ${m.connected ? 'on' : ''}"></span><span class="nm">${esc(m.name)}${m.isBot ? ' (بوت)' : ''}</span><button class="btn sm" data-act="kick" data-id="${esc(m.id)}">طرد</button></div>`).join('')}
  <button class="btn ghost wide" data-act="closesheet">إغلاق</button></div>`);
}
async function devicesSheet() {
  const d = await voice.devices();
  const mute = store.get('mafia.mute');
  openSheet(`<h3>إعدادات الصوت</h3><div class="opts">
    <div class="field"><label>الميكروفون</label><select id="micsel">${d.inputs.length ? d.inputs.map(x => `<option value="${esc(x.id)}" ${x.id === voice.micDeviceId ? 'selected' : ''}>${esc(x.label)}</option>`).join('') : '<option value="">فعّل المايك أولاً لرؤية الأجهزة</option>'}</select></div>
    <div class="field"><label>السماعة</label>${d.canPickOutput && d.outputs.length ? `<select id="outsel">${d.outputs.map(x => `<option value="${esc(x.id)}" ${x.id === voice.outDeviceId ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select>` : '<p class="muted" style="margin:0;font-size:14px">جهازك يختار السماعة تلقائياً (مثل آيفون). غيّرها من إعدادات الهاتف أو بتوصيل سماعة.</p>'}</div>
    <label class="toggle"><span>مؤثرات اللعبة الصوتية</span><input type="checkbox" id="sfxsel" ${mute ? '' : 'checked'}></label>
    <button class="btn ghost wide" data-act="closesheet">تم</button></div>`);
}

// ================= الأحداث =================
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act],[data-pid]');
  if (!t) return;
  voice.unlock();
  const act = t.dataset.act;
  const g = S.state && S.state.game;
  if (!act && t.dataset.pid) {
    const me = g && g.me;
    const tm = targetMode(g, me);
    const pid = t.dataset.pid;
    if (!tm || !tm.targets.includes(pid)) return;
    sfx('tap');
    if (tm.kind === 'night') send('night', { target: pid });
    else if (tm.kind === 'vote') send('vote', { target: pid });
    else if (tm.kind === 'mark') markSheet(pid);
    return;
  }
  switch (act) {
    case 'create': { const n = getName(); if (n) send('create', { name: n }); break; }
    case 'join': {
      const n = getName(); if (!n) break;
      const code = urlCode || ($('#code') || {}).value || '';
      if (code.trim().length < 4) { toast('اكتب كود الغرفة', true); break; }
      send('join', { code: code.trim().toUpperCase(), name: n }); break;
    }
    case 'leave': closeSheet(); send('leave'); break;
    case 'leaveask': {
      const g2 = S.state && S.state.game, me2 = g2 && g2.me;
      const warn = me2 && me2.alive && g2.phase !== 'ended' ? 'أنت ما زلت حياً في اللعبة: إذا غادرت ستُعتبر خارجاً منها.' : 'يمكنك بعدها إنشاء غرفة جديدة أو دخول غرفة أخرى.';
      openSheet(`<h3>مغادرة الغرفة؟</h3><p class="muted">${warn}</p><div class="opts"><button class="btn primary wide" data-act="leave">نعم، غادر</button><button class="btn ghost wide" data-act="closesheet">رجوع</button></div>`);
      break;
    }
    case 'install': doInstall(); break;
    case 'copy': {
      const v = $('#link').value;
      try { await navigator.clipboard.writeText(v); toast('تم نسخ الرابط'); } catch (x) { $('#link').select(); toast('انسخ الرابط من المربع'); }
      break;
    }
    case 'addbot': send('addBot', { count: Number($('#botn').value), difficulty: $('#botd').value }); break;
    case 'rmbot': send('removeBot', { id: t.dataset.id }); break;
    case 'kick': if (t.dataset.confirm === '1') { send('kick', { id: t.dataset.id }); closeSheet(); } else { t.dataset.confirm = '1'; t.textContent = 'تأكيد الطرد؟'; } break;
    case 'start': send('start'); break;
    case 'restart': send('restart'); break;
    case 'stop': send('stop'); break;
    case 'stopask': openSheet(`<h3>إيقاف اللعبة؟</h3><p class="muted">ستعودون جميعاً إلى الردهة وتضيع الجولة الحالية.</p><div class="opts"><button class="btn primary wide" data-act="stop">نعم، أوقف اللعبة</button><button class="btn ghost wide" data-act="closesheet">رجوع</button></div>`); break;
    case 'pause': send('pause'); break;
    case 'resume': send('resume'); break;
    case 'skip': send('skip'); break;
    case 'manage': manageSheet(); break;
    case 'pass': send('night', { target: 'pass' }); break;
    case 'skipvote': send('vote', { target: 'skip' }); break;
    case 'claim': claimSheet(); break;
    case 'doclaim': send('claim', { role: t.dataset.r }); closeSheet(); break;
    case 'mayor': send('revealMayor'); break;
    case 'mk': send('mark', { to: t.dataset.id, kind: t.dataset.k }); closeSheet(); break;
    case 'myrole': openRole(false); break;
    case 'flip': t.classList.add('flipped'); vibrate(30); break;
    case 'closeov': closeOverlay(); break;
    case 'closesheet': closeSheet(); break;
    case 'unlock': await voice.unlock(); render(); break;
    case 'mic': {
      if (!voice.supported) return toast('متصفحك لا يدعم الصوت. جرّب Chrome أو Safari حديث', true);
      if (!window.isSecureContext) return toast('المايك يحتاج رابط https', true);
      const ok = await voice.toggleMic();
      if (voice.permission === 'denied') toast('تم رفض إذن المايك. فعّله من إعدادات المتصفح', true);
      else if (ok === false && voice.permission === 'error') toast('تعذر تشغيل المايك', true);
      send('mic', { on: voice.transmitting }); S.lastMic = voice.transmitting;
      break;
    }
    case 'deaf': voice.toggleDeaf(); break;
    case 'devices': devicesSheet(); break;
  }
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.s && isHost()) send('settings', { settings: collectSettings(), applyBotDifficulty: el.dataset.s === 'botDifficulty' });
  if (el.dataset.botdiff) send('botDifficulty', { id: el.dataset.botdiff, difficulty: el.value });
  if (el.id === 'micsel') voice.setMic(el.value);
  if (el.id === 'outsel') voice.setOutput(el.value);
  if (el.id === 'sfxsel') store.set('mafia.mute', !el.checked);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && (e.target.id === 'name' || e.target.id === 'code')) { const b = $('[data-act="join"]') && (e.target.id === 'code' || urlCode) ? $('[data-act="join"]') : $('[data-act="create"]'); b && b.click(); }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset && e.target.dataset.pid) { e.preventDefault(); e.target.click(); }
  if (e.key === 'Escape') { closeSheet(); closeOverlay(); }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.ws && S.ws.readyState > 1) connect(); });

render();
connect();
})();
