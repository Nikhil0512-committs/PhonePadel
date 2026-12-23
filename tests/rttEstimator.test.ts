import { describe, expect, it } from 'vitest';
import { RttEstimator } from '../src/shared/rttEstimator.js';

describe('RttEstimator', () => {
  it('suppresses isolated spike outliers using a 5-sample median window', () => {
    const est = new RttEstimator();
    est.recordSample(12);
    est.recordSample(13);
    est.recordSample(12);
    // Single Wi-Fi beacon / GC hitch
    est.recordSample(320);
    est.recordSample(14);
    expect(est.getRttMs()).toBeLessThanOrEqual(16);
    expect(est.getJitterMs()).toBeGreaterThan(50);
  });

  it('uses monotonic send timestamps immune to wall-clock jumps', () => {
    const est = new RttEstimator();
    const wireEpoch = 1700000000000;
    est.markSent(wireEpoch, 5000);
    // Even if fallback wall-clock delta is bogus (e.g. NTP stepped clock forward by 2000 ms),
    // monotonic completion yields exact 18 ms.
    const rtt = est.complete(wireEpoch, 5018, 2000);
    expect(rtt).toBe(18);
  });

  it('ignores non-finite, negative, or absurd RTT values and resets cleanly', () => {
    const est = new RttEstimator();
    est.recordSample(20);
    est.recordSample(NaN);
    est.recordSample(-5);
    est.recordSample(99999);
    expect(est.getRttMs()).toBe(20);
    est.reset();
    expect(est.getRttMs()).toBe(0);
    expect(est.getJitterMs()).toBe(0);
  });
});
