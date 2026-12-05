import type { DomainEvent } from "@plantboy/contracts";
import { cueForEvent, PENTATONIC_HZ, type CueNoise, type CueVoice } from "./cues.js";
import { MusicEngine } from "./music.js";

export interface AudioSettings {
  readonly cueVolume: number;
  readonly musicVolume: number;
  readonly reducedSensory: boolean;
  readonly muted: boolean;
}

export interface SpatialAudioPosition {
  readonly x: number;
  readonly y: number;
}

export interface PresentationAudioEvent {
  readonly kind: string;
  readonly sequence?: number;
  readonly position?: SpatialAudioPosition;
  readonly contentId?: string;
  readonly detail?: string;
}

export interface AudioBus {
  unlock(): Promise<void>;
  setSettings(settings: Partial<AudioSettings>): void;
  playEvent(event: DomainEvent | PresentationAudioEvent, position?: SpatialAudioPosition): void;
  setIntensity(intensity: number, rotTiles?: number): void;
  startMusic(): void;
  stopMusic(): void;
  dispose(): void;
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  cueVolume: 0.8,
  musicVolume: 0.55,
  reducedSensory: false,
  muted: false
};

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function audioContextConstructor(): (new () => AudioContext) | undefined {
  if (typeof globalThis.AudioContext === "function") {
    return globalThis.AudioContext;
  }
  const legacy = (globalThis as unknown as { webkitAudioContext?: new () => AudioContext }).webkitAudioContext;
  return legacy;
}

const DEFAULT_ATTACK_S = 0.008;
const ENVELOPE_FLOOR = 0.0001;

export class WebAudioBus implements AudioBus {
  #settings: AudioSettings = DEFAULT_AUDIO_SETTINGS;
  #context: AudioContext | undefined;
  #masterGain: GainNode | undefined;
  #compressor: DynamicsCompressorNode | undefined;
  #cueGain: GainNode | undefined;
  #musicGain: GainNode | undefined;
  #music: MusicEngine | undefined;
  #noiseBuffer: AudioBuffer | undefined;
  #intensity = 0;
  #rotTiles = 0;
  #harvestStreak = 0;
  #lastHarvestAt = 0;
  #activeVoices = 0;
  readonly #gainPool: GainNode[] = [];
  readonly #pannerPool: StereoPannerNode[] = [];
  readonly #maxVoices = 24;

  async unlock(): Promise<void> {
    if (this.#context === undefined) {
      const Constructor = audioContextConstructor();
      if (Constructor === undefined) {
        return;
      }
      this.#context = new Constructor();
      this.#masterGain = this.#context.createGain();
      this.#compressor = this.#context.createDynamicsCompressor();
      this.#compressor.threshold.value = -14;
      this.#compressor.knee.value = 18;
      this.#compressor.ratio.value = 8;
      this.#compressor.attack.value = 0.003;
      this.#compressor.release.value = 0.22;
      this.#cueGain = this.#context.createGain();
      this.#musicGain = this.#context.createGain();
      this.#cueGain.connect(this.#masterGain);
      this.#musicGain.connect(this.#masterGain);
      this.#masterGain.connect(this.#compressor);
      this.#compressor.connect(this.#context.destination);
      this.applyVolumes();
    }
    if (this.#context.state !== "running") {
      await this.#context.resume();
    }
  }

