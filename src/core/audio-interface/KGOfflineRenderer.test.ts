import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockMidiNote, createMockMidiRegion, createMockMidiTrack, createMockProject } from '../../test/utils/mock-data';
import { bakeMidiAutomationPointsInWindow } from '../../util/midiAutomationUtil';
import { GlobalTrackType } from '../global-track';
import { KGTempoRegion } from '../region/KGTempoRegion';
import { KGMidiControllerEvent } from '../midi/KGMidiControllerEvent';

const { offlineMock, configGetMock } = vi.hoisted(() => ({
  offlineMock: vi.fn(),
  configGetMock: vi.fn(),
}));

vi.mock('tone', () => ({
  Offline: offlineMock,
}));

vi.mock('./KGAudioInterface', () => ({
  KGAudioInterface: {
    instance: vi.fn(() => ({
      getTrackVolume: vi.fn().mockReturnValue(0),
      getTrackMuted: vi.fn().mockReturnValue(false),
      getTrackSolo: vi.fn().mockReturnValue(false),
      getAudioBuffer: vi.fn().mockReturnValue(null),
    })),
  },
}));

vi.mock('../config/ConfigManager', () => ({
  ConfigManager: {
    instance: vi.fn(() => ({
      get: configGetMock,
    })),
  },
}));

import { KGOfflineRenderer, applyOfflinePitchBendAutomation, encodeWav, getOfflineTrackGain, getOfflineTrackVolumeDb } from './KGOfflineRenderer';

function setTempoRegions(project: ReturnType<typeof createMockProject>, regions: KGTempoRegion[]): void {
  const tempoTrack = project.getGlobalTracks().find(track => track.getType() === GlobalTrackType.Tempo);
  if (!tempoTrack) {
    throw new Error('Tempo track missing in test setup');
  }

  tempoTrack.setRegions(regions);
}

/**
 * Create a minimal AudioBuffer-like object for testing.
 * In the jsdom test environment, AudioBuffer is not available,
 * so we create a plain object that matches the interface used by encodeWav.
 */
function createMockAudioBuffer(
  options: { numberOfChannels: number; sampleRate: number; length: number },
  channelData?: Float32Array[]
): AudioBuffer {
  const channels = channelData ?? Array.from({ length: options.numberOfChannels }, () =>
    new Float32Array(options.length)
  );
  return {
    numberOfChannels: options.numberOfChannels,
    sampleRate: options.sampleRate,
    length: options.length,
    duration: options.length / options.sampleRate,
    getChannelData: (ch: number) => channels[ch],
  } as unknown as AudioBuffer;
}

