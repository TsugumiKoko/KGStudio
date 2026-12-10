import { describe, expect, it } from 'vitest';
import {
  extractSampleLabel,
  parsePitchFromFileName,
  planBatchSampleImport,
} from './samplePitchParser';

describe('samplePitchParser', () => {
  it('parses scientific pitch names and MIDI numbers from filenames', () => {
    expect(parsePitchFromFileName('C4.wav')).toBe(60);
    expect(parsePitchFromFileName('Taiko_F#2.wav')).toBe(42);
    expect(parsePitchFromFileName('Pad-Bb3.mp3')).toBe(58);
    expect(parsePitchFromFileName('Lead_Cs5.wav')).toBe(73);
    expect(parsePitchFromFileName('36_Taiko_Boom.wav')).toBe(36);
    expect(parsePitchFromFileName('048-war_drum.wav')).toBe(48);
    expect(parsePitchFromFileName('boom_midi41.wav')).toBe(41);
    expect(parsePitchFromFileName('random_war_hit.wav')).toBeNull();
  });

  it('extracts clean labels from sample filenames', () => {
    expect(extractSampleLabel('36_Taiko_Sub_Boom.wav')).toBe('Taiko Sub Boom');
    expect(extractSampleLabel('C4-Crystal_Pluck.wav')).toBe('Crystal Pluck');
    expect(extractSampleLabel('Rimshot.mp3')).toBe('Rimshot');
  });

  it('plans mixed pitched and unpitched batch imports without collisions', () => {
    const files = [
      new File(['a'], '36_Kick.wav', { type: 'audio/wav' }),
      new File(['b'], 'Snare_Hit.wav', { type: 'audio/wav' }),
      new File(['c'], 'Taiko_Heavy.wav', { type: 'audio/wav' }),
      new File(['d'], 'C8_TooHigh.wav', { type: 'audio/wav' }),
    ];

    const { planned, skipped } = planBatchSampleImport(files, [36, 60], new Set([37]), 36);
    expect(planned.map(p => [p.pitch, p.label, p.autoAssigned])).toEqual([
      [36, 'Kick', false],
      [38, 'Snare Hit', true],
      [39, 'Taiko Heavy', true],
    ]);
    expect(skipped).toHaveLength(1);
    expect(skipped[0].file.name).toBe('C8_TooHigh.wav');
  });
});
