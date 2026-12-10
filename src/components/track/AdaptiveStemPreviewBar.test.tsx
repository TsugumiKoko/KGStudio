import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdaptiveStemPreviewBar from './AdaptiveStemPreviewBar';
import { KGMidiTrack } from '../../core/track/KGMidiTrack';
import { collectProjectStemGroups, getStemGroupColor, resolveStageForActiveGroups } from '../../constants/stemConstants';

const mockActions = {
  setAdaptivePreviewStage: vi.fn(),
  toggleAdaptivePreviewGroup: vi.fn(),
  soloAdaptivePreviewGroup: vi.fn(),
  setAdaptivePreviewGroupGain: vi.fn(),
  resetAdaptivePreview: vi.fn(),
  setAdaptivePreviewFadeSec: vi.fn(),
};

let mockState: Record<string, unknown> = {};

vi.mock('../../stores/projectStore', () => ({
  useProjectStore: (selector: (s: Record<string, unknown>) => unknown) => selector(mockState),
}));

describe('AdaptiveStemPreviewBar & custom stem groups', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('orders preset groups first and custom groups alphabetically with stable colors', () => {
    const t1 = new KGMidiTrack('A', 1); t1.setStemGroup('choir_fx');
    const t2 = new KGMidiTrack('B', 2); t2.setStemGroup('titan');
    const t3 = new KGMidiTrack('C', 3); t3.setStemGroup('ambient_wind');
    const t4 = new KGMidiTrack('D', 4); t4.setStemGroup('macro');

    expect(collectProjectStemGroups([t1, t2, t3, t4])).toEqual(['macro', 'titan', 'ambient_wind', 'choir_fx']);
    expect(getStemGroupColor('choir_fx')).toBe(getStemGroupColor('CHOIR FX'));
    expect(getStemGroupColor('macro')).toBe('#3b82f6');
    expect(resolveStageForActiveGroups(new Set(['macro', 'choir_fx']), ['macro', 'titan', 'choir_fx'])).toBe('custom');
    expect(resolveStageForActiveGroups(new Set(['macro', 'titan', 'choir_fx']), ['macro', 'titan', 'choir_fx'])).toBe('all');
  });

  it('renders custom stem group toggles, solo buttons, and gain sliders alongside RTS presets', () => {
    const macroTrack = new KGMidiTrack('Pad', 1); macroTrack.setStemGroup('macro');
    const customTrack = new KGMidiTrack('Choir', 2); customTrack.setStemGroup('covenant_choir');

    mockState = {
      tracks: [macroTrack, customTrack],
      adaptivePreviewStage: 'custom',
      adaptivePreviewActiveGroups: ['macro', 'covenant_choir'],
      adaptivePreviewGroupGains: { covenant_choir: 0.6 },
      adaptivePreviewFadeSec: 0.25,
      ...mockActions,
    };

    render(<AdaptiveStemPreviewBar />);

    expect(screen.getByText('Custom Mix')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /covenant_choir/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /covenant_choir/i }));
    expect(mockActions.toggleAdaptivePreviewGroup).toHaveBeenCalledWith('covenant_choir');

    fireEvent.click(screen.getByTitle('Solo covenant_choir layer'));
    expect(mockActions.soloAdaptivePreviewGroup).toHaveBeenCalledWith('covenant_choir');

    const slider = screen.getByRole('slider', { name: 'covenant_choir preview level' });
    fireEvent.change(slider, { target: { value: '45' } });
    expect(mockActions.setAdaptivePreviewGroupGain).toHaveBeenCalledWith('covenant_choir', 0.45);

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(mockActions.resetAdaptivePreview).toHaveBeenCalledOnce();
  });

  it('hides RTS-only stage presets when project only contains custom stem groups', () => {
    const customTrack = new KGMidiTrack('Custom Layer', 1); customTrack.setStemGroup('phase_two');
    mockState = {
      tracks: [customTrack],
      adaptivePreviewStage: 'all',
      adaptivePreviewActiveGroups: null,
      adaptivePreviewGroupGains: {},
      adaptivePreviewFadeSec: 0.25,
      ...mockActions,
    };

    render(<AdaptiveStemPreviewBar />);

    expect(screen.getByRole('button', { name: 'All Tracks' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Macro (Sandbox)' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /phase_two/i })).toBeInTheDocument();
  });
});
