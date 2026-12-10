import { Expose, Transform } from 'class-transformer';
import { KGFX } from './KGFX';
import { bounded, FXNumber } from './fxValidation';
import { getFXDefaults } from './fxDefaults';

export const FILTER_TYPES = ['lowpass', 'highpass', 'bandpass'] as const;
export type FilterType = typeof FILTER_TYPES[number];

export interface KGFilterFXParameters {
  filterType: FilterType;
  frequencyHz: number;
  q: number;
  wet: number;
}

function normalizeFilterType(value: unknown): FilterType {
  return FILTER_TYPES.includes(value as FilterType)
    ? (value as FilterType)
    : getFXDefaults().filter.filterType;
}

export class KGFilterFX extends KGFX {
  @Expose()
  protected override __type = 'KGFilterFX';

  @Expose()
  @Transform(({ value }) => normalizeFilterType(value), { toClassOnly: true })
  protected filterType: FilterType = getFXDefaults().filter.filterType;

  @Expose()
  @FXNumber(() => getFXDefaults().filter.frequencyHz, 20, 20000)
  protected frequencyHz: number = getFXDefaults().filter.frequencyHz;

  @Expose()
  @FXNumber(() => getFXDefaults().filter.q, 0.1, 18)
  protected q: number = getFXDefaults().filter.q;

  @Expose()
  @FXNumber(() => getFXDefaults().filter.wet, 0, 1)
  protected wet: number = getFXDefaults().filter.wet;

  constructor(parameters: Partial<KGFilterFXParameters> = {}, id?: number) {
    super(id);
    this.setParameters(parameters);
  }

  public getType(): 'filter' {
    return 'filter';
  }

  public getParameters(): KGFilterFXParameters {
    return {
      filterType: this.filterType,
      frequencyHz: this.frequencyHz,
      q: this.q,
      wet: this.wet,
    };
  }

  public setParameters(parameters: Partial<KGFilterFXParameters>): void {
    if ('filterType' in parameters) this.filterType = normalizeFilterType(parameters.filterType);
    if ('frequencyHz' in parameters) this.frequencyHz = bounded(parameters.frequencyHz, getFXDefaults().filter.frequencyHz, 20, 20000);
    if ('q' in parameters) this.q = bounded(parameters.q, getFXDefaults().filter.q, 0.1, 18);
    if ('wet' in parameters) this.wet = bounded(parameters.wet, getFXDefaults().filter.wet, 0, 1);
  }

  public clone(newId = false): KGFilterFX {
    const copy = new KGFilterFX(this.getParameters(), newId ? undefined : this.id);
    copy.setEnabled(this.enabled);
    return copy;
  }
}
