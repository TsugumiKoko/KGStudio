import * as Tone from 'tone';
import { pitchToNoteNameString } from '../../util/midiUtil';

export type NativeSynthId =
  | 'scifi_sub_pulse'
  | 'rune_crystal_pluck'
  | 'dark_hologram_pad'
  | 'cyber_arp_lead'
  | 'titan_brass_synth'
  | 'behemoth_drone_bass';

export interface NativeSynthMetadata {
  displayName: string;
  midiInstrument: number;
  image: string;
  group: 'NATIVE_SYNTH';
  pitchRange: [number, number];
  tailSeconds: number;
}

export const NATIVE_SYNTH_INSTRUMENT_MAP: Record<NativeSynthId, NativeSynthMetadata> = {
  scifi_sub_pulse: {
    displayName: 'Sci-Fi Sub Pulse',
    midiInstrument: 39,
    image: 'synth.png',
    group: 'NATIVE_SYNTH',
    pitchRange: [24, 72],
    tailSeconds: 0.45,
  },
  rune_crystal_pluck: {
    displayName: 'Rune Crystal Pluck',
    midiInstrument: 99,
    image: 'synth.png',
    group: 'NATIVE_SYNTH',
    pitchRange: [48, 108],
    tailSeconds: 1.4,
  },
  dark_hologram_pad: {
    displayName: 'Dark Hologram Pad',
    midiInstrument: 95,
    image: 'synth.png',
    group: 'NATIVE_SYNTH',
    pitchRange: [36, 96],
    tailSeconds: 2.2,
  },
  cyber_arp_lead: {
    displayName: 'Cyber Arp Lead',
    midiInstrument: 82,
    image: 'synth.png',
    group: 'NATIVE_SYNTH',
    pitchRange: [36, 103],
    tailSeconds: 0.6,
  },
  titan_brass_synth: {
    displayName: 'Titan Brass Synth',
    midiInstrument: 63,
    image: 'synth.png',
    group: 'NATIVE_SYNTH',
    pitchRange: [28, 84],
    tailSeconds: 1.2,
  },
  behemoth_drone_bass: {
    displayName: 'Behemoth Drone Bass',
    midiInstrument: 40,
    image: 'synth.png',
    group: 'NATIVE_SYNTH',
    pitchRange: [24, 67],
    tailSeconds: 0.9,
  },
};

export function isNativeSynthInstrument(id: string): id is NativeSynthId {
  return Object.prototype.hasOwnProperty.call(NATIVE_SYNTH_INSTRUMENT_MAP, id);
}

export function getNativeSynthTailSeconds(id: string): number {
  return isNativeSynthInstrument(id) ? NATIVE_SYNTH_INSTRUMENT_MAP[id].tailSeconds : 0;
}

export interface NativeSynthEngine {
  readonly id: NativeSynthId;
  readonly volume: Tone.Volume['volume'];
  readonly output: Tone.ToneAudioNode;
  triggerAttackRelease(note: string | number, duration: Tone.Unit.Time, time?: number, velocity?: number): void;
  triggerAttack(note: string | number, time?: number, velocity?: number): void;
  triggerRelease(note: string | number, time?: number): void;
  releaseAll(time?: number): void;
  setPitchBend(normalizedBend: number, time?: number): void;
  setExpression(normalizedValue: number, time?: number): void;
  connect(destination: Tone.InputNode): void;
  disconnect(): void;
  toDestination(): void;
  dispose(): void;
}

function toNoteName(note: string | number): string {
  return typeof note === 'number' ? pitchToNoteNameString(note) : note;
}

/**
 * Instantiate a self-contained Tone.js polyphonic synthesizer preset
 * that works identically in live AudioContext and Tone.Offline contexts.
 */