describe('encodeWav', () => {
  it('should produce a valid RIFF/WAV header for stereo 44100Hz', () => {
    const audioBuffer = createMockAudioBuffer({
      numberOfChannels: 2,
      sampleRate: 44100,
      length: 100,
    });

    const result = encodeWav(audioBuffer);
    const view = new DataView(result);

    // RIFF header
    expect(String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3))).toBe('RIFF');
    expect(String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11))).toBe('WAVE');

    // File size field: total - 8
    const dataSize = 100 * 2 * 2; // 100 frames * 2 channels * 2 bytes
    expect(view.getUint32(4, true)).toBe(44 + dataSize - 8);

    // fmt sub-chunk
    expect(String.fromCharCode(view.getUint8(12), view.getUint8(13), view.getUint8(14), view.getUint8(15))).toBe('fmt ');
    expect(view.getUint32(16, true)).toBe(16); // PCM sub-chunk size
    expect(view.getUint16(20, true)).toBe(1);  // audio format = PCM
    expect(view.getUint16(22, true)).toBe(2);  // channels
    expect(view.getUint32(24, true)).toBe(44100); // sample rate
    expect(view.getUint32(28, true)).toBe(44100 * 4); // byte rate (sampleRate * blockAlign)
    expect(view.getUint16(32, true)).toBe(4);  // block align (channels * bytesPerSample)
    expect(view.getUint16(34, true)).toBe(16); // bits per sample

    // data sub-chunk
    expect(String.fromCharCode(view.getUint8(36), view.getUint8(37), view.getUint8(38), view.getUint8(39))).toBe('data');
    expect(view.getUint32(40, true)).toBe(dataSize);
  });

  it('should produce correct header for mono 48000Hz', () => {
    const audioBuffer = createMockAudioBuffer({
      numberOfChannels: 1,
      sampleRate: 48000,
      length: 50,
    });

    const result = encodeWav(audioBuffer);
    const view = new DataView(result);

    expect(view.getUint16(22, true)).toBe(1);     // 1 channel
    expect(view.getUint32(24, true)).toBe(48000);  // sample rate
    expect(view.getUint16(32, true)).toBe(2);      // block align (1 * 2)
    expect(view.getUint32(28, true)).toBe(48000 * 2); // byte rate
    expect(view.getUint32(40, true)).toBe(50 * 2); // data size
  });

  it('should have correct total buffer size', () => {
    const audioBuffer = createMockAudioBuffer({
      numberOfChannels: 2,
      sampleRate: 44100,
      length: 200,
    });

    const result = encodeWav(audioBuffer);
    // 44 header + 200 frames * 2 channels * 2 bytes
    expect(result.byteLength).toBe(44 + 200 * 2 * 2);
  });

  it('should correctly convert float32 samples to int16', () => {
    const left = new Float32Array([0, 1, -1, 0.5, -0.5]);
    const right = new Float32Array([0, -1, 1, -0.5, 0.5]);

    const audioBuffer = createMockAudioBuffer(
      { numberOfChannels: 2, sampleRate: 44100, length: 5 },
      [left, right]
    );

    const result = encodeWav(audioBuffer);
    const view = new DataView(result);

    // Sample data starts at offset 44, interleaved L/R as int16 LE
    // Sample 0: L=0 → 0, R=0 → 0
    expect(view.getInt16(44, true)).toBe(0);
    expect(view.getInt16(46, true)).toBe(0);

    // Sample 1: L=1.0 → 32767, R=-1.0 → -32768
    expect(view.getInt16(48, true)).toBe(32767);
    expect(view.getInt16(50, true)).toBe(-32768);

    // Sample 2: L=-1.0 → -32768, R=1.0 → 32767
    expect(view.getInt16(52, true)).toBe(-32768);
    expect(view.getInt16(54, true)).toBe(32767);

    // Sample 3: L=0.5 → ~16383, R=-0.5 → ~-16384
    expect(view.getInt16(56, true)).toBeCloseTo(16383, -1);
    expect(view.getInt16(58, true)).toBeCloseTo(-16384, -1);
  });

  it('should clamp values outside [-1, 1]', () => {
    const data = new Float32Array([1.5, -1.5]);

    const audioBuffer = createMockAudioBuffer(
      { numberOfChannels: 1, sampleRate: 44100, length: 2 },
      [data]
    );

    const result = encodeWav(audioBuffer);
    const view = new DataView(result);

    // 1.5 clamped to 1.0 → 32767
    expect(view.getInt16(44, true)).toBe(32767);
    // -1.5 clamped to -1.0 → -32768
    expect(view.getInt16(46, true)).toBe(-32768);
  });

  it('should handle zero-length audio', () => {
    const audioBuffer = createMockAudioBuffer({
      numberOfChannels: 2,
      sampleRate: 44100,
      length: 0,
    });

    const result = encodeWav(audioBuffer);
    expect(result.byteLength).toBe(44); // header only
    const view = new DataView(result);
    expect(view.getUint32(40, true)).toBe(0); // data size = 0
  });
});

describe('offline track volume conversion', () => {
  it('treats 0 dB as unity gain instead of silence', () => {
    expect(getOfflineTrackVolumeDb(0, false)).toBe(0);
    expect(getOfflineTrackGain(0, false)).toBe(1);
  });

  it('converts negative dB values to linear gain', () => {
    expect(getOfflineTrackVolumeDb(-6, false)).toBe(-6);
    expect(getOfflineTrackGain(-6, false)).toBeCloseTo(Math.pow(10, -6 / 20), 6);
  });

  it('silences muted tracks and floor-level volumes', () => {
    expect(getOfflineTrackVolumeDb(0, true)).toBe(-Infinity);
    expect(getOfflineTrackGain(0, true)).toBe(0);
    expect(getOfflineTrackVolumeDb(-60, false)).toBe(-Infinity);
    expect(getOfflineTrackGain(-60, false)).toBe(0);
  });
});

