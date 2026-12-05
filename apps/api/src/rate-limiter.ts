export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  maxEntries?: number;
  now?: () => number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

interface WindowEntry {
  count: number;
  resetAt: number;
}

export interface RateLimiter {
  check(key: string): RateLimitResult;
  clear(): void;
  size(): number;
}

export function createRateLimiter(
  options: RateLimiterOptions,
): RateLimiter {
  const {
    windowMs,
    maxRequests,
    maxEntries = 5_000,
    now = Date.now,
  } = options;

  if (!Number.isSafeInteger(windowMs) || windowMs <= 0) {
    throw new Error("windowMs must be a positive safe integer.");
  }

  if (!Number.isSafeInteger(maxRequests) || maxRequests <= 0) {
    throw new Error("maxRequests must be a positive safe integer.");
  }

  if (!Number.isSafeInteger(maxEntries) || maxEntries <= 0) {
    throw new Error("maxEntries must be a positive safe integer.");
  }

  const entries = new Map<string, WindowEntry>();

  function pruneExpired(currentTime: number): void {
    for (const [key, entry] of entries) {
      if (entry.resetAt <= currentTime) {
        entries.delete(key);
      }
    }
  }

  function makeResult(
    allowed: boolean,
    count: number,
    resetAt: number,
    currentTime: number,
  ): RateLimitResult {
    return {
      allowed,
      limit: maxRequests,
      remaining: Math.max(0, maxRequests - count),
      resetAt,
      retryAfterSeconds: allowed
        ? 0
        : Math.max(1, Math.ceil((resetAt - currentTime) / 1000)),
    };
  }

  return {
    check(key: string): RateLimitResult {
      if (
        typeof key !== "string" ||
        key.trim().length === 0 ||
        key.length > 256
      ) {
        throw new Error(
          "Rate-limit key must contain 1–256 characters.",
        );
      }

      const currentTime = now();

      if (!Number.isFinite(currentTime)) {
        throw new Error(
          "Rate-limiter clock returned an invalid time.",
        );
      }

      pruneExpired(currentTime);

      const existing = entries.get(key);

      if (existing && existing.resetAt > currentTime) {
        if (existing.count >= maxRequests) {
          return makeResult(
            false,
            existing.count,
            existing.resetAt,
            currentTime,
          );
        }

        existing.count += 1;

        return makeResult(
          true,
          existing.count,
          existing.resetAt,
          currentTime,
        );
      }

      if (entries.size >= maxEntries) {
        let earliestResetAt = Number.POSITIVE_INFINITY;

        for (const entry of entries.values()) {
          earliestResetAt = Math.min(
            earliestResetAt,
            entry.resetAt,
          );
        }

        return makeResult(
          false,
          maxRequests,
          Number.isFinite(earliestResetAt)
            ? earliestResetAt
            : currentTime + windowMs,
          currentTime,
        );
      }

      const resetAt = currentTime + windowMs;

      entries.set(key, {
        count: 1,
        resetAt,
      });

      return makeResult(
        true,
        1,
        resetAt,
        currentTime,
      );
    },

    clear(): void {
      entries.clear();
    },

    size(): number {
      return entries.size;
    },
  };
}