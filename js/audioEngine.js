/* ============================================================================
 * audioEngine.js — HTML5 Audio + Web Audio API 5-band EQ & Fade Graph
 * Configured with crossOrigin='anonymous' for seamless ravenfall-audio:// use.
 * ============================================================================ */
(function (global) {
  'use strict';

  const EQ_FREQS = [60, 230, 910, 3600, 14000];
  const EQ_PRESETS = {
    flat: [0, 0, 0, 0, 0],
    bass: [6, 4.5, 0.5, 0, 1],
    vocal: [-2, -1, 3.5, 4, 1.5],
    electronic: [5, 3, -1, 2.5, 4.5],
    acoustic: [3, 1.5, 0.5, 2.5, 3],
    late: [-3, 0, 2, 1, -2.5]
  };

  class AudioEngine {
    constructor() {
      this.audio = new Audio();
      this.audio.crossOrigin = 'anonymous';
      this.audio.preload = 'metadata';
      this.ctx = null;
      this.source = null;
      this.filters = [];
      this.fadeGain = null;
      this.eqGains = [0, 0, 0, 0, 0];
      this.volume = 0.85;
      this.muted = false;
      this.audio.volume = this.volume;
    }

    ensureContext() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        return;
      }

      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.source = this.ctx.createMediaElementSource(this.audio);

      this.filters = EQ_FREQS.map((freq, idx) => {
        const filter = this.ctx.createBiquadFilter();
        filter.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
        filter.frequency.value = freq;
        filter.Q.value = 1.0;
        filter.gain.value = this.eqGains[idx] || 0;
        return filter;
      });

      this.fadeGain = this.ctx.createGain();
      this.fadeGain.gain.value = 1;

      let node = this.source;
      for (const filter of this.filters) {
        node.connect(filter);
        node = filter;
      }
      node.connect(this.fadeGain);
      this.fadeGain.connect(this.ctx.destination);
    }

    load(url) {
      this.resetFade();
      this.audio.src = url;
      this.audio.load();
    }

    async play() {
      this.ensureContext();
      this.resetFade();
      return this.audio.play();
    }

    pause() {
      this.audio.pause();
    }

    seek(seconds) {
      if (!Number.isFinite(this.audio.duration) || this.audio.duration <= 0) return;
      this.audio.currentTime = Math.max(0, Math.min(this.audio.duration, seconds));
    }

    setVolume(val) {
      const clamped = Math.max(0, Math.min(1, Number(val)));
      this.volume = clamped;
      if (!this.muted) this.audio.volume = clamped;
    }

    setMuted(muted) {
      this.muted = Boolean(muted);
      this.audio.muted = this.muted;
      if (!this.muted) this.audio.volume = this.volume;
    }

    setBandGain(index, gainDb) {
      const val = Math.max(-12, Math.min(12, Number(gainDb)));
      this.eqGains[index] = val;
      if (this.filters[index] && this.ctx) {
        this.filters[index].gain.setTargetAtTime(val, this.ctx.currentTime, 0.03);
      }
    }

    applyEqGains(gains) {
      gains.forEach((g, idx) => this.setBandGain(idx, g));
    }

    fadeOutAndPause(durationSec = 4) {
      if (!this.ctx || !this.fadeGain) {
        this.pause();
        return;
      }
      const now = this.ctx.currentTime;
      this.fadeGain.gain.cancelScheduledValues(now);
      this.fadeGain.gain.setValueAtTime(this.fadeGain.gain.value, now);
      this.fadeGain.gain.linearRampToValueAtTime(0.0001, now + durationSec);
      setTimeout(() => {
        this.pause();
        this.resetFade();
      }, durationSec * 1000 + 80);
    }

    resetFade() {
      if (this.ctx && this.fadeGain) {
        const now = this.ctx.currentTime;
        this.fadeGain.gain.cancelScheduledValues(now);
        this.fadeGain.gain.setValueAtTime(1, now);
      }
    }

    get currentTime() { return this.audio.currentTime || 0; }
    get duration() { return Number.isFinite(this.audio.duration) ? this.audio.duration : 0; }
    get paused() { return this.audio.paused; }
    on(event, handler) { this.audio.addEventListener(event, handler); }
  }

  global.PulseAudioEngine = AudioEngine;
  global.PulseEqPresets = EQ_PRESETS;
})(window);