describe('offline pitch bend automation', () => {
  it('applies baked pitch bends to source playback rate automation', () => {
    const source = {
      playbackRate: {
        value: 1,
        setValueAtTime: (..._args: unknown[]) => undefined,
      },
    } as unknown as Parameters<typeof applyOfflinePitchBendAutomation>[0];

    const calls: Array<[number, number]> = [];
    source.playbackRate.setValueAtTime = ((value: number, time: number) => {
      calls.push([value, time]);
      return source.playbackRate as never;
    }) as typeof source.playbackRate.setValueAtTime;

    applyOfflinePitchBendAutomation(
      source,
      1,
      [{ tick: 960, value: 0 }],
      createMockProject({ bpm: 120 }),
      0,
    );

    expect(calls).toHaveLength(1);
    expect(calls[0][1]).toBe(0.5);
    expect(calls[0][0]).toBeCloseTo(Math.pow(2, -2 / 12), 5);
  });

  it('applies only distinct quantized pitch bend transitions from a shallow ramp', () => {
    const source = {
      playbackRate: {
        value: 1,
        setValueAtTime: (..._args: unknown[]) => undefined,
      },
    } as unknown as Parameters<typeof applyOfflinePitchBendAutomation>[0];

    const calls: Array<[number, number]> = [];
    source.playbackRate.setValueAtTime = ((value: number, time: number) => {
      calls.push([value, time]);
      return source.playbackRate as never;
    }) as typeof source.playbackRate.setValueAtTime;

    const baked = bakeMidiAutomationPointsInWindow(
      [
        { tick: 0, value: 8192 },
        { tick: 960, value: 8193 },
      ],
      0,
      960,
      {
        maxIntervalMs: 20,
        bpm: 120,
        defaultValue: 8192,
      }
    );

    applyOfflinePitchBendAutomation(source, 1, baked.filter(point => point.tick > 0), createMockProject({ bpm: 120 }), 0);

    expect(calls).toHaveLength(1);
    expect(calls[0][1]).toBe(0.25);
  });

  it('uses tempo-aware automation timing after a BPM change', () => {
    const source = {
      playbackRate: {
        value: 1,
        setValueAtTime: (..._args: unknown[]) => undefined,
      },
    } as unknown as Parameters<typeof applyOfflinePitchBendAutomation>[0];

    const calls: Array<[number, number]> = [];
    source.playbackRate.setValueAtTime = ((value: number, time: number) => {
      calls.push([value, time]);
      return source.playbackRate as never;
    }) as typeof source.playbackRate.setValueAtTime;

    const project = createMockProject({ bpm: 120 });
    setTempoRegions(project, [
      new KGTempoRegion('tempo-a', 'tempo-track', 0, 120, 0, 1, 3840),
      new KGTempoRegion('tempo-b', 'tempo-track', 0, 60, 1, 31, 3840),
    ]);

    applyOfflinePitchBendAutomation(
      source,
      1,
      [{ tick: 5 * 960, value: 0 }],
      project,
      0,
    );

    expect(calls).toHaveLength(1);
    expect(calls[0][1]).toBe(3);
  });
});

