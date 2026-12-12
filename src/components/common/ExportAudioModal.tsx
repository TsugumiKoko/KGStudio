import React, { useMemo, useState } from 'react';
import { FaTimes, FaDownload, FaCheckCircle } from 'react-icons/fa';
import { KGCore } from '../../core/KGCore';
import {
  KGOfflineRenderer,
  type ExportAudioFormat,
  type ExportAudioMetadata,
  type ExportRangeMode,
  type ExportStemsPackageReport,
  type LoopExportMode,
  type StemGroupingMode,
} from '../../core/audio-interface/KGOfflineRenderer';
import { bgmExportWarningText, type BgmTrackType } from '../../core/audio-interface/bgmPackageMeta';
import { useProjectStore } from '../../stores/projectStore';
import { useI18n } from '../../i18n/useI18n';
import './ExportAudioModal.css';

interface ExportAudioModalProps {
  onClose: () => void;
}

type ExportTargetMode = 'single' | 'stems';
type GameAudioPresetId = 'rts_bgm_stems' | 'rts_bgm_single' | 'rts_stinger' | 'rts_ambience' | 'sfx_3d_mono' | 'sfx_2d_ui';

const ExportAudioModal: React.FC<ExportAudioModalProps> = ({ onClose }) => {
  const { t } = useI18n();
  const { projectName, tracks, isLooping, loopingRange, maxBars, setStatus } = useProjectStore();

  const groupedTrackCount = useMemo(
    () => tracks.filter(track => Boolean(track.getStemGroup())).length,
    [tracks],
  );
  const distinctGroups = useMemo(() => {
    const set = new Set<string>();
    for (const track of tracks) {
      if (!track.getMuted()) {
        set.add(track.getStemGroup() ?? 'ungrouped');
      }
    }
    return [...set];
  }, [tracks]);

  const [targetMode, setTargetMode] = useState<ExportTargetMode>(groupedTrackCount > 0 ? 'stems' : 'single');
  const [stemGrouping, setStemGrouping] = useState<StemGroupingMode>(groupedTrackCount > 0 ? 'by_group' : 'per_track');
  const [format, setFormat] = useState<ExportAudioFormat>('ogg');
  const [rangeMode, setRangeMode] = useState<ExportRangeMode>(isLooping ? 'loop' : 'project');
  const [customStartBar, setCustomStartBar] = useState<number>(Math.max(1, loopingRange[0] + 1));
  const [customEndBar, setCustomEndBar] = useState<number>(
    loopingRange[0] === 0 && loopingRange[1] === 0 ? maxBars : Math.min(maxBars, loopingRange[1] + 1),
  );
  const [loopExportMode, setLoopExportMode] = useState<LoopExportMode>('seamless_wrap');
  const [channels, setChannels] = useState<1 | 2>(2);
  const [normalizeEnabled, setNormalizeEnabled] = useState<boolean>(true);
  const [targetLufs, setTargetLufs] = useState<number>(-17);
  const [peakCeilingDb, setPeakCeilingDb] = useState<number>(-1.0);
  const [oggQuality, setOggQuality] = useState<number>(7);
  const [tailSeconds, setTailSeconds] = useState<number>(2);
  const [includeFullMix, setIncludeFullMix] = useState<boolean>(true);
  const [includeMetaJson, setIncludeMetaJson] = useState<boolean>(true);
  const [trackType, setTrackType] = useState<BgmTrackType>('loop');
  const [clipPackage, setClipPackage] = useState<boolean>(false);
  const [fileSlug, setFileSlug] = useState<string>(projectName || 'rts_bgm_skirmish_pulse');

  const [isExporting, setIsExporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastSingleMeta, setLastSingleMeta] = useState<ExportAudioMetadata | null>(null);
  const [lastStemsReport, setLastStemsReport] = useState<ExportStemsPackageReport | null>(null);

  const applyPreset = (preset: GameAudioPresetId) => {
    setErrorMsg(null);
    if (preset === 'rts_bgm_stems') {
      setTargetMode('stems');
      setStemGrouping(groupedTrackCount > 0 ? 'by_group' : 'per_track');
      setFormat('ogg');
      setRangeMode(isLooping ? 'loop' : 'project');
      setLoopExportMode('seamless_wrap');
      setChannels(2);
      setNormalizeEnabled(true);
      setTargetLufs(-17);
      setPeakCeilingDb(-1.0);
      setOggQuality(7);
      setTailSeconds(2);
      setIncludeFullMix(true);
      setIncludeMetaJson(true);
      setTrackType('loop');
      setClipPackage(false);
    } else if (preset === 'rts_bgm_single') {
      setTargetMode('single');
      setFormat('ogg');
      setRangeMode(isLooping ? 'loop' : 'project');
      setLoopExportMode('seamless_wrap');
      setChannels(2);
      setNormalizeEnabled(true);
      setTargetLufs(-17);
      setPeakCeilingDb(-1.0);
      setOggQuality(7);
      setTailSeconds(2);
      setTrackType('loop');
      setClipPackage(false);
    } else if (preset === 'rts_stinger') {
      setTargetMode('single');
      setClipPackage(true);
      setTrackType('stinger');
      setFormat('ogg');
      setRangeMode(isLooping ? 'loop' : 'project');
      setLoopExportMode('standard');
      setChannels(2);
      setNormalizeEnabled(true);
      setTargetLufs(-16);
      setPeakCeilingDb(-1.0);
      setOggQuality(7);
      setTailSeconds(1.5);
      setIncludeMetaJson(true);
    } else if (preset === 'rts_ambience') {
      setTargetMode('single');
      setClipPackage(true);
      setTrackType('ambience');
      setFormat('ogg');
      setRangeMode(isLooping ? 'loop' : 'project');
      setLoopExportMode('seamless_wrap');
      setChannels(2);
      setNormalizeEnabled(true);
      setTargetLufs(-28);
      setPeakCeilingDb(-3.0);
      setOggQuality(7);
      setTailSeconds(2);
      setIncludeMetaJson(true);
    } else if (preset === 'sfx_3d_mono') {
      setTargetMode('single');
      setFormat('wav');
      setRangeMode('auto');
      setLoopExportMode('standard');
      setChannels(1);
      setNormalizeEnabled(false);
      setPeakCeilingDb(-1.5);
      setTailSeconds(0.5);
      setTrackType('loop');
      setClipPackage(false);
    } else if (preset === 'sfx_2d_ui') {
      setTargetMode('single');
      setFormat('wav');
      setRangeMode('auto');
      setLoopExportMode('standard');
      setChannels(2);
      setNormalizeEnabled(false);
      setPeakCeilingDb(-3.0);
      setTailSeconds(0.5);
      setTrackType('loop');
      setClipPackage(false);
    }
  };

  const handleExport = async () => {
    setErrorMsg(null);
    setIsExporting(true);
    try {
      const project = KGCore.instance().getCurrentProject();
      const renderer = KGOfflineRenderer.instance();
      const commonOptions = {
        sampleRate: 44100,
        channels,
        tailSeconds: Math.max(0, tailSeconds),
        oggQuality,
        rangeMode,
        customBarRange: rangeMode === 'custom'
          ? [Math.max(0, customStartBar - 1), Math.max(customStartBar - 1, customEndBar - 1)] as [number, number]
          : undefined,
        loopExportMode,
        normalizeLufs: normalizeEnabled ? targetLufs : null,
        peakCeilingDb,
      };

      if (targetMode === 'stems' || clipPackage) {
        const report = targetMode === 'stems'
          ? await renderer.bounceStemsPackage(project, fileSlug, {
            ...commonOptions,
            format,
            stemGrouping,
            includeFullMix,
            includeMetaJson,
            trackType,
          })
          : await renderer.bounceClipPackage(project, fileSlug, {
            ...commonOptions,
            format,
            includeMetaJson,
            trackType,
          });
        if (report) {
          setLastStemsReport(report);
          setLastSingleMeta(null);
          if (report.packageKind === 'clip') {
            setStatus(report.warnings.length > 0
              ? t('exportAudioModal.status.clipExportedWithWarnings', {
                name: report.zipFileName,
                warnings: report.warnings.length,
              })
              : t('exportAudioModal.status.clipExported', { name: report.zipFileName }));
          } else {
            setStatus(report.warnings.length > 0
              ? t('exportAudioModal.status.stemsExportedWithWarnings', {
                name: report.zipFileName,
                count: report.stems.length,
                warnings: report.warnings.length,
              })
              : t('exportAudioModal.status.stemsExported', { name: report.zipFileName, count: report.stems.length }));
          }
        }
      } else {
        const meta = await renderer.bounceAudio(project, fileSlug, format, commonOptions);
        if (meta) {
          setLastSingleMeta(meta);
          setLastStemsReport(null);
          setStatus(t('exportAudioModal.status.singleExported', { name: `${fileSlug}.${format}` }));
        }
      }
    } catch (error) {
      console.error('Game audio export failed:', error);
      setErrorMsg(error instanceof Error ? error.message : String(error));
    } finally {
      setIsExporting(false);
    }
  };

  const summaryMeta = lastStemsReport?.meta ?? lastSingleMeta;

  return (
    <div className="export-audio-overlay" onClick={(e) => { if (e.target === e.currentTarget && !isExporting) onClose(); }}>
      <div className="export-audio-panel" role="dialog" aria-modal="true" aria-label={t('exportAudioModal.title')}>
        <div className="export-audio-header">
          <h3 className="export-audio-title">{t('exportAudioModal.title')}</h3>
          <button
            type="button"
            className="export-audio-close-btn"
            onClick={onClose}
            disabled={isExporting}
            aria-label={t('exportAudioModal.close')}
          >
            <FaTimes />
          </button>
        </div>

        <div className="export-audio-body">
          <div className="export-audio-section">
            <div className="export-audio-section-label">{t('exportAudioModal.presets.label')}</div>
            <div className="export-audio-preset-row">
              <button type="button" className="export-audio-preset-btn" onClick={() => applyPreset('rts_bgm_stems')}>
                {t('exportAudioModal.presets.rtsBgmStems')}
              </button>
              <button type="button" className="export-audio-preset-btn" onClick={() => applyPreset('rts_bgm_single')}>
                {t('exportAudioModal.presets.rtsBgmSingle')}
              </button>
              <button type="button" className="export-audio-preset-btn" onClick={() => applyPreset('rts_stinger')}>
                {t('exportAudioModal.presets.rtsStinger')}
              </button>
              <button type="button" className="export-audio-preset-btn" onClick={() => applyPreset('rts_ambience')}>
                {t('exportAudioModal.presets.rtsAmbience')}
              </button>
              <button type="button" className="export-audio-preset-btn" onClick={() => applyPreset('sfx_3d_mono')}>
                {t('exportAudioModal.presets.sfx3dMono')}
              </button>
              <button type="button" className="export-audio-preset-btn" onClick={() => applyPreset('sfx_2d_ui')}>
                {t('exportAudioModal.presets.sfx2dUi')}
              </button>
            </div>
          </div>

          <div className="export-audio-grid">
            <label className="export-audio-field">
              <span>{t('exportAudioModal.fileName')}</span>
              <input
                type="text"
                value={fileSlug}
                onChange={(e) => setFileSlug(e.target.value)}
                placeholder="rts_bgm_skirmish_pulse"
              />
            </label>

            <label className="export-audio-field">
              <span>{t('exportAudioModal.mode')}</span>
              <select value={targetMode} onChange={(e) => setTargetMode(e.target.value as ExportTargetMode)}>
                <option value="single">{t('exportAudioModal.mode.single')}</option>
                <option value="stems">{t('exportAudioModal.mode.stems')}</option>
              </select>
            </label>

            {targetMode === 'stems' && (
              <label className="export-audio-field">
                <span>{t('exportAudioModal.stemGrouping')}</span>
                <select value={stemGrouping} onChange={(e) => setStemGrouping(e.target.value as StemGroupingMode)}>
                  <option value="by_group">
                    {t('exportAudioModal.stemGrouping.byGroup', { count: distinctGroups.length })}
                  </option>
                  <option value="per_track">{t('exportAudioModal.stemGrouping.perTrack')}</option>
                </select>
              </label>
            )}

            <label className="export-audio-field">
              <span>{t('exportAudioModal.format')}</span>
              <select value={format} onChange={(e) => setFormat(e.target.value as ExportAudioFormat)}>
                <option value="ogg">OGG Vorbis (.ogg · Godot BGM)</option>
                <option value="wav">WAV 16-bit PCM (.wav · SFX / Master)</option>
                <option value="mp3">MP3 (.mp3)</option>
              </select>
            </label>

            {format === 'ogg' && (
              <label className="export-audio-field">
                <span>{t('exportAudioModal.oggQuality')}</span>
                <select value={oggQuality} onChange={(e) => setOggQuality(Number(e.target.value))}>
                  <option value={6}>q6 (~192 kbps)</option>
                  <option value={7}>q7 (~224 kbps · Recommended)</option>
                  <option value={8}>q8 (~256 kbps)</option>
                  <option value={9}>q9 (~320 kbps)</option>
                </select>
              </label>
            )}

            <label className="export-audio-field">
              <span>{t('exportAudioModal.range')}</span>
              <select value={rangeMode} onChange={(e) => setRangeMode(e.target.value as ExportRangeMode)}>
                <option value="loop">{t('exportAudioModal.range.loop')}</option>
                <option value="project">{t('exportAudioModal.range.project', { bars: maxBars })}</option>
                <option value="auto">{t('exportAudioModal.range.auto')}</option>
                <option value="custom">{t('exportAudioModal.range.custom')}</option>
              </select>
            </label>

            {rangeMode === 'custom' && (
              <div className="export-audio-field export-audio-bar-range">
                <span>{t('exportAudioModal.customBars')}</span>
                <div className="export-audio-inline-inputs">
                  <input
                    type="number"
                    min={1}
                    max={maxBars}
                    value={customStartBar}
                    onChange={(e) => setCustomStartBar(Math.max(1, Number(e.target.value) || 1))}
                  />
                  <span>–</span>
                  <input
                    type="number"
                    min={customStartBar}
                    max={maxBars}
                    value={customEndBar}
                    onChange={(e) => setCustomEndBar(Math.max(customStartBar, Number(e.target.value) || customStartBar))}
                  />
                </div>
              </div>
            )}

            <label className="export-audio-field">
              <span>{t('exportAudioModal.channels')}</span>
              <select value={channels} onChange={(e) => setChannels(Number(e.target.value) as 1 | 2)}>
                <option value={2}>{t('exportAudioModal.channels.stereo')}</option>
                <option value={1}>{t('exportAudioModal.channels.mono')}</option>
              </select>
            </label>

            <label className="export-audio-field">
              <span>{t('exportAudioModal.tailSeconds')}</span>
              <input
                type="number"
                min={0}
                max={12}
                step={0.5}
                value={tailSeconds}
                onChange={(e) => setTailSeconds(Math.max(0, Number(e.target.value) || 0))}
              />
            </label>
          </div>

          <div className="export-audio-toggles">
            <label className="export-audio-checkbox">
              <input
                type="checkbox"
                checked={loopExportMode === 'seamless_wrap'}
                onChange={(e) => setLoopExportMode(e.target.checked ? 'seamless_wrap' : 'standard')}
              />
              <span>{t('exportAudioModal.seamlessWrap')}</span>
            </label>

            <label className="export-audio-checkbox">
              <input
                type="checkbox"
                checked={normalizeEnabled}
                onChange={(e) => setNormalizeEnabled(e.target.checked)}
              />
              <span>{t('exportAudioModal.normalizeLufs')}</span>
            </label>

            {normalizeEnabled && (
              <div className="export-audio-loudness-inputs">
                <label>
                  <span>LUFS</span>
                  <input
                    type="number"
                    min={-30}
                    max={-6}
                    step={0.5}
                    value={targetLufs}
                    onChange={(e) => setTargetLufs(Number(e.target.value) || -17)}
                  />
                </label>
                <label>
                  <span>Peak (dBTP)</span>
                  <input
                    type="number"
                    min={-6}
                    max={0}
                    step={0.1}
                    value={peakCeilingDb}
                    onChange={(e) => setPeakCeilingDb(Number(e.target.value) || -1)}
                  />
                </label>
              </div>
            )}

            {targetMode === 'stems' && (
              <div className="export-audio-stem-extras">
                <label className="export-audio-checkbox">
                  <input
                    type="checkbox"
                    checked={includeFullMix}
                    onChange={(e) => setIncludeFullMix(e.target.checked)}
                  />
                  <span>{t('exportAudioModal.includeFullMix')}</span>
                </label>
                <label className="export-audio-checkbox">
                  <input
                    type="checkbox"
                    checked={includeMetaJson}
                    onChange={(e) => setIncludeMetaJson(e.target.checked)}
                  />
                  <span>{t('exportAudioModal.includeMetaJson')}</span>
                </label>
              </div>
            )}
          </div>

          {errorMsg && <div className="export-audio-error">{errorMsg}</div>}

          {lastStemsReport && lastStemsReport.warnings.length > 0 && (
            <div className="export-audio-warnings" role="status">
              <div className="export-audio-warnings-title">{t('exportAudioModal.warnings.title')}</div>
              <ul>
                {lastStemsReport.warnings.map((warning, index) => (
                  <li key={`${warning.code}-${index}`}>{bgmExportWarningText(warning, t)}</li>
                ))}
              </ul>
            </div>
          )}

          {summaryMeta && (
            <div className="export-audio-summary">
              <div className="export-audio-summary-title">
                <FaCheckCircle /> {t('exportAudioModal.summary.title')}
              </div>
              <div className="export-audio-summary-grid">
                <div><strong>BPM / Sig:</strong> {summaryMeta.bpm} / {summaryMeta.timeSignature.numerator}/{summaryMeta.timeSignature.denominator}</div>
                {lastStemsReport && (
                  <div><strong>{t('exportAudioModal.summary.trackType')}:</strong> {lastStemsReport.bgmMeta.track_type}</div>
                )}
                <div><strong>Bars / Beats:</strong> {summaryMeta.barCount} / {summaryMeta.beatCount}</div>
                <div><strong>Duration:</strong> {summaryMeta.durationSeconds.toFixed(3)}s</div>
                <div><strong>LUFS:</strong> {Number.isFinite(summaryMeta.integratedLufs) ? `${summaryMeta.integratedLufs.toFixed(1)} LUFS` : '—'}</div>
                <div><strong>True Peak:</strong> {Number.isFinite(summaryMeta.truePeakDb) ? `${summaryMeta.truePeakDb.toFixed(1)} dBTP` : '—'}</div>
                <div><strong>Gain:</strong> {summaryMeta.appliedGainDb >= 0 ? '+' : ''}{summaryMeta.appliedGainDb.toFixed(1)} dB</div>
              </div>
              {lastStemsReport && (
                <div className="export-audio-summary-stems">
                  {lastStemsReport.stems.map(s => (
                    <span key={s.stemId} className="export-audio-summary-chip">
                      {s.stemId} ({Number.isFinite(s.integratedLufs) ? `${s.integratedLufs.toFixed(1)} LUFS` : 'silent'})
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="export-audio-footer">
          <button type="button" className="export-audio-cancel-btn" onClick={onClose} disabled={isExporting}>
            {t('exportAudioModal.close')}
          </button>
          <button
            type="button"
            className="export-audio-submit-btn"
            onClick={handleExport}
            disabled={isExporting || !fileSlug.trim()}
          >
            <FaDownload /> {isExporting ? t('exportAudioModal.exporting') : t('exportAudioModal.exportButton')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ExportAudioModal;
