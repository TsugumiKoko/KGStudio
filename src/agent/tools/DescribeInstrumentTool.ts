import { BaseTool } from './BaseTool';
import type { ToolParameter, ToolResult } from './BaseTool';
import { FLUIDR3_INSTRUMENT_MAP, INSTRUMENT_GROUPS } from '../../constants/generalMidiConstants';
import { UserInstrumentRegistry } from '../../core/instruments/UserInstrumentRegistry';
import { isNativeSynthInstrument, type NativeSynthId } from '../../core/audio-interface/nativeSynths';
import { getInstVelaInstrument } from '../../util/instvela/instruments';
import { pitchToNoteNameString } from '../../util/midiUtil';
import { resolveInstrumentKeyByEnglishName } from './toolTargeting';

const NATIVE_SYNTH_DESCRIPTIONS: Record<NativeSynthId, string> = {
  scifi_sub_pulse: 'Native Tone.js dual-sawtooth lowpass sub-bass pulse synth. Ideal for RTS macro/skirmish bass pulses (C1–C3) and tight 8th/16th rhythmic low-end.',
  rune_crystal_pluck: 'Native Tone.js FM crystalline bell-pluck synth (harmonicity 3.01). Ideal for Star Covenant rune arpeggios, shimmering upper ostinatos (C4–C6), and ping-pong delay textures.',
  dark_hologram_pad: 'Native Tone.js 3-voice detuned sawtooth dark lowpass pad with slow attack (0.85s) and long release (1.9s). Ideal for RTS macro sandbox sustained harmonic beds.',
  cyber_arp_lead: 'Native Tone.js resonant sawtooth filter-envelope synth lead. Ideal for crisp sci-fi tactical arpeggios and driving skirmish riffs (C3–C6).',
  titan_brass_synth: 'Native Tone.js wide 3-voice detuned lowpass brass synth with warm filter swell. Ideal for 7m Titan deployment power chords and epic low-mid brass swells (E1–C5).',
  behemoth_drone_bass: 'Native Tone.js aggressive sub-octave FM drone bass (harmonicity 0.5). Ideal for Primeval Wilds / Boss climax low growls and menacing sustained bass pedals (C1–C3).',
};

export type DescribeInstrumentPayload = {
  name: string;
  instrument_id: string;
  group: string;
  source: 'fluidr3' | 'native_synth' | 'ai_strings' | 'custom';
  pitch_range: {
    min_midi: number;
    max_midi: number;
    min_note: string;
    max_note: string;
  };
  percussion: boolean;
  description: string;
  sample_map?: Array<{
    pitch: number;
    note: string;
    label: string;
    file_name: string;
  }>;
};

export class DescribeInstrumentTool extends BaseTool<DescribeInstrumentPayload> {
  readonly name = 'describe_instrument';
  readonly description =
    'Inspect detailed playable metadata for an instrument by exact English display name or ID (including Custom Instruments, Native Sci-Fi Synths, AI Strings, and FluidR3 GM instruments). Returns exact pitch_range, percussion flag, usage description, and—for custom sample instruments—the full sample_map showing which MIDI notes trigger which uploaded samples. Always call this before composing for a Custom Instrument or unfamiliar synth.';

  readonly parameters: Record<string, ToolParameter> = {
    instrument: {
      type: 'string',
      description: 'Exact English display name (from list_all_available_instruments) or internal instrument ID.',
      required: true,
    },
  };

  override isReadOnlyTool(): boolean {
    return true;
  }

  override isAvailableInEfficientMode(): boolean {
    return false;
  }

