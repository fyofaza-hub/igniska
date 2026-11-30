'use client';

const MUTE_STORAGE_KEY = 'ignis_sound_muted';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private initializedMute = false;
  private listeners = new Set<() => void>();

  private loadMutedPreference() {
    if (this.initializedMute || typeof window === 'undefined') return;
    this.initializedMute = true;
    this.muted = window.localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
  }

  public isMuted(): boolean {
    this.loadMutedPreference();
    return this.muted;
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public toggleMute(): boolean {
    this.loadMutedPreference();
    this.muted = !this.muted;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(MUTE_STORAGE_KEY, String(this.muted));
    }
    if (!this.muted) {
      this.unlock();
      this.playClick();
    }
    this.listeners.forEach((fn) => fn());
    return this.muted;
  }

  /**
   * Must be called inside a user gesture (click / keydown) to safely create & resume AudioContext.
   */
  public unlock(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;

      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    durationSec: number,
    type: OscillatorType,
    volume: number,
    delaySec = 0
  ) {
    this.loadMutedPreference();
    if (this.muted) return;

    const ctx = this.unlock();
    if (!ctx || ctx.state === 'closed') return;

    try {
      const now = ctx.currentTime + delaySec;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(
          Math.max(20, freqEnd),
          now + durationSec
        );
      }

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + durationSec + 0.02);
    } catch {
      // Never throw on audio playback
    }
  }

  public playClick() {
    this.playTone(640, 420, 0.055, 'triangle', 0.12);
  }

  public playCorrect() {
    this.playTone(523.25, 523.25, 0.11, 'triangle', 0.16, 0);
    this.playTone(659.25, 659.25, 0.12, 'triangle', 0.16, 0.07);
    this.playTone(783.99, 783.99, 0.2, 'sine', 0.18, 0.14);
  }

  public playWrong() {
    this.playTone(230, 165, 0.16, 'sawtooth', 0.1, 0);
    this.playTone(175, 130, 0.22, 'triangle', 0.14, 0.1);
  }

  public playFinish() {
    this.playTone(523.25, 523.25, 0.12, 'triangle', 0.15, 0);
    this.playTone(659.25, 659.25, 0.12, 'triangle', 0.15, 0.09);
    this.playTone(783.99, 783.99, 0.14, 'triangle', 0.16, 0.18);
    this.playTone(1046.5, 1046.5, 0.34, 'sine', 0.18, 0.28);
  }

  public playTick(urgent = false) {
    this.playTone(urgent ? 980 : 760, urgent ? 840 : 680, 0.035, 'sine', urgent ? 0.09 : 0.055);
  }

  public playEliminated() {
    this.playTone(260, 140, 0.22, 'sawtooth', 0.11, 0);
    this.playTone(140, 80, 0.32, 'triangle', 0.14, 0.16);
  }
}

export const soundEngine = new SoundEngine();
