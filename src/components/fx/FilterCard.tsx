import { useId } from 'react';
import { TbChevronLeft, TbChevronRight, TbPower } from 'react-icons/tb';
import { useI18n } from '../../i18n/useI18n';
import FxKnob from './FxKnob';
import FxDeleteButton from './FxDeleteButton';
import { FILTER_TYPES, type FilterType } from '../../core/fx/KGFilterFX';
import { getFXDefaults } from '../../core/fx/fxDefaults';
import './ReverbCard.css';
import './FilterDelayCard.css';

export interface FilterPreviewState {
  enabled: boolean;
  expanded: boolean;
  filterType: FilterType;
  frequencyHz: number;
  q: number;
  mix: number;
}

const LOG_RATIO = Math.log(20000 / 20);

function freqToPosition(hz: number): number {
  const clamped = Math.max(20, Math.min(20000, hz));
  return Math.log(clamped / 20) / LOG_RATIO;
}

function positionToFreq(pos: number): number {
  const clamped = Math.max(0, Math.min(1, pos));
  return Math.round(20 * Math.exp(clamped * LOG_RATIO));
}

function formatFrequency(hz: number): string {
  return hz >= 1000 ? `${(hz / 1000).toFixed(2)} kHz` : `${Math.round(hz)} Hz`;
}

export default function FilterCard({ state, onChange, onRemove }: {
  state: FilterPreviewState;
  onChange: (state: FilterPreviewState) => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const bodyId = useId();
  const title = t('fx.filter.title');
  const changeType = (delta: number) => {
    const index = (FILTER_TYPES.indexOf(state.filterType) + delta + FILTER_TYPES.length) % FILTER_TYPES.length;
    onChange({ ...state, filterType: FILTER_TYPES[index] });
  };

  return (
    <section className={`fx-card filter-card${state.enabled ? '' : ' is-bypassed'}`} aria-label={title}>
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
        <div className="reverb-type-selector" role="group" aria-label={t('fx.filter.type')}>
          <button
            type="button"
            className="reverb-type-arrow"
            title={t('fx.filter.previous')}
            aria-label={t('fx.filter.previous')}
            onClick={() => changeType(-1)}
          >
            <TbChevronLeft aria-hidden="true" />
          </button>
          <span className="reverb-type-name" aria-live="polite">{t(`fx.filter.type.${state.filterType}`)}</span>
          <button
            type="button"
            className="reverb-type-arrow"
            title={t('fx.filter.next')}
            aria-label={t('fx.filter.next')}
            onClick={() => changeType(1)}
          >
            <TbChevronRight aria-hidden="true" />
          </button>
        </div>
        <div className="filter-delay-knobs">
          <FxKnob
            label={t('fx.filter.cutoff')}
            valueText={formatFrequency(state.frequencyHz)}
            position={freqToPosition(state.frequencyHz)}
            onChange={pos => onChange({ ...state, frequencyHz: positionToFreq(pos) })}
            onReset={() => onChange({ ...state, frequencyHz: getFXDefaults().filter.frequencyHz })}
          />
          <FxKnob
            label={t('fx.filter.resonance')}
            valueText={state.q.toFixed(2)}
            position={(state.q - 0.1) / 17.9}
            onChange={pos => onChange({ ...state, q: Number((0.1 + pos * 17.9).toFixed(2)) })}
            onReset={() => onChange({ ...state, q: getFXDefaults().filter.q })}
          />
          <FxKnob
            label={t('fx.filter.mix')}
            valueText={`${Math.round(state.mix * 100)}%`}
            position={state.mix}
            onChange={mix => onChange({ ...state, mix })}
            onReset={() => onChange({ ...state, mix: getFXDefaults().filter.wet })}
          />
        </div>
      </div>
    </section>
  );
}
