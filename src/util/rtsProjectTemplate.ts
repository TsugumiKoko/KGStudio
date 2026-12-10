import { KGProject } from '../core/KGProject';
import { KGMidiTrack } from '../core/track/KGMidiTrack';
import { GlobalTrackType } from '../core/global-track';
import { KGMarkerRegion } from '../core/region/KGMarkerRegion';
import { KGFilterFX, KGDelayFX, KGReverbFX } from '../core/fx';
import { RESERVED_PROJECT_NAME } from './projectNameUtil';
import { generateUniqueId } from './miscUtil';

/**
 * Create a 32-bar, 120 BPM, D minor RTS Adaptive BGM starter project pre-populated
 * with 4 vertical adaptive stem groups (macro / skirmish / titan / boss) aligned
 * with docs/RTS_PROJECT_BGM_SPEC.md, using native sci-fi synths + orchestral instruments.
 */
export function createRtsBgmTemplateProject(projectName: string = RESERVED_PROJECT_NAME): KGProject {
  const macroPad = createTemplateTrack(1, 0, 'Macro - Hologram Pad', 'dark_hologram_pad', -4, 'macro', '#3b82f6');
  macroPad.setFX([
    new KGFilterFX({ filterType: 'lowpass', frequencyHz: 1400, q: 0.9, wet: 1 }),
    new KGReverbFX('hall', 0.35),
  ]);

  const macroBass = createTemplateTrack(2, 1, 'Macro - Sub Pulse Bass', 'scifi_sub_pulse', -2, 'macro', '#3b82f6');

  const macroArp = createTemplateTrack(3, 2, 'Macro - Rune Crystal Arp', 'rune_crystal_pluck', -5, 'macro', '#3b82f6');
  macroArp.setFX([
    new KGDelayFX({ delayType: 'pingpong', timeMs: 375, feedback: 0.35, wet: 0.28 }),
    new KGReverbFX('chamber', 0.25),
  ]);

  const skirmishStrings = createTemplateTrack(4, 3, 'Skirmish - Strings Ostinato', 'string_ensemble_1', -2, 'skirmish', '#f59e0b');
  const skirmishDrums = createTemplateTrack(5, 4, 'Skirmish - Tactical Drums', 'standard', -1, 'skirmish', '#f59e0b');

  const titanDrums = createTemplateTrack(6, 5, 'Titan - War Drums', 'taiko_drum', 0, 'titan', '#ef4444');
  const titanBrass = createTemplateTrack(7, 6, 'Titan - Brass Synth', 'titan_brass_synth', -2, 'titan', '#ef4444');

  const bossLead = createTemplateTrack(8, 7, 'Boss - Tremolo & Drone', 'behemoth_drone_bass', -3, 'boss', '#a855f7');

  const tracks: KGMidiTrack[] = [
    macroPad,
    macroBass,
    macroArp,
    skirmishStrings,
    skirmishDrums,
    titanDrums,
    titanBrass,
    bossLead,
  ];

  const project = new KGProject(
    projectName,
    32,
    0,
    120,
    { numerator: 4, denominator: 4 },
    'D minor',
    'aeolian',
    true,
    [0, 31],
    2,
    tracks,
    KGProject.CURRENT_PROJECT_STRUCTURE_VERSION,
  );

  // Annotate 4 balanced 8-bar sections on the Marker global track
  const markerTrack = project.getGlobalTracks().find(t => t.getType() === GlobalTrackType.Marker);
  if (markerTrack) {
    const barTicks = 4 * 960;
    const sections = [
      { name: 'A - Establish (1-8)', startBar: 0, lengthBars: 8 },
      { name: 'B - Develop (9-16)', startBar: 8, lengthBars: 8 },
      { name: 'C - Escalate (17-24)', startBar: 16, lengthBars: 8 },
      { name: 'D - Turnaround (25-32)', startBar: 24, lengthBars: 8 },
    ];
    markerTrack.setRegions(
      sections.map(sec => new KGMarkerRegion(
        generateUniqueId('KGMarkerRegion'),
        markerTrack.getId().toString(),
        0,
        sec.name,
        sec.startBar * barTicks,
        sec.lengthBars * barTicks,
      ))
    );
  }
  project.setShowGlobalTracks(true);
  return project;
}

function createTemplateTrack(
  id: number,
  trackIndex: number,
  name: string,
  instrument: KGMidiTrack['getInstrument'] extends () => infer I ? I : never,
  volumeDb: number,
  stemGroup: string,
  color: string,
): KGMidiTrack {
  const track = new KGMidiTrack(name, id, instrument, volumeDb);
  track.setTrackIndex(trackIndex);
  track.setStemGroup(stemGroup);
  track.setColor(color);
  return track;
}
