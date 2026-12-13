import { KGTrackFXChain } from './KGTrackFXChain';
import { getReverbTailSeconds } from './reverbPresets';
import { getDelayTailSeconds, type KGFX } from '../fx';
import {
  createNativeSynthEngine,
  getNativeSynthTailSeconds,
  isNativeSynthInstrument,
  type NativeSynthEngine,
} from './nativeSynths';
import * as Tone from 'tone';
import type { KGProject } from '../KGProject';
import type { KGMidiNote } from '../midi/KGMidiNote';
import type { KGMidiPitchBend } from '../midi/KGMidiPitchBend';
import type { KGAudioRegion } from '../region/KGAudioRegion';
import type { InstrumentType, KGMidiTrack } from '../track/KGMidiTrack';
import { FLUIDR3_INSTRUMENT_MAP } from '../../constants/generalMidiConstants';
import { resolveInstrumentDefinition } from '../instruments/instrumentResolver';
import { AUDIO_INTERFACE_CONSTANTS } from '../../constants/coreConstants';
import { clampMidiControllerValue, MIDI_PITCH_BEND_CENTER, midiPitchBendToNormalized } from '../../util/midiUtil';
import {
  bakeMidiAutomationPointsInWindow,
  collectMidiVolumeAutomationPoints,
  collectRegionMidiAutomationPoints,
  normalizeMidiAutomationPoints,
  resolveMidiAutomationValueAtTick,
  resolveSustainExtendedEndTick,
  type BakedMidiAutomationPoint,
  type MidiAutomationPoint,
} from '../../util/midiAutomationUtil';
import {
  bakeTrackAutomationPointsInWindow,
  getTrackAutomationDefaultValue,
  resolveTrackAutomationValueAtTick,
} from '../../util/trackAutomationUtil';
import { KGToneBuffersPool } from './KGToneBuffersPool';
import { KGToneSamplerFactory } from './KGToneSamplerFactory';
import { KGAudioInterface } from './KGAudioInterface';
import { KGAudioBus } from './KGAudioBus';
import { tickRangeToSeconds, tickToSeconds, secondsToTick, findGlobalTrackByType, getEffectiveBpmAtTick, getSortedTempoRegions } from '../../util/globalTrackUtil';
import { GlobalTrackType } from '../global-track';
import { ConfigManager } from '../config/ConfigManager';
import { Mp3Encoder } from '@breezystack/lamejs';
import JSZip from 'jszip';
import { createStereoTrackPanner } from './createStereoTrackPanner';
import { instVelaRenderer } from '../../util/instvela/renderer';
import { getInstVelaInstrument } from '../../util/instvela/instruments';
import {
  applyGainAndCeiling,
  computeNormalizationGainDb,
  downmixBufferToMono,
  encodeOgg,
  measureLoudness,
  mixAudioBuffers,
  wrapAudioBufferLoopTail,
  type AudioBufferLike,
  type LoudnessMetrics,
} from '../../util/audioExportUtil';
import {
  adoptStemId,
  alignAudioBuffers,
  buildBgmMetaJson,
  collectBgmExportWarnings,
  rangeHasTempoChange,
  type BgmExportWarning,
  type BgmMetaJson,
  type BgmTrackType,
} from './bgmPackageMeta';

export type ExportAudioFormat = 'wav' | 'ogg' | 'mp3';
export type ExportRangeMode = 'auto' | 'loop' | 'project' | 'custom';
export type LoopExportMode = 'standard' | 'seamless_wrap';
export type StemGroupingMode = 'by_group' | 'per_track';

export interface RenderOptions {
  sampleRate?: number;  // default 44100
  channels?: number;    // default 2 (stereo); 1 = mono downmix
  tailSeconds?: number; // extra seconds after last note for release/reverb (default 2)
  mp3Kbps?: number;     // MP3 bitrate in kbps (default 192)
  oggQuality?: number;  // OGG Vorbis VBR quality -1..10 (default 7)
  rangeMode?: ExportRangeMode; // default 'auto' (preserves existing loop/content behavior)
  customBarRange?: [number, number]; // 0-based inclusive [startBar, endBar] when rangeMode === 'custom'
  loopExportMode?: LoopExportMode; // default 'standard'; 'seamless_wrap' folds tail back onto loop start
  normalizeLufs?: number | null; // e.g. -17 for RTS BGM; null/undefined disables LUFS normalization
  peakCeilingDb?: number | null; // e.g. -1.0 dBTP; applied when normalizing or ceiling-limiting
  includedTrackIds?: ReadonlySet<string>; // optional filter for stem rendering
  ignoreSolo?: boolean; // ignore live solo state when rendering stems
}

export interface ExportAudioMetadata {
  bpm: number;
  timeSignature: { numerator: number; denominator: number };
  startTick: number;
  endTick: number;
  barCount: number;
  beatCount: number;
  durationSeconds: number;
  sampleRate: number;
  channels: number;
  seamlessLoop: boolean;
  integratedLufs: number;
  truePeakDb: number;
  appliedGainDb: number;
}

export interface ExportStemEntry {
  stemId: string;
  fileName: string;
  trackNames: string[];
  integratedLufs: number;
  truePeakDb: number;
}

export interface ExportStemsPackageOptions extends RenderOptions {
  format?: ExportAudioFormat;
  stemGrouping?: StemGroupingMode;
  includeFullMix?: boolean;
  includeMetaJson?: boolean;
  trackType?: BgmTrackType;
  /** Prelude before the loop, in seconds. Written as Godot `loop_offset`. Default 0. */
  loopOffsetSeconds?: number;
}

export interface ExportStemsPackageReport {
  zipFileName: string;
  meta: ExportAudioMetadata;
  stems: ExportStemEntry[];
  bgmMeta: BgmMetaJson;
  warnings: BgmExportWarning[];
  packageKind: 'stems' | 'clip';
}

export interface RenderingEvent {
  type: 'start' | 'end' | 'error';
  message?: string;
}

/**
 * KGOfflineRenderer - Singleton for bouncing/rendering a project to audio.
 * Uses Tone.Offline() to render faster-than-realtime via OfflineAudioContext.
 */
/**
 * CC1/CC2/CC7/CC11 automation is folded into the render as gain + filter expression.
 * Playback does not implement that, so it stays off to keep exports identical to what
 * the user hears in the app. Flip this on only after the realtime path applies controllers.
 */
const APPLY_CONTROLLER_EXPRESSION = false;

export class KGOfflineRenderer {
  private static _instance: KGOfflineRenderer | null = null;

  private _isRendering = false;
  private renderingListeners: Array<(_evt: RenderingEvent) => void> = [];

  private constructor() {
    console.log('KGOfflineRenderer initialized');
  }

  public static instance(): KGOfflineRenderer {
    if (!KGOfflineRenderer._instance) {
      KGOfflineRenderer._instance = new KGOfflineRenderer();
    }
    return KGOfflineRenderer._instance;
  }

  // ===== EVENT LISTENERS =====

  public addRenderingListener(listener: (_evt: RenderingEvent) => void): void {
    this.renderingListeners.push(listener);
  }

  public removeRenderingListener(listener: (_evt: RenderingEvent) => void): void {
    this.renderingListeners = this.renderingListeners.filter(l => l !== listener);
  }

  private emitRenderingEvent(evt: RenderingEvent): void {
    for (const listener of this.renderingListeners) {
      try { listener(evt); } catch { /* swallow */ }
    }
  }

  public get isRendering(): boolean {
    return this._isRendering;
  }

  // ===== PUBLIC API =====

  /**
   * Render the project to a ToneAudioBuffer using Tone.Offline.
   */
  public async renderToBuffer(project: KGProject, options?: RenderOptions): Promise<Tone.ToneAudioBuffer> {
    const result = await this.renderInternal(project, options);
    return result.toneBuffer;
  }

