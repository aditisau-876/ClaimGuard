
export interface ObservatoryMetricsSnapshot {
  startedAt: number;
  uptimeMs: number;
  totalRequests: number;
  activeRequests: number;
  totalDurationMs: number;
  averageDurationMs: number;
  methods: Readonly<Record<string, number>>;
  statusCodes: Readonly<Record<string, number>>;
}

export interface ObservatoryMetricsOptions {
  clock?: () => number;
}

export interface ObservatoryMetrics {
  beginRequest(
    method: string | undefined,
  ): (statusCode: number) => void;

  snapshot(): ObservatoryMetricsSnapshot;
}

function readClock(clock: () => number): number {
  const value = clock();

  if (!Number.isFinite(value) || value < 0) {
    throw new Error("The metrics clock returned an invalid timestamp.");
  }

  return value;
}

function normalizeMethod(method: string | undefined): string {
  const normalized = method?.trim().toUpperCase();

  if (!normalized || !/^[A-Z-]{1,32}$/.test(normalized)) {
    return "UNKNOWN";
  }

  return normalized;
}

function normalizeStatusCode(statusCode: number): string {
  if (
    !Number.isInteger(statusCode) ||
    statusCode < 100 ||
    statusCode > 599
  ) {
    return "UNKNOWN";
  }

  return String(statusCode);
}

function createCounterSnapshot(
  counters: Map<string, number>,
): Readonly<Record<string, number>> {
  return Object.freeze(
    Object.fromEntries(
      [...counters.entries()].sort(([a], [b]) =>
        a.localeCompare(b),
      ),
    ),
  );
}

export function createObservatoryMetrics(
  options: ObservatoryMetricsOptions = {},
): ObservatoryMetrics {
  const clock = options.clock ?? Date.now;

  const startedAt = readClock(clock);

  let totalRequests = 0;
  let activeRequests = 0;
  let totalDurationMs = 0;

  const methods = new Map<string, number>();
  const statusCodes = new Map<string, number>();

  function beginRequest(
    method: string | undefined,
  ): (statusCode: number) => void {
    const normalizedMethod = normalizeMethod(method);
    const requestStartedAt = readClock(clock);

    activeRequests += 1;

    let completed = false;

    return (statusCode: number): void => {
      if (completed) {
        return;
      }

      completed = true;

      const requestFinishedAt = readClock(clock);

      const durationMs = Math.max(
        0,
        requestFinishedAt - requestStartedAt,
      );

      activeRequests = Math.max(0, activeRequests - 1);
      totalRequests += 1;
      totalDurationMs += durationMs;

      const normalizedStatus = normalizeStatusCode(statusCode);

      methods.set(
        normalizedMethod,
        (methods.get(normalizedMethod) ?? 0) + 1,
      );

      statusCodes.set(
        normalizedStatus,
        (statusCodes.get(normalizedStatus) ?? 0) + 1,
      );
    };
  }

  function snapshot(): ObservatoryMetricsSnapshot {
    const currentTime = readClock(clock);

    return Object.freeze({
      startedAt,
      uptimeMs: Math.max(0, currentTime - startedAt),
      totalRequests,
      activeRequests,
      totalDurationMs,
      averageDurationMs:
        totalRequests === 0
          ? 0
          : totalDurationMs / totalRequests,
      methods: createCounterSnapshot(methods),
      statusCodes: createCounterSnapshot(statusCodes),
    });
  }

  return Object.freeze({
    beginRequest,
    snapshot,
  });
}
