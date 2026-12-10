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

export type AdaptivePreviewStage = 'all' | 'macro' | 'skirmish' | 'titan' | 'boss';

export const ADAPTIVE_PREVIEW_STAGES: ReadonlyArray<{
  id: AdaptivePreviewStage;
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
  return getStemGroupPreset(group)?.color ?? '#64748b';
}
