'use strict';
// نظام الصوت المباشر عبر WebRTC (شبكة نظير-لنظير، الإشارات عبر WebSocket)
// السيرفر يحدد لمن يرسل كل لاعب صوته (sendTo) وممن يسمع (hearFrom) حسب مرحلة اللعبة.
class Voice {
  constructor(sendSignal, onUpdate) {
    this.sendSignal = sendSignal;
    this.onUpdate = onUpdate;
    this.peers = new Map();       // peerId -> { pc, sender, audio, analyser, initiator, gen }
    this.me = null;
    this.ice = [{ urls: 'stun:stun.l.google.com:19302' }];
    this.stream = null;           // ميكروفوني
    this.track = null;
    this.micOn = false;
    this.deaf = false;
    this.policy = { enabled: true, canSpeak: true, sendTo: [], hearFrom: [] };
    this.ctx = null;
    this.speaking = new Set();
    this.permission = 'unknown';  // unknown | granted | denied | unsupported
    this.audioUnlocked = false;
    this.micDeviceId = localStorage.getItem('mafia.mic') || '';
    this.outDeviceId = localStorage.getItem('mafia.out') || '';
    this.supported = !!(window.RTCPeerConnection && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    if (!this.supported) this.permission = 'unsupported';
    this.loop = setInterval(() => this.detectSpeech(), 120);
  }

  setIce(ice) { if (Array.isArray(ice) && ice.length) this.ice = ice; }

  // يجب استدعاؤها من نقرة المستخدم (متطلبات iOS)
  async unlock() {
    try {
      if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (this.ctx.state === 'suspended') await this.ctx.resume();
    } catch (e) {}
    this.audioUnlocked = true;
    for (const p of this.peers.values()) if (p.audio) p.audio.play().catch(() => {});
    this.onUpdate();
  }

  async enableMic() {
    if (!this.supported) return false;
    await this.unlock();
    try {
      const constraints = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } };
      if (this.micDeviceId) constraints.audio.deviceId = { exact: this.micDeviceId };
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia(constraints); }
      catch (e) {
        if (this.micDeviceId && e.name === 'OverconstrainedError') { this.micDeviceId = ''; delete constraints.audio.deviceId; stream = await navigator.mediaDevices.getUserMedia(constraints); }
        else throw e;
      }
      if (this.stream) this.stream.getTracks().forEach(t => t.stop());
      this.stream = stream;
      this.track = stream.getAudioTracks()[0];
      this.permission = 'granted';
      this.attachAnalyser('me', stream);
      this.micOn = true;
      this.apply();
      return true;
    } catch (e) {
      this.permission = e && e.name === 'NotAllowedError' ? 'denied' : 'error';
      this.micOn = false;
      this.onUpdate();
      return false;
    }
  }

  async toggleMic() {
    if (!this.track) return this.enableMic();
    this.micOn = !this.micOn;
    this.apply();
    return this.micOn;
  }
  toggleDeaf() { this.deaf = !this.deaf; this.apply(); }

  async devices() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return { inputs: [], outputs: [] };
    const list = await navigator.mediaDevices.enumerateDevices();
    return {
      inputs: list.filter(d => d.kind === 'audioinput').map((d, i) => ({ id: d.deviceId, label: d.label || 'ميكروفون ' + (i + 1) })),
      outputs: list.filter(d => d.kind === 'audiooutput').map((d, i) => ({ id: d.deviceId, label: d.label || 'سماعة ' + (i + 1) })),
      canPickOutput: 'setSinkId' in HTMLMediaElement.prototype,
    };
  }
  async setMic(deviceId) {
    this.micDeviceId = deviceId;
    try { localStorage.setItem('mafia.mic', deviceId); } catch (e) {}
    const was = this.micOn;
    await this.enableMic();
    if (!was) { this.micOn = false; this.apply(); }
  }
  async setOutput(deviceId) {
    this.outDeviceId = deviceId;
    try { localStorage.setItem('mafia.out', deviceId); } catch (e) {}
    for (const p of this.peers.values()) if (p.audio && p.audio.setSinkId) p.audio.setSinkId(deviceId).catch(() => {});
  }

  // ---------- مزامنة الأقران حسب قائمة اللاعبين المتصلين ----------
  sync(me, humanIds, policy) {
    this.me = me;
    this.policy = policy || this.policy;
    if (!this.supported || !this.policy.enabled) { for (const id of [...this.peers.keys()]) this.drop(id); this.onUpdate(); return; }
    const want = new Set(humanIds.filter(x => x !== me));
    for (const id of [...this.peers.keys()]) if (!want.has(id)) this.drop(id);
    this.helloSent = this.helloSent || new Map();
    for (const id of want) {
      if (this.peers.has(id)) continue;
      if (me < id) this.connect(id); // الطرف الأصغر يبدأ
      else if (Date.now() - (this.helloSent.get(id) || 0) > 8000) { this.helloSent.set(id, Date.now()); this.sendSignal(id, { type: 'hello' }); }
    }
    this.apply();
  }

  newPc(id, initiator) {
    const pc = new RTCPeerConnection({ iceServers: this.ice });
    const peer = { pc, sender: null, audio: null, initiator, gen: (this.peers.get(id)?.gen || 0) + 1, restarts: 0 };
    this.peers.set(id, peer);
    pc.onicecandidate = e => { if (e.candidate) this.sendSignal(id, { type: 'ice', c: e.candidate, gen: peer.gen }); };
    pc.ontrack = e => {
      const stream = e.streams[0] || new MediaStream([e.track]);
      if (!peer.audio) {
        peer.audio = document.createElement('audio');
        peer.audio.autoplay = true; peer.audio.playsInline = true;
        peer.audio.setAttribute('playsinline', '');
        document.getElementById('audio-sink').appendChild(peer.audio);
      }
      peer.audio.srcObject = stream;
      if (this.outDeviceId && peer.audio.setSinkId) peer.audio.setSinkId(this.outDeviceId).catch(() => {});
      peer.audio.play().catch(() => { this.audioUnlocked = false; this.onUpdate(); });
      this.attachAnalyser(id, stream);
      this.apply();
    };
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'failed' && peer.initiator && this.peers.get(id) === peer) this.restart(id);
      if (st === 'disconnected') setTimeout(() => { if (pc.connectionState === 'disconnected' && peer.initiator && this.peers.get(id) === peer) this.restart(id); }, 4000);
      this.onUpdate();
    };
    return peer;
  }

  async connect(id) {
    const peer = this.newPc(id, true);
    const tr = peer.pc.addTransceiver('audio', { direction: 'sendrecv' });
    peer.sender = tr.sender;
    this.applyPeer(id, peer);
    const offer = await peer.pc.createOffer();
    await peer.pc.setLocalDescription(offer);
    this.sendSignal(id, { type: 'offer', sdp: peer.pc.localDescription, gen: peer.gen });
  }

  restart(id) {
    const old = this.peers.get(id);
    if (old && old.restarts > 6) return;
    const r = (old?.restarts || 0) + 1;
    this.drop(id, true);
    setTimeout(() => { if (!this.peers.has(id)) this.connect(id).then(() => { const p = this.peers.get(id); if (p) p.restarts = r; }); }, 500 * r);
  }

  async onSignal(from, data) {
    if (!data || !this.supported) return;
    try {
      if (data.type === 'offer') {
        if (this.peers.has(from)) this.drop(from, true);
        const peer = this.newPc(from, false);
        peer.gen = data.gen;
        await peer.pc.setRemoteDescription(data.sdp);
        const tr = peer.pc.getTransceivers()[0];
        if (tr) { tr.direction = 'sendrecv'; peer.sender = tr.sender; }
        this.applyPeer(from, peer);
        const ans = await peer.pc.createAnswer();
        await peer.pc.setLocalDescription(ans);
        this.sendSignal(from, { type: 'answer', sdp: peer.pc.localDescription, gen: peer.gen });
        (peer.queued || []).forEach(c => peer.pc.addIceCandidate(c).catch(() => {}));
      } else if (data.type === 'answer') {
        const peer = this.peers.get(from);
        if (peer && peer.gen === data.gen && peer.pc.signalingState === 'have-local-offer') {
          await peer.pc.setRemoteDescription(data.sdp);
          (peer.queued || []).forEach(c => peer.pc.addIceCandidate(c).catch(() => {}));
        }
      } else if (data.type === 'ice') {
        const peer = this.peers.get(from);
        if (!peer || peer.gen !== data.gen) return;
        if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(data.c).catch(() => {});
        else (peer.queued = peer.queued || []).push(data.c);
      } else if (data.type === 'hello') {
        // الطرف الآخر أعاد الاتصال — نعيد بناء القناة إن كنا البادئين
        if (this.me && this.me < from) { const p = this.peers.get(from); if (!p || p.pc.connectionState !== 'connected') { this.drop(from, true); this.connect(from); } }
      }
    } catch (e) { console.warn('rtc', e); }
  }

  drop(id, silent) {
    const p = this.peers.get(id);
    if (!p) return;
    try { p.pc.close(); } catch (e) {}
    if (p.audio) { p.audio.srcObject = null; p.audio.remove(); }
    this.peers.delete(id);
    this.speaking.delete(id);
    if (!silent) this.onUpdate();
  }
  dropAll() { for (const id of [...this.peers.keys()]) this.drop(id, true); this.onUpdate(); }

  // ---------- تطبيق سياسة الصوت ----------
  applyPeer(id, peer) {
    const pol = this.policy;
    const send = this.micOn && !!this.track && pol.canSpeak && Array.isArray(pol.sendTo) && pol.sendTo.includes(id);
    if (peer.sender) {
      const want = send ? this.track : null;
      if (peer.sender.track !== want) peer.sender.replaceTrack(want).catch(() => {});
    }
    if (peer.audio) {
      const hear = !this.deaf && Array.isArray(pol.hearFrom) && pol.hearFrom.includes(id);
      peer.audio.muted = !hear;
    }
  }
  apply() {
    for (const [id, p] of this.peers) this.applyPeer(id, p);
    if (this.track) this.track.enabled = this.micOn && this.policy.canSpeak;
    this.onUpdate();
  }
  get transmitting() { return this.micOn && !!this.track && this.policy.canSpeak && this.policy.sendTo.length > 0; }

  // ---------- مؤشر التحدث ----------
  attachAnalyser(id, stream) {
    if (!this.ctx) { try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; } }
    try {
      const src = this.ctx.createMediaStreamSource(stream);
      const an = this.ctx.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      const holder = id === 'me' ? (this.meAnalyser = { an, data: new Uint8Array(an.fftSize) }) : null;
      if (id !== 'me') { const p = this.peers.get(id); if (p) p.analyser = { an, data: new Uint8Array(an.fftSize) }; }
      return holder;
    } catch (e) {}
  }
  level(a) {
    a.an.getByteTimeDomainData(a.data);
    let sum = 0;
    for (let i = 0; i < a.data.length; i++) { const v = (a.data[i] - 128) / 128; sum += v * v; }
    return Math.sqrt(sum / a.data.length);
  }
  detectSpeech() {
    const now = new Set();
    if (this.meAnalyser && this.transmitting && this.level(this.meAnalyser) > 0.04) now.add(this.me);
    for (const [id, p] of this.peers) if (p.analyser && p.audio && !p.audio.muted && this.level(p.analyser) > 0.035) now.add(id);
    let changed = now.size !== this.speaking.size;
    if (!changed) for (const x of now) if (!this.speaking.has(x)) { changed = true; break; }
    if (changed) { this.speaking = now; this.onUpdate('speaking'); }
  }
  status(id) {
    const p = this.peers.get(id);
    return p ? p.pc.connectionState : 'none';
  }
}
window.Voice = Voice;