  private async renderInternal(project: KGProject, options?: RenderOptions): Promise<{
    toneBuffer: Tone.ToneAudioBuffer;
    startTick: number;
    endTick: number;
    bodyDurationSeconds: number;
    sampleRate: number;
    requestedChannels: number;
    bpm: number;
  }> {
    const sampleRate = options?.sampleRate ?? 44100;
    const requestedChannels = options?.channels ?? 2;
    const renderChannels = requestedChannels === 1 ? 2 : requestedChannels;
    const requestedTailSeconds = options?.tailSeconds ?? 2;
    const rangeMode: ExportRangeMode = options?.rangeMode ?? 'auto';
    const includedTrackIds = options?.includedTrackIds;
    const ignoreSolo = options?.ignoreSolo ?? Boolean(includedTrackIds);
    await instVelaRenderer.prepareProject(project);
    const renderedStrings = instVelaRenderer.getProjectBuffers(project);

    // Calculate render duration in seconds
    const bpm = getEffectiveBpmAtTick(project, 0);
    const timeSignature = project.getTimeSignature();
    const ticksPerBar = timeSignature.numerator * 960 * (4 / timeSignature.denominator);

    let renderStartTick = 0;
    let renderEndTick: number;
    const bounceStartsFromBeat1 = (ConfigManager.instance().get('audio.bounce_starts_from_beat_1') as boolean) ?? true;

    const useLoopRange = rangeMode === 'loop' || (rangeMode === 'auto' && project.getIsLooping());
    if (rangeMode === 'custom' && options?.customBarRange) {
      const [rawStart, rawEnd] = options.customBarRange;
      const startBar = Math.max(0, Math.floor(rawStart));
      const endBar = Math.max(startBar, Math.floor(rawEnd));
      renderStartTick = startBar * ticksPerBar;
      renderEndTick = (endBar + 1) * ticksPerBar;
    } else if (useLoopRange) {
      const [startBar, endBarOriginal] = project.getLoopingRange();
      const endBar = (startBar === 0 && endBarOriginal === 0) ? project.getMaxBars() - 1 : endBarOriginal;
      // Preserve exact legacy behavior when loopingRange is [0, 0] in auto mode
      const normalizedEndBar = (startBar === 0 && endBarOriginal === 0 && rangeMode === 'auto')
        ? project.getMaxBars()
        : endBar;
      renderStartTick = startBar * ticksPerBar;
      renderEndTick = (normalizedEndBar + 1) * ticksPerBar; // +1 because endBar is inclusive
    } else {
      // Placeholder — will be refined after track data collection in 'auto' mode
      renderEndTick = project.getMaxBars() * ticksPerBar;
    }

    // Determine solo state from the live audio buses
    const audioInterface = KGAudioInterface.instance();

    // Collect track info we'll need inside the offline callback
    const tracks = project.getTracks();

    // Pre-collect all the data we need before entering the offline context
    const midiTrackData: Array<{
      trackId: string;
      fx: KGFX[];
      instrumentName: InstrumentType;
      volume: number;
      muted: boolean;
      solo: boolean;
      volumeAutomation: MidiAutomationPoint[];
      panAutomation: MidiAutomationPoint[];
      regions: Array<{
        startTick: number;
        endTick: number;
        notes: Array<{ startTick: number; endTick: number; durationTicks: number; pitch: number; velocity: number }>;
      }>;
      pitchBends: MidiAutomationPoint[];
      controllerEventsByType: MidiAutomationPoint[][];
    }> = [];

    const audioTrackData: Array<{
      trackId: string;
      fx: KGFX[];
      volume: number;
      muted: boolean;
      solo: boolean;
      volumeAutomation: MidiAutomationPoint[];
      panAutomation: MidiAutomationPoint[];
      midiVolumeAutomation?: MidiAutomationPoint[];
      regions: Array<{
        startTick: number;
        lengthTicks: number;
        audioFileId: string;
        clipStartOffsetSeconds: number;
        audioDurationSeconds: number;
        rawBuffer: AudioBuffer;
      }>;
    }> = [];

    let hasSoloedTracks = false;
    const interpolationIntervalMs = (ConfigManager.instance().get('audio.midi_automation_interpolation_interval_ms') as number) ?? 10;

    for (const track of tracks) {
      const trackId = track.getId().toString();
      if (includedTrackIds && !includedTrackIds.has(trackId)) {
        continue;
      }

      if (track.getType() === 'MIDI') {
        const midiTrack = track as KGMidiTrack;
        const instrumentName = midiTrack.getInstrument();

        // Get live bus state for volume/mute/solo via public getters
        const volume = audioInterface.getTrackVolume(trackId);
        const muted = audioInterface.getTrackMuted(trackId);
        const solo = ignoreSolo ? false : audioInterface.getTrackSolo(trackId);
        if (solo) hasSoloedTracks = true;

        if (getInstVelaInstrument(instrumentName)) {
          const midiRegions = midiTrack.getRegions();
          const regions = midiRegions.flatMap(region => {
            const rawBuffer = renderedStrings.get(region.getId());
            if (!rawBuffer) return [];
            const startTick = region.getStartTick();
            const audioDurationSeconds = rawBuffer.duration;
            return [{
              startTick,
              lengthTicks: secondsToTick(project, tickToSeconds(project, startTick) + audioDurationSeconds) - startTick,
              audioFileId: region.getId(),
              clipStartOffsetSeconds: 0,
              audioDurationSeconds,
              rawBuffer,
            }];
          });
          const volumeAutomation = track.getVolumeAutomation().map(point => ({ tick: point.getTick(), value: point.getValue() }));
          const panAutomation = track.getPanAutomation().map(point => ({ tick: point.getTick(), value: point.getValue() }));
          const midiVolumeAutomation = collectMidiVolumeAutomationPoints(midiRegions);
          audioTrackData.push({ fx: track.getFX().map(effect => effect.clone()), trackId, volume, muted, solo, volumeAutomation, panAutomation, midiVolumeAutomation, regions });
          continue;
        }

        const regions: typeof midiTrackData[0]['regions'] = [];
        for (const region of track.getRegions()) {
          if (region.getCurrentType() === 'KGMidiRegion') {
            const midiRegion = region as unknown as { getNotes: () => KGMidiNote[]; getPitchBends: () => KGMidiPitchBend[] };
            if (midiRegion.getNotes) {
              const notes = midiRegion.getNotes().map(note => ({
                startTick: note.getStartTick() + region.getStartTick(),
                endTick: note.getEndTick() + region.getStartTick(),
                durationTicks: note.getEndTick() - note.getStartTick(),
                pitch: note.getPitch(),
                velocity: note.getVelocity(),
              }));
              regions.push({ startTick: region.getStartTick(), endTick: region.getStartTick() + region.getLengthTicks(), notes });
            }
          }
        }
        const pitchBends = collectRegionMidiAutomationPoints(
          track.getRegions()
            .filter(region => region.getCurrentType() === 'KGMidiRegion')
            .map(region => {
              const midiRegion = region as unknown as { getPitchBends: () => KGMidiPitchBend[] };
              return {
                startTick: region.getStartTick(),
                points: midiRegion.getPitchBends().map(pitchBend => ({
                  tick: pitchBend.getTick(),
                  value: pitchBend.getValue(),
                })),
              };
            })
        );
        const controllerEventsByType = Array.from({ length: 128 }, (_, controller) => (
          collectRegionMidiAutomationPoints(
            track.getRegions()
              .filter(region => region.getCurrentType() === 'KGMidiRegion')
              .map(region => {
                const midiRegion = region as unknown as { getControllerEvents: (controller: number) => Array<{ getTick: () => number; getValue: () => number }> };
                return {
                  startTick: region.getStartTick(),
                  points: midiRegion.getControllerEvents(controller).map(event => ({
                    tick: event.getTick(),
                    value: event.getValue(),
                  })),
                };
              })
          )
        ));

        const volumeAutomation = track.getVolumeAutomation().map(point => ({ tick: point.getTick(), value: point.getValue() }));
        const panAutomation = track.getPanAutomation().map(point => ({ tick: point.getTick(), value: point.getValue() }));
        midiTrackData.push({ fx: track.getFX().map(effect => effect.clone()), trackId, instrumentName, volume, muted, solo, volumeAutomation, panAutomation, regions, pitchBends, controllerEventsByType });
      } else if (track.getType() === 'Wave') {
        const volume = audioInterface.getTrackVolume(trackId);
        const muted = audioInterface.getTrackMuted(trackId);
        const solo = ignoreSolo ? false : audioInterface.getTrackSolo(trackId);
        if (solo) hasSoloedTracks = true;

        const regions: typeof audioTrackData[0]['regions'] = [];
        for (const region of track.getRegions()) {
          if (region.getCurrentType() === 'KGAudioRegion') {
            const audioRegion = region as unknown as KGAudioRegion;
            const audioFileId = audioRegion.getAudioFileId();
            const rawBuffer = audioInterface.getAudioBuffer(trackId, audioFileId);
            if (rawBuffer) {
              regions.push({
                startTick: region.getStartTick(),
                lengthTicks: region.getLengthTicks(),
                audioFileId,
                clipStartOffsetSeconds: audioRegion.getClipStartOffsetSeconds(),
                audioDurationSeconds: audioRegion.getClipStartOffsetSeconds() + audioRegion.getPlayableDurationSeconds(),
                rawBuffer,
              });
            }
          }
        }

        const volumeAutomation = track.getVolumeAutomation().map(point => ({ tick: point.getTick(), value: point.getValue() }));
        const panAutomation = track.getPanAutomation().map(point => ({ tick: point.getTick(), value: point.getValue() }));
        audioTrackData.push({ fx: track.getFX().map(effect => effect.clone()), trackId, volume, muted, solo, volumeAutomation, panAutomation, regions });
      }
    }

    // For non-looping auto mode, tighten the render range to the actual content
    if (rangeMode === 'auto' && !useLoopRange) {
      let contentStart = Infinity;
      let contentEnd = 0;

      for (const t of midiTrackData) {
        for (const r of t.regions) {
          for (const n of r.notes) {
            if (n.startTick < contentStart) contentStart = n.startTick;
            const sustainedEndTick = resolveSustainExtendedEndTick(t.controllerEventsByType[64], n.endTick, 0, r.endTick);
            if (sustainedEndTick > contentEnd) contentEnd = sustainedEndTick;
          }
        }
      }
      for (const t of audioTrackData) {
        for (const r of t.regions) {
          if (r.startTick < contentStart) contentStart = r.startTick;
          const regionEnd = r.startTick + r.lengthTicks;
          if (regionEnd > contentEnd) contentEnd = regionEnd;
        }
      }

      if (contentEnd > 0) {
        renderStartTick = bounceStartsFromBeat1 ? 0 : contentStart;
        renderEndTick = contentEnd;
      }
      // else: no content found, keep the full project range as fallback
    }

    // Include serial reverb, delay, and native synth release tails after the existing source-release allowance.
    const fxTailSeconds = Math.max(0, ...[...midiTrackData, ...audioTrackData]
      .filter(track => shouldPlay(track, hasSoloedTracks) && (hasSoloedTracks || !track.muted))
      .map(track => getReverbTailSeconds(track.fx) + getDelayTailSeconds(track.fx)));
    const synthTailSeconds = Math.max(0, ...midiTrackData
      .filter(track => shouldPlay(track, hasSoloedTracks) && (hasSoloedTracks || !track.muted))
      .map(track => getNativeSynthTailSeconds(String(track.instrumentName))));
    const bodyDurationSeconds = tickRangeToSeconds(project, renderStartTick, renderEndTick);
    const durationSeconds = bodyDurationSeconds + Math.max(requestedTailSeconds, synthTailSeconds) + fxTailSeconds;

    console.log(`Offline render: ${durationSeconds}s (body ${bodyDurationSeconds}s, ticks ${renderStartTick}-${renderEndTick}), ${sampleRate}Hz, ${renderChannels}ch`);

    // Run offline render
    const fxChains: KGTrackFXChain[] = [];
    const nativeSynths: NativeSynthEngine[] = [];
    const buffer = await Tone.Offline(async (context) => {
      // Master gain routed to offline destination
      const masterGain = new Tone.Gain(1).toDestination();

      // Set BPM and time signature on offline transport
      context.transport.bpm.value = getEffectiveBpmAtTick(project, renderStartTick);
      context.transport.PPQ = 960;
      context.transport.timeSignature = [timeSignature.numerator, timeSignature.denominator];
      const tempoTrack = findGlobalTrackByType(project, GlobalTrackType.Tempo);
      const tempoRegions = tempoTrack ? getSortedTempoRegions(tempoTrack, timeSignature.numerator * 960 * (4 / timeSignature.denominator)) : [];
      tempoRegions.forEach((region) => {
        const regionStartTick = region.getStartTick();
        if (regionStartTick <= renderStartTick || regionStartTick >= renderEndTick) {
          return;
        }

        context.transport.schedule((time) => {
          context.transport.bpm.setValueAtTime(region.getBpm(), time);
        }, ticksToOfflineTransportTime(regionStartTick, renderStartTick));
      });

      // ---- Create MIDI track samplers ----
      const samplerPromises: Promise<void>[] = [];

      for (const trackInfo of midiTrackData) {
        if (!shouldPlay(trackInfo, hasSoloedTracks)) continue;

        const promise = (async () => {
          try {
            const instrumentKey = String(trackInfo.instrumentName);
            const trackGain = new Tone.Gain(getOfflineTrackGain(trackInfo.volume, !hasSoloedTracks && trackInfo.muted));
            const trackPanner = createStereoTrackPanner(0);
            trackGain.connect(trackPanner);
            const fxChain = new KGTrackFXChain();
            fxChains.push(fxChain);
            fxChain.sync(trackInfo.fx, false);
            trackPanner.connect(fxChain.input);
            fxChain.output.connect(masterGain);
            applyOfflineTrackAutomation(
              trackGain,
              trackPanner,
              trackInfo.volumeAutomation,
              trackInfo.panAutomation,
              trackInfo.volume,
              project,
              renderStartTick,
              renderEndTick,
              interpolationIntervalMs,
              bpm
            );
            // Realtime playback does not apply CC1/CC2/CC7/CC11 automation, so folding
            // them into the offline mix made exports quieter (and, for native synths,
            // darker, because expression drives the filter cutoff) than the preview.
            // Keep the two paths identical unless playback gains controller support.
            const mergedExpressionEvents = APPLY_CONTROLLER_EXPRESSION
              ? normalizeMidiAutomationPoints(
                [1, 2, 7, 11].flatMap(controller => trackInfo.controllerEventsByType[controller])
              )
              : [];
            const bakedTrackPitchBends = bakeMidiAutomationPointsInWindow(
              trackInfo.pitchBends,
              renderStartTick,
              renderEndTick,
              {
                maxIntervalMs: interpolationIntervalMs,
                bpm: getEffectiveBpmAtTick(project, renderStartTick),
                defaultValue: MIDI_PITCH_BEND_CENTER,
              }
            );
            const bakedExpressionEvents = APPLY_CONTROLLER_EXPRESSION
              ? bakeMidiAutomationPointsInWindow(
                mergedExpressionEvents,
                renderStartTick,
                renderEndTick,
                {
                  maxIntervalMs: interpolationIntervalMs,
                  bpm: getEffectiveBpmAtTick(project, renderStartTick),
                  defaultValue: 127,
                  interpolationMode: 'linear',
                  quantizeValue: clampMidiControllerValue,
                }
              )
              : [];

            // Native Tone.js Sci-Fi Synth path (zero CDN dependency, deterministic offline render)
            if (isNativeSynthInstrument(instrumentKey)) {
              const nativeSynth = createNativeSynthEngine(instrumentKey, context);
              nativeSynths.push(nativeSynth);
              nativeSynth.volume.value = 0;
              nativeSynth.connect(trackGain);

              const initialPb = midiPitchBendToNormalized(
                resolveMidiAutomationValueAtTick(trackInfo.pitchBends, renderStartTick, MIDI_PITCH_BEND_CENTER)
              );
              const initialExpr = APPLY_CONTROLLER_EXPRESSION
                ? clampMidiControllerValue(
                  resolveMidiAutomationValueAtTick(mergedExpressionEvents, renderStartTick, 127, 'linear')
                ) / 127
                : 1;
              nativeSynth.setPitchBend(initialPb, 0);
              nativeSynth.setExpression(initialExpr, 0);

              for (const point of bakedTrackPitchBends) {
                if (point.tick <= renderStartTick) continue;
                context.transport.schedule((time) => {
                  nativeSynth.setPitchBend(midiPitchBendToNormalized(point.value), time);
                }, ticksToOfflineTransportTime(point.tick, renderStartTick));
              }
              for (const point of bakedExpressionEvents) {
                if (point.tick <= renderStartTick) continue;
                context.transport.schedule((time) => {
                  nativeSynth.setExpression(clampMidiControllerValue(point.value) / 127, time);
                }, ticksToOfflineTransportTime(point.tick, renderStartTick));
              }

              for (const regionInfo of trackInfo.regions) {
                for (const note of regionInfo.notes) {
                  const sustainedEndTick = resolveSustainExtendedEndTick(
                    trackInfo.controllerEventsByType[64],
                    note.endTick,
                    0,
                    regionInfo.endTick
                  );
                  if (note.startTick >= renderEndTick || sustainedEndTick <= renderStartTick) continue;
                  const effectiveStartTick = Math.max(note.startTick, renderStartTick);
                  const effectiveEndTick = Math.min(sustainedEndTick, renderEndTick);
                  const noteDuration = tickRangeToSeconds(project, effectiveStartTick, effectiveEndTick);
                  if (noteDuration <= 0) continue;
                  const velocity = note.velocity / 127;
                  context.transport.schedule((time) => {
                    nativeSynth.triggerAttackRelease(note.pitch, noteDuration, time, velocity);
                  }, ticksToOfflineTransportTime(effectiveStartTick, renderStartTick));
                }
              }
              return;
            }

            // Get cached buffers from pool
            const audioBuffers = await KGToneBuffersPool.instance().getToneAudioBuffers(instrumentKey);
            const pitchRange = resolveInstrumentDefinition(instrumentKey)?.pitchRange || [21, 108];
            const urlMap = KGToneSamplerFactory.instance().convertBuffersToUrls(audioBuffers, pitchRange);

            // Create sampler inside offline context
            const sampler = await new Promise<Tone.Sampler>((resolve, reject) => {
              const timeout = setTimeout(() => reject(new Error(`Offline sampler timeout: ${trackInfo.instrumentName}`)), 30000);
              const s = new Tone.Sampler({
                urls: urlMap,
                onload: () => { clearTimeout(timeout); resolve(s); },
                onerror: (err) => { clearTimeout(timeout); reject(err); },
              });
            });

            // Track volumes are stored in dB across the app, with 0 meaning unity gain.
            sampler.volume.value = 0;
            sampler.connect(trackGain);

            // Schedule all notes for this track
            for (const regionInfo of trackInfo.regions) {
              for (const note of regionInfo.notes) {
                const sustainedEndTick = resolveSustainExtendedEndTick(
                  trackInfo.controllerEventsByType[64],
                  note.endTick,
                  0,
                  regionInfo.endTick
                );
                // Include notes still sounding under sustain at the render start.
                if (note.startTick >= renderEndTick || sustainedEndTick <= renderStartTick) continue;
                const effectiveStartTick = Math.max(note.startTick, renderStartTick);
                const effectiveEndTick = Math.min(sustainedEndTick, renderEndTick);
                const noteDuration = tickRangeToSeconds(project, effectiveStartTick, effectiveEndTick);
                if (noteDuration <= 0) continue;
                const velocity = note.velocity / 127;
                const initialNormalizedPitchBend = midiPitchBendToNormalized(
                  resolveMidiAutomationValueAtTick(trackInfo.pitchBends, effectiveStartTick, MIDI_PITCH_BEND_CENTER)
                );
                const initialExpression = APPLY_CONTROLLER_EXPRESSION
                  ? clampMidiControllerValue(
                    resolveMidiAutomationValueAtTick(mergedExpressionEvents, effectiveStartTick, 127, 'linear')
                  ) / 127
                  : 1;
                const offlineSource = createOfflinePitchBendAwareSource(
                  sampler,
                  audioBuffers,
                  trackInfo.instrumentName,
                  note.pitch,
                  initialNormalizedPitchBend,
                  initialExpression
                );
                if (!offlineSource) {
                  continue;
                }

                const { source, basePlaybackRate, gainNode } = offlineSource;
                applyOfflinePitchBendAutomation(
                  source,
                  basePlaybackRate,
                  bakedTrackPitchBends.filter(point => point.tick > effectiveStartTick && point.tick < effectiveEndTick),
                  project,
                  renderStartTick,
                );
                applyOfflineExpressionAutomation(
                  gainNode,
                  bakedExpressionEvents.filter(point => point.tick > effectiveStartTick && point.tick < effectiveEndTick),
                  project,
                  renderStartTick,
                );

                // Tone's offline Transport can invoke a one-off event twice when its
                // transport time lands exactly on a clock block boundary (~1e-11 apart).
                // A buffer source may only be started once, so make the callback idempotent.
                let noteStarted = false;
                context.transport.schedule((time) => {
                  if (noteStarted) return;
                  noteStarted = true;
                  source.start(time, 0, noteDuration, velocity);
                }, ticksToOfflineTransportTime(effectiveStartTick, renderStartTick));
              }
            }
          } catch (error) {
            console.error(`Offline render: failed to create sampler for ${trackInfo.instrumentName}:`, error);
          }
        })();

        samplerPromises.push(promise);
      }

      // ---- Create audio track gain nodes and schedule regions ----
      for (const trackInfo of audioTrackData) {
        if (!shouldPlay(trackInfo, hasSoloedTracks)) continue;

        const trackGain = new Tone.Gain(getOfflineTrackGain(trackInfo.volume, !hasSoloedTracks && trackInfo.muted));
        const trackPanner = createStereoTrackPanner(0);
        trackGain.connect(trackPanner);
        const fxChain = new KGTrackFXChain();
        fxChains.push(fxChain);
        fxChain.sync(trackInfo.fx, false);
        trackPanner.connect(fxChain.input);
        fxChain.output.connect(masterGain);
        applyOfflineTrackAutomation(
          trackGain,
          trackPanner,
          trackInfo.volumeAutomation,
          trackInfo.panAutomation,
          trackInfo.volume,
          project,
          renderStartTick,
          renderEndTick,
          interpolationIntervalMs,
          bpm
        );

        let regionOutput = trackGain;
        if (trackInfo.midiVolumeAutomation?.length) {
          const midiVolumeGain = new Tone.Gain(1);
          midiVolumeGain.connect(trackGain);
          const bakedVolume = bakeMidiAutomationPointsInWindow(
            trackInfo.midiVolumeAutomation, renderStartTick, renderEndTick,
            {
              maxIntervalMs: interpolationIntervalMs,
              bpm: getEffectiveBpmAtTick(project, renderStartTick),
              defaultValue: 127,
              quantizeValue: clampMidiControllerValue,
            },
          );
          applyOfflineExpressionAutomation(midiVolumeGain, bakedVolume, project, renderStartTick);
          regionOutput = midiVolumeGain;
        }

        for (const regionInfo of trackInfo.regions) {
          const regionStartTick = regionInfo.startTick;
          const regionEndTick = regionStartTick + regionInfo.lengthTicks;

          // Skip regions outside render range
          if (regionStartTick >= renderEndTick || regionEndTick <= renderStartTick) continue;

          const effectiveStartTick = Math.max(regionStartTick, renderStartTick);
          const effectiveEndTick = Math.min(regionEndTick, renderEndTick);
          const skippedRegionSeconds = tickRangeToSeconds(project, regionStartTick, effectiveStartTick);
          const clipStartOffsetSeconds = regionInfo.clipStartOffsetSeconds + skippedRegionSeconds;
          const audioDurationSeconds = regionInfo.audioDurationSeconds;
          const regionLengthSeconds = tickRangeToSeconds(project, effectiveStartTick, effectiveEndTick);
          const effectiveDurationSeconds = Math.min(regionLengthSeconds, audioDurationSeconds - clipStartOffsetSeconds);

          if (effectiveDurationSeconds <= 0) continue;

          const regionStartTime = ticksToOfflineTransportTime(effectiveStartTick, renderStartTick);

          // Create buffer source NOW while the offline context is still active.
          // Schedule callbacks fire during rendering after Tone.js restores the
          // main context, so creating nodes there would bind them to the wrong context.
          const toneBuffer = new Tone.ToneAudioBuffer(regionInfo.rawBuffer);
          const source = new Tone.ToneBufferSource(toneBuffer);
          source.connect(regionOutput);

          let regionStarted = false;
          context.transport.schedule((time) => {
            if (regionStarted) return;
            regionStarted = true;
            source.start(time, clipStartOffsetSeconds, effectiveDurationSeconds);
          }, regionStartTime);
        }
      }

      // Wait for all samplers to load
      await Promise.all(samplerPromises);
      await Promise.all(fxChains.map(chain => chain.whenReady()));

      // Start offline transport
      context.transport.start(0);
    }, durationSeconds, renderChannels, sampleRate).finally(() => {
      nativeSynths.forEach(synth => synth.dispose());
      fxChains.forEach(chain => chain.dispose());
    });

    console.log(`Offline render complete: ${buffer.duration}s, ${buffer.numberOfChannels}ch`);
    return {
      toneBuffer: buffer,
      startTick: renderStartTick,
      endTick: renderEndTick,
      bodyDurationSeconds,
      sampleRate,
      requestedChannels,
      bpm,
    };
  }

