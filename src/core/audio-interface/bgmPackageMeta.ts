import { normalizeStemGroup } from '../../constants/stemConstants';
import { createPlainAudioBuffer, type AudioBufferLike } from '../../util/audioExportUtil';

export const BGM_META_SCHEMA_VERSION = 1;

export type BgmTrackType = 'loop' | 'stinger' | 'intro' | 'ambience';

export type BgmExportWarningCode =
  | 'stem_frame_mismatch'
  | 'tempo_change'
  | 'non_integer_bars'
  | 'true_peak_exceeded'
  | 'invalid_stem_name'
  | 'duplicate_stem_name';

export interface BgmExportWarning {
  code: BgmExportWarningCode;
  stemId?: string;
  params: Record<string, string | number>;
}

export interface BgmMetaStemJson {
  stem_id: string;
  layer_index: number;
  file: string;
  tracks: string[];
  integrated_lufs: number | null;
  true_peak_db: number | null;
}

export interface BgmMetaJson {
  schema_version: number;
  track_type: BgmTrackType;
  track_slug: string;
  format: string;
  bpm: number;
  time_signature: string;
  bar_beats: number;
  bar_count: number;
  beat_count: number;
  duration_seconds: number;
  sample_rate: number;
  channels: number;
  seamless_loop: boolean;
  /** Seconds into the file where a loop starts. Maps to Godot `.ogg.import` `loop_offset`. OGG has no loop end. */
  loop_offset_seconds: number;
  total_frames: number;
  integrated_lufs: number | null;
  true_peak_db: number | null;
  linked_gain_db: number;
  full_mix_file: string | null;
  stems: BgmMetaStemJson[];
}

export interface BgmMetaStemSource {
  stemId: string;
  fileName: string;
  trackNames: string[];
  integratedLufs: number;
  truePeakDb: number;
}

export interface BgmMetaSource {
  trackSlug: string;
  format: string;
  trackType?: BgmTrackType;
  bpm: number;
  timeSignature: { numerator: number; denominator: number };
  barCount: number;
  beatCount: number;
  durationSeconds: number;
  sampleRate: number;
  channels: number;
  seamlessLoop: boolean;
  /** Prelude before the loop, in seconds. Omitted or invalid values become 0. */
  loopOffsetSeconds?: number;
  totalFrames: number;
  integratedLufs: number;
  truePeakDb: number;
  linkedGainDb: number;
  fullMixFile: string | null;
  stems: BgmMetaStemSource[];
}

export interface BgmExportWarningInput {
  stemFrameCounts: ReadonlyArray<{ stemId: string; frames: number }>;
  alignedFrames: number;
  tempoChanged: boolean;
  bpm: number;
  barCount: number;
  truePeakDb: number;
  peakCeilingDb: number | null;
}

const STEM_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const BAR_COUNT_EPSILON = 1e-3;
const TRUE_PEAK_TOLERANCE_DB = 0.05;

const WARNING_MESSAGE_KEYS: Record<BgmExportWarningCode, string> = {
  stem_frame_mismatch: 'exportAudioModal.warning.stemFrameMismatch',
  tempo_change: 'exportAudioModal.warning.tempoChange',
  non_integer_bars: 'exportAudioModal.warning.nonIntegerBars',
  true_peak_exceeded: 'exportAudioModal.warning.truePeakExceeded',
  invalid_stem_name: 'exportAudioModal.warning.invalidStemName',
  duplicate_stem_name: 'exportAudioModal.warning.duplicateStemName',
};

export function isLegalStemId(stemId: string): boolean {
  return STEM_ID_PATTERN.test(stemId);
}

export function bgmExportWarningText(
  warning: BgmExportWarning,
  translate: (key: string, params?: Record<string, string | number>) => string,
): string {
  return translate(WARNING_MESSAGE_KEYS[warning.code], warning.params);
}

/**
 * Turn an authored stem or track name into a unique Godot layer id.
 * Illegal names are rewritten, and collisions get a numeric suffix. Both cases return warnings.
 */
export function adoptStemId(
  rawName: string,
  usedIds: ReadonlySet<string>,
  fallbackId = 'stem',
): { stemId: string; warnings: BgmExportWarning[] } {
  const warnings: BgmExportWarning[] = [];
  const trimmed = rawName.trim();
  let candidate = isLegalStemId(trimmed) ? trimmed : null;
  if (!candidate) {
    const normalized = normalizeStemGroup(trimmed);
    const fallback = isLegalStemId(fallbackId) ? fallbackId : 'stem';
    candidate = normalized && isLegalStemId(normalized) ? normalized : fallback;
    warnings.push({
      code: 'invalid_stem_name',
      stemId: trimmed,
      params: {
        stemId: trimmed.length > 0 ? trimmed : '(empty)',
        exportedId: candidate,
      },
    });
  }

  const taken = (id: string) => [...usedIds].some(used => used.toLowerCase() === id.toLowerCase());
  if (taken(candidate)) {
    const base = candidate;
    let suffix = 2;
    while (taken(`${base}_${suffix}`)) {
      suffix += 1;
    }
    candidate = `${base}_${suffix}`;
    warnings.push({
      code: 'duplicate_stem_name',
      stemId: base,
      params: { stemId: base, exportedId: candidate },
    });
    const invalid = warnings.find(warning => warning.code === 'invalid_stem_name');
    if (invalid) {
      invalid.params = { ...invalid.params, exportedId: candidate };
    }
  }

  return { stemId: candidate, warnings };
}

