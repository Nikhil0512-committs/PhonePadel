/**
 * Monotonic, spike-resistant RTT estimator.
 * - Uses sender-local monotonic clock (never wall-clock Date.now() delta) so NTP/OS clock jumps cannot skew RTT.
 * - Uses a sliding 5-sample median window so a single Wi-Fi beacon / GC hitch does not explode RTT or timing windows.
 */
export class RttEstimator {
  private readonly maxWindow = 5;
  private readonly maxPending = 12;
  private readonly samples: number[] = [];
  private readonly pendingSent = new Map<number, number>();
  private smoothedRttMs = 0;
  private jitterMs = 0;

  markSent(wireId: number, monoNowMs: number): void {
    this.pendingSent.set(wireId, monoNowMs);
    if (this.pendingSent.size > this.maxPending) {
      const oldestKey = this.pendingSent.keys().next().value;
      if (oldestKey !== undefined) this.pendingSent.delete(oldestKey);
    }
  }

  complete(wireId: number, monoNowMs: number, fallbackSampleMs?: number): number {
    const startMono = this.pendingSent.get(wireId);
    if (startMono !== undefined) {
      this.pendingSent.delete(wireId);
      const raw = monoNowMs - startMono;
      if (Number.isFinite(raw) && raw >= 0 && raw <= 5000) {
        return this.recordSample(raw);
      }
    }
    if (fallbackSampleMs !== undefined && Number.isFinite(fallbackSampleMs) && fallbackSampleMs >= 0 && fallbackSampleMs <= 5000) {
      return this.recordSample(fallbackSampleMs);
    }
    return this.smoothedRttMs;
  }

  recordSample(sampleMs: number): number {
    if (!Number.isFinite(sampleMs) || sampleMs < 0 || sampleMs > 5000) {
      return this.smoothedRttMs;
    }
    this.samples.push(sampleMs);
    if (this.samples.length > this.maxWindow) {
      this.samples.shift();
    }
    const sorted = [...this.samples].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const median =
      sorted.length % 2 === 1
        ? (sorted[mid] ?? sampleMs)
        : ((sorted[mid - 1] ?? sampleMs) + (sorted[mid] ?? sampleMs)) * 0.5;

    let absDiffSum = 0;
    for (const s of this.samples) absDiffSum += Math.abs(s - median);
    this.jitterMs = Math.round(absDiffSum / this.samples.length);

    this.smoothedRttMs =
      this.smoothedRttMs === 0
        ? Math.round(median)
        : Math.round(this.smoothedRttMs * 0.25 + median * 0.75);
    return this.smoothedRttMs;
  }

  getRttMs(): number {
    return this.smoothedRttMs;
  }

  getJitterMs(): number {
    return this.jitterMs;
  }

  reset(): void {
    this.samples.length = 0;
    this.pendingSent.clear();
    this.smoothedRttMs = 0;
    this.jitterMs = 0;
  }
}