  /**
   * Render and post-process audio (seamless loop wraparound, mono downmix, LUFS normalization & ceiling).
   */
  public async renderProcessedAudio(
    project: KGProject,
    options?: RenderOptions,
  ): Promise<{ buffer: AudioBufferLike; metrics: LoudnessMetrics; meta: ExportAudioMetadata }> {
    const rendered = await this.renderInternal(project, options);
    const rawAudio = rendered.toneBuffer.get() as AudioBufferLike;
    const loopExportMode: LoopExportMode = options?.loopExportMode ?? 'standard';
    const sampleRate = rendered.sampleRate;

    let processed: AudioBufferLike = rawAudio;
    if (loopExportMode === 'seamless_wrap') {
      const targetFrames = Math.max(1, Math.round(rendered.bodyDurationSeconds * sampleRate));
      processed = wrapAudioBufferLoopTail(processed, targetFrames);
    }

    if (rendered.requestedChannels === 1 && processed.numberOfChannels > 1) {
      processed = downmixBufferToMono(processed);
    }

    let appliedGainDb = 0;
    const preMetrics = measureLoudness(processed);
    const shouldNormalize = typeof options?.normalizeLufs === 'number' && Number.isFinite(options.normalizeLufs);
    const ceilingDb = options?.peakCeilingDb !== undefined ? options.peakCeilingDb : (shouldNormalize ? -1.0 : null);

    if (shouldNormalize || (typeof ceilingDb === 'number' && Number.isFinite(ceilingDb) && preMetrics.truePeakDb > ceilingDb)) {
      appliedGainDb = computeNormalizationGainDb(
        preMetrics,
        shouldNormalize ? options?.normalizeLufs : null,
        ceilingDb,
      );
      if (Math.abs(appliedGainDb) > 1e-4) {
        processed = applyGainAndCeiling(processed, appliedGainDb, ceilingDb);
      }
    }

    const finalMetrics = measureLoudness(processed);
    const timeSignature = project.getTimeSignature();
    const ticksPerBar = timeSignature.numerator * 960 * (4 / timeSignature.denominator);
    const spanTicks = Math.max(0, rendered.endTick - rendered.startTick);
    const barCount = Number((spanTicks / ticksPerBar).toFixed(4));
    const beatCount = Number((spanTicks / 960).toFixed(4));

    const meta: ExportAudioMetadata = {
      bpm: rendered.bpm,
      timeSignature: { ...timeSignature },
      startTick: rendered.startTick,
      endTick: rendered.endTick,
      barCount,
      beatCount,
      durationSeconds: processed.duration,
      sampleRate: processed.sampleRate,
      channels: processed.numberOfChannels,
      seamlessLoop: loopExportMode === 'seamless_wrap',
      integratedLufs: finalMetrics.integratedLufs,
      truePeakDb: finalMetrics.truePeakDb,
      appliedGainDb,
    };

    return { buffer: processed, metrics: finalMetrics, meta };
  }

