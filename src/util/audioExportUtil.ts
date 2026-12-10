import oggEncoderFactory from '@audio/encode-ogg';

export interface AudioBufferLike {
  readonly numberOfChannels: number;
  readonly sampleRate: number;
  readonly length: number;
  readonly duration: number;
  getChannelData(channel: number): Float32Array;
}

export interface LoudnessMetrics {
  integratedLufs: number;
  samplePeakLinear: number;
  samplePeakDb: number;
  truePeakLinear: number;
  truePeakDb: number;
}

export function createPlainAudioBuffer(
  channels: Float32Array[],
  sampleRate: number,
): AudioBufferLike {
  const numberOfChannels = channels.length;
  const length = numberOfChannels > 0 ? channels[0].length : 0;
  return {
    numberOfChannels,
    sampleRate,
    length,
    duration: sampleRate > 0 ? length / sampleRate : 0,
    getChannelData: (ch: number) => channels[ch],
  };
}

export function extractChannelData(buffer: AudioBufferLike): Float32Array[] {
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    channels.push(new Float32Array(buffer.getChannelData(ch)));
  }
  return channels;
}

export function linearToDb(linear: number): number {
  if (!Number.isFinite(linear) || linear <= 0) return -Infinity;
  return 20 * Math.log10(linear);
}

export function dbToLinear(db: number): number {
  if (!Number.isFinite(db) || db <= -150) return 0;
  return Math.pow(10, db / 20);
}

/**
 * Wrap any audio tail past `loopFrames` additively back onto the beginning
 * of the loop `[0, loopFrames)` so reverb tails and sustained decays flow
 * seamlessly across the loop boundary without changing total loop length.
 */
export function wrapAudioBufferLoopTail(
  buffer: AudioBufferLike,
  loopFrames: number,
): AudioBufferLike {
  const safeLoopFrames = Math.max(0, Math.round(loopFrames));
  const numCh = buffer.numberOfChannels;
  if (safeLoopFrames === 0 || numCh === 0) {
    return createPlainAudioBuffer(
      Array.from({ length: numCh }, () => new Float32Array(0)),
      buffer.sampleRate,
    );
  }

  const outChannels: Float32Array[] = [];
  for (let ch = 0; ch < numCh; ch++) {
    const src = buffer.getChannelData(ch);
    const out = new Float32Array(safeLoopFrames);
    const bodyLen = Math.min(src.length, safeLoopFrames);
    out.set(src.subarray(0, bodyLen), 0);

    // Additively fold every tail sample back into the loop using modulo so even
    // very long reverb tails exceeding loop duration wrap seamlessly.
    for (let i = safeLoopFrames; i < src.length; i++) {
      out[i % safeLoopFrames] += src[i];
    }
    outChannels.push(out);
  }

  return createPlainAudioBuffer(outChannels, buffer.sampleRate);
}

/**
 * Downmix any multi-channel buffer to 1-channel mono by averaging channels.
 */
export function downmixBufferToMono(buffer: AudioBufferLike): AudioBufferLike {
  if (buffer.numberOfChannels <= 1) {
    return createPlainAudioBuffer(extractChannelData(buffer), buffer.sampleRate);
  }
  const length = buffer.length;
  const numCh = buffer.numberOfChannels;
  const mono = new Float32Array(length);
  const invCh = 1 / numCh;

  for (let ch = 0; ch < numCh; ch++) {
    const src = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      mono[i] += src[i] * invCh;
    }
  }
  return createPlainAudioBuffer([mono], buffer.sampleRate);
}

/**
 * Sum multiple buffers of matching sample rate & channel count into one buffer
 * (used to measure combined vertical stem loudness before linked normalization).
 */
