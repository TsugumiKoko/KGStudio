import React from 'react';
import { ADAPTIVE_PREVIEW_STAGES, type AdaptivePreviewStage } from '../../constants/stemConstants';
import { useProjectStore } from '../../stores/projectStore';
import { useI18n } from '../../i18n/useI18n';
import './AdaptiveStemPreviewBar.css';

const AdaptiveStemPreviewBar: React.FC = () => {
  const { t } = useI18n();
  const tracks = useProjectStore(state => state.tracks);
  const adaptivePreviewStage = useProjectStore(state => state.adaptivePreviewStage);
  const adaptivePreviewFadeSec = useProjectStore(state => state.adaptivePreviewFadeSec);
  const setAdaptivePreviewStage = useProjectStore(state => state.setAdaptivePreviewStage);
  const setAdaptivePreviewFadeSec = useProjectStore(state => state.setAdaptivePreviewFadeSec);

  const groupedCount = tracks.filter(track => Boolean(track.getStemGroup())).length;
  if (groupedCount === 0) {
    return null;
  }

  return (
    <div className="adaptive-preview-bar" role="region" aria-label={t('stemPreview.label')}>
      <span className="adaptive-preview-title">{t('stemPreview.label')}</span>
      <div className="adaptive-preview-stages">
        {ADAPTIVE_PREVIEW_STAGES.map(stage => {
          const isActive = adaptivePreviewStage === stage.id;
          return (
            <button
              key={stage.id}
              type="button"
              className={`adaptive-preview-btn${isActive ? ' active' : ''}`}
              style={isActive ? { borderColor: stage.color, backgroundColor: `${stage.color}33`, color: '#fff' } : undefined}
              onClick={() => setAdaptivePreviewStage(stage.id as AdaptivePreviewStage)}
            >
              <span className="adaptive-preview-dot" style={{ backgroundColor: stage.color }} />
              {t(`stemPreview.stage.${stage.id}`)}
            </button>
          );
        })}
      </div>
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
  );
};

export default AdaptiveStemPreviewBar;