  private async encodeBufferToBlob(
    buffer: AudioBufferLike,
    format: ExportAudioFormat,
    options?: RenderOptions,
  ): Promise<{ blob: Blob; ext: string }> {
    if (format === 'ogg') {
      const oggBytes = await encodeOgg(buffer, options?.oggQuality ?? 7);
      const copy = new Uint8Array(oggBytes.byteLength);
      copy.set(oggBytes);
      return { blob: new Blob([copy.buffer], { type: 'audio/ogg' }), ext: 'ogg' };
    }
    if (format === 'mp3') {
      const mp3Data = encodeMp3(buffer, options?.mp3Kbps ?? 192);
      const blobParts = mp3Data.map(chunk => {
        const copy = new Uint8Array(chunk.byteLength);
        copy.set(chunk);
        return copy.buffer;
      });
      return { blob: new Blob(blobParts, { type: 'audio/mp3' }), ext: 'mp3' };
    }
    const wavData = encodeWav(buffer);
    return { blob: new Blob([wavData], { type: 'audio/wav' }), ext: 'wav' };
  }

  private triggerDownload(blob: Blob, downloadFileName: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = downloadFileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  /**
   * Unified single-file audio export supporting WAV, OGG Vorbis, MP3,
   * seamless loop tail wraparound, mono downmix, and LUFS normalization.
   */
  public async bounceAudio(
    project: KGProject,
    fileName?: string,
    format: ExportAudioFormat = 'wav',
    options?: RenderOptions,
  ): Promise<ExportAudioMetadata | null> {
    if (this._isRendering) {
      console.warn('Already rendering, ignoring bounce request');
      return null;
    }

    this._isRendering = true;
    const upper = format.toUpperCase();
    this.emitRenderingEvent({ type: 'start', message: `Bouncing to ${upper}...` });

    try {
      const { buffer, meta } = await this.renderProcessedAudio(project, options);
      const { blob, ext } = await this.encodeBufferToBlob(buffer, format, options);
      const cleanName = sanitizeFileSlug(fileName ?? 'bounce');
      this.triggerDownload(blob, `${cleanName}.${ext}`);
      this.emitRenderingEvent({ type: 'end', message: 'Bounce complete' });
      console.log(`${upper} bounce complete (LUFS: ${meta.integratedLufs.toFixed(1)}, True Peak: ${meta.truePeakDb.toFixed(1)} dBTP)`);
      return meta;
    } catch (error) {
      console.error(`Bounce to ${upper} failed:`, error);
      this.emitRenderingEvent({ type: 'error', message: String(error) });
      throw error;
    } finally {
      this._isRendering = false;
    }
  }

  /**
   * Render one mixed clip (Stinger or Ambience) and download a zip with the audio file plus `bgm_meta.json`.
   * These clips are not vertical stem stacks; Godot still needs `track_type`, BPM, and loop flags.
   */
  public async bounceClipPackage(
    project: KGProject,
    baseName?: string,
    options?: ExportStemsPackageOptions,
  ): Promise<ExportStemsPackageReport | null> {
    if (this._isRendering) {
      console.warn('Already rendering, ignoring clip package request');
      return null;
    }

    const format: ExportAudioFormat = options?.format ?? 'ogg';
    const trackType = options?.trackType ?? 'loop';
    const slug = sanitizeFileSlug(baseName ?? project.getName() ?? 'rts_bgm');
    const audioInterface = KGAudioInterface.instance();
    const activeTracks = project.getTracks().filter(track => {
      return !audioInterface.getTrackMuted(track.getId().toString());
    });
    if (activeTracks.length === 0) {
      throw new Error('No unmuted tracks available for clip export.');
    }

    this._isRendering = true;
    this.emitRenderingEvent({ type: 'start', message: `Rendering ${trackType} clip...` });

    try {
      const { buffer, meta } = await this.renderProcessedAudio(project, options);
      const shouldNormalize = typeof options?.normalizeLufs === 'number' && Number.isFinite(options.normalizeLufs);
      const ceilingDb = options?.peakCeilingDb !== undefined
        ? options.peakCeilingDb
        : (shouldNormalize ? -1.0 : null);
      const fileName = `${slug}.${format}`;
      const stemEntry: ExportStemEntry = {
        stemId: trackType,
        fileName,
        trackNames: activeTracks.map(track => track.getName()),
        integratedLufs: Number.isFinite(meta.integratedLufs) ? Number(meta.integratedLufs.toFixed(2)) : -Infinity,
        truePeakDb: Number.isFinite(meta.truePeakDb) ? Number(meta.truePeakDb.toFixed(2)) : -Infinity,
      };
      const warnings = collectBgmExportWarnings({
        stemFrameCounts: [{ stemId: trackType, frames: buffer.length }],
        alignedFrames: buffer.length,
        tempoChanged: rangeHasTempoChange(
          projectTempoPoints(project),
          meta.startTick,
          meta.endTick,
          meta.bpm,
        ),
        bpm: meta.bpm,
        barCount: meta.barCount,
        truePeakDb: meta.truePeakDb,
        peakCeilingDb: ceilingDb,
      });
      const bgmMeta = buildBgmMetaJson({
        trackSlug: slug,
        format,
        trackType,
        bpm: meta.bpm,
        timeSignature: meta.timeSignature,
        barCount: meta.barCount,
        beatCount: meta.beatCount,
        durationSeconds: meta.durationSeconds,
        sampleRate: meta.sampleRate,
        channels: meta.channels,
        seamlessLoop: meta.seamlessLoop,
        loopOffsetSeconds: options?.loopOffsetSeconds,
        totalFrames: buffer.length,
        integratedLufs: meta.integratedLufs,
        truePeakDb: meta.truePeakDb,
        linkedGainDb: meta.appliedGainDb,
        fullMixFile: fileName,
        stems: [{
          stemId: stemEntry.stemId,
          fileName: stemEntry.fileName,
          trackNames: stemEntry.trackNames,
          integratedLufs: stemEntry.integratedLufs,
          truePeakDb: stemEntry.truePeakDb,
        }],
      });

      const { blob } = await this.encodeBufferToBlob(buffer, format, options);
      const zip = new JSZip();
      zip.file(fileName, blob);
      zip.file('bgm_meta.json', JSON.stringify(bgmMeta, null, 2));
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      const zipFileName = `${slug}.zip`;
      this.triggerDownload(zipBlob, zipFileName);

      this.emitRenderingEvent({ type: 'end', message: 'Clip package export complete' });
      return {
        zipFileName,
        meta,
        stems: [stemEntry],
        bgmMeta,
        warnings,
        packageKind: 'clip',
      };
    } catch (error) {
      console.error('Bounce clip package failed:', error);
      this.emitRenderingEvent({ type: 'error', message: String(error) });
      throw error;
    } finally {
      this._isRendering = false;
    }
  }

  /**
   * Render the project and download as a WAV file.
   */
  public async bounceToWav(project: KGProject, fileName?: string, options?: RenderOptions): Promise<void> {
    await this.bounceAudio(project, fileName, 'wav', options);
  }

  /**
   * Render the project and download as an OGG Vorbis file (Godot BGM compliant).
   */
  public async bounceToOgg(project: KGProject, fileName?: string, options?: RenderOptions): Promise<ExportAudioMetadata | null> {
    return this.bounceAudio(project, fileName, 'ogg', options);
  }

  /**
   * Render the project and download as an MP3 file.
   */
  public async bounceToMp3(project: KGProject, fileName?: string, options?: RenderOptions): Promise<void> {
    await this.bounceAudio(project, fileName, 'mp3', options);
  }

  /**
   * Render vertical adaptive stems (grouped by track `stemGroup` or per track),
   * apply linked LUFS normalization computed from the full combined mix so layer
   * balance stays identical, and download a ZIP containing stems + optional full mix + Godot `bgm_meta.json`.
   */
  public async bounceStemsPackage(
    project: KGProject,
    baseName?: string,
    options?: ExportStemsPackageOptions,
  ): Promise<ExportStemsPackageReport | null> {
    if (this._isRendering) {
      console.warn('Already rendering, ignoring stem package request');
      return null;
    }

    const format: ExportAudioFormat = options?.format ?? 'ogg';
    const stemGrouping: StemGroupingMode = options?.stemGrouping ?? 'by_group';
    const includeFullMix = options?.includeFullMix ?? true;
    const includeMetaJson = options?.includeMetaJson ?? true;
    const slug = sanitizeFileSlug(baseName ?? project.getName() ?? 'rts_bgm');

    const audioInterface = KGAudioInterface.instance();
    const activeTracks = project.getTracks().filter(track => {
      const trackId = track.getId().toString();
      return !audioInterface.getTrackMuted(trackId);
    });

    if (activeTracks.length === 0) {
      throw new Error('No unmuted tracks available for stem export.');
    }

    const identityWarnings: BgmExportWarning[] = [];
    const groups = new Map<string, { trackIds: Set<string>; trackNames: string[] }>();
    if (stemGrouping === 'per_track') {
      for (const track of activeTracks) {
        const { stemId, warnings } = adoptStemId(
          track.getName(),
          new Set(groups.keys()),
          `track_${track.getId()}`,
        );
        identityWarnings.push(...warnings);
        groups.set(stemId, {
          trackIds: new Set([track.getId().toString()]),
          trackNames: [track.getName()],
        });
      }
    } else {
      const resolvedStemIds = new Map<string, string>();
      for (const track of activeTracks) {
        const stemKey = track.getStemGroup() ?? 'ungrouped';
        const resolved = resolvedStemIds.get(stemKey);
        if (resolved) {
          const existing = groups.get(resolved);
          if (existing) {
            existing.trackIds.add(track.getId().toString());
            existing.trackNames.push(track.getName());
            continue;
          }
        }
        const { stemId, warnings } = adoptStemId(stemKey, new Set(groups.keys()));
        identityWarnings.push(...warnings);
        resolvedStemIds.set(stemKey, stemId);
        groups.set(stemId, {
          trackIds: new Set([track.getId().toString()]),
          trackNames: [track.getName()],
        });
      }
    }

    this._isRendering = true;
    const totalStems = groups.size;
    this.emitRenderingEvent({ type: 'start', message: `Rendering ${totalStems} stems...` });

    try {
      const renderedStems: Array<{
        stemId: string;
        trackNames: string[];
        buffer: AudioBufferLike;
        meta: ExportAudioMetadata;
      }> = [];

      // Lock identical bar bounds across every stem
      const sharedRangeMode: ExportRangeMode = options?.rangeMode === 'auto' || !options?.rangeMode
        ? (project.getIsLooping() ? 'loop' : 'project')
        : options.rangeMode;

      let stemIndex = 0;
      for (const [stemId, group] of groups.entries()) {
        stemIndex += 1;
        this.emitRenderingEvent({
          type: 'start',
          message: `Rendering stem ${stemIndex}/${totalStems}: ${stemId}...`,
        });

        const { buffer, meta } = await this.renderProcessedAudio(project, {
          ...options,
          rangeMode: sharedRangeMode,
          includedTrackIds: group.trackIds,
          ignoreSolo: true,
          // Defer normalization until we measure the summed full mix!
          normalizeLufs: null,
          peakCeilingDb: null,
        });
        renderedStems.push({ stemId, trackNames: group.trackNames, buffer, meta });
      }

      // Keep every stem the same length for Godot. Pad up to the longest stem
      // instead of truncating later stems to whichever buffer happened to render first.
      const preAlignFrames = renderedStems.map(stem => ({ stemId: stem.stemId, frames: stem.buffer.length }));
      const aligned = alignAudioBuffers(renderedStems.map(stem => stem.buffer));
      const targetFrames = aligned.totalFrames;
      const sampleRate = renderedStems[0].buffer.sampleRate;
      const alignedStems = renderedStems.map((item, index) => ({
        ...item,
        buffer: aligned.buffers[index],
      }));

      // Measure combined mix loudness for linked normalization
      const combinedRaw = mixAudioBuffers(alignedStems.map(item => item.buffer));
      const combinedPreMetrics = measureLoudness(combinedRaw);
      const shouldNormalize = typeof options?.normalizeLufs === 'number' && Number.isFinite(options.normalizeLufs);
      const ceilingDb = options?.peakCeilingDb !== undefined ? options.peakCeilingDb : (shouldNormalize ? -1.0 : null);

      let linkedGainDb = 0;
      if (shouldNormalize || (typeof ceilingDb === 'number' && Number.isFinite(ceilingDb) && combinedPreMetrics.truePeakDb > ceilingDb)) {
        linkedGainDb = computeNormalizationGainDb(
          combinedPreMetrics,
          shouldNormalize ? options?.normalizeLufs : null,
          ceilingDb,
        );
      }

      const zip = new JSZip();
      const stemEntries: ExportStemEntry[] = [];
      const ext = format;

      for (const stem of alignedStems) {
        this.emitRenderingEvent({
          type: 'start',
          message: `Encoding ${stem.stemId}.${ext}...`,
        });
        const finalBuf = Math.abs(linkedGainDb) > 1e-4
          ? applyGainAndCeiling(stem.buffer, linkedGainDb, ceilingDb)
          : stem.buffer;
        const stemMetrics = measureLoudness(finalBuf);
        const { blob } = await this.encodeBufferToBlob(finalBuf, format, options);
        const fileName = `${slug}_${stem.stemId}.${ext}`;
        zip.file(fileName, blob);
        stemEntries.push({
          stemId: stem.stemId,
          fileName,
          trackNames: stem.trackNames,
          integratedLufs: Number.isFinite(stemMetrics.integratedLufs) ? Number(stemMetrics.integratedLufs.toFixed(2)) : -Infinity,
          truePeakDb: Number.isFinite(stemMetrics.truePeakDb) ? Number(stemMetrics.truePeakDb.toFixed(2)) : -Infinity,
        });
      }

      const finalCombined = Math.abs(linkedGainDb) > 1e-4
        ? applyGainAndCeiling(combinedRaw, linkedGainDb, ceilingDb)
        : combinedRaw;
      const finalCombinedMetrics = measureLoudness(finalCombined);

      if (includeFullMix) {
        this.emitRenderingEvent({
          type: 'start',
          message: `Encoding full mix ${slug}.${ext}...`,
        });
        const { blob } = await this.encodeBufferToBlob(finalCombined, format, options);
        zip.file(`${slug}.${ext}`, blob);
      }

      const baseMeta = alignedStems[0].meta;
      const packageMeta: ExportAudioMetadata = {
        ...baseMeta,
        durationSeconds: targetFrames / sampleRate,
        integratedLufs: finalCombinedMetrics.integratedLufs,
        truePeakDb: finalCombinedMetrics.truePeakDb,
        appliedGainDb: linkedGainDb,
      };

      const warnings = [
        ...identityWarnings,
        ...collectBgmExportWarnings({
          stemFrameCounts: preAlignFrames,
          alignedFrames: targetFrames,
          tempoChanged: rangeHasTempoChange(
            projectTempoPoints(project),
            baseMeta.startTick,
            baseMeta.endTick,
            baseMeta.bpm,
          ),
          bpm: packageMeta.bpm,
          barCount: packageMeta.barCount,
          truePeakDb: packageMeta.truePeakDb,
          peakCeilingDb: ceilingDb,
        }),
      ];
      const bgmMeta = buildBgmMetaJson({
        trackSlug: slug,
        format: ext,
        trackType: options?.trackType ?? 'loop',
        bpm: packageMeta.bpm,
        timeSignature: packageMeta.timeSignature,
        barCount: packageMeta.barCount,
        beatCount: packageMeta.beatCount,
        durationSeconds: packageMeta.durationSeconds,
        sampleRate: packageMeta.sampleRate,
        channels: packageMeta.channels,
        seamlessLoop: packageMeta.seamlessLoop,
        loopOffsetSeconds: options?.loopOffsetSeconds,
        totalFrames: targetFrames,
        integratedLufs: packageMeta.integratedLufs,
        truePeakDb: packageMeta.truePeakDb,
        linkedGainDb: packageMeta.appliedGainDb,
        fullMixFile: includeFullMix ? `${slug}.${ext}` : null,
        stems: stemEntries.map(stem => ({
          stemId: stem.stemId,
          fileName: stem.fileName,
          trackNames: stem.trackNames,
          integratedLufs: stem.integratedLufs,
          truePeakDb: stem.truePeakDb,
        })),
      });

      if (includeMetaJson) {
        zip.file('bgm_meta.json', JSON.stringify(bgmMeta, null, 2));
      }

      const zipBlob = await zip.generateAsync({ type: 'blob' });
      const zipFileName = `${slug}_stems.zip`;
      this.triggerDownload(zipBlob, zipFileName);

      this.emitRenderingEvent({ type: 'end', message: 'Stem package export complete' });
      return {
        zipFileName,
        meta: packageMeta,
        stems: stemEntries,
        bgmMeta,
        warnings,
        packageKind: 'stems',
      };
    } catch (error) {
      console.error('Bounce stems package failed:', error);
      this.emitRenderingEvent({ type: 'error', message: String(error) });
      throw error;
    } finally {
      this._isRendering = false;
    }
  }
}

// ===== HELPERS =====

function sanitizeFileSlug(name: string): string {
  const noCtrl = Array.from(name.trim(), ch => (ch.charCodeAt(0) < 32 ? '_' : ch)).join('');
  const cleaned = noCtrl.replace(/[<>:"/\\|?*]+/g, '_').replace(/\s+/g, '_');
  return cleaned.length > 0 ? cleaned : 'bounce';
}

function projectTempoPoints(project: KGProject): Array<{ tick: number; bpm: number }> {
  const timeSignature = project.getTimeSignature();
  const ticksPerBar = timeSignature.numerator * 960 * (4 / timeSignature.denominator);
  const tempoTrack = findGlobalTrackByType(project, GlobalTrackType.Tempo);
  if (!tempoTrack) return [];
  return getSortedTempoRegions(tempoTrack, ticksPerBar).map(region => ({
    tick: region.getStartTick(),
    bpm: region.getBpm(),
  }));
}

function shouldPlay(trackInfo: { muted: boolean; solo: boolean }, hasSoloedTracks: boolean): boolean {
  if (hasSoloedTracks) return trackInfo.solo;
  return !trackInfo.muted;
}

function setOfflinePlaybackRate(
  source: Tone.ToneBufferSource,
  value: number,
  time: number
): void {
  const playbackRate = source.playbackRate as unknown as {
    value: number;
    setValueAtTime?: (nextValue: number, nextTime: number) => void;
  };

  if (typeof playbackRate.setValueAtTime === 'function') {
    playbackRate.setValueAtTime(value, time);
    return;
  }

  playbackRate.value = value;
}

function setOfflineGainValue(gainNode: Tone.Gain, value: number, time: number): void {
  if (typeof gainNode.gain.setValueAtTime === 'function') {
    gainNode.gain.setValueAtTime(value, time);
    return;
  }

  gainNode.gain.value = value;
}

function setOfflinePanValue(panner: Tone.Panner, value: number, time: number): void {
  if (typeof panner.pan.setValueAtTime === 'function') {
    panner.pan.setValueAtTime(value, time);
    return;
  }

  panner.pan.value = value;
}

function createOfflinePitchBendAwareSource(
  sampler: Tone.Sampler,
  audioBuffers: Tone.ToneAudioBuffers,
  instrumentName: InstrumentType,
  pitch: number,
  initialNormalizedPitchBend: number,
  initialExpression: number
): { source: Tone.ToneBufferSource; gainNode: Tone.Gain; basePlaybackRate: number } | null {
  const closestPitch = KGAudioBus.findClosestBufferedPitch(instrumentName, audioBuffers, pitch);
  if (closestPitch === null) {
    return null;
  }

  const bufferKey = KGAudioBus.midiPitchToBufferKey(closestPitch);
  const buffer = audioBuffers.get(bufferKey);
  if (!buffer) {
    return null;
  }

  const basePlaybackRate = Math.pow(2, (pitch - closestPitch) / 12);
  const gainNode = new Tone.Gain(initialExpression).connect(sampler.output);
  const source = new Tone.ToneBufferSource({
    url: buffer,
    fadeIn: sampler.attack,
    fadeOut: sampler.release,
    curve: sampler.curve,
    playbackRate: KGAudioBus.applyNormalizedPitchBendToPlaybackRate(basePlaybackRate, initialNormalizedPitchBend),
  }).connect(gainNode);
  setOfflinePlaybackRate(
    source,
    KGAudioBus.applyNormalizedPitchBendToPlaybackRate(basePlaybackRate, initialNormalizedPitchBend),
    0
  );
  setOfflineGainValue(gainNode, initialExpression, 0);

  return { source, gainNode, basePlaybackRate };
}

export function applyOfflinePitchBendAutomation(
  source: Tone.ToneBufferSource,
  basePlaybackRate: number,
  bakedPitchBends: BakedMidiAutomationPoint[],
  project: KGProject,
  renderStartTick: number,
): void {
  bakedPitchBends.forEach(point => {
    const automationTime = tickToSeconds(project, point.tick) - tickToSeconds(project, renderStartTick);
    setOfflinePlaybackRate(
      source,
      KGAudioBus.applyNormalizedPitchBendToPlaybackRate(basePlaybackRate, midiPitchBendToNormalized(point.value)),
      automationTime
    );
  });
}

export function applyOfflineExpressionAutomation(
  gainNode: Tone.Gain,
  bakedExpressionEvents: BakedMidiAutomationPoint[],
  project: KGProject,
  renderStartTick: number,
): void {
  bakedExpressionEvents.forEach(point => {
    const automationTime = tickToSeconds(project, point.tick) - tickToSeconds(project, renderStartTick);
    setOfflineGainValue(gainNode, clampMidiControllerValue(point.value) / 127, automationTime);
  });
}

function applyOfflineTrackAutomation(
  gainNode: Tone.Gain,
  pannerNode: Tone.Panner,
  volumeAutomation: MidiAutomationPoint[],
  panAutomation: MidiAutomationPoint[],
  baseVolume: number,
  project: KGProject,
  renderStartTick: number,
  renderEndTick: number,
  interpolationIntervalMs: number,
  bpm: number
): void {
  if (volumeAutomation.length > 0) {
    const initialVolume = resolveTrackAutomationValueAtTick(
      volumeAutomation,
      'volume',
      renderStartTick,
      getTrackAutomationDefaultValue('volume')
    );
    setOfflineGainValue(gainNode, getOfflineTrackGain(initialVolume, false), 0);
    bakeTrackAutomationPointsInWindow(
      volumeAutomation,
      'volume',
      renderStartTick,
      renderEndTick,
      interpolationIntervalMs,
      bpm
    ).forEach(point => {
      if (point.tick <= renderStartTick) {
        return;
      }

      const automationTime = tickToSeconds(project, point.tick) - tickToSeconds(project, renderStartTick);
      setOfflineGainValue(gainNode, getOfflineTrackGain(point.value, false), automationTime);
    });
  } else {
    setOfflineGainValue(gainNode, getOfflineTrackGain(baseVolume, false), 0);
  }

  if (panAutomation.length > 0) {
    const initialPan = resolveTrackAutomationValueAtTick(
      panAutomation,
      'pan',
      renderStartTick,
      getTrackAutomationDefaultValue('pan')
    );
    setOfflinePanValue(pannerNode, initialPan, 0);
    bakeTrackAutomationPointsInWindow(
      panAutomation,
      'pan',
      renderStartTick,
      renderEndTick,
      interpolationIntervalMs,
      bpm
    ).forEach(point => {
      if (point.tick <= renderStartTick) {
        return;
      }

      const automationTime = tickToSeconds(project, point.tick) - tickToSeconds(project, renderStartTick);
      setOfflinePanValue(pannerNode, point.value, automationTime);
    });
  } else {
    setOfflinePanValue(pannerNode, 0, 0);
  }
}

function ticksToOfflineTransportTime(tick: number, renderStartTick: number): Tone.Unit.Time {
  const transportTicks = Math.max(0, Math.round(tick - renderStartTick));
  return transportTicks === 0 ? 0 : `${transportTicks}i` as Tone.Unit.Time;
}

export function getOfflineTrackVolumeDb(volumeDb: number, muted: boolean): number {
  const isSilent = muted || volumeDb <= AUDIO_INTERFACE_CONSTANTS.MIN_TRACK_VOLUME_DB;
  return isSilent ? -Infinity : volumeDb;
}

export function getOfflineTrackGain(volumeDb: number, muted: boolean): number {
  const effectiveVolumeDb = getOfflineTrackVolumeDb(volumeDb, muted);
  return Number.isFinite(effectiveVolumeDb) ? Math.pow(10, effectiveVolumeDb / 20) : 0;
}

// ===== WAV ENCODER =====

/**
 * Encode an AudioBuffer as a 16-bit PCM WAV file.
 * Returns the complete WAV file as an ArrayBuffer.
 */
export function encodeWav(audioBuffer: AudioBufferLike): ArrayBuffer {
  const numChannels = audioBuffer.numberOfChannels;
  const sampleRate = audioBuffer.sampleRate;
  const numFrames = audioBuffer.length;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const headerSize = 44;
  const totalSize = headerSize + dataSize;

  const buffer = new ArrayBuffer(totalSize);
  const view = new DataView(buffer);

  // Collect channel data
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(audioBuffer.getChannelData(ch));
  }

  // RIFF header
  writeString(view, 0, 'RIFF');
  view.setUint32(4, totalSize - 8, true); // file size - 8
  writeString(view, 8, 'WAVE');

  // fmt sub-chunk
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // sub-chunk size (16 for PCM)
  view.setUint16(20, 1, true);  // audio format (1 = PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true); // byte rate
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);

  // data sub-chunk
  writeString(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  // Interleave and convert float32 [-1, 1] to int16
  let offset = headerSize;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = channels[ch][i];
      // Clamp to [-1, 1] then scale to int16 range
      const clamped = Math.max(-1, Math.min(1, sample));
      const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7FFF;
      view.setInt16(offset, int16, true);
      offset += bytesPerSample;
    }
  }