  setSettings(settings: Partial<AudioSettings>): void {
    this.#settings = {
      cueVolume: settings.cueVolume === undefined ? this.#settings.cueVolume : clamp(settings.cueVolume),
      musicVolume: settings.musicVolume === undefined ? this.#settings.musicVolume : clamp(settings.musicVolume),
      reducedSensory: settings.reducedSensory ?? this.#settings.reducedSensory,
      muted: settings.muted ?? this.#settings.muted
    };
    this.applyVolumes();
  }

  setIntensity(intensity: number, rotTiles = this.#rotTiles): void {
    this.#intensity = clamp(intensity);
    this.#rotTiles = Math.max(0, Math.floor(rotTiles));
    this.#music?.setIntensity(this.#intensity, this.#rotTiles);
  }

  playEvent(event: DomainEvent | PresentationAudioEvent, position?: SpatialAudioPosition): void {
    const context = this.#context;
    const cueGain = this.#cueGain;
    if (context === undefined || cueGain === undefined) {
      return;
    }
    const cue = cueForEvent(event);
    if (cue === undefined || (this.#settings.reducedSensory && cue.priority < 3)) {
      return;
    }
    const voices: readonly CueVoice[] = cue.voices ?? [
      { type: cue.accent === true ? "triangle" : "sine", ratio: 1, gain: cue.accent === true ? 0.16 : 0.1 },
      { type: "triangle", ratio: 2, gain: 0.045, duration: 0.025 }
    ];
    const voiceBudget = voices.length + (cue.noise === undefined ? 0 : 1);
    if (this.#activeVoices + voiceBudget > this.#maxVoices) {
      return;
    }
    const now = context.currentTime;
    const sequence = "sequence" in event && typeof event.sequence === "number" ? event.sequence : 0;
    const nowMs = performance.now();
    if (cue.pentatonic === true || event.kind === "plant_harvested") {
      this.#harvestStreak = nowMs - this.#lastHarvestAt < 2800 ? Math.min(5, this.#harvestStreak + 1) : 1;
      this.#lastHarvestAt = nowMs;
    }
    const streakPitch = cue.pentatonic === true
      ? PENTATONIC_HZ[(this.#harvestStreak + sequence) % PENTATONIC_HZ.length] ?? cue.frequency
      : cue.frequency;
    const basePitch = streakPitch * (1 + (cue.accent === true ? (sequence % 5) * 0.025 : 0));

    const panner = this.#pannerPool.pop() ?? context.createStereoPanner();
    panner.pan.value = position === undefined ? 0 : Math.max(-1, Math.min(1, position.x / 12));
    panner.connect(cueGain);
    let outstanding = voiceBudget;
    const releasePart = (): void => {
      outstanding -= 1;
      this.#activeVoices -= 1;
      if (outstanding === 0) {
        panner.disconnect();
        this.#pannerPool.push(panner);
      }
    };

    for (const voice of voices) {
      this.#playVoice(context, panner, voice, basePitch, now, cue.duration, releasePart);
    }
    if (cue.noise !== undefined) {
      this.#playNoise(context, panner, cue.noise, now, releasePart);
    }
    this.#activeVoices += voiceBudget;

    if (cue.priority === 3) {
      this.#music?.duck(cue.duration + 0.4);
    }
  }

  startMusic(): void {
    const context = this.#context;
    const musicGain = this.#musicGain;
    if (context === undefined || musicGain === undefined || this.#music !== undefined) {
      return;
    }
    const engine = new MusicEngine(context, musicGain, this.#sharedNoiseBuffer(context));
    engine.setIntensity(this.#intensity, this.#rotTiles);
    engine.start();
    this.#music = engine;
  }

  stopMusic(): void {
    this.#music?.stop();
    this.#music = undefined;
  }

  dispose(): void {
    this.stopMusic();
    this.#gainPool.length = 0;
    this.#pannerPool.length = 0;
    this.#activeVoices = 0;
    void this.#context?.close();
    this.#context = undefined;
    this.#masterGain = undefined;
    this.#compressor = undefined;
    this.#cueGain = undefined;
    this.#musicGain = undefined;
    this.#noiseBuffer = undefined;
    this.#harvestStreak = 0;
    this.#lastHarvestAt = 0;
  }

  #playVoice(
    context: AudioContext,
    panner: StereoPannerNode,
    voice: CueVoice,
    basePitch: number,
    now: number,
    cueDuration: number,
    onEnded: () => void
  ): void {
    const oscillator = context.createOscillator();
    const envelope = this.#gainPool.pop() ?? context.createGain();
    const start = now + (voice.at ?? 0);
    const duration = voice.duration ?? cueDuration;
    const attack = voice.attack ?? DEFAULT_ATTACK_S;
    const frequency = Math.max(20, basePitch * voice.ratio);
    oscillator.type = voice.type;
    oscillator.frequency.setValueAtTime(frequency, start);
    if (voice.slide !== undefined && voice.slide !== 1) {
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, frequency * voice.slide), start + duration);
    }
    envelope.gain.cancelScheduledValues(now);
    envelope.gain.setValueAtTime(ENVELOPE_FLOOR, start);
    envelope.gain.exponentialRampToValueAtTime(Math.max(ENVELOPE_FLOOR, voice.gain), start + attack);
    envelope.gain.exponentialRampToValueAtTime(ENVELOPE_FLOOR, start + duration);
    oscillator.connect(envelope);
    envelope.connect(panner);
    oscillator.onended = () => {
      oscillator.disconnect();
      envelope.disconnect();
      this.#gainPool.push(envelope);
      onEnded();
    };
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }

  #playNoise(context: AudioContext, panner: StereoPannerNode, noise: CueNoise, now: number, onEnded: () => void): void {
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const envelope = this.#gainPool.pop() ?? context.createGain();
    const start = now + (noise.at ?? 0);
    const attack = noise.attack ?? DEFAULT_ATTACK_S;
    source.buffer = this.#sharedNoiseBuffer(context);
    filter.type = noise.filter ?? "bandpass";
    filter.frequency.value = noise.frequency;
    filter.Q.value = noise.q ?? 1;
    envelope.gain.cancelScheduledValues(now);
    envelope.gain.setValueAtTime(ENVELOPE_FLOOR, start);
    envelope.gain.exponentialRampToValueAtTime(Math.max(ENVELOPE_FLOOR, noise.gain), start + attack);
    envelope.gain.exponentialRampToValueAtTime(ENVELOPE_FLOOR, start + noise.duration);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(panner);
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      envelope.disconnect();
      this.#gainPool.push(envelope);
      onEnded();
    };
    source.start(start, Math.random() * 0.4, Math.min(0.6, noise.duration + 0.05));
  }

  #sharedNoiseBuffer(context: AudioContext): AudioBuffer {
    if (this.#noiseBuffer === undefined) {
      const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
      const data = buffer.getChannelData(0);
      for (let index = 0; index < data.length; index += 1) {
        data[index] = Math.random() * 2 - 1;
      }
      this.#noiseBuffer = buffer;
    }
    return this.#noiseBuffer;
  }

  private applyVolumes(): void {
    if (this.#masterGain !== undefined) {
      this.#masterGain.gain.value = this.#settings.muted ? 0 : 1;
    }
    if (this.#cueGain !== undefined) {
      this.#cueGain.gain.value = this.#settings.cueVolume;
    }
    if (this.#musicGain !== undefined) {
      this.#musicGain.gain.value = this.#settings.musicVolume;
    }
  }
}

export function createAudioBus(settings: Partial<AudioSettings> = {}): AudioBus {
  const bus = new WebAudioBus();
  bus.setSettings(settings);
  return bus;
}

export { cueForEvent, PENTATONIC_HZ } from "./cues.js";
export type { Cue, CueNoise, CueVoice } from "./cues.js";

export const AUDIO_BOUNDARY = "sequenced-domain-events" as const;
