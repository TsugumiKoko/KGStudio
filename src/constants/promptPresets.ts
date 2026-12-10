export interface PromptContextPreset {
  id: string;
  labelKey: string;
  descriptionKey: string;
  content: string;
}

/**
 * Concise, high-signal project brief extracted from docs/RTS_PROJECT_BGM_SPEC.md
 * so the built-in KGStudio AI assistant composes directly to RTS_Project requirements.
 */
export const RTS_PROJECT_BGM_CUSTOM_INSTRUCTIONS = `# RTS_Project Adaptive Game BGM Brief (Godot 4.7 VR RTS)

## 1. Project Identity & Acoustic Scale Contrast
- Genre: VR Dual-View Tabletop RTS + 7m First-Person Rune Titan Action (10–20 min matches, 6–10 fast 0.25s view switches per match).
- Aesthetic: Fantasy Runes x Hardcore Sci-Fi.
- Acoustic Contrast:
  1. Macro Sandbox (55–60% match time): restrained, crisp, non-fatiguing over 15 minutes; leave 1.5–4.5 kHz clear for VR spatial gunshots, UI clicks, and 15s Behemoth warhorn alerts.
  2. 7m Titan Deployment (40–45% match time): instant full-spectrum weight and Sub-Bass (45–110 Hz) power while still preserving dynamic headroom for 60–100 Hz hammer slams.

## 2. Adaptive 4-Layer Vertical Architecture (Godot AudioStreamSynchronized)
All stems of a battle cue MUST share identical BPM, key, bar count, harmonic progression, and seamless loop bounds (set via \`set_loop_range\`):
- \`macro\` (always on): dark hologram pad, restrained 8th-note sub pulse bass, sparse crystalline rune arpeggio. ~25% density, NO earworm high lead melody.
- \`skirmish\` (combat fade-in): rhythmic string ostinato (spiccato/pizzicato), crisp tactical percussion pulse, mid-range rhythmic chords (+25% density).
- \`titan\` (0.25s flash cut on Titan deploy): epic war drums (Taiko/Timpani), wide low brass / Titan Brass Synth, deep sub-bass weight (+30% density).
- \`boss\` (enemy Behemoth arrival): high-tension tremolo strings, dark choir pad / Behemoth drone bass, intense brass stabs & percussion fills (+20% density).

## 3. Faction Musical DNA
- Star Covenant (Order Sci-Fi x Runes): D Dorian / C Minor / E Dorian; clean strings, crystalline plucks (\`Rune Crystal Pluck\`, \`Orchestral Harp\`, \`FX 3 (crystal)\`), noble French horns, precise 16th-note sci-fi pulses + tempo-synced ping-pong delay.
- Primeval Wilds (Ancient Behemoths x Obsidian Fury): C Phrygian / D Minor (b2 tension); heavy Taiko/Timpani war drums, aggressive low cello/double bass, \`Behemoth Drone Bass\`, menacing low brass.

## 4. Target Cue Catalog
- BGM-01 \`rts_bgm_skirmish_pulse\` [P0 Core]: 120 BPM, 4/4, D Minor/Dorian, 32 bars (64.0s), 4 layers (\`macro/skirmish/titan/boss\`).
- BGM-02 \`rts_bgm_main_menu\` [P0]: 90 BPM, 4/4, D Minor, 24 bars (64.0s), grand holographic bridge atmosphere.
- BGM-03 \`rts_bgm_covenant\` [P1]: 116 BPM, 4/4, E Dorian, 32 bars, 4 layers.
- BGM-04 \`rts_bgm_wilds\` [P1]: 128 BPM, 4/4, C Phrygian, 32 bars, 4 layers.
- Stingers (non-looping): \`match_start\` (2 bars, 120 BPM Dm), \`behemoth_rift\` (2 bars, 120 BPM Dm riser+hit), \`victory\` (4 bars, 100 BPM Dm->D Major Picardy), \`defeat\` (4 bars, 84 BPM Dm).

## 5. KGStudio Workflow Requirements
- Always assign each track's \`stem_group\` (\`macro\`, \`skirmish\`, \`titan\`, \`boss\`, or \`stinger\`) via \`update_track_stem_group\`.
- Call \`describe_instrument\` before composing for any \`Sci-Fi Synths (Native)\`, \`AI Strings\`, or \`Custom Instruments\`.
- Shape macro/ambient tracks with \`set_track_fx\` (e.g., lowpass \`filter\` + \`delay\`/\`reverb\`) so layers sit cleanly in the mix without masking mid-high SFX.
- Keep all-layer combined loudness headroom balanced for -17 LUFS / -1.0 dBTP OGG seamless-wrap export.`;

export const PROMPT_CONTEXT_PRESETS: readonly PromptContextPreset[] = [
  {
    id: 'rts_project_bgm',
    labelKey: 'settings.templates.preset.rtsBgm',
    descriptionKey: 'settings.templates.preset.rtsBgmDesc',
    content: RTS_PROJECT_BGM_CUSTOM_INSTRUCTIONS,
  },
];
