import React, { useMemo } from 'react';
import {
  ADAPTIVE_PREVIEW_STAGES,
  collectProjectStemGroups,
  getStemGroupColor,
  getStemGroupPreset,
} from '../../constants/stemConstants';
import { useProjectStore } from '../../stores/projectStore';
import { useI18n } from '../../i18n/useI18n';
import './AdaptiveStemPreviewBar.css';

const RTS_STAGE_GROUP_IDS = new Set(['macro', 'skirmish', 'titan', 'boss']);

const AdaptiveStemPreviewBar: React.FC = () => {
  const { t } = useI18n();
  const tracks = useProjectStore(state => state.tracks);
  const adaptivePreviewStage = useProjectStore(state => state.adaptivePreviewStage);
  const adaptivePreviewActiveGroups = useProjectStore(state => state.adaptivePreviewActiveGroups);
  const adaptivePreviewGroupGains = useProjectStore(state => state.adaptivePreviewGroupGains);
  const adaptivePreviewFadeSec = useProjectStore(state => state.adaptivePreviewFadeSec);
  const setAdaptivePreviewStage = useProjectStore(state => state.setAdaptivePreviewStage);
  const toggleAdaptivePreviewGroup = useProjectStore(state => state.toggleAdaptivePreviewGroup);
  const soloAdaptivePreviewGroup = useProjectStore(state => state.soloAdaptivePreviewGroup);
  const setAdaptivePreviewGroupGain = useProjectStore(state => state.setAdaptivePreviewGroupGain);
  const resetAdaptivePreview = useProjectStore(state => state.resetAdaptivePreview);
  const setAdaptivePreviewFadeSec = useProjectStore(state => state.setAdaptivePreviewFadeSec);

  const projectGroups = useMemo(() => collectProjectStemGroups(tracks), [tracks]);
  const groupTrackCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const track of tracks) {
      const group = track.getStemGroup();
      if (group) counts.set(group, (counts.get(group) ?? 0) + 1);
    }
    return counts;
  }, [tracks]);

  if (projectGroups.length === 0) {
    return null;
  }

  const hasRtsPresetGroups = projectGroups.some(g => RTS_STAGE_GROUP_IDS.has(g));
  const hasGainAdjustments = Object.values(adaptivePreviewGroupGains).some(g => Math.abs(g - 1) > 1e-3);
  const activeSet = adaptivePreviewActiveGroups === null ? null : new Set(adaptivePreviewActiveGroups);

  return (
    <div className="adaptive-preview-bar" role="region" aria-label={t('stemPreview.label')}>
      <div className="adaptive-preview-row">
        <span className="adaptive-preview-title">{t('stemPreview.label')}</span>

        <div className="adaptive-preview-stages">
          {ADAPTIVE_PREVIEW_STAGES
            .filter(stage => stage.id === 'all' || hasRtsPresetGroups)
            .map(stage => {
              const isActive = adaptivePreviewStage === stage.id;
              return (
                <button
                  key={stage.id}
                  type="button"
                  className={`adaptive-preview-btn${isActive ? ' active' : ''}`}
                  style={isActive ? { borderColor: stage.color, backgroundColor: `${stage.color}33`, color: '#fff' } : undefined}
                  onClick={() => setAdaptivePreviewStage(stage.id)}
                >
                  <span className="adaptive-preview-dot" style={{ backgroundColor: stage.color }} />
                  {t(`stemPreview.stage.${stage.id}`)}
                </button>
              );
            })}
          {adaptivePreviewStage === 'custom' && (
            <span className="adaptive-preview-custom-badge">{t('stemPreview.stage.custom')}</span>
          )}
        </div>

        <div className="adaptive-preview-right">
          {(adaptivePreviewStage !== 'all' || hasGainAdjustments) && (
            <button
              type="button"
              className="adaptive-preview-reset-btn"
              onClick={resetAdaptivePreview}
              title={t('stemPreview.resetTooltip')}
            >
              {t('stemPreview.reset')}
            </button>
          )}
          <label className="adaptive-preview-fade">
            <span>{t('stemPreview.fade')}</span>
            <select
              value={adaptivePreviewFadeSec}
              onChange={(e) => setAdaptivePreviewFadeSec(Number(e.target.value))}
            >
              <option value={0.25}>0.25s (VR Flash)</option>
              <option value={0.8}>0.8s (Smooth)</option>
              <option value={1.5}>1.5s (Gradual)</option>
            </select>
          </label>
        </div>
      </div>

      <div className="adaptive-preview-groups" aria-label={t('stemPreview.groupsLabel')}>
        {projectGroups.map(group => {
          const preset = getStemGroupPreset(group);
          const label = preset ? t(preset.labelKey) : group;
          const color = getStemGroupColor(group);
          const isEnabled = activeSet === null || activeSet.has(group);
          const isSoloed = activeSet !== null && activeSet.size === 1 && activeSet.has(group);
          const gain = adaptivePreviewGroupGains[group] ?? 1;
          const count = groupTrackCounts.get(group) ?? 0;

          return (
            <div
              key={group}
              className={`adaptive-group-chip${isEnabled ? ' is-on' : ' is-off'}`}
              style={isEnabled ? { borderColor: `${color}99` } : undefined}
            >
              <button
                type="button"
                className="adaptive-group-toggle"
                aria-pressed={isEnabled}
                onClick={() => toggleAdaptivePreviewGroup(group)}
                title={t('stemPreview.toggleGroup', { name: label })}
              >
                <span className="adaptive-preview-dot" style={{ backgroundColor: isEnabled ? color : '#555' }} />
                <span className="adaptive-group-name">{label}</span>
                <span className="adaptive-group-count">{count}</span>
              </button>
              <button
                type="button"
                className={`adaptive-group-solo${isSoloed ? ' active' : ''}`}
                aria-pressed={isSoloed}
                onClick={() => soloAdaptivePreviewGroup(group)}
                title={t('stemPreview.soloGroup', { name: label })}
              >
                S
              </button>
              <input
                type="range"
                className="adaptive-group-gain"
                min={0}
                max={100}
                step={1}
                value={Math.round(gain * 100)}
                aria-label={t('stemPreview.groupGain', { name: label })}
                title={`${label}: ${Math.round(gain * 100)}%`}
                onChange={(e) => setAdaptivePreviewGroupGain(group, Number(e.target.value) / 100)}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default AdaptiveStemPreviewBar;