export function rangeHasTempoChange(
  changes: ReadonlyArray<{ tick: number; bpm: number }>,
  startTick: number,
  endTick: number,
  startBpm: number,
): boolean {
  return changes.some(change =>
    change.tick > startTick
    && change.tick < endTick
    && Number.isFinite(change.bpm)
    && Math.abs(change.bpm - startBpm) > 0.001,
  );
}

/** Godot OGG import only has `loop_offset` (loop start). There is no loop end. */
export function resolveLoopOffsetSeconds(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Number(value.toFixed(6));
}

export function alignAudioBuffers(buffers: readonly AudioBufferLike[]): {
  buffers: AudioBufferLike[];
  totalFrames: number;
  mismatched: boolean;
} {
  const totalFrames = buffers.reduce((max, buffer) => Math.max(max, buffer.length), 0);
  const mismatched = buffers.some(buffer => buffer.length !== totalFrames);
  return {
    totalFrames,
    mismatched,
    buffers: buffers.map(buffer => (buffer.length === totalFrames ? buffer : padAudioBuffer(buffer, totalFrames))),
  };
}

export function collectBgmExportWarnings(input: BgmExportWarningInput): BgmExportWarning[] {
  const warnings: BgmExportWarning[] = [];

  if (input.stemFrameCounts.length > 0 && input.stemFrameCounts.some(stem => stem.frames !== input.alignedFrames)) {
    warnings.push({
      code: 'stem_frame_mismatch',
      params: {
        detail: input.stemFrameCounts.map(stem => `${stem.stemId}=${stem.frames}`).join(', '),
        frames: input.alignedFrames,
      },
    });
  }

  if (input.tempoChanged) {
    warnings.push({
      code: 'tempo_change',
      params: { bpm: input.bpm },
    });
  }

  if (!Number.isFinite(input.barCount) || Math.abs(input.barCount - Math.round(input.barCount)) > BAR_COUNT_EPSILON) {
    warnings.push({
      code: 'non_integer_bars',
      params: {
        bars: Number.isFinite(input.barCount) ? String(Math.round(input.barCount * 10000) / 10000) : 'NaN',
      },
    });
  }

  const ceiling = input.peakCeilingDb ?? 0;
  if (Number.isFinite(input.truePeakDb) && input.truePeakDb > ceiling + TRUE_PEAK_TOLERANCE_DB) {
    warnings.push({
      code: 'true_peak_exceeded',
      params: {
        peak: input.truePeakDb.toFixed(2),
        ceiling: ceiling.toFixed(2),
      },
    });
  }

  return warnings;
}

export function buildBgmMetaJson(source: BgmMetaSource): BgmMetaJson {
  return {
    schema_version: BGM_META_SCHEMA_VERSION,
    track_type: source.trackType ?? 'loop',
    track_slug: source.trackSlug,
    format: source.format,
    bpm: source.bpm,
    time_signature: `${source.timeSignature.numerator}/${source.timeSignature.denominator}`,
    bar_beats: source.timeSignature.numerator,
    bar_count: source.barCount,
    beat_count: source.beatCount,
    duration_seconds: Number(source.durationSeconds.toFixed(6)),
    sample_rate: source.sampleRate,
    channels: source.channels,
    seamless_loop: source.seamlessLoop,
    loop_offset_seconds: resolveLoopOffsetSeconds(source.loopOffsetSeconds),
    total_frames: Math.max(0, Math.round(source.totalFrames)),
    integrated_lufs: finiteDb(source.integratedLufs),
    true_peak_db: finiteDb(source.truePeakDb),
    linked_gain_db: Number(source.linkedGainDb.toFixed(2)),
    full_mix_file: source.fullMixFile,
    stems: source.stems.map((stem, layerIndex) => ({
      stem_id: stem.stemId,
      layer_index: layerIndex,
      file: stem.fileName,
      tracks: stem.trackNames,
      integrated_lufs: finiteDb(stem.integratedLufs),
      true_peak_db: finiteDb(stem.truePeakDb),
    })),
  };
}

function finiteDb(value: number): number | null {
  return Number.isFinite(value) ? Number(value.toFixed(2)) : null;
}

function padAudioBuffer(buffer: AudioBufferLike, targetFrames: number): AudioBufferLike {
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch);
    const dst = new Float32Array(targetFrames);
    if (src.length > 0 && targetFrames > 0) {
      dst.set(src.subarray(0, Math.min(src.length, targetFrames)), 0);
    }
    channels.push(dst);
  }
  return createPlainAudioBuffer(channels, buffer.sampleRate);
}
