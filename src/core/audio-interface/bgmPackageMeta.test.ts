import { describe, expect, it } from 'vitest';
import { createPlainAudioBuffer } from '../../util/audioExportUtil';
import {
  adoptStemId,
  alignAudioBuffers,
  buildBgmMetaJson,
  collectBgmExportWarnings,
  rangeHasTempoChange,
  type BgmMetaSource,
} from './bgmPackageMeta';

function metaSource(overrides: Partial<BgmMetaSource> = {}): BgmMetaSource {
  return {
    trackSlug: 'rts_bgm_test',
    format: 'ogg',
    bpm: 120,
    timeSignature: { numerator: 4, denominator: 4 },
    barCount: 4,
    beatCount: 16,
    durationSeconds: 8,
    sampleRate: 44100,
    channels: 2,
    seamlessLoop: true,
    totalFrames: 352800,
    integratedLufs: -17.2,
    truePeakDb: -1.4,
    linkedGainDb: -0.5,
    fullMixFile: 'rts_bgm_test.ogg',
    stems: [
      { stemId: 'macro', fileName: 'rts_bgm_test_macro.ogg', trackNames: ['Pad'], integratedLufs: -20, truePeakDb: -4 },
      { stemId: 'skirmish', fileName: 'rts_bgm_test_skirmish.ogg', trackNames: ['Drums'], integratedLufs: -Infinity, truePeakDb: -Infinity },
    ],
    ...overrides,
  };
}

describe('buildBgmMetaJson', () => {
  it('keeps the legacy fields and adds the v1 contract', () => {
    const meta = buildBgmMetaJson(metaSource());

    expect(meta).toMatchObject({
      schema_version: 1,
      track_type: 'loop',
      track_slug: 'rts_bgm_test',
      format: 'ogg',
      bpm: 120,
      time_signature: '4/4',
      bar_beats: 4,
      bar_count: 4,
      beat_count: 16,
      duration_seconds: 8,
      sample_rate: 44100,
      channels: 2,
      seamless_loop: true,
      loop_offset_seconds: 0,
      total_frames: 352800,
      integrated_lufs: -17.2,
      true_peak_db: -1.4,
      linked_gain_db: -0.5,
      full_mix_file: 'rts_bgm_test.ogg',
    });
    expect(meta.stems).toEqual([
      {
        stem_id: 'macro',
        layer_index: 0,
        file: 'rts_bgm_test_macro.ogg',
        tracks: ['Pad'],
        integrated_lufs: -20,
        true_peak_db: -4,
      },
      {
        stem_id: 'skirmish',
        layer_index: 1,
        file: 'rts_bgm_test_skirmish.ogg',
        tracks: ['Drums'],
        integrated_lufs: null,
        true_peak_db: null,
      },
    ]);
  });

  it('writes track type and a Godot loop offset, never a loop end', () => {
    const meta = buildBgmMetaJson(metaSource({
      trackType: 'stinger',
      seamlessLoop: false,
      loopOffsetSeconds: 1.25,
      totalFrames: 1000,
      durationSeconds: 1000 / 44100,
    }));

    expect(meta.track_type).toBe('stinger');
    expect(meta.loop_offset_seconds).toBe(1.25);
    expect(meta.total_frames).toBe(1000);
    expect(meta).not.toHaveProperty('loop_start_frame');
    expect(meta).not.toHaveProperty('loop_end_frame');
  });

  it('uses 0 when the loop offset is missing or invalid', () => {
    expect(buildBgmMetaJson(metaSource()).loop_offset_seconds).toBe(0);
    expect(buildBgmMetaJson(metaSource({ loopOffsetSeconds: -2 })).loop_offset_seconds).toBe(0);
    expect(buildBgmMetaJson(metaSource({ loopOffsetSeconds: Number.NaN })).loop_offset_seconds).toBe(0);
  });
});

