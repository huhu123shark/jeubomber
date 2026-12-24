'use strict';

// =========================================================================
// SYNTHÉTISEUR AUDIO ARCADE (WEB AUDIO API)
// =========================================================================

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.onSfxEvent = null;
  }

  unlock() {
    if (!this.enabled) return;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _emit(name, arg = null) {
    if (typeof this.onSfxEvent === 'function') {
      this.onSfxEvent(name, arg);
    }
  }

  tone(freq, dur, type = 'square', gainVal = 0.08, endFreq = null) {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
    }
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur);
  }

  noise(dur, gainVal = 0.14, lowpass = 650) {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const sampleCount = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / sampleCount, 1.4);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(lowpass, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
  }

  playPlace(fromRemote = false) {
    if (!fromRemote) this._emit('place');
    this.tone(190, 0.07, 'triangle', 0.09, 110);
  }

  playKick(fromRemote = false) {
    if (!fromRemote) this._emit('kick');
    this.tone(260, 0.08, 'square', 0.07, 460);
  }

  playThrow(fromRemote = false) {
    if (!fromRemote) this._emit('throw');
    this.tone(320, 0.11, 'triangle', 0.08, 620);
  }

  playBounce(fromRemote = false) {
    if (!fromRemote) this._emit('bounce');
    this.tone(420, 0.06, 'sine', 0.08, 560);
  }

  playShield(fromRemote = false) {
    if (!fromRemote) this._emit('shield');
    this.tone(880, 0.12, 'triangle', 0.09, 1320);
  }

  playStun(fromRemote = false) {
    if (!fromRemote) this._emit('stun');
    this.tone(280, 0.18, 'sawtooth', 0.07, 130);
  }

  playMine(fromRemote = false) {
    if (!fromRemote) this._emit('mine');
    this.tone(920, 0.08, 'square', 0.06, 620);
  }

  playExplode(big = false, fromRemote = false) {
    if (!fromRemote) this._emit('explode', big ? 1 : 0);
    this.noise(big ? 0.36 : 0.24, big ? 0.20 : 0.13, big ? 480 : 720);
    this.tone(big ? 110 : 140, big ? 0.26 : 0.16, 'sawtooth', 0.08, 32);
  }

  playPickup(good = true, fromRemote = false) {
    if (!fromRemote) this._emit('pickup', good ? 1 : 0);
    if (good) {
      this.tone(523, 0.07, 'square', 0.06, 659);
      setTimeout(() => this.tone(784, 0.09, 'square', 0.06, 1046), 55);
    } else {
      this.tone(240, 0.18, 'sawtooth', 0.07, 95);
    }
  }

  playDeath(fromRemote = false) {
    if (!fromRemote) this._emit('death');
    this.tone(420, 0.12, 'sawtooth', 0.08, 220);
    setTimeout(() => this.tone(210, 0.22, 'sawtooth', 0.08, 70), 110);
  }

  playHurry(fromRemote = false) {
    if (!fromRemote) this._emit('hurry');
    this.tone(660, 0.1, 'square', 0.08);
    setTimeout(() => this.tone(880, 0.14, 'square', 0.08), 120);
  }

  playPressure(fromRemote = false) {
    if (!fromRemote) this._emit('pressure');
    this.tone(95, 0.06, 'square', 0.05, 55);
  }

  playWin(fromRemote = false) {
    if (!fromRemote) this._emit('win');
    const notes = [523, 659, 784, 1046];
    notes.forEach((n, idx) => setTimeout(() => this.tone(n, 0.14, 'square', 0.07), idx * 95));
  }

  playCountdown(isGo) {
    this.tone(isGo ? 880 : 440, isGo ? 0.22 : 0.1, 'square', 0.07);
  }

  playTick() {
    this.tone(520 + Math.random() * 180, 0.035, 'triangle', 0.035);
  }

  playLockIn(pitch = 1) {
    this.tone(520 * pitch, 0.08, 'triangle', 0.065, 780 * pitch);
  }

  playGhostEnter() {
    this.tone(320, 0.18, 'sine', 0.08, 640);
    setTimeout(() => this.tone(480, 0.26, 'sine', 0.06, 920), 90);
  }

  playRemoteSfx(name, arg) {
    switch (name) {
      case 'place':    this.playPlace(true); break;
      case 'kick':     this.playKick(true); break;
      case 'throw':    this.playThrow(true); break;
      case 'bounce':   this.playBounce(true); break;
      case 'shield':   this.playShield(true); break;
      case 'stun':     this.playStun(true); break;
      case 'mine':     this.playMine(true); break;
      case 'explode':  this.playExplode(!!arg, true); break;
      case 'pickup':   this.playPickup(!!arg, true); break;
      case 'death':    this.playDeath(true); break;
      case 'hurry':    this.playHurry(true); break;
      case 'pressure': this.playPressure(true); break;
      case 'win':      this.playWin(true); break;
    }
  }
}

const sfx = new SoundEngine();