export function mixAudioBuffers(buffers: AudioBufferLike[]): AudioBufferLike {
  if (buffers.length === 0) {
    return createPlainAudioBuffer([new Float32Array(0), new Float32Array(0)], 44100);
  }
  const sampleRate = buffers[0].sampleRate;
  const numCh = Math.max(...buffers.map(b => b.numberOfChannels));
  const length = Math.max(...buffers.map(b => b.length));
  const out = Array.from({ length: numCh }, () => new Float32Array(length));

  for (const buf of buffers) {
    for (let ch = 0; ch < numCh; ch++) {
      const src = buf.getChannelData(Math.min(ch, buf.numberOfChannels - 1));
      const dst = out[ch];
      const len = Math.min(src.length, length);
      for (let i = 0; i < len; i++) {
        dst[i] += src[i];
      }
    }
  }
  return createPlainAudioBuffer(out, sampleRate);
}

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/**
 * Compute ITU-R BS.1770-4 K-weighting biquad coefficients for arbitrary sample rates.
 * Stage 1: pre-filter high-shelf (+4 dB acoustic head effect)
 * Stage 2: RLB high-pass filter (~38.135 Hz)
 */
function computeKWeightingCoeffs(sampleRate: number): [BiquadCoeffs, BiquadCoeffs] {
  // Stage 1: High-shelf filter (ITU-R BS.1770 / Brecht De Man analytical equations)
  const f0Shelf = 1681.974450955533;
  const gShelf = 3.999843853973347;
  const qShelf = 0.7071752369554196;
  const kShelf = Math.tan((Math.PI * f0Shelf) / sampleRate);
  const vH = Math.pow(10, gShelf / 20);
  const vB = Math.pow(vH, 0.4996667741545416);
  const a0Shelf = 1 + kShelf / qShelf + kShelf * kShelf;
  const stage1: BiquadCoeffs = {
    b0: (vH + (vB * kShelf) / qShelf + kShelf * kShelf) / a0Shelf,
    b1: (2 * (kShelf * kShelf - vH)) / a0Shelf,
    b2: (vH - (vB * kShelf) / qShelf + kShelf * kShelf) / a0Shelf,
    a1: (2 * (kShelf * kShelf - 1)) / a0Shelf,
    a2: (1 - kShelf / qShelf + kShelf * kShelf) / a0Shelf,
  };

  // Stage 2: High-pass filter (RLB weighting)
  const f0Hp = 38.13547087602444;
  const qHp = 0.5003270373238773;
  const kHp = Math.tan((Math.PI * f0Hp) / sampleRate);
  const a0Hp = 1 + kHp / qHp + kHp * kHp;
  const stage2: BiquadCoeffs = {
    b0: 1.0,
    b1: -2.0,
    b2: 1.0,
    a1: (2 * (kHp * kHp - 1)) / a0Hp,
    a2: (1 - kHp / qHp + kHp * kHp) / a0Hp,
  };

  return [stage1, stage2];
}

