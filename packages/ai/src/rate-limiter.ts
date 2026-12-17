/**
 * Keeps calls to one provider under a requests-per-minute limit, which free tiers enforce strictly.
 * A caller waits for a free slot for up to maxWaitMs; past that, take() returns false so the
 * gateway can move to the next model instead of queueing forever.
 */
export class RateLimiter {
  private readonly starts: number[] = [];

  constructor(
    private readonly perMinute: number,
    private readonly maxWaitMs = 20_000,
    private readonly now: () => number = Date.now,
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  async take(): Promise<boolean> {
    const deadline = this.now() + this.maxWaitMs;
    for (;;) {
      const t = this.now();
      while (this.starts.length > 0 && this.starts[0]! <= t - 60_000) this.starts.shift();
      if (this.starts.length < this.perMinute) {
        this.starts.push(t);
        return true;
      }
      const wait = this.starts[0]! + 60_000 - t;
      if (t + wait > deadline) return false;
      await this.sleep(wait);
    }
  }
}