export function createNativeSynthEngine(
  id: NativeSynthId,
  context?: Tone.BaseContext,
): NativeSynthEngine {
  const ctx = context ?? Tone.getContext();
  const expressionGain = new Tone.Gain({ context: ctx, gain: 1 });
  const volumeNode = new Tone.Volume({ context: ctx, volume: 0 });
  const filter = new Tone.BiquadFilter({ context: ctx, type: 'lowpass', frequency: 8000, Q: 1 });

  let baseCutoffHz = 8000;
  let poly: Tone.PolySynth;

  switch (id) {
    case 'scifi_sub_pulse': {
      baseCutoffHz = 620;
      filter.frequency.value = baseCutoffHz;
      filter.Q.value = 2.4;
      poly = new Tone.PolySynth({
        context: ctx,
        maxPolyphony: 8,
        voice: Tone.MonoSynth,
        options: {
          oscillator: { type: 'fatsawtooth', count: 2, spread: 14 },
          envelope: { attack: 0.008, decay: 0.22, sustain: 0.45, release: 0.28 },
          filter: { type: 'lowpass', Q: 2.2, rolloff: -24 },
          filterEnvelope: { attack: 0.005, decay: 0.16, sustain: 0.25, release: 0.25, baseFrequency: 110, octaves: 2.8 },
        },
      });
      break;
    }

    case 'rune_crystal_pluck': {
      baseCutoffHz = 11000;
      filter.frequency.value = baseCutoffHz;
      filter.Q.value = 0.8;
      poly = new Tone.PolySynth({
        context: ctx,
        maxPolyphony: 16,
        voice: Tone.FMSynth,
        options: {
          harmonicity: 3.01,
          modulationIndex: 7.5,
          oscillator: { type: 'sine' },
          modulation: { type: 'triangle' },
          envelope: { attack: 0.004, decay: 0.65, sustain: 0.12, release: 1.15 },
          modulationEnvelope: { attack: 0.002, decay: 0.28, sustain: 0.08, release: 0.6 },
        },
      });
      break;
    }

    case 'dark_hologram_pad': {
      baseCutoffHz = 1650;
      filter.frequency.value = baseCutoffHz;
      filter.Q.value = 1.2;
      poly = new Tone.PolySynth({
        context: ctx,
        maxPolyphony: 12,
        voice: Tone.Synth,
        options: {
          oscillator: { type: 'fatsawtooth', count: 3, spread: 24 },
          envelope: { attack: 0.85, decay: 0.6, sustain: 0.82, release: 1.9 },
        },
      });
      break;
    }

    case 'cyber_arp_lead': {
      baseCutoffHz = 4800;
      filter.frequency.value = baseCutoffHz;
      filter.Q.value = 2.6;
      poly = new Tone.PolySynth({
        context: ctx,
        maxPolyphony: 12,
        voice: Tone.MonoSynth,
        options: {
          oscillator: { type: 'sawtooth' },
          envelope: { attack: 0.006, decay: 0.18, sustain: 0.35, release: 0.35 },
          filter: { type: 'lowpass', Q: 3.2, rolloff: -12 },
          filterEnvelope: { attack: 0.005, decay: 0.14, sustain: 0.3, release: 0.3, baseFrequency: 320, octaves: 3.5 },
        },
      });
      break;
    }

    case 'titan_brass_synth': {
      baseCutoffHz = 2400;
      filter.frequency.value = baseCutoffHz;
      filter.Q.value = 1.6;
      poly = new Tone.PolySynth({
        context: ctx,
        maxPolyphony: 10,
        voice: Tone.MonoSynth,
        options: {
          oscillator: { type: 'fatsawtooth', count: 3, spread: 18 },
          envelope: { attack: 0.12, decay: 0.35, sustain: 0.78, release: 0.9 },
          filter: { type: 'lowpass', Q: 1.8, rolloff: -24 },
          filterEnvelope: { attack: 0.16, decay: 0.4, sustain: 0.6, release: 0.8, baseFrequency: 180, octaves: 3.2 },
        },
      });
      break;
    }

    case 'behemoth_drone_bass': {
      baseCutoffHz = 880;
      filter.frequency.value = baseCutoffHz;
      filter.Q.value = 3.0;
      poly = new Tone.PolySynth({
        context: ctx,
        maxPolyphony: 6,
        voice: Tone.FMSynth,
        options: {
          harmonicity: 0.5,
          modulationIndex: 11,
          oscillator: { type: 'sawtooth' },
          modulation: { type: 'square' },
          envelope: { attack: 0.03, decay: 0.35, sustain: 0.82, release: 0.75 },
          modulationEnvelope: { attack: 0.05, decay: 0.3, sustain: 0.65, release: 0.6 },
        },
      });
      break;
    }
  }

  // Keep native synth output headroom balanced with FluidR3 GM samplers
  poly.volume.value = -6;
  poly.connect(filter);
  filter.connect(expressionGain);
  expressionGain.connect(volumeNode);

  return {
    id,
    volume: volumeNode.volume,
    output: volumeNode,
    triggerAttackRelease(note, duration, time, velocity = 0.8) {
      poly.triggerAttackRelease(toNoteName(note), duration, time, velocity);
    },
    triggerAttack(note, time, velocity = 0.8) {
      poly.triggerAttack(toNoteName(note), time, velocity);
    },
    triggerRelease(note, time) {
      poly.triggerRelease(toNoteName(note), time);
    },
    releaseAll(time) {
      poly.releaseAll(time);
    },
    setPitchBend(normalizedBend, _time) {
      const cents = Math.max(-1, Math.min(1, normalizedBend)) * 200;
      poly.set({ detune: cents });
    },
    setExpression(normalizedValue, time) {
      const clamped = Math.max(0, Math.min(1, normalizedValue));
      // Subtle brightness tracking with expression for organic synth dynamics
      const dynamicCutoff = Math.max(120, Math.min(20000, baseCutoffHz * (0.35 + 0.65 * clamped)));
      if (time !== undefined && typeof expressionGain.gain.setValueAtTime === 'function') {
        expressionGain.gain.setValueAtTime(clamped, time);
        filter.frequency.setValueAtTime(dynamicCutoff, time);
      } else {
        expressionGain.gain.value = clamped;
        filter.frequency.value = dynamicCutoff;
      }
    },
    connect(destination) {
      volumeNode.connect(destination);
    },
    disconnect() {
      volumeNode.disconnect();
    },
    toDestination() {
      volumeNode.toDestination();
    },
    dispose() {
      try { poly.releaseAll(); } catch { /* ignore */ }
      poly.dispose();
      filter.dispose();
      expressionGain.dispose();
      volumeNode.dispose();
    },
  };
}