describe('alignAudioBuffers', () => {
  it('pads shorter stems to the longest stem and does not truncate it', () => {
    const shorter = createPlainAudioBuffer([Float32Array.from([0.25])], 1000);
    const longer = createPlainAudioBuffer([Float32Array.from([0.5, 0.75])], 1000);

    const aligned = alignAudioBuffers([shorter, longer]);

    expect(aligned.mismatched).toBe(true);
    expect(aligned.totalFrames).toBe(2);
    expect(aligned.buffers[1]).toBe(longer);
    expect(Array.from(aligned.buffers[0].getChannelData(0))).toEqual([0.25, 0]);
    expect(Array.from(aligned.buffers[1].getChannelData(0))).toEqual([0.5, 0.75]);
  });
});

describe('collectBgmExportWarnings', () => {
  const quiet = {
    stemFrameCounts: [{ stemId: 'macro', frames: 100 }],
    alignedFrames: 100,
    tempoChanged: false,
    bpm: 120,
    barCount: 4,
    truePeakDb: -3,
    peakCeilingDb: -1,
  };

  it('warns when stem frame counts differ and names the padded length', () => {
    const warnings = collectBgmExportWarnings({
      ...quiet,
      stemFrameCounts: [
        { stemId: 'macro', frames: 40 },
        { stemId: 'skirmish', frames: 80 },
      ],
      alignedFrames: 80,
    });

    expect(warnings).toEqual([
      {
        code: 'stem_frame_mismatch',
        params: { detail: 'macro=40, skirmish=80', frames: 80 },
      },
    ]);
  });

  it('warns when the export range contains a tempo change', () => {
    const warnings = collectBgmExportWarnings({ ...quiet, tempoChanged: true, bpm: 120 });
    expect(warnings.map(warning => warning.code)).toEqual(['tempo_change']);
    expect(warnings[0].params).toEqual({ bpm: 120 });
  });

  it('warns when the bar count is not a whole number of bars', () => {
    expect(collectBgmExportWarnings({ ...quiet, barCount: 4 }).map(warning => warning.code)).toEqual([]);
    expect(collectBgmExportWarnings({ ...quiet, barCount: 4.5 })[0]).toMatchObject({
      code: 'non_integer_bars',
      params: { bars: '4.5' },
    });
  });

  it('warns when the true peak exceeds the requested ceiling', () => {
    expect(collectBgmExportWarnings({ ...quiet, truePeakDb: -1.02 }).map(warning => warning.code)).toEqual([]);
    expect(collectBgmExportWarnings({ ...quiet, truePeakDb: -0.2 })[0]).toMatchObject({
      code: 'true_peak_exceeded',
      params: { peak: '-0.20', ceiling: '-1.00' },
    });
    expect(collectBgmExportWarnings({ ...quiet, truePeakDb: 1.5, peakCeilingDb: null })[0].params).toEqual({
      peak: '1.50',
      ceiling: '0.00',
    });
  });
});

describe('stem ids', () => {
  it('warns and rewrites an illegal stem name', () => {
    const adopted = adoptStemId('Oh No!', new Set());
    expect(adopted.stemId).toBe('oh_no');
    expect(adopted.warnings).toEqual([
      {
        code: 'invalid_stem_name',
        stemId: 'Oh No!',
        params: { stemId: 'Oh No!', exportedId: 'oh_no' },
      },
    ]);
  });

  it('warns and suffixes a duplicate stem name without limiting how many stems exist', () => {
    const adopted = adoptStemId('macro', new Set(['Macro']));
    expect(adopted.stemId).toBe('macro_2');
    expect(adopted.warnings).toEqual([
      {
        code: 'duplicate_stem_name',
        stemId: 'macro',
        params: { stemId: 'macro', exportedId: 'macro_2' },
      },
    ]);
  });
});

describe('rangeHasTempoChange', () => {
  const changes = [
    { tick: 0, bpm: 120 },
    { tick: 3840, bpm: 90 },
    { tick: 7680, bpm: 120 },
  ];

  it('ignores the starting tempo and a later region with the same bpm', () => {
    expect(rangeHasTempoChange([{ tick: 0, bpm: 100 }], 0, 3840, 100)).toBe(false);
    expect(rangeHasTempoChange([{ tick: 1920, bpm: 120 }], 0, 3840, 120)).toBe(false);
  });

  it('detects a bpm change strictly inside the export range', () => {
    expect(rangeHasTempoChange(changes, 0, 7680, 120)).toBe(true);
    expect(rangeHasTempoChange(changes, 0, 3840, 120)).toBe(false);
  });
});
