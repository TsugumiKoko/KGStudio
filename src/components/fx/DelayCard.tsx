import { useId } from 'react';
import { TbChevronLeft, TbChevronRight, TbPower } from 'react-icons/tb';
import { useI18n } from '../../i18n/useI18n';
import FxKnob from './FxKnob';
import FxDeleteButton from './FxDeleteButton';
import { DELAY_TYPES, type DelayType } from '../../core/fx/KGDelayFX';
import { getFXDefaults } from '../../core/fx/fxDefaults';
import { useProjectStore } from '../../stores/projectStore';
import './ReverbCard.css';
import './FilterDelayCard.css';

export interface DelayPreviewState {
  enabled: boolean;
  expanded: boolean;
  delayType: DelayType;
  timeMs: number;
  feedback: number;
  mix: number;
}

const SYNC_DIVISIONS: ReadonlyArray<{ label: string; beats: number }> = [
  { label: '1/16', beats: 0.25 },
  { label: '1/8', beats: 0.5 },
  { label: '1/8.', beats: 0.75 },
  { label: '1/4', beats: 1 },
  { label: '1/2', beats: 2 },
];

export default function DelayCard({ state, onChange, onRemove }: {
  state: DelayPreviewState;
  onChange: (state: DelayPreviewState) => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const bpm = useProjectStore(store => store.bpm) || 120;
  const bodyId = useId();
  const title = t('fx.delay.title');

  const changeType = (delta: number) => {
    const index = (DELAY_TYPES.indexOf(state.delayType) + delta + DELAY_TYPES.length) % DELAY_TYPES.length;
    onChange({ ...state, delayType: DELAY_TYPES[index] });
  };

  const applySyncDivision = (beats: number) => {
    const ms = Math.max(10, Math.min(2000, Math.round((60000 / Math.max(1, bpm)) * beats)));
    onChange({ ...state, timeMs: ms });
  };

  return (
    <section className={`fx-card delay-card${state.enabled ? '' : ' is-bypassed'}`} aria-label={title}>
      <div className="fx-card-header" draggable>
        <button
          type="button"
          className="fx-collapse"
          aria-expanded={state.expanded}
          aria-controls={bodyId}
          title={t(state.expanded ? 'fx.collapse' : 'fx.expand')}
          aria-label={t(state.expanded ? 'fx.collapse' : 'fx.expand')}
          onClick={() => onChange({ ...state, expanded: !state.expanded })}
        >
          <span className={`arrow${state.expanded ? ' open' : ''}`} aria-hidden="true">▶</span>
        </button>
        <span
          className="fx-card-title"
          role="button"
          tabIndex={0}
          aria-label={t('fx.reorder', { effect: title })}
          title={t('fx.reorderHint')}
        >
          {title}
        </span>
        <FxDeleteButton effect={title} onRemove={onRemove} />
        <button
          type="button"
          className={`fx-power${state.enabled ? ' is-on' : ''}`}
          aria-pressed={state.enabled}
          title={t(state.enabled ? 'fx.disable' : 'fx.enable', { effect: title })}
          aria-label={t(state.enabled ? 'fx.disable' : 'fx.enable', { effect: title })}
          onClick={() => onChange({ ...state, enabled: !state.enabled })}
        >
          <TbPower aria-hidden="true" />
        </button>
      </div>
      <div id={bodyId} className="fx-card-body filter-delay-body" hidden={!state.expanded}>
        <div className="reverb-type-selector" role="group" aria-label={t('fx.delay.type')}>
          <button
            type="button"
            className="reverb-type-arrow"
            title={t('fx.delay.previous')}
            aria-label={t('fx.delay.previous')}
            onClick={() => changeType(-1)}
          >
            <TbChevronLeft aria-hidden="true" />
          </button>
          <span className="reverb-type-name" aria-live="polite">{t(`fx.delay.type.${state.delayType}`)}</span>
          <button
            type="button"
            className="reverb-type-arrow"
            title={t('fx.delay.next')}
            aria-label={t('fx.delay.next')}
            onClick={() => changeType(1)}
          >
            <TbChevronRight aria-hidden="true" />
          </button>
        </div>

        <div className="delay-sync-row" aria-label={t('fx.delay.sync')}>
          {SYNC_DIVISIONS.map(div => {
            const targetMs = Math.max(10, Math.min(2000, Math.round((60000 / Math.max(1, bpm)) * div.beats)));
            const isClose = Math.abs(state.timeMs - targetMs) <= 2;
            return (
              <button
                key={div.label}
                type="button"
                className={`delay-sync-btn${isClose ? ' active' : ''}`}
                title={`${div.label} (${targetMs} ms @ ${bpm} BPM)`}
                onClick={() => applySyncDivision(div.beats)}
              >
                {div.label}
              </button>
            );
          })}
        </div>

        <div className="filter-delay-knobs">
          <FxKnob
            label={t('fx.delay.time')}
            valueText={`${Math.round(state.timeMs)} ms`}
            position={(state.timeMs - 10) / 1990}
            onChange={pos => onChange({ ...state, timeMs: Math.round(10 + pos * 1990) })}
            onReset={() => onChange({ ...state, timeMs: getFXDefaults().delay.timeMs })}
          />
          <FxKnob
            label={t('fx.delay.feedback')}
            valueText={`${Math.round(state.feedback * 100)}%`}
            position={state.feedback / 0.9}
            onChange={pos => onChange({ ...state, feedback: Number((pos * 0.9).toFixed(2)) })}
            onReset={() => onChange({ ...state, feedback: getFXDefaults().delay.feedback })}
          />
          <FxKnob
            label={t('fx.delay.mix')}
            valueText={`${Math.round(state.mix * 100)}%`}
            position={state.mix}
            onChange={mix => onChange({ ...state, mix })}
            onReset={() => onChange({ ...state, mix: getFXDefaults().delay.wet })}
          />
        </div>
      </div>
    </section>
  );
}
