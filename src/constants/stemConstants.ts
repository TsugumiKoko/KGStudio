export interface StemGroupPreset {
  id: string;
  labelKey: string;
  defaultLabel: string;
  color: string;
}

export const RTS_STEM_GROUP_PRESETS: readonly StemGroupPreset[] = [
  { id: 'macro', labelKey: 'stemGroup.preset.macro', defaultLabel: 'Macro', color: '#3b82f6' },
  { id: 'skirmish', labelKey: 'stemGroup.preset.skirmish', defaultLabel: 'Skirmish', color: '#f59e0b' },
  { id: 'titan', labelKey: 'stemGroup.preset.titan', defaultLabel: 'Titan', color: '#ef4444' },
  { id: 'boss', labelKey: 'stemGroup.preset.boss', defaultLabel: 'Boss', color: '#a855f7' },
  { id: 'stinger', labelKey: 'stemGroup.preset.stinger', defaultLabel: 'Stinger', color: '#10b981' },
] as const;

const CUSTOM_STEM_COLORS = [
  '#06b6d4',
  '#ec4899',
  '#84cc16',
  '#f97316',
  '#6366f1',
  '#14b8a6',
  '#eab308',
  '#fb7185',
] as const;

export type AdaptivePreviewStage = 'all' | 'macro' | 'skirmish' | 'titan' | 'boss' | 'custom';

export const ADAPTIVE_PREVIEW_STAGES: ReadonlyArray<{
  id: Exclude<AdaptivePreviewStage, 'custom'>;
  activeGroups: readonly string[] | null;
  color: string;
}> = [
  { id: 'all', activeGroups: null, color: '#5a9fd4' },
  { id: 'macro', activeGroups: ['macro'], color: '#3b82f6' },
  { id: 'skirmish', activeGroups: ['macro', 'skirmish'], color: '#f59e0b' },
  { id: 'titan', activeGroups: ['macro', 'skirmish', 'titan'], color: '#ef4444' },
  { id: 'boss', activeGroups: ['macro', 'skirmish', 'titan', 'boss'], color: '#a855f7' },
];

export function normalizeStemGroup(value?: string | null): string | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned.length > 0 ? cleaned : undefined;
}

export function getStemGroupPreset(group?: string): StemGroupPreset | undefined {
  if (!group) return undefined;
  const normalized = normalizeStemGroup(group);
  return RTS_STEM_GROUP_PRESETS.find(preset => preset.id === normalized);
}

export function getStemGroupColor(group?: string): string {
  const preset = getStemGroupPreset(group);
  if (preset) return preset.color;
  const normalized = normalizeStemGroup(group);
  if (!normalized) return '#64748b';
  let hash = 0;
  for (let i = 0; i < normalized.length; i++) {
    hash = ((hash << 5) - hash + normalized.charCodeAt(i)) | 0;
  }
  return CUSTOM_STEM_COLORS[Math.abs(hash) % CUSTOM_STEM_COLORS.length];
}

export function collectProjectStemGroups(
  tracks: ReadonlyArray<{ getStemGroup(): string | undefined }>,
): string[] {
  const present = new Set<string>();
  for (const track of tracks) {
    const group = track.getStemGroup();
    if (group) present.add(group);
  }
  const presetOrder = RTS_STEM_GROUP_PRESETS.map(p => p.id);
  const presets = presetOrder.filter(id => present.has(id));
  const custom = [...present]
    .filter(id => !presetOrder.includes(id))
    .sort((a, b) => a.localeCompare(b));
  return [...presets, ...custom];
}

export function resolveStageForActiveGroups(
  activeGroups: ReadonlySet<string> | null,
  allProjectGroups: readonly string[],
): AdaptivePreviewStage {
  if (activeGroups === null) return 'all';
  if (allProjectGroups.length > 0 && allProjectGroups.every(g => activeGroups.has(g))) {
    return 'all';
  }
  for (const stage of ADAPTIVE_PREVIEW_STAGES) {
    if (!stage.activeGroups) continue;
    const expected = new Set(stage.activeGroups);
    if (expected.size === activeGroups.size && [...expected].every(g => activeGroups.has(g))) {
      return stage.id;
    }
  }
  return 'custom';
}
