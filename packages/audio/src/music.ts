/**
 * Look-ahead pattern sequencer ("two clocks"): a coarse 25 ms JS timer pumps the
 * scheduler, which books Web Audio events up to 100 ms ahead on the context's exact
 * clock. Layers: root–fifth triangle bass, a generative C-pentatonic lead with rests,
 * filtered-noise percussion, and a quiet detuned rot layer driven by rot pressure.
 * Intensity raises tempo (~70 → 110 BPM) and note density.
 */

const PUMP_INTERVAL_MS = 25;
const LOOKAHEAD_S = 0.1;
const STEPS_PER_BAR = 16;
const BASS_ROOT_HZ = 65.41; // C2
const BASS_FIFTH_HZ = 98.0; // G2
const LEAD_SCALE_HZ = [261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 783.99, 880] as const;
const MUSIC_TRIM = 0.3;
const DUCK_LEVEL = 0.7; // ≈ −3 dB while a priority-3 cue speaks

interface NoteSpec {
  readonly type: OscillatorType;
  readonly frequency: number;
  readonly time: number;
  readonly duration: number;
  readonly gain: number;
  readonly attack?: number;
  readonly slideTo?: number;
}

export class MusicEngine {
  readonly #context: AudioContext;
  readonly #noiseBuffer: AudioBuffer;
  readonly #trim: GainNode;
  readonly #duck: GainNode;
  readonly #rotGain: GainNode;
  readonly #rotOscillators: OscillatorNode[] = [];
  #timer: ReturnType<typeof setInterval> | undefined;
  #nextStepTime = 0;
  #step = 0;
  #bar = 0;
  #intensity = 0;
  #leadDegree = 3;
  #stopped = false;

  constructor(context: AudioContext, destination: AudioNode, noiseBuffer: AudioBuffer) {
    this.#context = context;
    this.#noiseBuffer = noiseBuffer;
    this.#trim = context.createGain();
    this.#duck = context.createGain();
    this.#rotGain = context.createGain();
    this.#trim.gain.value = MUSIC_TRIM;
    this.#duck.gain.value = 1;
    this.#rotGain.gain.value = 0.0001;
    this.#trim.connect(this.#duck);
    this.#duck.connect(destination);
    this.#rotGain.connect(this.#trim);
  }

  start(): void {
    if (this.#timer !== undefined || this.#stopped) {
      return;
    }
    this.#nextStepTime = this.#context.currentTime + 0.06;
    this.#startRotLayer();
    this.#timer = setInterval(() => this.#pump(), PUMP_INTERVAL_MS);
    this.#pump();
  }

  setIntensity(intensity: number, rotTiles: number): void {
    this.#intensity = Math.min(1, Math.max(0, intensity));
    const rotLevel = Math.min(0.04, rotTiles * 0.004);
    this.#rotGain.gain.setTargetAtTime(Math.max(0.0001, rotLevel), this.#context.currentTime, 0.5);
  }

  /** Pull the whole music bed down ~3 dB while an urgent cue speaks, then recover. */
  duck(seconds: number): void {
    const now = this.#context.currentTime;
    this.#duck.gain.setTargetAtTime(DUCK_LEVEL, now, 0.02);
    this.#duck.gain.setTargetAtTime(1, now + Math.max(0.2, seconds), 0.3);
  }

  /** Fades out and permanently releases this engine's nodes. */
  stop(fadeSeconds = 0.35): void {
    if (this.#stopped) {
      return;
    }
    this.#stopped = true;
    if (this.#timer !== undefined) {
      clearInterval(this.#timer);
      this.#timer = undefined;
    }
    const now = this.#context.currentTime;
    this.#duck.gain.cancelScheduledValues(now);
    this.#duck.gain.setValueAtTime(this.#duck.gain.value, now);
    this.#duck.gain.exponentialRampToValueAtTime(0.0001, now + fadeSeconds);
    const stopAt = now + fadeSeconds + 0.05;
    for (const oscillator of this.#rotOscillators) {
      oscillator.stop(stopAt);
    }
    this.#rotOscillators.length = 0;
    setTimeout(() => {
      this.#trim.disconnect();
      this.#duck.disconnect();
      this.#rotGain.disconnect();
    }, (fadeSeconds + 0.1) * 1000);
  }

  #pump(): void {
    const now = this.#context.currentTime;
    // After a long tab suspension, skip ahead instead of bursting the backlog.
    if (this.#nextStepTime < now - 0.25) {
      this.#nextStepTime = now + 0.05;
      this.#step = 0;
    }
    while (this.#nextStepTime < now + LOOKAHEAD_S) {
      this.#scheduleStep(this.#step, this.#nextStepTime);
      const bpm = 70 + this.#intensity * 40;
      this.#nextStepTime += 60 / bpm / 4;
      this.#step += 1;
      if (this.#step >= STEPS_PER_BAR) {
        this.#step = 0;
        this.#bar += 1;
      }
    }
  }