  async execute(params: Record<string, unknown>): Promise<ToolResult<DescribeInstrumentPayload>> {
    try {
      const rawName = typeof params.instrument === 'string' ? params.instrument.trim() : '';
      if (!rawName) {
        return this.createErrorResult('Parameter "instrument" is required.');
      }

      // Resolve by exact display name first, then fall back to internal key lookup
      const resolvedByDisplay = resolveInstrumentKeyByEnglishName(rawName);
      const id = resolvedByDisplay ? String(resolvedByDisplay) : rawName;

      const custom = UserInstrumentRegistry.get(id)
        ?? UserInstrumentRegistry.list().find(item => item.displayName.toLowerCase() === rawName.toLowerCase());

      if (custom) {
        const [minMidi, maxMidi] = custom.pitchRange;
        const sampleMap = Object.values(custom.samples)
          .sort((a, b) => a.pitch - b.pitch)
          .map(sample => ({
            pitch: sample.pitch,
            note: pitchToNoteNameString(sample.pitch),
            label: sample.label || sample.originalFileName.replace(/\.[^.]+$/, ''),
            file_name: sample.originalFileName,
          }));

        const description = custom.description?.trim()
          || (custom.percussion
            ? `Custom percussion/one-shot kit with ${sampleMap.length} mapped sample(s). Use only the exact MIDI pitches listed in sample_map.`
            : `Custom sampled melodic instrument with ${sampleMap.length} sample(s) across ${pitchToNoteNameString(minMidi)}–${pitchToNoteNameString(maxMidi)}; Tone.Sampler interpolates between mapped pitches.`);

        return this.createSuccessResult({
          name: custom.displayName,
          instrument_id: custom.instrumentId,
          group: 'Custom Instruments',
          source: 'custom',
          pitch_range: {
            min_midi: minMidi,
            max_midi: maxMidi,
            min_note: pitchToNoteNameString(minMidi),
            max_note: pitchToNoteNameString(maxMidi),
          },
          percussion: custom.percussion,
          description,
          sample_map: sampleMap,
        });
      }

      const builtIn = FLUIDR3_INSTRUMENT_MAP[id];
      if (!builtIn) {
        return this.createErrorResult(`Unknown instrument "${rawName}". Call list_all_available_instruments first.`);
      }

      const [minMidi, maxMidi] = builtIn.pitchRange;
      const groupName = INSTRUMENT_GROUPS[builtIn.group as keyof typeof INSTRUMENT_GROUPS] ?? builtIn.group;
      const instVela = getInstVelaInstrument(id);

      let source: DescribeInstrumentPayload['source'] = 'fluidr3';
      let description = `Built-in FluidR3 GM sampled instrument in group "${groupName}". Stay within ${pitchToNoteNameString(minMidi)}–${pitchToNoteNameString(maxMidi)}.`;

      if (isNativeSynthInstrument(id)) {
        source = 'native_synth';
        description = `${NATIVE_SYNTH_DESCRIPTIONS[id]} Responds to MIDI pitch bend and CC1/CC7/CC11 expression (dynamically modulates filter brightness and volume).`;
      } else if (instVela) {
        source = 'ai_strings';
        description = `InstVELA neural expressive solo string instrument (monophonic). Playable range: ${pitchToNoteNameString(minMidi)}–${pitchToNoteNameString(maxMidi)}. Supports sustained, spiccato, and pizzicato articulations. Avoid overlapping polyphonic chords on a single AI Strings track.`;
      } else if (id === 'standard' || id === 'orchestra_kit') {
        description = `General MIDI percussion kit (${pitchToNoteNameString(minMidi)}–${pitchToNoteNameString(maxMidi)}). Standard drums: C2(36) Kick, D2(38) Snare, F#2(42) Closed Hat, Bb2(46) Open Hat, Db3(49) Crash, Eb3(51) Ride.`;
      }

      return this.createSuccessResult({
        name: builtIn.displayName,
        instrument_id: id,
        group: groupName,
        source,
        pitch_range: {
          min_midi: minMidi,
          max_midi: maxMidi,
          min_note: pitchToNoteNameString(minMidi),
          max_note: pitchToNoteNameString(maxMidi),
        },
        percussion: id === 'standard' || id === 'orchestra_kit',
        description,
      });
    } catch (error) {
      return this.createErrorResult(`Failed to describe instrument: ${error}`);
    }
  }
}