describe('renderToBuffer bounce range', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    configGetMock.mockImplementation((key: string) => {
      if (key === 'audio.bounce_starts_from_beat_1') return true;
      if (key === 'audio.midi_automation_interpolation_interval_ms') return 10;
      return null;
    });
    offlineMock.mockResolvedValue({
      duration: 0,
      numberOfChannels: 2,
      get: vi.fn(),
    });
    ;(KGOfflineRenderer as unknown as { _instance: KGOfflineRenderer | null })._instance = null;
  });

  it('starts non-looping bounce at tick 0 when configured to include leading silence', async () => {
    const region = createMockMidiRegion({
      startTick: 8,
      notes: [createMockMidiNote({ startTick: 0, endTick: 4 })],
    });
    const track = createMockMidiTrack({ id: 1, regions: [region] });
    const project = createMockProject({ bpm: 120, tracks: [track] });

    await KGOfflineRenderer.instance().renderToBuffer(project, { tailSeconds: 0 });

    expect(offlineMock).toHaveBeenCalledWith(expect.any(Function), 6, 2, 44100);
  });

  it('starts non-looping bounce at first content when the setting is disabled', async () => {
    configGetMock.mockImplementation((key: string) => {
      if (key === 'audio.bounce_starts_from_beat_1') return false;
      if (key === 'audio.midi_automation_interpolation_interval_ms') return 10;
      return null;
    });

    const region = createMockMidiRegion({
      startTick: 8,
      notes: [createMockMidiNote({ startTick: 0, endTick: 4 })],
    });
    const track = createMockMidiTrack({ id: 1, regions: [region] });
    const project = createMockProject({ bpm: 120, tracks: [track] });

    await KGOfflineRenderer.instance().renderToBuffer(project, { tailSeconds: 0 });

    expect(offlineMock).toHaveBeenCalledWith(expect.any(Function), 2, 2, 44100);
  });

  it.each([false, true])('includes sustain after the last note in the bounce range (explicit release: %s)', async (explicitRelease) => {
    const region = createMockMidiRegion({
      startTick: 4,
      length: 8,
      notes: [createMockMidiNote({ startTick: 1, endTick: 2 })],
    });
    region.addControllerEvent(64, new KGMidiControllerEvent('pedal-down', 0, 127));
    if (explicitRelease) {
      region.addControllerEvent(64, new KGMidiControllerEvent('pedal-up', 6 * 960, 0));
    }
    const track = createMockMidiTrack({ id: 1, regions: [region] });
    const project = createMockProject({ bpm: 120, tracks: [track] });

    await KGOfflineRenderer.instance().renderToBuffer(project, { tailSeconds: 0 });

    expect(offlineMock).toHaveBeenCalledWith(expect.any(Function), explicitRelease ? 5 : 6, 2, 44100);
  });

  it('keeps looping bounce bounds regardless of the tick-1 setting', async () => {
    configGetMock.mockImplementation((key: string) => {
      if (key === 'audio.bounce_starts_from_beat_1') return false;
      if (key === 'audio.midi_automation_interpolation_interval_ms') return 10;
      return null;
    });

    const project = createMockProject({ bpm: 120, tracks: [] });
    project.setIsLooping(true);
    project.setLoopingRange([2, 5]);

    await KGOfflineRenderer.instance().renderToBuffer(project, { tailSeconds: 0 });

    expect(offlineMock).toHaveBeenCalledWith(expect.any(Function), 8, 2, 44100);
  });

  it('falls back to the full project length when there is no renderable content', async () => {
    const project = createMockProject({ bpm: 120, tracks: [] });
    project.setMaxBars(16);

    await KGOfflineRenderer.instance().renderToBuffer(project, { tailSeconds: 0 });

    expect(offlineMock).toHaveBeenCalledWith(expect.any(Function), 32, 2, 44100);
  });

  it('wraps tail additively onto loop start in seamless_wrap mode', async () => {
    const sampleRate = 1000;
    const bodySeconds = 2; // 1 bar at 120 BPM = 2s -> 2000 frames
    const totalFrames = 2500; // +0.5s tail
    const left = new Float32Array(totalFrames);
    const right = new Float32Array(totalFrames);
    left[0] = 0.2;
    left[2000] = 0.1; // tail sample 0 should wrap to frame 0
    right[1] = 0.3;
    right[2001] = 0.15;

    offlineMock.mockResolvedValue({
      duration: totalFrames / sampleRate,
      numberOfChannels: 2,
      get: () => createMockAudioBuffer({ numberOfChannels: 2, sampleRate, length: totalFrames }, [left, right]),
    });

    const project = createMockProject({ bpm: 120, tracks: [] });
    project.setIsLooping(true);
    project.setLoopingRange([0, 0]);

    const { buffer, meta } = await KGOfflineRenderer.instance().renderProcessedAudio(project, {
      sampleRate,
      rangeMode: 'custom',
      customBarRange: [0, 0],
      tailSeconds: 0.5,
      loopExportMode: 'seamless_wrap',
    });

    expect(buffer.length).toBe(bodySeconds * sampleRate);
    expect(buffer.getChannelData(0)[0]).toBeCloseTo(0.3, 6);
    expect(buffer.getChannelData(1)[1]).toBeCloseTo(0.45, 6);
    expect(meta.seamlessLoop).toBe(true);
    expect(meta.barCount).toBe(1);
    expect(meta.beatCount).toBe(4);
  });

  it('downmixes to mono when channels=1 is requested in renderProcessedAudio', async () => {
    const left = new Float32Array([0.6, -0.2]);
    const right = new Float32Array([0.2, 0.2]);
    offlineMock.mockResolvedValue({
      duration: 2 / 44100,
      numberOfChannels: 2,
      get: () => createMockAudioBuffer({ numberOfChannels: 2, sampleRate: 44100, length: 2 }, [left, right]),
    });

    const project = createMockProject({ bpm: 120, tracks: [] });
    const { buffer, meta } = await KGOfflineRenderer.instance().renderProcessedAudio(project, {
      channels: 1,
      tailSeconds: 0,
    });

    expect(buffer.numberOfChannels).toBe(1);
    expect(buffer.getChannelData(0)[0]).toBeCloseTo(0.4, 6);
    expect(buffer.getChannelData(0)[1]).toBeCloseTo(0.0, 6);
    expect(meta.channels).toBe(1);
  });
});

