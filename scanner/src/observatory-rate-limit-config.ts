
export interface ObservatoryRateLimitConfig {
  readRequestsPerMinute: number;
  writeRequestsPerMinute: number;
  maxEntries: number;
}

export type ObservatoryRateLimitConfigInput =
  Partial<ObservatoryRateLimitConfig>;

export const DEFAULT_OBSERVATORY_RATE_LIMITS: ObservatoryRateLimitConfig =
  Object.freeze({
    readRequestsPerMinute: 120,
    writeRequestsPerMinute: 10,
    maxEntries: 1000,
  });

function validateLimit(
  name: string,
  value: number,
  maximum: number,
): void {
  if (
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > maximum
  ) {
    throw new Error(
      `${name} must be a positive safe integer no greater than ${maximum}.`,
    );
  }
}

export function resolveObservatoryRateLimitConfig(
  input: ObservatoryRateLimitConfigInput = {},
): ObservatoryRateLimitConfig {
  if (
    input === null ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    throw new Error("Rate limit configuration must be an object.");
  }

  const allowedKeys = new Set([
    "readRequestsPerMinute",
    "writeRequestsPerMinute",
    "maxEntries",
  ]);

  for (const key of Object.keys(input)) {
    if (!allowedKeys.has(key)) {
      throw new Error(`Unsupported rate limit option: ${key}.`);
    }
  }

  const config: ObservatoryRateLimitConfig = {
    readRequestsPerMinute:
      input.readRequestsPerMinute ??
      DEFAULT_OBSERVATORY_RATE_LIMITS.readRequestsPerMinute,

    writeRequestsPerMinute:
      input.writeRequestsPerMinute ??
      DEFAULT_OBSERVATORY_RATE_LIMITS.writeRequestsPerMinute,

    maxEntries:
      input.maxEntries ??
      DEFAULT_OBSERVATORY_RATE_LIMITS.maxEntries,
  };

  validateLimit(
    "readRequestsPerMinute",
    config.readRequestsPerMinute,
    100_000,
  );

  validateLimit(
    "writeRequestsPerMinute",
    config.writeRequestsPerMinute,
    100_000,
  );

  validateLimit(
    "maxEntries",
    config.maxEntries,
    100_000,
  );

  return Object.freeze(config);
}
