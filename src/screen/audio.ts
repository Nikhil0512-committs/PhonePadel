import { GAME_CONFIG } from '../shared/config.js';
import type { ShotType } from '../shared/types.js';

/**
 * Procedural Web Audio synthesizer with distinct shot sound signatures.
 */
export class GameAudio {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.muted) this.stopCommentary();
    return this.muted;
  }

  unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.createNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  playSweetSpot():void {
    if(this.muted || !this.ensureReady() || !this.ctx) return;
    const ctx=this.ctx;
    for(const hz of [988,1480]) {
      const start=ctx.currentTime+(hz===988?0:.033);
      const bell=ctx.createOscillator(),gain=ctx.createGain();
      bell.frequency.value=hz;
      gain.gain.setValueAtTime(.0001,start);
      gain.gain.exponentialRampToValueAtTime(.14*GAME_CONFIG.audio.masterVolume,start+.005);
      gain.gain.exponentialRampToValueAtTime(.0001,start+.18);
      bell.connect(gain).connect(ctx.destination);
      bell.start(start);bell.stop(start+.19);
    }
  }

  playPaddleHit(power = 0.6, shot: ShotType = 'drive'): void {
    if (this.muted || !this.ensureReady() || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vol = GAME_CONFIG.audio.masterVolume * (0.34 + power * 0.56);

    if (shot === 'smash') {
      // Booming overhead crack + low sub punch
      const sub = this.ctx.createOscillator();
      const subG = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(190, now);
      sub.frequency.exponentialRampToValueAtTime(52, now + 0.14);
      subG.gain.setValueAtTime(vol * 0.85, now);
      subG.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      sub.connect(subG);
      subG.connect(this.ctx.destination);
      sub.start(now);
      sub.stop(now + 0.17);
      this.playNoiseBurst(0.045, 2800, vol * 0.65);
    }

    if (shot === 'slice' || shot === 'bandeja') {
      // Brushed underspin chop hiss + crisp tap
      this.playNoiseBurst(0.065, 3400, vol * 0.42);
    }

    if (shot === 'topspin') {
      // Upward whippy zip
      const zip = this.ctx.createOscillator();
      const zipG = this.ctx.createGain();
      zip.type = 'sine';
      zip.frequency.setValueAtTime(340, now);
      zip.frequency.exponentialRampToValueAtTime(860, now + 0.06);
      zipG.gain.setValueAtTime(vol * 0.25, now);
      zipG.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      zip.connect(zipG);
      zipG.connect(this.ctx.destination);
      zip.start(now);
      zip.stop(now + 0.08);
    }

    const freqMap: Record<ShotType, number> = {
      serve: 430,
      dink: 340,
      drop: 365,
      drive: GAME_CONFIG.audio.paddleBaseFreq + power * 180,
      topspin: 490 + power * 140,
      slice: 410 + power * 100,
      volley: 520 + power * 120,
      lob: 375,
      bandeja: 460,
      smash: 610,
    };

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const baseFreq = freqMap[shot];
    osc.type = shot === 'volley' ? 'square' : 'triangle';
    osc.frequency.setValueAtTime(baseFreq * 1.35, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.52, now + (shot === 'dink' || shot === 'drop' ? 0.055 : 0.075));

    const toneVol = shot === 'volley' ? vol * 0.42 : shot === 'dink' || shot === 'drop' ? vol * 0.6 : vol;
    gain.gain.setValueAtTime(toneVol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.095);

    this.playNoiseBurst(0.025, 1900 + power * 900, vol * 0.3);
  }

  playBounce(speed = 5): void {
    if (this.muted || !this.ensureReady() || !this.ctx) return;
    const now = this.ctx.currentTime;
    const strength = Math.min(1, Math.max(0.15, speed / 9));
    const vol = GAME_CONFIG.audio.masterVolume * 0.35 * strength;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(GAME_CONFIG.audio.bounceFreq + strength * 120, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.065);

    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  playWallHit(speed = 7): void {
    if (this.muted || !this.ensureReady() || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vol = GAME_CONFIG.audio.masterVolume * Math.min(0.65, 0.25 + speed / 22);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.08);
    gain.gain.setValueAtTime(vol * 0.35, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
    this.playNoiseBurst(0.03, 950, vol * 0.28);
  }

  playNetHit(): void {
    if (this.muted || !this.ensureReady() || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vol = GAME_CONFIG.audio.masterVolume * 0.45;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(GAME_CONFIG.audio.netFreq, now);
    osc.frequency.exponentialRampToValueAtTime(60, now + 0.16);
    gain.gain.setValueAtTime(vol * 0.4, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);
    this.playNoiseBurst(0.07, 480, vol * 0.35);
  }

  playFault(): void {
    if (this.muted || !this.ensureReady() || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vol = GAME_CONFIG.audio.masterVolume * 0.42;

    [0, 0.13].forEach((delay, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      const freq = idx === 0 ? GAME_CONFIG.audio.faultFreq * 1.1 : GAME_CONFIG.audio.faultFreq * 0.85;
      osc.frequency.setValueAtTime(freq, now + delay);
      gain.gain.setValueAtTime(vol * 0.45, now + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.12);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + 0.13);
    });
  }

  playPoint(wonByHuman: boolean): void {
    if (this.muted || !this.ensureReady() || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vol = GAME_CONFIG.audio.masterVolume * 0.38;
    const notes = wonByHuman ? [523.25, 659.25, 783.99] : [392, 329.63];

    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.085;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(vol, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.3);
    });

    if (wonByHuman) {
      this.playCrowdCheer(0.65, 0.26);
    }
  }

  playGlassHit(speed = 8): void {
    if (this.muted || !this.ensureReady() || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vol = GAME_CONFIG.audio.masterVolume * Math.min(0.65, 0.25 + speed / 24);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(690, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.09);
    gain.gain.setValueAtTime(vol * 0.55, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
    this.playNoiseBurst(0.035, 2400, vol * 0.35);
  }

  playSuperShot(): void {
    if (this.muted || !this.ensureReady() || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vol = GAME_CONFIG.audio.masterVolume * 0.72;
    [220, 440, 880].forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = idx === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.9, now + 0.18);
      gain.gain.setValueAtTime(vol * (idx === 0 ? 0.35 : 0.28), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.25);
    });
    this.playNoiseBurst(0.11, 3200, vol * 0.45);
  }

  private commentaryMode = localStorage.getItem('phonepadel.commentary.v2') ?? 'captions';
  get captionsEnabled() { return this.commentaryMode !== 'off'; }
  get commentaryLabel() {
    return this.commentaryMode === 'voice' ? 'Voice + captions' : this.captionsEnabled ? 'Captions' : 'Off';
  }
  private speaking = false;

  toggleCommentary(): void {
    this.commentaryMode = this.commentaryMode === 'captions' ? 'voice' :
      this.commentaryMode === 'voice' ? 'off' : 'captions';
    localStorage.setItem('phonepadel.commentary.v2', this.commentaryMode);
    this.stopCommentary();
  }

  stopCommentary(): void {
    if (this.speaking) window.speechSynthesis?.cancel();
    this.speaking = false;
  }

  speakCallout(text: string, priority: boolean): void {
    if (this.muted || this.commentaryMode !== 'voice' || !window.speechSynthesis) return;
    try {
      const synth = window.speechSynthesis;
      // Don't queue play-by-play behind an earlier point. Allow one result to follow it.
      if (synth.pending || (synth.speaking && !priority)) return;
      const u = new SpeechSynthesisUtterance(text);
      const voices = synth.getVoices().filter(v => /^en[-_]/i.test(v.lang));
      const voice = voices.find(v => /natural|enhanced|premium/i.test(v.name))
        ?? voices.find(v => v.default) ?? voices.find(v => v.localService) ?? voices[0];
      if (voice) u.voice = voice;
      u.lang = voice?.lang ?? 'en-US';
      const excited = text.includes('!');
      u.rate = excited ? 1.13 : 1.04;
      u.pitch = excited ? 1.04 : 0.97;
      u.volume = 0.72;
      u.onend = u.onerror = () => { this.speaking = synth.pending || synth.speaking; };
      this.speaking = true;
      synth.speak(u);
    } catch {
      // Captions still work when speech synthesis isn't available.
    }
  }

  private clutch=false;
  setClutch(on:boolean) {
    if(on && !this.clutch) this.playCrowdCheer(.85,.13);
    this.clutch=on;
  }

  playCrowdCheer(durationSec = 0.9, level = 0.28): void {
    if (this.muted || !this.ensureReady() || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1100, now);
    filter.Q.setValueAtTime(1.1, now);

    const gain = this.ctx.createGain();
    const vol = GAME_CONFIG.audio.masterVolume * level;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.14);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + durationSec + 0.05);
  }

  private playNoiseBurst(durationSec: number, centerFreq: number, volume: number): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(centerFreq, now);
    filter.Q.setValueAtTime(2.0, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + durationSec + 0.01);
  }

  private ensureReady(): boolean {
    if (!this.ctx) this.unlock();
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  private createNoiseBuffer(): void {
    if (!this.ctx) return;
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * 1.2);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }
}
