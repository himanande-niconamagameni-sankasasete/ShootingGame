// Procedural Web Audio API synthesizer for BGM and arcade SFX.
// Zero external audio files — everything is synthesized cleanly in real time.

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private muted = false;
  private bgmTimer: number | null = null;
  private bgmStep = 0;
  private bgmMode: 'none' | 'normal' | 'boss' = 'none';
  private lastLockTime = 0;
  private lastShotTime = 0;
  private lastPingTime = 0;

  public isMuted(): boolean {
    return this.muted;
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.45;
      this.masterGain.connect(this.ctx.destination);

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = 0.36;
      this.bgmGain.connect(this.masterGain);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.72;
      this.sfxGain.connect(this.masterGain);

      this.createNoiseBuffer();
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.45, this.ctx.currentTime, 0.03);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  private createNoiseBuffer(): void {
    if (!this.ctx) return;
    const length = this.ctx.sampleRate * 1.5;
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  public startBgm(mode: 'normal' | 'boss'): void {
    if (this.bgmMode === mode && this.bgmTimer !== null) return;
    this.stopBgm();
    this.bgmMode = mode;
    this.bgmStep = 0;

    const tempoMs = mode === 'boss' ? 112 : 128; // ~134 / 117 BPM 16th-note pulse
    this.bgmTimer = window.setInterval(() => {
      if (!this.ctx || !this.bgmGain || this.ctx.state !== 'running' || this.muted) return;
      this.playBgmStep(this.bgmStep, this.bgmMode === 'boss');
      this.bgmStep = (this.bgmStep + 1) % 32;
    }, tempoMs);
  }

  public stopBgm(): void {
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    this.bgmMode = 'none';
  }

  private midiToFreq(midi: number): number {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  private playBgmStep(step: number, isBoss: boolean): void {
    if (!this.ctx || !this.bgmGain) return;
    const now = this.ctx.currentTime;

    if (!isBoss) {
      // Classic Xevious-meets-modern-synth driving pulse in C minor / Eb major
      const bassPattern = [
        48, 48, 60, 48, 48, 55, 48, 60,
        46, 46, 58, 46, 46, 53, 46, 58,
        44, 44, 56, 44, 44, 51, 44, 56,
        46, 46, 58, 46, 55, 58, 62, 55,
      ];
      const leadPattern = [
        72, 0, 75, 0, 79, 0, 75, 74,
        70, 0, 74, 0, 77, 0, 74, 0,
        68, 0, 72, 0, 75, 0, 72, 74,
        74, 0, 77, 79, 82, 0, 79, 77,
      ];

      this.playSynthNote(this.midiToFreq(bassPattern[step]), now, 0.105, 'triangle', 0.24, 560);
      if (step % 4 === 0) {
        this.playDrumKick(now, 0.26);
      }
      if (step % 4 === 2) {
        this.playHiHat(now, 0.08);
      }
      const lead = leadPattern[step];
      if (lead > 0) {
        this.playSynthNote(this.midiToFreq(lead), now, 0.16, 'square', 0.075, 1900);
      }
      if (step % 8 === 0) {
        this.playSynthNote(this.midiToFreq(lead > 0 ? lead - 12 : 60), now, 0.36, 'sawtooth', 0.04, 900);
      }
    } else {
      // Intense boss theme in D minor with urgent chromatic bassline
      const bassBoss = [
        38, 38, 50, 38, 38, 50, 41, 38,
        38, 38, 50, 38, 43, 38, 44, 43,
        34, 34, 46, 34, 34, 46, 38, 34,
        33, 45, 33, 45, 37, 49, 45, 37,
      ];
      const leadBoss = [
        74, 77, 81, 0, 80, 79, 77, 74,
        74, 0, 77, 81, 86, 0, 84, 81,
        70, 74, 77, 0, 79, 77, 74, 70,
        69, 0, 73, 76, 81, 79, 76, 73,
      ];

      this.playSynthNote(this.midiToFreq(bassBoss[step]), now, 0.095, 'sawtooth', 0.16, 480);
      if (step % 2 === 0) {
        this.playDrumKick(now, 0.25);
      }
      if (step % 4 === 2) {
        this.playSnare(now, 0.14);
      }
      const lead = leadBoss[step];
      if (lead > 0) {
        this.playSynthNote(this.midiToFreq(lead), now, 0.13, 'square', 0.09, 2400);
      }
    }
  }

  private playSynthNote(
    freq: number,
    time: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    filterCutoff: number
  ): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterCutoff, time);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(volume, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.bgmGain);

    osc.start(time);
    osc.stop(time + duration + 0.02);
  }

  private playDrumKick(time: number, volume: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, time);
    osc.frequency.exponentialRampToValueAtTime(38, time + 0.11);

    gain.gain.setValueAtTime(volume, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.12);

    osc.connect(gain);
    gain.connect(this.bgmGain);
    osc.start(time);
    osc.stop(time + 0.13);
  }

  private playHiHat(time: number, volume: number): void {
    if (!this.ctx || !this.bgmGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 6500;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.035);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.bgmGain);
    src.start(time);
    src.stop(time + 0.04);
  }

  private playSnare(time: number, volume: number): void {
    if (!this.ctx || !this.bgmGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1800;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.09);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.bgmGain);
    src.start(time);
    src.stop(time + 0.1);
  }

  // --- SFX ---

  public playZapper(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastShotTime < 0.055) return;
    this.lastShotTime = now;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.07);

    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playBlasterDrop(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(760, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.28);

    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.31);
  }

  public playLockOn(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastLockTime < 0.26) return;
    this.lastLockTime = now;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1480, now);
    osc.frequency.setValueAtTime(1980, now + 0.03);

    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playArmorPing(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastPingTime < 0.07) return;
    this.lastPingTime = now;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1650, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.09);

    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playExplosion(scale: 'small' | 'medium' | 'large' = 'small'): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const duration = scale === 'large' ? 0.85 : scale === 'medium' ? 0.42 : 0.22;
    const vol = scale === 'large' ? 0.45 : scale === 'medium' ? 0.28 : 0.18;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(scale === 'large' ? 1400 : 2100, now);
    filter.frequency.exponentialRampToValueAtTime(120, now + duration);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start(now);
    src.stop(now + duration + 0.03);

    // Sub punch for medium/large explosions
    if (scale !== 'small') {
      const sub = this.ctx.createOscillator();
      const sGain = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(scale === 'large' ? 110 : 145, now);
      sub.frequency.exponentialRampToValueAtTime(28, now + duration * 0.85);
      sGain.gain.setValueAtTime(vol * 0.9, now);
      sGain.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.9);
      sub.connect(sGain);
      sGain.connect(this.sfxGain);
      sub.start(now);
      sub.stop(now + duration);
    }
  }

  public playSmartBomb(): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    // Deep sub-drop shockwave
    const sub = this.ctx.createOscillator();
    const sGain = this.ctx.createGain();
    sub.type = 'sawtooth';
    const sFilter = this.ctx.createBiquadFilter();
    sFilter.type = 'lowpass';
    sFilter.frequency.setValueAtTime(900, now);
    sFilter.frequency.exponentialRampToValueAtTime(90, now + 0.95);
    sub.frequency.setValueAtTime(240, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.9);
    sGain.gain.setValueAtTime(0.38, now);
    sGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.0);
    sub.connect(sFilter);
    sFilter.connect(sGain);
    sGain.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 1.05);

    // Shimmering EMP sweep
    const sweep = this.ctx.createOscillator();
    const swGain = this.ctx.createGain();
    sweep.type = 'sine';
    sweep.frequency.setValueAtTime(420, now);
    sweep.frequency.exponentialRampToValueAtTime(2400, now + 0.25);
    sweep.frequency.exponentialRampToValueAtTime(310, now + 0.85);
    swGain.gain.setValueAtTime(0.22, now);
    swGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
    sweep.connect(swGain);
    swGain.connect(this.sfxGain);
    sweep.start(now);
    sweep.stop(now + 0.92);

    // Wide filtered burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const nFilter = this.ctx.createBiquadFilter();
    nFilter.type = 'bandpass';
    nFilter.frequency.setValueAtTime(2600, now);
    nFilter.frequency.exponentialRampToValueAtTime(220, now + 0.9);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.34, now);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);
    src.connect(nFilter);
    nFilter.connect(nGain);
    nGain.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 1.0);
  }

  public playBonusChime(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [659.25, 880, 1174.66, 1318.5];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.065;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  public playUiSelect(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(930, now + 0.06);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public dispose(): void {
    this.stopBgm();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
