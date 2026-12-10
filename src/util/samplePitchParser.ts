const NOTE_OFFSETS: Record<string, number> = {
  c: 0,
  'c#': 1, cs: 1, db: 1,
  d: 2,
  'd#': 3, ds: 3, eb: 3,
  e: 4,
  f: 5,
  'f#': 6, fs: 6, gb: 6,
  g: 7,
  'g#': 8, gs: 8, ab: 8,
  a: 9,
  'a#': 10, as: 10, bb: 10,
  b: 11,
};

/**
 * Strip extension and common leading pitch/number prefixes to produce a clean,
 * human- and AI-readable label for a sample (e.g. "36_Taiko_Sub_Boom.wav" -> "Taiko Sub Boom").
 */
export function extractSampleLabel(fileName: string): string {
  const withoutExt = fileName.replace(/\.[^.]+$/, '');
  const stripped = withoutExt
    .replace(/^(?:midi)?\d{1,3}[_\-\s]+/i, '')
    .replace(/^[a-g](?:#|b|s)?-?\d[_\-\s]+/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped || withoutExt.trim() || 'Sample';
}

/**
 * Parse a MIDI pitch (0–127) from a sample filename.
 * Supports:
 * - Scientific pitch notation: `C2.wav`, `Taiko_F#3.wav`, `Pad-Bb4.mp3`, `Lead_Cs3.wav`, `Bass_C-1.wav`
 * - Explicit MIDI note number: `36_kick.wav`, `048-taiko.wav`, `kick_midi36.wav`, `60.wav`
 * Returns `null` when no unambiguous pitch token is present.
 */
export function parsePitchFromFileName(fileName: string): number | null {
  const stem = fileName.replace(/\.[^.]+$/, '');

  // 1. Scientific pitch token (e.g. C4, F#3, Fs3, Bb2, C-1) bounded by non-letters/digits
  const noteRegex = /(?:^|[^a-zA-Z0-9])([A-Ga-g])(#|b|s)?(-?[0-9])(?=$|[^a-zA-Z0-9])/g;
  let match: RegExpExecArray | null;
  let lastNoteMatch: { letter: string; accidental: string; octave: number } | null = null;
  while ((match = noteRegex.exec(stem)) !== null) {
    lastNoteMatch = {
      letter: match[1].toLowerCase(),
      accidental: (match[2] ?? '').toLowerCase(),
      octave: Number(match[3]),
    };
  }
  if (lastNoteMatch) {
    const key = `${lastNoteMatch.letter}${lastNoteMatch.accidental}`;
    const offset = NOTE_OFFSETS[key];
    if (offset !== undefined) {
      const midi = (lastNoteMatch.octave + 1) * 12 + offset;
      if (midi >= 0 && midi <= 127) {
        return midi;
      }
    }
  }

  // 2. Explicit `midiNN` or `noteNN` token
  const midiTag = stem.match(/(?:^|[^a-zA-Z])(?:midi|note)[_\-\s]?(\d{1,3})(?=$|[^0-9])/i);
  if (midiTag) {
    const num = Number(midiTag[1]);
    if (Number.isInteger(num) && num >= 0 && num <= 127) {
      return num;
    }
  }

  // 3. Leading or standalone MIDI note number (e.g. "36_kick", "060_pad", "48")
  // Ignore common bit depths/sample-rate suffixes when preceded by "bit" or "khz"
  const leadingNum = stem.match(/^(\d{1,3})(?:$|[^0-9a-zA-Z])/);
  if (leadingNum) {
    const num = Number(leadingNum[1]);
    if (Number.isInteger(num) && num >= 21 && num <= 127) {
      return num;
    }
  }

  return null;
}

export interface BatchSamplePlanEntry {
  file: File;
  pitch: number;
  label: string;
  autoAssigned: boolean;
}

/**
 * Plan pitch assignments for a batch of dropped/selected audio files.
 * Files with recognized pitch tokens map to their parsed MIDI pitch;
 * unpitched files (common for drum kits / one-shot SFX banks) are sequentially
 * mapped onto free slots starting from `fallbackStartPitch` (default C2 = 36).
 */
export function planBatchSampleImport(
  files: File[],
  pitchRange: [number, number],
  existingPitches: ReadonlySet<number>,
  fallbackStartPitch = 36,
): { planned: BatchSamplePlanEntry[]; skipped: Array<{ file: File; reason: string }> } {
  const [minPitch, maxPitch] = pitchRange;
  const usedPitches = new Set<number>(existingPitches);
  const planned: BatchSamplePlanEntry[] = [];
  const skipped: Array<{ file: File; reason: string }> = [];
  const unpitched: File[] = [];

  for (const file of files) {
    const parsed = parsePitchFromFileName(file.name);
    if (parsed !== null) {
      if (parsed < minPitch || parsed > maxPitch) {
        skipped.push({ file, reason: `Pitch ${parsed} outside range [${minPitch}, ${maxPitch}]` });
      } else {
        usedPitches.add(parsed);
        planned.push({
          file,
          pitch: parsed,
          label: extractSampleLabel(file.name),
          autoAssigned: false,
        });
      }
    } else {
      unpitched.push(file);
    }
  }

  // Assign unpitched files sequentially into unoccupied slots within pitchRange
  let cursor = Math.max(minPitch, Math.min(maxPitch, fallbackStartPitch));
  const findNextFreePitch = (): number | null => {
    for (let p = cursor; p <= maxPitch; p++) {
      if (!usedPitches.has(p)) {
        cursor = p + 1;
        return p;
      }
    }
    for (let p = minPitch; p < Math.min(cursor, maxPitch + 1); p++) {
      if (!usedPitches.has(p)) {
        return p;
      }
    }
    return null;
  };

  for (const file of unpitched) {
    const nextPitch = findNextFreePitch();
    if (nextPitch === null) {
      skipped.push({ file, reason: 'No free pitch slots left in instrument range' });
    } else {
      usedPitches.add(nextPitch);
      planned.push({
        file,
        pitch: nextPitch,
        label: extractSampleLabel(file.name),
        autoAssigned: true,
      });
    }
  }

  return { planned, skipped };
}
