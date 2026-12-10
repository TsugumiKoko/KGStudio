import { Expose, Transform } from 'class-transformer';
import { KGFX } from './KGFX';
import { bounded, FXNumber } from './fxValidation';
import { getFXDefaults } from './fxDefaults';

export const DELAY_TYPES = ['pingpong', 'feedback'] as const;
export type DelayType = typeof DELAY_TYPES[number];

export interface KGDelayFXParameters {
  delayType: DelayType;
  timeMs: number;
  feedback: number;
  wet: number;
}

function normalizeDelayType(value: unknown): DelayType {
  return DELAY_TYPES.includes(value as DelayType)
    ? (value as DelayType)
    : getFXDefaults().delay.delayType;
}

export class KGDelayFX extends KGFX {
  @Expose()
  protected override __type = 'KGDelayFX';

  @Expose()
  @Transform(({ value }) => normalizeDelayType(value), { toClassOnly: true })
  protected delayType: DelayType = getFXDefaults().delay.delayType;

  @Expose()
  @FXNumber(() => getFXDefaults().delay.timeMs, 10, 2000)
  protected timeMs: number = getFXDefaults().delay.timeMs;

  @Expose()
  @FXNumber(() => getFXDefaults().delay.feedback, 0, 0.9)
  protected feedback: number = getFXDefaults().delay.feedback;

  @Expose()
  @FXNumber(() => getFXDefaults().delay.wet, 0, 1)
  protected wet: number = getFXDefaults().delay.wet;

  constructor(parameters: Partial<KGDelayFXParameters> = {}, id?: number) {
    super(id);
    this.setParameters(parameters);
  }

  public getType(): 'delay' {
    return 'delay';
  }

  public getParameters(): KGDelayFXParameters {
    return {
      delayType: this.delayType,
      timeMs: this.timeMs,
      feedback: this.feedback,
      wet: this.wet,
    };
  }

  public setParameters(parameters: Partial<KGDelayFXParameters>): void {
    if ('delayType' in parameters) this.delayType = normalizeDelayType(parameters.delayType);
    if ('timeMs' in parameters) this.timeMs = bounded(parameters.timeMs, getFXDefaults().delay.timeMs, 10, 2000);
    if ('feedback' in parameters) this.feedback = bounded(parameters.feedback, getFXDefaults().delay.feedback, 0, 0.9);
    if ('wet' in parameters) this.wet = bounded(parameters.wet, getFXDefaults().delay.wet, 0, 1);
  }

  public clone(newId = false): KGDelayFX {
    const copy = new KGDelayFX(this.getParameters(), newId ? undefined : this.id);
    copy.setEnabled(this.enabled);
    return copy;
  }
}

/** Estimate effective decay tail seconds until delay drops below -60 dB (capped at 6s). */
export function getDelayTailSeconds(effects: readonly KGFX[]): number {
  return effects.reduce((total, effect) => {
    if (!(effect instanceof KGDelayFX) || !effect.getEnabled()) return total;
    const { timeMs, feedback, wet } = effect.getParameters();
    if (wet <= 0) return total;
    const delaySec = timeMs / 1000;
    if (feedback <= 0.01) return total + delaySec;
    const repeats = Math.min(20, Math.ceil(Math.log(0.001) / Math.log(feedback)));
    return total + Math.min(6, delaySec * Math.max(1, repeats));
  }, 0);
}
