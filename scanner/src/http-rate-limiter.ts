
export type ObservatoryRateLimitCategory = "read" | "write";

export interface ObservatoryHttpRateLimiterOptions {
  readLimit?: number;
  writeLimit?: number;
  windowMs?: number;
  maxEntries?: number;
  now?: () => number;
}

export interface ObservatoryRateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAfterSeconds: number;
  retryAfterSeconds?: number;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const DEFAULT_READ_LIMIT = 120;
const DEFAULT_WRITE_LIMIT = 10;
const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_MAX_ENTRIES = 5_000;

function validatePositiveInteger(
  value: number,
  name: string,
): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive safe integer.`);
  }
}

export class ObservatoryHttpRateLimiter {
  private readonly readLimit: number;
  private readonly writeLimit: number;
  private readonly windowMs: number;
  private readonly maxEntries: number;
  private readonly now: () => number;

  private readonly buckets = new Map<string, RateLimitBucket>();

  constructor(
    options: ObservatoryHttpRateLimiterOptions = {},
  ) {
    this.readLimit = options.readLimit ?? DEFAULT_READ_LIMIT;
    this.writeLimit = options.writeLimit ?? DEFAULT_WRITE_LIMIT;
    this.windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
    this.maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
    this.now = options.now ?? Date.now;

    validatePositiveInteger(this.readLimit, "readLimit");
    validatePositiveInteger(this.writeLimit, "writeLimit");
    validatePositiveInteger(this.windowMs, "windowMs");
    validatePositiveInteger(this.maxEntries, "maxEntries");

    if (typeof this.now !== "function") {
      throw new Error("now must be a function.");
    }
  }

  consume(
    clientKey: string,
    category: ObservatoryRateLimitCategory,
  ): ObservatoryRateLimitDecision {
    if (
      typeof clientKey !== "string" ||
      clientKey.trim().length === 0
    ) {
      throw new Error("A client key is required.");
    }

    if (category !== "read" && category !== "write") {
      throw new Error("Invalid rate-limit category.");
    }

    const currentTime = this.now();

    if (!Number.isFinite(currentTime)) {
      throw new Error("The rate-limit clock returned an invalid time.");
    }

    this.removeExpiredBuckets(currentTime);

    const limit =
      category === "read"
        ? this.readLimit
        : this.writeLimit;

    const key = `${category}:${clientKey}`;
    const existing = this.buckets.get(key);

    if (existing === undefined) {
      if (this.buckets.size >= this.maxEntries) {
        return this.createBlockedDecision(limit, this.windowMs);
      }

      const resetAt = currentTime + this.windowMs;

      this.buckets.set(key, {
        count: 1,
        resetAt,
      });

      return {
        allowed: true,
        limit,
        remaining: Math.max(0, limit - 1),
        resetAfterSeconds: this.toSeconds(resetAt - currentTime),
      };
    }

    if (existing.count >= limit) {
      return this.createBlockedDecision(
        limit,
        existing.resetAt - currentTime,
      );
    }

    existing.count += 1;

    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - existing.count),
      resetAfterSeconds: this.toSeconds(
        existing.resetAt - currentTime,
      ),
    };
  }

  get size(): number {
    return this.buckets.size;
  }

  private removeExpiredBuckets(currentTime: number): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= currentTime) {
        this.buckets.delete(key);
      }
    }
  }

  private createBlockedDecision(
    limit: number,
    remainingMs: number,
  ): ObservatoryRateLimitDecision {
    const retryAfterSeconds = this.toSeconds(remainingMs);

    return {
      allowed: false,
      limit,
      remaining: 0,
      resetAfterSeconds: retryAfterSeconds,
      retryAfterSeconds,
    };
  }

  private toSeconds(milliseconds: number): number {
    return Math.max(1, Math.ceil(milliseconds / 1_000));
  }
}
