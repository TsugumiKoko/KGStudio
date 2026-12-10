import Ajv from 'ajv';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KGCore } from '../../core/KGCore';
import { KGProject } from '../../core/KGProject';
import { KGMidiTrack } from '../../core/track/KGMidiTrack';
import { SetLoopRangeTool } from './SetLoopRangeTool';
import { UpdateTrackStemGroupTool } from './UpdateTrackStemGroupTool';
import { DescribeInstrumentTool } from './DescribeInstrumentTool';
import { ReadTrackFxTool, SetTrackFxTool } from './TrackFxTools';
import { UserInstrumentRegistry } from '../../core/instruments/UserInstrumentRegistry';
import { AdvancedListAllTracks } from './AdvancedListAllTracks';
import { ADVANCED_LIST_ALL_TRACKS_RESPONSE_SCHEMA } from './advancedReaderResponses';
import { createRtsBgmTemplateProject } from '../../util/rtsProjectTemplate';
import { GlobalTrackType } from '../../core/global-track';
import type { KGCommand } from '../../core/commands/KGCommand';

vi.mock('../../stores/projectStore', () => ({
  useProjectStore: { getState: () => ({}), setState: vi.fn() },
}));

vi.mock('../../core/audio-interface/KGAudioInterface', () => ({
  KGAudioInterface: {
    instance: vi.fn(() => ({
      syncAdaptivePreviewGains: vi.fn(),
      setTrackVolume: vi.fn(),
      setTrackPan: vi.fn(),
      setTrackMute: vi.fn(),
      setTrackSolo: vi.fn(),
      setTrackInstrument: vi.fn(),
      setTrackFX: vi.fn(),
    })),
  },
}));

const validateTrackList = new Ajv({ allErrors: true }).compile(ADVANCED_LIST_ALL_TRACKS_RESPONSE_SCHEMA);

function mockCore(project: KGProject) {
  const executed: KGCommand[] = [];
  vi.spyOn(KGCore, 'instance').mockReturnValue({
    getCurrentProject: () => project,
    executeCommand: (command: KGCommand) => {
      command.execute();
      executed.push(command);
    },
    undo: () => {
      const cmd = executed.pop();
      cmd?.undo();
      return Boolean(cmd);
    },
  } as unknown as KGCore);
  return { executed };
}