function offlineBuffer(length: number, sampleRate: number, amplitude = 0.05) {
  const channel = () => new Float32Array(length).fill(amplitude);
  const audio = createMockAudioBuffer(
    { numberOfChannels: 2, sampleRate, length },
    [channel(), channel()],
  );
  return {
    duration: length / sampleRate,
    numberOfChannels: 2,
    get: () => audio,
  };
}

describe('bounceStemsPackage bgm meta', () => {
  beforeEach(() => {
    offlineMock.mockReset();
    configGetMock.mockImplementation((key: string) => {
      if (key === 'audio.bounce_starts_from_beat_1') return true;
      if (key === 'audio.midi_automation_interpolation_interval_ms') return 10;
      return null;
    });
    (KGOfflineRenderer as unknown as { _instance: KGOfflineRenderer | null })._instance = null;
  });

  it('writes v1 bgm_meta fields and keeps the legacy stem metadata', async () => {
    offlineMock.mockResolvedValue(offlineBuffer(250, 100));
    const macro = createMockMidiTrack({ id: 1, name: 'Pad' });
    const skirmish = createMockMidiTrack({ id: 2, name: 'Drums' });
    macro.setStemGroup('macro');
    skirmish.setStemGroup('skirmish');
    const project = createMockProject({ bpm: 120, tracks: [macro, skirmish] });

    const report = await KGOfflineRenderer.instance().bounceStemsPackage(project, 'rts_bgm_test', {
      format: 'wav',
      sampleRate: 100,
      channels: 2,
      tailSeconds: 0,
      rangeMode: 'custom',
      customBarRange: [0, 0],
      loopExportMode: 'seamless_wrap',
      normalizeLufs: null,
      peakCeilingDb: null,
      includeFullMix: true,
      includeMetaJson: true,
      loopOffsetSeconds: 0.75,
    });

    expect(report).not.toBeNull();
    expect(report?.warnings).toEqual([]);
    expect(report?.bgmMeta).toMatchObject({
      schema_version: 1,
      track_type: 'loop',
      track_slug: 'rts_bgm_test',
      format: 'wav',
      bpm: 120,
      time_signature: '4/4',
      bar_beats: 4,
      bar_count: 1,
      beat_count: 4,
      duration_seconds: 2,
      sample_rate: 100,
      channels: 2,
      seamless_loop: true,
      loop_offset_seconds: 0.75,
      total_frames: 200,
      full_mix_file: 'rts_bgm_test.wav',
      linked_gain_db: 0,
    });
    expect(report?.bgmMeta.stems.map(stem => stem.layer_index)).toEqual([0, 1]);
    expect(report?.bgmMeta.stems[0]).toMatchObject({
      stem_id: 'macro',
      file: 'rts_bgm_test_macro.wav',
      tracks: ['Pad'],
    });
    expect(report?.bgmMeta.stems[1]).toMatchObject({
      stem_id: 'skirmish',
      file: 'rts_bgm_test_skirmish.wav',
      tracks: ['Drums'],
    });
    expect(typeof report?.bgmMeta.integrated_lufs).toBe('number');
  });

  it('writes loop_offset 0 because Godot OGG has no loop end', async () => {
    offlineMock.mockResolvedValue(offlineBuffer(250, 100));
    const macro = createMockMidiTrack({ id: 1, name: 'Pad' });
    macro.setStemGroup('macro');
    const project = createMockProject({ bpm: 120, tracks: [macro] });

    const report = await KGOfflineRenderer.instance().bounceStemsPackage(project, 'rts_bgm_test', {
      format: 'wav',
      sampleRate: 100,
      tailSeconds: 0,
      rangeMode: 'custom',
      customBarRange: [0, 0],
      loopExportMode: 'standard',
      normalizeLufs: null,
      peakCeilingDb: null,
    });

    expect(report?.bgmMeta).toMatchObject({
      seamless_loop: false,
      loop_offset_seconds: 0,
      total_frames: 250,
    });
    expect(report?.bgmMeta).not.toHaveProperty('loop_end_frame');
  });

  it('warns and zero-pads to the longest stem instead of truncating it', async () => {
    offlineMock
      .mockResolvedValueOnce(offlineBuffer(40, 1000))
      .mockResolvedValueOnce(offlineBuffer(80, 1000));
    const macro = createMockMidiTrack({ id: 1, name: 'Pad' });
    const skirmish = createMockMidiTrack({ id: 2, name: 'Drums' });
    macro.setStemGroup('macro');
    skirmish.setStemGroup('skirmish');
    const project = createMockProject({ bpm: 120, tracks: [macro, skirmish] });

    const report = await KGOfflineRenderer.instance().bounceStemsPackage(project, 'rts_bgm_test', {
      format: 'wav',
      sampleRate: 1000,
      tailSeconds: 0,
      rangeMode: 'custom',
      customBarRange: [0, 0],
      loopExportMode: 'standard',
      normalizeLufs: null,
      peakCeilingDb: null,
    });

    expect(report?.bgmMeta.total_frames).toBe(80);
    expect(report?.warnings).toEqual([
      {
        code: 'stem_frame_mismatch',
        params: { detail: 'macro=40, skirmish=80', frames: 80 },
      },
    ]);
  });

  it('warns when a tempo change falls inside the exported bars', async () => {
    offlineMock.mockResolvedValue(offlineBuffer(16, 1000));
    const macro = createMockMidiTrack({ id: 1, name: 'Pad' });
    macro.setStemGroup('macro');
    const project = createMockProject({ bpm: 120, tracks: [macro] });
    setTempoRegions(project, [
      new KGTempoRegion('tempo-b', 'tempo-track', 0, 90, 1, 1, 3840),
    ]);

    const report = await KGOfflineRenderer.instance().bounceStemsPackage(project, 'rts_bgm_test', {
      format: 'wav',
      sampleRate: 1000,
      tailSeconds: 0,
      rangeMode: 'custom',
      customBarRange: [0, 3],
      loopExportMode: 'standard',
      normalizeLufs: null,
      peakCeilingDb: null,
    });

    expect(report?.warnings.map(warning => warning.code)).toEqual(['tempo_change']);
    expect(report?.warnings[0].params).toEqual({ bpm: 120 });
  });

  it('warns when the mixed true peak exceeds the ceiling', async () => {
    offlineMock.mockResolvedValue(offlineBuffer(32, 8000, 1.5));
    const macro = createMockMidiTrack({ id: 1, name: 'Pad' });
    macro.setStemGroup('macro');
    const project = createMockProject({ bpm: 120, tracks: [macro] });

    const report = await KGOfflineRenderer.instance().bounceStemsPackage(project, 'rts_bgm_test', {
      format: 'wav',
      sampleRate: 8000,
      tailSeconds: 0,
      rangeMode: 'custom',
      customBarRange: [0, 0],
      loopExportMode: 'standard',
      normalizeLufs: null,
      peakCeilingDb: null,
    });

    expect(report?.warnings.map(warning => warning.code)).toEqual(['true_peak_exceeded']);
    expect(Number(report?.warnings[0].params.peak)).toBeGreaterThan(0);
    expect(report?.warnings[0].params.ceiling).toBe('0.00');
  });

  it('warns for illegal and duplicate per-track stem names', async () => {
    offlineMock.mockResolvedValue(offlineBuffer(16, 1000));
    const project = createMockProject({
      bpm: 120,
      tracks: [
        createMockMidiTrack({ id: 1, name: 'Oh No!' }),
        createMockMidiTrack({ id: 2, name: 'Oh No!' }),
      ],
    });

    const report = await KGOfflineRenderer.instance().bounceStemsPackage(project, 'rts_bgm_test', {
      format: 'wav',
      sampleRate: 1000,
      tailSeconds: 0,
      stemGrouping: 'per_track',
      rangeMode: 'custom',
      customBarRange: [0, 0],
      loopExportMode: 'standard',
      normalizeLufs: null,
      peakCeilingDb: null,
    });

    expect(report?.bgmMeta.stems.map(stem => stem.stem_id)).toEqual(['oh_no', 'oh_no_2']);
    expect(report?.warnings.map(warning => warning.code)).toEqual([
      'invalid_stem_name',
      'invalid_stem_name',
      'duplicate_stem_name',
    ]);
    expect(report?.warnings[1].params.exportedId).toBe('oh_no_2');
    expect(report?.warnings[2].params.exportedId).toBe('oh_no_2');
  });
});

