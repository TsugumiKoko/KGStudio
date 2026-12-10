import { describe, expect, it } from 'vitest';
import {
  applyGainAndCeiling,
  computeNormalizationGainDb,
  createPlainAudioBuffer,
  downmixBufferToMono,
  encodeOgg,
  measureLoudness,
  mixAudioBuffers,
  wrapAudioBufferLoopTail,
} from './audioExportUtil';

function makeSineBuffer(
  freqHz: number,
  durationSec: number,
  sampleRate = 44100,
  amplitude = 0.5,
  channels = 2,
) {
  const length = Math.round(durationSec * sampleRate);
  const channelArrays = Array.from({ length: channels }, () => {
    const data = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      data[i] = amplitude * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
    }
    return data;
  });
  return createPlainAudioBuffer(channelArrays, sampleRate);
}

describe('audioExportUtil', () => {
  it('wraps tail samples additively onto loop start without altering loop length', () => {
    const srcL = new Float32Array([0.1, 0.2, 0.3, 0.4, 0.05, 0.06]);
    const srcR = new Float32Array([0.4, 0.3, 0.2, 0.1, 0.01, 0.02]);
    const buf = createPlainAudioBuffer([srcL, srcR], 44100);

    const wrapped = wrapAudioBufferLoopTail(buf, 4);
    expect(wrapped.length).toBe(4);
    expect(wrapped.numberOfChannels).toBe(2);
    expect(wrapped.getChannelData(0)[0]).toBeCloseTo(0.15, 6);
    expect(wrapped.getChannelData(0)[1]).toBeCloseTo(0.26, 6);
    expect(wrapped.getChannelData(0)[2]).toBeCloseTo(0.3, 6);
    expect(wrapped.getChannelData(0)[3]).toBeCloseTo(0.4, 6);
    expect(wrapped.getChannelData(1)[0]).toBeCloseTo(0.41, 6);
    expect(wrapped.getChannelData(1)[1]).toBeCloseTo(0.32, 6);
  });

  it('wraps tails longer than the loop duration via modulo', () => {
    const src = new Float32Array([1, 0, 0.5, 0, 0.25]);
    const wrapped = wrapAudioBufferLoopTail(createPlainAudioBuffer([src], 44100), 2);
    expect(wrapped.length).toBe(2);
    expect(wrapped.getChannelData(0)[0]).toBeCloseTo(1.75, 6);
    expect(wrapped.getChannelData(0)[1]).toBeCloseTo(0, 6);
  });

  it('downmixes stereo to mono accurately', () => {
    const left = new Float32Array([0.8, -0.4, 0.2]);
    const right = new Float32Array([0.2, 0.4, -0.6]);
    const mono = downmixBufferToMono(createPlainAudioBuffer([left, right], 44100));
    expect(mono.numberOfChannels).toBe(1);
    expect(mono.getChannelData(0)[0]).toBeCloseTo(0.5, 6);
    expect(mono.getChannelData(0)[1]).toBeCloseTo(0.0, 6);
    expect(mono.getChannelData(0)[2]).toBeCloseTo(-0.2, 6);
  });

  it('measures ITU-R BS.1770-4 integrated LUFS for a 1 kHz stereo reference tone', () => {
    // 1 kHz stereo sine at 0 dBFS (amp = 1.0): RMS per channel = 0.5, sum of 2 ch = 1.0 -> ~ -0.69 LUFS (plus K-weighting ~0 dB at 1kHz -> ~ -0.1 to +0.1 dB)
    // At amp = 0.1 (-20 dB), integrated LUFS should be around -20 LUFS.
    const ref = makeSineBuffer(997, 2.0, 44100, 0.1, 2);
    const metrics = measureLoudness(ref);
    expect(metrics.integratedLufs).toBeGreaterThan(-22);
    expect(metrics.integratedLufs).toBeLessThan(-18.5);
    expect(metrics.samplePeakDb).toBeCloseTo(-20, 0);
  });

  it('normalizes combined vertical stems to target -17 LUFS with linked gain and respects peak ceiling', () => {
    const stemA = makeSineBuffer(220, 1.5, 44100, 0.08, 2);
    const stemB = makeSineBuffer(440, 1.5, 44100, 0.08, 2);
    const combined = mixAudioBuffers([stemA, stemB]);
    const preMetrics = measureLoudness(combined);

    const gainDb = computeNormalizationGainDb(preMetrics, -17, -1.0);
    const normA = applyGainAndCeiling(stemA, gainDb, -1.0);
    const normB = applyGainAndCeiling(stemB, gainDb, -1.0);
    const postCombined = mixAudioBuffers([normA, normB]);
    const postMetrics = measureLoudness(postCombined);

    expect(postMetrics.integratedLufs).toBeCloseTo(-17, 0);
    expect(postMetrics.truePeakDb).toBeLessThanOrEqual(-0.95);
  });

  it('encodes valid OGG Vorbis bytes with OggS header', async () => {
    const sine = makeSineBuffer(440, 0.5, 44100, 0.3, 2);
    const oggBytes = await encodeOgg(sine, 7);
    expect(oggBytes.byteLength).toBeGreaterThan(200);
    // Standard Ogg container magic bytes: "OggS"
    const magic = String.fromCharCode(oggBytes[0], oggBytes[1], oggBytes[2], oggBytes[3]);
    expect(magic).toBe('OggS');
  });
});
