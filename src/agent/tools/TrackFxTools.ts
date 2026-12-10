import { BaseTool } from './BaseTool';
import type { ToolParameter, ToolResult } from './BaseTool';
import { KGTrack } from '../../core/track/KGTrack';
import {
  KGCompressorFX,
  KGDelayFX,
  KGEQFX,
  KGFilterFX,
  KGLimiterFX,
  KGReverbFX,
  type KGFX,
} from '../../core/fx';
import { REVERB_TYPES, type ReverbType } from '../../core/fx/KGReverbFX';
import { FILTER_TYPES, type FilterType } from '../../core/fx/KGFilterFX';
import { DELAY_TYPES, type DelayType } from '../../core/fx/KGDelayFX';
import { SetTrackFXCommand } from '../../core/commands/track/SetTrackFXCommand';

export interface SerializedFxSummary {
  id: number;
  type: KGFX['getType'] extends () => infer T ? T : string;
  enabled: boolean;
  params: Record<string, unknown>;
}

function resolveAnyTrack(tracks: KGTrack[], params: Record<string, unknown>): { track?: KGTrack; error?: string } {
  if (params.track_id !== undefined && params.track_id !== null && String(params.track_id).trim() !== '') {
    const numericId = Number(params.track_id);
    if (!Number.isFinite(numericId)) return { error: 'Invalid track_id.' };
    const found = tracks.find(t => t.getId() === numericId);
    return found ? { track: found } : { error: `Track with ID ${numericId} not found.` };
  }
  if (typeof params.track_name === 'string' && params.track_name.trim() !== '') {
    const found = tracks.find(t => t.getName() === params.track_name);
    return found ? { track: found } : { error: `Track "${params.track_name}" not found.` };
  }
  return { error: 'Provide either track_id or track_name.' };
}

function serializeEffect(effect: KGFX): SerializedFxSummary {
  if (effect instanceof KGEQFX) {
    return { id: effect.getId(), type: 'eq', enabled: effect.getEnabled(), params: { bands: effect.getBands() } };
  }
  if (effect instanceof KGReverbFX) {
    return { id: effect.getId(), type: 'reverb', enabled: effect.getEnabled(), params: { reverbType: effect.getReverbType(), wet: effect.getWet() } };
  }
  if (effect instanceof KGCompressorFX) {
    return { id: effect.getId(), type: 'compressor', enabled: effect.getEnabled(), params: { ...effect.getParameters() } };
  }
  if (effect instanceof KGLimiterFX) {
    return { id: effect.getId(), type: 'limiter', enabled: effect.getEnabled(), params: { ...effect.getParameters() } };
  }
  if (effect instanceof KGFilterFX) {
    return { id: effect.getId(), type: 'filter', enabled: effect.getEnabled(), params: { ...effect.getParameters() } };
  }
  if (effect instanceof KGDelayFX) {
    return { id: effect.getId(), type: 'delay', enabled: effect.getEnabled(), params: { ...effect.getParameters() } };
  }
  return { id: effect.getId(), type: effect.getType(), enabled: effect.getEnabled(), params: {} };
}

function buildEffectFromSpec(raw: unknown): KGFX {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Each effect entry must be an object with a "type" field.');
  }
  const spec = raw as Record<string, unknown>;
  const type = typeof spec.type === 'string' ? spec.type.trim().toLowerCase() : '';
  const enabled = typeof spec.enabled === 'boolean' ? spec.enabled : true;
  const p = (spec.params && typeof spec.params === 'object' && !Array.isArray(spec.params))
    ? (spec.params as Record<string, unknown>)
    : spec;

  let effect: KGFX;
  switch (type) {
    case 'eq': {
      const bands = Array.isArray(p.bands) ? p.bands as Array<{ frequencyHz: number; q: number; gainDb: number }> : undefined;
      effect = new KGEQFX(bands);
      break;
    }
    case 'reverb': {
      const rType = typeof p.reverbType === 'string' && REVERB_TYPES.includes(p.reverbType as ReverbType)
        ? (p.reverbType as ReverbType)
        : undefined;
      const wet = typeof p.wet === 'number' ? p.wet : undefined;
      effect = new KGReverbFX(rType, wet);
      break;
    }
    case 'compressor': {
      effect = new KGCompressorFX({
        ...(typeof p.thresholdDb === 'number' ? { thresholdDb: p.thresholdDb } : {}),
        ...(typeof p.ratio === 'number' ? { ratio: p.ratio } : {}),
        ...(typeof p.attackMs === 'number' ? { attackMs: p.attackMs } : {}),
        ...(typeof p.releaseMs === 'number' ? { releaseMs: p.releaseMs } : {}),
        ...(typeof p.gainDb === 'number' ? { gainDb: p.gainDb } : {}),
      });
      break;
    }
    case 'limiter': {
      effect = new KGLimiterFX({
        ...(typeof p.inputGainDb === 'number' ? { inputGainDb: p.inputGainDb } : {}),
        ...(typeof p.thresholdDb === 'number' ? { thresholdDb: p.thresholdDb } : {}),
      });
      break;
    }
    case 'filter': {
      const fType = typeof p.filterType === 'string' && FILTER_TYPES.includes(p.filterType as FilterType)
        ? (p.filterType as FilterType)
        : undefined;
      effect = new KGFilterFX({
        ...(fType ? { filterType: fType } : {}),
        ...(typeof p.frequencyHz === 'number' ? { frequencyHz: p.frequencyHz } : {}),
        ...(typeof p.q === 'number' ? { q: p.q } : {}),
        ...(typeof p.wet === 'number' ? { wet: p.wet } : {}),
      });
      break;
    }
    case 'delay': {
      const dType = typeof p.delayType === 'string' && DELAY_TYPES.includes(p.delayType as DelayType)
        ? (p.delayType as DelayType)
        : undefined;
      effect = new KGDelayFX({
        ...(dType ? { delayType: dType } : {}),
        ...(typeof p.timeMs === 'number' ? { timeMs: p.timeMs } : {}),
        ...(typeof p.feedback === 'number' ? { feedback: p.feedback } : {}),
        ...(typeof p.wet === 'number' ? { wet: p.wet } : {}),
      });
      break;
    }
    default:
      throw new Error(`Unsupported FX type "${type}". Valid types: eq, filter, delay, reverb, compressor, limiter.`);
  }
  effect.setEnabled(enabled);
  return effect;
}