  #scheduleStep(step: number, time: number): void {
    const intensity = this.#intensity;
    const bpm = 70 + intensity * 40;
    const stepSeconds = 60 / bpm / 4;

    // Bass: root on the downbeat, fifth on beat three, occasional pickup under pressure.
    if (step === 0 || step === 8) {
      // Alternate bars swap the fifth for the sixth (A2) so the bed slowly breathes.
      const frequency = step === 0 ? BASS_ROOT_HZ : this.#bar % 2 === 1 ? 110 : BASS_FIFTH_HZ;
      this.#note({ type: "triangle", frequency, time, duration: stepSeconds * 3.2, gain: 0.2, attack: 0.015 });
      this.#note({ type: "sine", frequency: frequency * 2, time, duration: stepSeconds * 2, gain: 0.05, attack: 0.015 });
    } else if (step === 14 && intensity > 0.45) {
      this.#note({ type: "triangle", frequency: BASS_FIFTH_HZ, time, duration: stepSeconds * 1.6, gain: 0.14, attack: 0.012 });
    }

    // Percussion: filtered-noise hats on the offbeats, a soft kick under high pressure.
    if (step === 4 || step === 12) {
      this.#hat(time, 0.035 + intensity * 0.045);
    } else if ((step === 2 || step === 6 || step === 10 || step === 14) && intensity > 0.35) {
      this.#hat(time, 0.02 + intensity * 0.03);
    }
    if ((step === 0 || step === 8) && intensity > 0.5) {
      this.#note({ type: "sine", frequency: 110, time, duration: 0.11, gain: 0.1, attack: 0.004, slideTo: 46 });
    }

    // Lead: generative pentatonic random walk with rests; density follows intensity.
    const onEighth = step % 2 === 0;
    const probability = onEighth ? 0.1 + intensity * 0.3 : intensity > 0.7 ? 0.12 : 0;
    if (probability > 0 && Math.random() < probability) {
      const stride = Math.random() < 0.5 ? 1 : Math.random() < 0.8 ? 2 : 3;
      this.#leadDegree += Math.random() < 0.5 ? -stride : stride;
      this.#leadDegree = Math.min(LEAD_SCALE_HZ.length - 1, Math.max(0, this.#leadDegree));
      const frequency = LEAD_SCALE_HZ[this.#leadDegree] ?? 392;
      const held = Math.random() < 0.25 ? 4 : Math.random() < 0.5 ? 2 : 1;
      this.#note({ type: "sine", frequency, time, duration: stepSeconds * held * 0.95, gain: 0.055 + intensity * 0.03, attack: 0.012 });
      if (Math.random() < 0.3) {
        this.#note({ type: "triangle", frequency: frequency / 2, time, duration: stepSeconds * held * 0.95, gain: 0.02, attack: 0.012 });
      }
    }
  }

  #note(spec: NoteSpec): void {
    const oscillator = this.#context.createOscillator();
    const envelope = this.#context.createGain();
    const attack = spec.attack ?? 0.01;
    oscillator.type = spec.type;
    oscillator.frequency.setValueAtTime(spec.frequency, spec.time);
    if (spec.slideTo !== undefined) {
      oscillator.frequency.exponentialRampToValueAtTime(spec.slideTo, spec.time + spec.duration);
    }
    envelope.gain.setValueAtTime(0.0001, spec.time);
    envelope.gain.exponentialRampToValueAtTime(spec.gain, spec.time + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, spec.time + spec.duration);
    oscillator.connect(envelope);
    envelope.connect(this.#trim);
    oscillator.onended = () => {
      oscillator.disconnect();
      envelope.disconnect();
    };
    oscillator.start(spec.time);
    oscillator.stop(spec.time + spec.duration + 0.03);
  }

  #hat(time: number, gain: number): void {
    const source = this.#context.createBufferSource();
    const filter = this.#context.createBiquadFilter();
    const envelope = this.#context.createGain();
    source.buffer = this.#noiseBuffer;
    filter.type = "bandpass";
    filter.frequency.value = 5800 + Math.random() * 2200;
    filter.Q.value = 1.1;
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.exponentialRampToValueAtTime(gain, time + 0.004);
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(this.#trim);
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      envelope.disconnect();
    };
    source.start(time, Math.random() * 0.5, 0.08);
  }

  #startRotLayer(): void {
    // A quiet, detuned unease bed that only rises with rot pressure (≤ 0.04 gain).
    const filter = this.#context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 420;
    filter.connect(this.#rotGain);
    for (const frequency of [73.42, 74.22]) {
      const oscillator = this.#context.createOscillator();
      oscillator.type = "triangle";
      oscillator.frequency.value = frequency;
      oscillator.connect(filter);
      oscillator.start();
      this.#rotOscillators.push(oscillator);
    }
  }
}