function applyBiquad(input: Float32Array, c: BiquadCoeffs): Float32Array {
  const out = new Float32Array(input.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x0 = input[i];
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

/**
 * Estimate 4x oversampled true peak using Catmull-Rom cubic interpolation
 * across each sample interval (fast, deterministic, pure TypeScript).
 */
function measureChannelPeaks(data: Float32Array): { samplePeak: number; truePeak: number } {
  let samplePeak = 0;
  let truePeak = 0;
  const n = data.length;
  for (let i = 0; i < n; i++) {
    const abs = Math.abs(data[i]);
    if (abs > samplePeak) samplePeak = abs;
    if (abs > truePeak) truePeak = abs;

    if (i > 0 && i + 2 < n) {
      const p0 = data[i - 1];
      const p1 = data[i];
      const p2 = data[i + 1];
      const p3 = data[i + 2];
      // Evaluate t = 0.25, 0.5, 0.75
      for (let step = 1; step <= 3; step++) {
        const t = step * 0.25;
        const t2 = t * t;
        const t3 = t2 * t;
        const val = 0.5 * (
          (2 * p1) +
          (-p0 + p2) * t +
          (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
          (-p0 + 3 * p1 - 3 * p2 + p3) * t3
        );
        const absVal = Math.abs(val);
        if (absVal > truePeak) truePeak = absVal;
      }
    }
  }
  return { samplePeak, truePeak };
}

/**
 * Measure ITU-R BS.1770-4 Integrated LUFS, sample peak, and estimated true peak.
 */
export function measureLoudness(buffer: AudioBufferLike): LoudnessMetrics {
  const numCh = buffer.numberOfChannels;
  const length = buffer.length;
  const sampleRate = buffer.sampleRate;

  if (numCh === 0 || length === 0 || sampleRate <= 0) {
    return {
      integratedLufs: -Infinity,
      samplePeakLinear: 0,
      samplePeakDb: -Infinity,
      truePeakLinear: 0,
      truePeakDb: -Infinity,
    };
  }

  let samplePeakLinear = 0;
  let truePeakLinear = 0;
  const [stage1, stage2] = computeKWeightingCoeffs(sampleRate);
  const weightedChannels: Float32Array[] = [];

  for (let ch = 0; ch < numCh; ch++) {
    const raw = buffer.getChannelData(ch);
    const peaks = measureChannelPeaks(raw);
    if (peaks.samplePeak > samplePeakLinear) samplePeakLinear = peaks.samplePeak;
    if (peaks.truePeak > truePeakLinear) truePeakLinear = peaks.truePeak;

    const s1 = applyBiquad(raw, stage1);
    weightedChannels.push(applyBiquad(s1, stage2));
  }

  // Channel weights per ITU-R BS.1770-4 (1.0 for L/R/C, 1.41 for surround)
  const channelWeight = (ch: number) => (ch >= 3 && numCh >= 5 ? 1.41 : 1.0);

  const blockSamples = Math.max(1, Math.round(0.4 * sampleRate));
  const stepSamples = Math.max(1, Math.round(0.1 * sampleRate));

  // If audio is shorter than one 400ms block, measure whole buffer as one block
  const blockStarts: number[] = [];
  if (length <= blockSamples) {
    blockStarts.push(0);
  } else {
    for (let start = 0; start + blockSamples <= length; start += stepSamples) {
      blockStarts.push(start);
    }
  }

  const blockEnergies: number[] = [];
  const absThresholdEnergy = Math.pow(10, (-70 + 0.691) / 10);

  for (const start of blockStarts) {
    const end = Math.min(length, start + blockSamples);
    const count = end - start;
    if (count <= 0) continue;

    let sumWeightedMeanSquare = 0;
    for (let ch = 0; ch < numCh; ch++) {
      const data = weightedChannels[ch];
      let sumSq = 0;
      for (let i = start; i < end; i++) {
        sumSq += data[i] * data[i];
      }
      sumWeightedMeanSquare += channelWeight(ch) * (sumSq / count);
    }

    if (sumWeightedMeanSquare > absThresholdEnergy) {
      blockEnergies.push(sumWeightedMeanSquare);
    }
  }

  let integratedLufs = -Infinity;
  if (blockEnergies.length > 0) {
    const meanAbsEnergy = blockEnergies.reduce((acc, e) => acc + e, 0) / blockEnergies.length;
    const relativeThresholdDb = -0.691 + 10 * Math.log10(meanAbsEnergy) - 10;
    const relativeThresholdEnergy = Math.pow(10, (relativeThresholdDb + 0.691) / 10);

    const gated = blockEnergies.filter(e => e > relativeThresholdEnergy);
    if (gated.length > 0) {
      const meanGatedEnergy = gated.reduce((acc, e) => acc + e, 0) / gated.length;
      integratedLufs = -0.691 + 10 * Math.log10(meanGatedEnergy);
    }
  }

  return {
    integratedLufs,
    samplePeakLinear,
    samplePeakDb: linearToDb(samplePeakLinear),
    truePeakLinear,
    truePeakDb: linearToDb(truePeakLinear),
  };
}

/**
 * Compute transparent linear gain (in dB) to reach `targetLufs` while respecting
 * `peakCeilingDb` (e.g. -1.0 dBTP) so audio never clips.
 */
export function computeNormalizationGainDb(
  metrics: LoudnessMetrics,
  targetLufs: number | null | undefined,
  peakCeilingDb: number | null | undefined = -1.0,
): number {
  let gainDb = 0;
  if (typeof targetLufs === 'number' && Number.isFinite(targetLufs)) {
    if (Number.isFinite(metrics.integratedLufs)) {
      gainDb = targetLufs - metrics.integratedLufs;
    } else {
      return 0;
    }
  }

  if (typeof peakCeilingDb === 'number' && Number.isFinite(peakCeilingDb) && Number.isFinite(metrics.truePeakDb)) {
    const maxAllowedGainDb = peakCeilingDb - metrics.truePeakDb;
    if (gainDb > maxAllowedGainDb) {
      gainDb = maxAllowedGainDb;
    }
  }

  return gainDb;
}

/**
 * Return a new buffer scaled by `gainDb` and hard-clamped to `peakCeilingDb`
 * (or 0 dBFS if ceiling is null).
 */
export function applyGainAndCeiling(
  buffer: AudioBufferLike,
  gainDb: number,
  peakCeilingDb: number | null | undefined = -1.0,
): AudioBufferLike {
  const linearGain = dbToLinear(gainDb);
  const maxAmplitude = (typeof peakCeilingDb === 'number' && Number.isFinite(peakCeilingDb))
    ? Math.min(1, dbToLinear(peakCeilingDb))
    : 1;

  const outChannels: Float32Array[] = [];
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch);
    const dst = new Float32Array(src.length);
    for (let i = 0; i < src.length; i++) {
      const scaled = src[i] * linearGain;
      dst[i] = scaled > maxAmplitude ? maxAmplitude : (scaled < -maxAmplitude ? -maxAmplitude : scaled);
    }
    outChannels.push(dst);
  }
  return createPlainAudioBuffer(outChannels, buffer.sampleRate);
}

/**
 * Encode an AudioBufferLike to OGG Vorbis bytes using `@audio/encode-ogg` (WASM libvorbis).
 * Quality ranges from -1 to 10 (Godot RTS spec recommends 6–8; default 7).
 */
export async function encodeOgg(
  buffer: AudioBufferLike,
  quality: number = 7,
): Promise<Uint8Array> {
  const channels = Math.max(1, Math.min(2, buffer.numberOfChannels));
  const clampedQuality = Math.max(-1, Math.min(10, quality));
  const encoder = await oggEncoderFactory({
    sampleRate: buffer.sampleRate,
    channels,
    quality: clampedQuality,
  });

  try {
    const channelData: Float32Array[] = [];
    for (let ch = 0; ch < channels; ch++) {
      channelData.push(buffer.getChannelData(ch));
    }

    const chunks: Uint8Array[] = [];
    const blockSize = 4096;
    const totalFrames = buffer.length;

    for (let offset = 0; offset < totalFrames; offset += blockSize) {
      const end = Math.min(offset + blockSize, totalFrames);
      const slice = channelData.map(ch => ch.subarray(offset, end));
      const encoded = encoder.encode(slice);
      if (encoded.length > 0) {
        chunks.push(encoded);
      }
    }

    const tail = encoder.flush();
    if (tail.length > 0) {
      chunks.push(tail);
    }

    const totalBytes = chunks.reduce((sum, c) => sum + c.length, 0);
    const result = new Uint8Array(totalBytes);
    let writeOffset = 0;
    for (const chunk of chunks) {
      result.set(chunk, writeOffset);
      writeOffset += chunk.length;
    }
    return result;
  } finally {
    encoder.free();
  }
}