describe('RTS BGM tools & template', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('builds a 4-layer RTS Adaptive BGM starter project template', () => {
    const project = createRtsBgmTemplateProject('rts_bgm_skirmish_pulse');
    expect(project.getBpm()).toBe(120);
    expect(project.getKeySignature()).toBe('D minor');
    expect(project.getMaxBars()).toBe(32);
    expect(project.getIsLooping()).toBe(true);
    expect(project.getLoopingRange()).toEqual([0, 31]);

    const groups = new Set(project.getTracks().map(t => t.getStemGroup()));
    expect(groups).toEqual(new Set(['macro', 'skirmish', 'titan', 'boss']));

    const markerTrack = project.getGlobalTracks().find(t => t.getType() === GlobalTrackType.Marker);
    expect(markerTrack?.getRegions().length).toBe(4);
  });

  it('sets and disables loop bar range via SetLoopRangeTool with undo support', async () => {
    const project = new KGProject('loop-test');
    project.setMaxBars(32);
    const { executed } = mockCore(project);

    const tool = new SetLoopRangeTool();
    const res = await tool.execute({ enabled: true, start_bar: 5, end_bar: 20 });
    expect(res.success).toBe(true);
    expect(project.getIsLooping()).toBe(true);
    expect(project.getLoopingRange()).toEqual([4, 19]);

    const invalid = await tool.execute({ enabled: true, start_bar: 10, end_bar: 5 });
    expect(invalid.success).toBe(false);

    executed.pop()?.undo();
    expect(project.getIsLooping()).toBe(false);
  });

  it('updates and clears stem_group via UpdateTrackStemGroupTool and exposes it in AdvancedListAllTracks', async () => {
    const track = new KGMidiTrack('War Drums', 1, 'taiko_drum');
    const project = new KGProject('stem-test');
    project.setTracks([track]);
    mockCore(project);

    const updateTool = new UpdateTrackStemGroupTool();
    const res = await updateTool.execute({ track_id: 1, stem_group: 'Titan' });
    expect(res.success).toBe(true);
    expect(track.getStemGroup()).toBe('titan');

    const listTool = new AdvancedListAllTracks();
    const listRes = await listTool.execute({});
    expect(listRes.success).toBe(true);
    expect(validateTrackList(listRes), JSON.stringify(validateTrackList.errors)).toBe(true);
    expect(listRes.result).toMatchObject({
      tracks: [{ track_id: 1, stem_group: 'titan' }],
    });

    const clearRes = await updateTool.execute({ track_id: 1, stem_group: '' });
    expect(clearRes.success).toBe(true);
    expect(track.getStemGroup()).toBeUndefined();
  });

  it('describes native synths and custom sample instruments with full sample_map for AI', async () => {
    const tool = new DescribeInstrumentTool();

    const synthRes = await tool.execute({ instrument: 'Sci-Fi Sub Pulse' });
    expect(synthRes.success).toBe(true);
    expect(synthRes.result).toMatchObject({
      instrument_id: 'scifi_sub_pulse',
      source: 'native_synth',
      pitch_range: { min_midi: 24, max_midi: 72 },
      percussion: false,
    });

    vi.spyOn(UserInstrumentRegistry, 'get').mockReturnValue({
      instrumentId: 'war_drums_kit',
      displayName: 'War Drums Kit',
      midiInstrument: 1001,
      enabled: true,
      image: 'drums.png',
      pitchRange: [36, 48],
      percussion: true,
      fallbackInstrument: 'taiko_drum',
      description: 'Epic Taiko & sub hits for RTS Titan layer.',
      samples: {
        '36': { pitch: 36, storedFileName: '36.wav', originalFileName: '36_Taiko_Boom.wav', label: 'Taiko Boom' },
        '38': { pitch: 38, storedFileName: '38.wav', originalFileName: '38_War_Rim.wav', label: 'War Rim' },
      },
    });
    vi.spyOn(UserInstrumentRegistry, 'listEnabled').mockReturnValue([
      UserInstrumentRegistry.get('war_drums_kit')!,
    ]);

    const customRes = await tool.execute({ instrument: 'War Drums Kit' });
    expect(customRes.success).toBe(true);
    expect(customRes.result).toMatchObject({
      instrument_id: 'war_drums_kit',
      source: 'custom',
      percussion: true,
      description: 'Epic Taiko & sub hits for RTS Titan layer.',
      sample_map: [
        { pitch: 36, note: 'C2', label: 'Taiko Boom', file_name: '36_Taiko_Boom.wav' },
        { pitch: 38, note: 'D2', label: 'War Rim', file_name: '38_War_Rim.wav' },
      ],
    });
  });

  it('reads, replaces, appends, and clears track FX via ReadTrackFxTool and SetTrackFxTool with undo', async () => {
    const track = new KGMidiTrack('Holo Pad', 1, 'dark_hologram_pad');
    const project = new KGProject('fx-tool-test');
    project.setTracks([track]);
    const { executed } = mockCore(project);

    const setFx = new SetTrackFxTool();
    const readFx = new ReadTrackFxTool();

    const replaceRes = await setFx.execute({
      track_id: 1,
      mode: 'replace',
      effects: [
        { type: 'filter', filterType: 'lowpass', frequencyHz: 1400, q: 1.5, wet: 1 },
        { type: 'delay', delayType: 'pingpong', timeMs: 375, feedback: 0.35, wet: 0.25 },
      ],
    });
    expect(replaceRes.success).toBe(true);
    expect(track.getFX().map(fx => fx.getType())).toEqual(['filter', 'delay']);

    const appendRes = await setFx.execute({
      track_id: 1,
      mode: 'append',
      effects: [{ type: 'reverb', reverbType: 'hall', wet: 0.3 }],
    });
    expect(appendRes.success).toBe(true);
    expect(track.getFX().map(fx => fx.getType())).toEqual(['filter', 'delay', 'reverb']);

    const readRes = await readFx.execute({ track_id: 1 });
    expect(readRes.success).toBe(true);
    expect(readRes.result).toMatchObject({
      track_id: 1,
      effects: [
        { type: 'filter', params: { filterType: 'lowpass', frequencyHz: 1400 } },
        { type: 'delay', params: { delayType: 'pingpong', timeMs: 375 } },
        { type: 'reverb', params: { reverbType: 'hall', wet: 0.3 } },
      ],
    });

    executed.pop()?.undo();
    expect(track.getFX().map(fx => fx.getType())).toEqual(['filter', 'delay']);

    const clearRes = await setFx.execute({ track_id: 1, mode: 'clear' });
    expect(clearRes.success).toBe(true);
    expect(track.getFX()).toHaveLength(0);
  });
});