  return buffer;
}

function writeString(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

// ===== MP3 ENCODER =====

/**
 * Convert float32 sample to Int16.
 */
function floatToInt16(sample: number): number {
  const clamped = Math.max(-1, Math.min(1, sample));
  return clamped < 0 ? clamped * 0x8000 : clamped * 0x7FFF;
}

/**
 * Encode an AudioBuffer as MP3 using lamejs.
 * Returns an array of Int8Array chunks (suitable for Blob constructor).
 */
export function encodeMp3(audioBuffer: AudioBufferLike, kbps: number = 192): Uint8Array[] {
  const numChannels = audioBuffer.numberOfChannels;
  const sampleRate = audioBuffer.sampleRate;
  const numFrames = audioBuffer.length;
  const encoder = new Mp3Encoder(numChannels, sampleRate, kbps);

  const chunkSize = 1152; // MPEG frame size
  const mp3Chunks: Uint8Array[] = [];

  const leftFloat = audioBuffer.getChannelData(0);
  const rightFloat = numChannels > 1 ? audioBuffer.getChannelData(1) : leftFloat;

  for (let i = 0; i < numFrames; i += chunkSize) {
    const end = Math.min(i + chunkSize, numFrames);
    const leftChunk = new Int16Array(end - i);
    const rightChunk = new Int16Array(end - i);

    for (let j = 0; j < leftChunk.length; j++) {
      leftChunk[j] = floatToInt16(leftFloat[i + j]);
      rightChunk[j] = floatToInt16(rightFloat[i + j]);
    }

    const mp3buf = encoder.encodeBuffer(leftChunk, rightChunk);
    if (mp3buf.length > 0) {
      mp3Chunks.push(mp3buf);
    }
  }

  // Flush remaining data
  const tail = encoder.flush();
  if (tail.length > 0) {
    mp3Chunks.push(tail);
  }

  return mp3Chunks;
}
