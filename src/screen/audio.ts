import { GAME_CONFIG } from '../shared/config.js';
import type { ShotType } from '../shared/types.js';

// Four dry paddle hits, one court bounce, then a separate applause tail.
// Decode once, never fetch or synthesize on the contact path.
const courtUrl = new URL('./court.wav', import.meta.url).href;
const slice = .1;
const applause = 5;

export class GameAudio {
  private ctx?: AudioContext;
  private master?: GainNode;
  private samples?: AudioBuffer;
  private muted = false;
  private lastIndex = -1;
  private lastCheer = -Infinity;

  isMuted() { return this.muted; }

  toggleMute() {
    this.muted = !this.muted;
    if (!this.muted) this.unlock();
    if (this.master) this.master.gain.value = this.muted ? 0 : GAME_CONFIG.audio.masterVolume;
    return this.muted;
  }

  unlock() {
    if (!this.ctx) {
      const Context = window.AudioContext ||
        (window as Window & {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
      if (!Context) return;
      const ctx = this.ctx = new Context({latencyHint:'interactive'});
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : GAME_CONFIG.audio.masterVolume;
      this.master.connect(ctx.destination);
      void fetch(courtUrl).then(r => r.arrayBuffer()).then(bytes => ctx.decodeAudioData(bytes))
        .then(buffer => { this.samples = buffer; })
        .catch(() => console.warn('Court audio unavailable'));
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(()=>{});
  }

  private play(index:number, volume:number, rate:number, cutoff?:number) {
    const ctx = this.ctx;
    if (this.muted || !ctx || ctx.state !== 'running' || !this.samples || !this.master) return;
    const source = ctx.createBufferSource();
    source.buffer = this.samples;
    source.playbackRate.value = rate;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    gain.connect(this.master);
    if (cutoff) {
      const filter = ctx.createBiquadFilter();
      filter.frequency.value = cutoff;
      source.connect(filter).connect(gain);
    } else source.connect(gain);
    source.start(0, index * slice, index === applause ? this.samples.duration - applause * slice : slice);
  }

  playPaddleHit(power:number, shot:ShotType, far=false, sweet=false) {
    const p = Math.max(0, Math.min(1, power));
    const strength = shot==='smash' ? 1 : shot==='dink' ? p*.42 : shot==='drop' ? p*.65 : p;
    const first = strength < .48 ? 0 : 2;
    let index = first + Math.floor(Math.random()*2);
    if (index === this.lastIndex) index ^= 1;
    this.lastIndex = index;
    const rate = .97 + .075*strength + .018*Math.random() + (sweet ? .025 : 0);
    this.play(index, (.46 + strength*.7)*(far ? .69 : 1), rate, far ? 5500 : undefined);
  }

  playBounce(speed:number) { this.play(4, .24 + Math.min(.32,speed*.02), .86); }
  playWallHit(speed:number) { this.play(4, .30 + Math.min(.36,speed*.02), 1.18); }
  playGlassHit(speed:number) { this.play(0, .3 + Math.min(.4,speed*.022), 1.2); }
  playNetHit() { this.play(4, .23, .79, 1050); }

  playPoint(won:boolean) { this.playCrowdCheer(won ? .29 : .19); }
  playCrowdCheer(volume=.36) {
    if (!this.ctx || this.ctx.currentTime - this.lastCheer < 2.5) return;
    this.lastCheer = this.ctx.currentTime;
    this.play(applause, volume, .96 + Math.random()*.08);
  }
}
