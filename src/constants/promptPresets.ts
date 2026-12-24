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

/**
 * Concise, high-signal project brief for vr_nono (Woodcarving Nonogram VR)
 * layered acoustic BGM authored in KGStudio and imported via `import_assets.py bgm-suite`.
 */
export const NONO_WORKSHOP_BGM_CUSTOM_INSTRUCTIONS = `# vr_nono Adaptive Woodcarving Workshop BGM Brief (Godot 4.7 VR)

## 1. Project Identity & Acoustic Tone
- Genre: Cozy VR 3D Woodcarving Nonogram in a warm twilight/afternoon woodcraft atelier (long relaxed sessions, 20–40 min).
- Aesthetic: Warm, tactile acoustic chamber / woodcraft folk — intimate felt piano, nylon guitar, upright bass, warm cello, wooden marimba, clarinet, flute, orchestral harp, gentle chamber strings, soft harmonium.
- Non-Fatiguing Mix Rule: Tempo 70–84 BPM, 4/4 or gentle 3/4. Keep 1.5–4.5 kHz uncluttered for wood chisel taps, wax brush strokes, sandpaper rubs, wall clock ticks, and UI clicks (use soft lowpass filters ~4–5 kHz on bright pads/keys and subtle hall/room reverb).

## 2. Shared 4-Layer Vertical Architecture (Godot AudioStreamSynchronized)
All tracks in the \`nono_atelier\` suite MUST share the exact same 4 \`stem_group\` IDs so \`AudioManager.transition_music_state()\` preserves stem weights seamlessly across clips, and Main Menu -> Workshop transitions continuously without cutting the song:
- \`base\` (always on, 1.0): warm accompaniment foundation — fingerpicked nylon guitar + relaxed upright bass (or soft low-mid piano chords). Must sound complete and non-fatiguing solo during pause/settings menus.
- \`workshop\` (carving immersion): warm cello long lines, subtle workshop harmonium pad, sparse woody marimba accents, soft clarinet counter-lines. Fades in when carving in the workshop; fades out on pause/settings menus.
- \`melody\` (recognizable theme lead): singing felt piano / flute / clarinet lead melody. Plays at 1.0 on Main Menu, slowly fades out (0.0) when entering workshop carving so long sessions stay calm, and blooms back (~0.7) during the 15s finished-sculpture polish reveal.
- \`window\` (scenic & emotional sparkle): gentle chamber strings, orchestral harp sparkles, airy window flute phrases. Rises smoothly when puzzle progress exceeds 70%, when looking toward the window/shelves, using the camera, or triggering figurine easter eggs.

## 3. Target Cue Catalog (\`nono_atelier\` Suite)
- \`afternoon\` [P0 Main Menu <-> Workshop]: 76 BPM, 4/4, C Major / G warmth, 64 bars (seamless loop), 4 stems (\`base/workshop/melody/window\`).
- \`twilight\` [P1 Workshop Rotation]: 72 BPM, 4/4, G Major or A Dorian, 48–64 bars (seamless loop), same 4 stems.
- \`morning\` [P1 Workshop Rotation]: 80–84 BPM, 4/4 or 3/4 waltz, F Major, 48–64 bars (seamless loop), same 4 stems.
- Stingers (non-looping, -16 LUFS, consonant with C/G/F major or open fifths): \`stinger_solved\` (2–3s warm harp/guitar cadence) and \`stinger_reveal\` (4–5s celebratory harp/marimba/strings bloom).

## 4. KGStudio Authoring & Export Rules
- Assign every track's \`stem_group\` (\`base\`, \`workshop\`, \`melody\`, \`window\`, or \`stinger\`) via \`update_track_stem_group\`.
- Set exact loop bounds with \`set_loop_range\` (1-based inclusive); ensure the final 1–2 bars resolve smoothly back into bar 1 without hard crashes or fade-outs.
- Do NOT use CC11 for phrasing (realtime playback does not schedule CC); shape swells with \`update_track_automation\` \`volume\` lane centered around 0 dB offset (zero-mean).
- Export stems as OGG Vorbis with Seamless Loop Tail Wraparound + Linked Normalization (-17 LUFS / -1.0 dBTP) + \`bgm_meta.json\`.`;

export const PROMPT_CONTEXT_PRESETS: readonly PromptContextPreset[] = [
  {
    id: 'rts_project_bgm',
    labelKey: 'settings.templates.preset.rtsBgm',
    descriptionKey: 'settings.templates.preset.rtsBgmDesc',
    content: RTS_PROJECT_BGM_CUSTOM_INSTRUCTIONS,
  },
  {
    id: 'nono_workshop_bgm',
    labelKey: 'settings.templates.preset.nonoBgm',
    descriptionKey: 'settings.templates.preset.nonoBgmDesc',
    content: NONO_WORKSHOP_BGM_CUSTOM_INSTRUCTIONS,
  },
];
