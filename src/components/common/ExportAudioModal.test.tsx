import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const bounceStemsPackage = vi.hoisted(() => vi.fn());
const bounceClipPackage = vi.hoisted(() => vi.fn());

vi.mock('../../stores/projectStore', () => ({
  useProjectStore: () => ({
    projectName: 'rts_bgm_test',
    tracks: [{ getStemGroup: () => 'macro', getMuted: () => false }],
    isLooping: false,
    loopingRange: [0, 0],
    maxBars: 8,
    setStatus: vi.fn(),
  }),
}));

vi.mock('../../core/audio-interface/KGOfflineRenderer', () => ({
  KGOfflineRenderer: {
    instance: () => ({
      bounceStemsPackage,
      bounceClipPackage,
      bounceAudio: vi.fn(),
    }),
  },
}));

import ExportAudioModal from './ExportAudioModal';

describe('ExportAudioModal stem warnings', () => {
  beforeEach(() => {
    bounceStemsPackage.mockReset();
    bounceClipPackage.mockReset();
    bounceStemsPackage.mockResolvedValue({
      zipFileName: 'rts_bgm_test_stems.zip',
      meta: {
        bpm: 120,
        timeSignature: { numerator: 4, denominator: 4 },
        barCount: 1,
        beatCount: 4,
        durationSeconds: 2,
        integratedLufs: -17,
        truePeakDb: -3,
        appliedGainDb: 0,
      },
      stems: [{
        stemId: 'macro',
        fileName: 'rts_bgm_test_macro.wav',
        trackNames: ['Pad'],
        integratedLufs: -17,
        truePeakDb: -3,
      }],
      bgmMeta: { schema_version: 1 },
      warnings: [{
        code: 'stem_frame_mismatch',
        params: { detail: 'macro=40, skirmish=80', frames: 80 },
      }],
    });
  });

  it('shows stem package warnings after export', async () => {
    render(<ExportAudioModal onClose={() => undefined} />);

    fireEvent.click(screen.getByRole('button', { name: 'Export' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Export checks');
    expect(screen.getByRole('status')).toHaveTextContent('macro=40, skirmish=80');
    expect(screen.getByRole('status')).toHaveTextContent('80 frames');
  });

  it('exports a stinger clip at -16 LUFS without looping', async () => {
    bounceClipPackage.mockResolvedValue({
      zipFileName: 'rts_bgm_test.zip',
      packageKind: 'clip',
      meta: {
        bpm: 120,
        timeSignature: { numerator: 4, denominator: 4 },
        barCount: 2,
        beatCount: 8,
        durationSeconds: 4,
        integratedLufs: -16,
        truePeakDb: -1.2,
        appliedGainDb: 0,
      },
      stems: [],
      bgmMeta: { schema_version: 1, track_type: 'stinger' },
      warnings: [],
    });
    render(<ExportAudioModal onClose={() => undefined} />);

    fireEvent.click(screen.getByRole('button', { name: 'RTS Stinger (.zip)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));

    await waitFor(() => expect(bounceClipPackage).toHaveBeenCalled());
    expect(bounceStemsPackage).not.toHaveBeenCalled();
    expect(bounceClipPackage).toHaveBeenCalledWith(
      expect.anything(),
      'rts_bgm_test',
      expect.objectContaining({
        trackType: 'stinger',
        format: 'ogg',
        loopExportMode: 'standard',
        normalizeLufs: -16,
        peakCeilingDb: -1,
        tailSeconds: 1.5,
        channels: 2,
        oggQuality: 7,
        rangeMode: 'project',
      }),
    );
    expect((await screen.findByText('Track type:')).parentElement).toHaveTextContent('stinger');
  });

  it('exports an ambience clip as a seamless -28 LUFS loop', async () => {
    bounceClipPackage.mockResolvedValue({
      zipFileName: 'rts_bgm_test.zip',
      packageKind: 'clip',
      meta: {
        bpm: 120,
        timeSignature: { numerator: 4, denominator: 4 },
        barCount: 4,
        beatCount: 16,
        durationSeconds: 8,
        integratedLufs: -28,
        truePeakDb: -3.4,
        appliedGainDb: 0,
      },
      stems: [],
      bgmMeta: { schema_version: 1, track_type: 'ambience' },
      warnings: [],
    });
    render(<ExportAudioModal onClose={() => undefined} />);

    fireEvent.click(screen.getByRole('button', { name: 'RTS Ambience (.zip)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));

    await waitFor(() => expect(bounceClipPackage).toHaveBeenCalled());
    expect(bounceClipPackage).toHaveBeenCalledWith(
      expect.anything(),
      'rts_bgm_test',
      expect.objectContaining({
        trackType: 'ambience',
        format: 'ogg',
        loopExportMode: 'seamless_wrap',
        normalizeLufs: -28,
        peakCeilingDb: -3,
        tailSeconds: 2,
        channels: 2,
      }),
    );
  });
});