import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MockPolySynth, MockBiquadFilter, MockGain, MockVolume } from '../../test/mocks/tone';

vi.mock('tone', async () => {
  const { ToneMock } = await import('../../test/mocks/tone');
  return ToneMock;
});

import {
  NATIVE_SYNTH_INSTRUMENT_MAP,
  createNativeSynthEngine,
  getNativeSynthTailSeconds,
  isNativeSynthInstrument,
  type NativeSynthId,
} from './nativeSynths';
import { KGAudioBus } from './KGAudioBus';

describe('native sci-fi synthesizers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    MockPolySynth.mockClear();
    MockBiquadFilter.mockClear();
    MockGain.mockClear();
    MockVolume.mockClear();
  });

  it('recognizes all 6 built-in native synth presets and provides tail durations', () => {
    const ids = Object.keys(NATIVE_SYNTH_INSTRUMENT_MAP) as NativeSynthId[];
    expect(ids).toHaveLength(6);
    for (const id of ids) {
      expect(isNativeSynthInstrument(id)).toBe(true);
      expect(getNativeSynthTailSeconds(id)).toBeGreaterThan(0);
    }
    expect(isNativeSynthInstrument('acoustic_grand_piano')).toBe(false);
    expect(getNativeSynthTailSeconds('acoustic_grand_piano')).toBe(0);
  });

  it.each(Object.keys(NATIVE_SYNTH_INSTRUMENT_MAP) as NativeSynthId[])(
    'creates %s engine with note trigger, pitch bend, expression, and clean disposal',
    (id) => {
      const engine = createNativeSynthEngine(id);
      const poly = MockPolySynth.mock.results.at(-1)!.value;
      const filter = MockBiquadFilter.mock.results.at(-1)!.value;
      const exprGain = MockGain.mock.results.at(-1)!.value;

      engine.triggerAttackRelease(60, 0.5, 1.0, 0.85);
      expect(poly.triggerAttackRelease).toHaveBeenCalledWith('C4', 0.5, 1.0, 0.85);

      engine.setPitchBend(0.5);
      expect(poly.set).toHaveBeenCalledWith({ detune: 100 });

      engine.setExpression(0.5);
      expect(exprGain.gain.value).toBeCloseTo(0.5, 5);
      expect(filter.frequency.value).toBeGreaterThan(100);

      engine.dispose();
      expect(poly.dispose).toHaveBeenCalledOnce();
      expect(filter.dispose).toHaveBeenCalledOnce();
    },
  );

  it('creates KGAudioBus for native synth without loading soundfont buffers', async () => {
    const bus = await KGAudioBus.create('scifi_sub_pulse', -3, 0);
    const poly = MockPolySynth.mock.results.at(-1)!.value;

    bus.triggerPitchBendAwareAttack(36, 0.5, 0.9, 0.25, false);
    expect(poly.triggerAttackRelease).toHaveBeenCalledWith('C2', 0.25, 0.5, 0.9);

    bus.setLiveMidiPitchBend(-1);
    expect(poly.set).toHaveBeenCalledWith({ detune: -200 });

    bus.dispose();
    expect(poly.dispose).toHaveBeenCalledOnce();
  });
});