export class ReadTrackFxTool extends BaseTool<{ track_id: number; track_name: string; effects: SerializedFxSummary[] }> {
  readonly name = 'read_track_fx';
  readonly description =
    'Read the ordered audio FX chain on a MIDI or Audio track (eq, filter, delay, reverb, compressor, limiter) with all parameter values and enabled flags.';

  readonly parameters: Record<string, ToolParameter> = {
    track_id: {
      type: 'number',
      description: 'Numeric track ID (preferred).',
      required: false,
    },
    track_name: {
      type: 'string',
      description: 'Exact track name if track_id is omitted.',
      required: false,
    },
  };

  override isReadOnlyTool(): boolean {
    return true;
  }

  override isAvailableInEfficientMode(): boolean {
    return false;
  }

  async execute(params: Record<string, unknown>): Promise<ToolResult<{ track_id: number; track_name: string; effects: SerializedFxSummary[] }>> {
    try {
      const { track, error } = resolveAnyTrack(this.getCurrentProject().getTracks(), params);
      if (!track) return this.createErrorResult(error ?? 'Track not found.');

      return this.createSuccessResult({
        track_id: track.getId(),
        track_name: track.getName(),
        effects: track.getFX().map(serializeEffect),
      });
    } catch (err) {
      return this.createErrorResult(`Failed to read track FX: ${err}`);
    }
  }
}

export class SetTrackFxTool extends BaseTool<{ track_id: number; track_name: string; effects: SerializedFxSummary[] }> {
  readonly name = 'set_track_fx';
  readonly description =
    'Replace, append to, or clear the audio FX chain on a MIDI or Audio track (undoable). Supported effect types: "eq" (bands), "filter" (filterType: lowpass|highpass|bandpass, frequencyHz, q, wet), "delay" (delayType: pingpong|feedback, timeMs, feedback, wet), "reverb" (reverbType: hall|room|chamber|plate|spring, wet), "compressor" (thresholdDb, ratio, attackMs, releaseMs, gainDb), "limiter" (inputGainDb, thresholdDb).';

  readonly parameters: Record<string, ToolParameter> = {
    track_id: {
      type: 'number',
      description: 'Numeric track ID (preferred).',
      required: false,
    },
    track_name: {
      type: 'string',
      description: 'Exact track name if track_id is omitted.',
      required: false,
    },
    mode: {
      type: 'string',
      description: 'How to apply effects: "replace" (default), "append", or "clear".',
      required: false,
    },
    effects: {
      type: 'array',
      description: 'Array of effect specs, e.g. [{"type":"filter","filterType":"lowpass","frequencyHz":1400,"q":1.2,"wet":1},{"type":"delay","delayType":"pingpong","timeMs":375,"feedback":0.35,"wet":0.28}]. Required unless mode is "clear".',
      required: false,
      items: { type: 'object', description: 'Effect configuration object with type and effect-specific parameters.' },
    },
  };

  override isReadOnlyTool(): boolean {
    return false;
  }

  override isAvailableInEfficientMode(): boolean {
    return false;
  }

  async execute(params: Record<string, unknown>): Promise<ToolResult<{ track_id: number; track_name: string; effects: SerializedFxSummary[] }>> {
    try {
      const { track, error } = resolveAnyTrack(this.getCurrentProject().getTracks(), params);
      if (!track) return this.createErrorResult(error ?? 'Track not found.');

      const mode = typeof params.mode === 'string' ? params.mode.trim().toLowerCase() : 'replace';
      if (!['replace', 'append', 'clear'].includes(mode)) {
        return this.createErrorResult('Parameter "mode" must be "replace", "append", or "clear".');
      }

      let nextEffects: KGFX[];
      if (mode === 'clear') {
        nextEffects = [];
      } else {
        if (!Array.isArray(params.effects)) {
          return this.createErrorResult('Parameter "effects" must be an array of effect objects.');
        }
        const built = params.effects.map(buildEffectFromSpec);
        nextEffects = mode === 'append' ? [...track.getFX(), ...built] : built;
      }

      this.executeCommand(new SetTrackFXCommand(track, nextEffects));
      return this.createSuccessResult({
        track_id: track.getId(),
        track_name: track.getName(),
        effects: track.getFX().map(serializeEffect),
      });
    } catch (err) {
      return this.createErrorResult(`Failed to set track FX: ${err}`);
    }
  }
}