describe('bounceClipPackage', () => {
  beforeEach(() => {
    offlineMock.mockReset();
    configGetMock.mockImplementation((key: string) => {
      if (key === 'audio.bounce_starts_from_beat_1') return true;
      if (key === 'audio.midi_automation_interpolation_interval_ms') return 10;
      return null;
    });
    (KGOfflineRenderer as unknown as { _instance: KGOfflineRenderer | null })._instance = null;
  });

  it('exports a stinger clip without a loop and with track_type stinger', async () => {
    offlineMock.mockResolvedValue(offlineBuffer(250, 100));
    const track = createMockMidiTrack({ id: 1, name: 'Hit' });
    const project = createMockProject({ bpm: 120, tracks: [track] });

    const report = await KGOfflineRenderer.instance().bounceClipPackage(project, 'rts_bgm_stinger_test', {
      format: 'wav',
      sampleRate: 100,
      tailSeconds: 0,
      rangeMode: 'custom',
      customBarRange: [0, 0],
      loopExportMode: 'standard',
      normalizeLufs: null,
      peakCeilingDb: -1,
      trackType: 'stinger',
    });

    expect(report?.packageKind).toBe('clip');
    expect(report?.zipFileName).toBe('rts_bgm_stinger_test.zip');
    expect(report?.bgmMeta).toMatchObject({
      track_type: 'stinger',
      track_slug: 'rts_bgm_stinger_test',
      seamless_loop: false,
      loop_offset_seconds: 0,
      total_frames: 250,
      full_mix_file: 'rts_bgm_stinger_test.wav',
    });
    expect(report?.bgmMeta.stems).toEqual([
      expect.objectContaining({
        stem_id: 'stinger',
        layer_index: 0,
        file: 'rts_bgm_stinger_test.wav',
        tracks: ['Hit'],
      }),
    ]);
  });

  it('exports an ambience clip as a seamless loop', async () => {
    offlineMock.mockResolvedValue(offlineBuffer(250, 100));
    const track = createMockMidiTrack({ id: 1, name: 'Bed' });
    const project = createMockProject({ bpm: 120, tracks: [track] });

    const report = await KGOfflineRenderer.instance().bounceClipPackage(project, 'rts_amb_test', {
      format: 'wav',
      sampleRate: 100,
      tailSeconds: 0,
      rangeMode: 'custom',
      customBarRange: [0, 0],
      loopExportMode: 'seamless_wrap',
      normalizeLufs: null,
      peakCeilingDb: -3,
      trackType: 'ambience',
    });

    expect(report?.bgmMeta).toMatchObject({
      track_type: 'ambience',
      seamless_loop: true,
      loop_offset_seconds: 0,
      total_frames: 200,
      full_mix_file: 'rts_amb_test.wav',
    });
    expect(report?.bgmMeta).not.toHaveProperty('loop_end_frame');
    expect(report?.bgmMeta.stems[0]).toMatchObject({
      stem_id: 'ambience',
      layer_index: 0,
    });
  });
});
