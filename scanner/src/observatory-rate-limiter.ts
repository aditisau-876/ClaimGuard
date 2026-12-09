
export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  resetAt: number;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export interface ObservatoryRateLimiterOptions {
  maxEntries?: number;
}

export class ObservatoryRateLimiter {
  private readonly buckets = new Map<string, RateLimitBucket>();
  private readonly maxEntries: number;

  constructor(options: ObservatoryRateLimiterOptions = {}) {
    this.maxEntries = options.maxEntries ?? 1000;

    if (
      !Number.isSafeInteger(this.maxEntries) ||
      this.maxEntries < 1
    ) {
      throw new Error(
        "Rate limiter maxEntries must be a positive safe integer.",
      );
    }
  }

  consume(
    key: string,
    limit: number,
    windowMs: number,
    now = Date.now(),
  ): RateLimitDecision {
    if (typeof key !== "string" || key.trim().length === 0) {
      throw new Error("A rate limit key is required.");
    }

    if (!Number.isSafeInteger(limit) || limit < 1) {
      throw new Error("Rate limit must be a positive safe integer.");
    }

    if (!Number.isSafeInteger(windowMs) || windowMs < 1) {
      throw new Error("Rate limit window must be a positive safe integer.");
    }

    if (!Number.isSafeInteger(now) || now < 0) {
      throw new Error("Rate limiter time must be a non-negative safe integer.");
    }

    for (const [bucketKey, bucket] of this.buckets) {
      if (bucket.resetAt <= now) {
        this.buckets.delete(bucketKey);
      }
    }

    let bucket = this.buckets.get(key);

    if (bucket === undefined) {
      if (this.buckets.size >= this.maxEntries) {
        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: Math.max(
            1,
            Math.ceil(windowMs / 1000),
          ),
          resetAt: now + windowMs,
        };
      }

      bucket = {
        count: 0,
        resetAt: now + windowMs,
      };

      this.buckets.set(key, bucket);
    }

    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((bucket.resetAt - now) / 1000),
    );

    if (bucket.count >= limit) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
        resetAt: bucket.resetAt,
      };
    }

    bucket.count += 1;

    return {
      allowed: true,
      remaining: Math.max(0, limit - bucket.count),
      retryAfterSeconds,
      resetAt: bucket.resetAt,
    };
  }

  get size(): number {
    return this.buckets.size;
  }
}
