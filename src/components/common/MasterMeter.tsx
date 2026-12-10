import React, { useEffect, useRef, useState } from 'react';
import { KGAudioInterface } from '../../core/audio-interface/KGAudioInterface';
import { useI18n } from '../../i18n/useI18n';
import './MasterMeter.css';

const MIN_DB = -60;
const MAX_DB = 0;

function dbToPercent(db: number): number {
  if (!Number.isFinite(db) || db <= MIN_DB) return 0;
  if (db >= MAX_DB) return 100;
  return ((db - MIN_DB) / (MAX_DB - MIN_DB)) * 100;
}

const MasterMeter: React.FC = () => {
  const { t } = useI18n();
  const [levels, setLevels] = useState({ leftPct: 0, rightPct: 0, rmsDb: -Infinity, clipped: false });
  const clipLatchRef = useRef(false);
  const smoothRmsRef = useRef(-60);

  useEffect(() => {
    let rafId = 0;
    let lastDraw = 0;

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      if (now - lastDraw < 50) return; // ~20 fps is crisp and low overhead
      lastDraw = now;

      const snapshot = KGAudioInterface.instance().getMasterLevelSnapshot?.();
      if (!snapshot) return;

      if (snapshot.clipped) {
        clipLatchRef.current = true;
      }

      const rawRms = Number.isFinite(snapshot.rmsDb) ? Math.max(MIN_DB, snapshot.rmsDb) : MIN_DB;
      smoothRmsRef.current = smoothRmsRef.current * 0.78 + rawRms * 0.22;

      setLevels({
        leftPct: dbToPercent(snapshot.peakLDb),
        rightPct: dbToPercent(snapshot.peakRDb),
        rmsDb: smoothRmsRef.current <= MIN_DB + 0.5 ? -Infinity : smoothRmsRef.current,
        clipped: clipLatchRef.current,
      });
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const resetClip = () => {
    clipLatchRef.current = false;
    setLevels(prev => ({ ...prev, clipped: false }));
  };

  const rmsLabel = Number.isFinite(levels.rmsDb) ? `${levels.rmsDb.toFixed(0)} dB` : '−∞';

  return (
    <div
      className={`master-meter${levels.clipped ? ' is-clipped' : ''}`}
      title={t('toolbar.masterMeter.tooltip')}
      onClick={resetClip}
      role="status"
      aria-label={t('toolbar.masterMeter.label')}
    >
      <div className="master-meter-bars">
        <div className="master-meter-track">
          <div className="master-meter-fill" style={{ width: `${levels.leftPct}%` }} />
        </div>
        <div className="master-meter-track">
          <div className="master-meter-fill" style={{ width: `${levels.rightPct}%` }} />
        </div>
      </div>
      <span className="master-meter-readout">{rmsLabel}</span>
      {levels.clipped && <span className="master-meter-clip">CLIP</span>}
    </div>
  );
};

export default MasterMeter;
