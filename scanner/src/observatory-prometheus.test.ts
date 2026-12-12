
import {
  describe,
  expect,
  it,
} from "vitest";

import {
  formatObservatoryPrometheusMetrics,
} from "./observatory-prometheus.js";

import type {
  ObservatoryMetricsSnapshot,
} from "./observatory-metrics.js";

function createSnapshot(
  overrides: Partial<ObservatoryMetricsSnapshot> = {},
): ObservatoryMetricsSnapshot {
  return {
    startedAt: 1_000,
    uptimeMs: 5_000,
    totalRequests: 10,
    activeRequests: 2,
    totalDurationMs: 1_500,
    averageDurationMs: 150,
    methods: {
      GET: 7,
      POST: 3,
    },
    statusCodes: {
      "200": 8,
      "404": 2,
    },
    ...overrides,
  };
}

describe("Observatory Prometheus metrics", () => {
  it("exports uptime", () => {
    const result = formatObservatoryPrometheusMetrics(
      createSnapshot(),
    );

    expect(result).toContain(
      "claimguard_observatory_uptime_ms 5000",
    );
  });

  it("exports total requests", () => {
    const result = formatObservatoryPrometheusMetrics(
      createSnapshot(),
    );

    expect(result).toContain(
      "claimguard_observatory_requests_total 10",
    );
  });

  it("exports active requests", () => {
    const result = formatObservatoryPrometheusMetrics(
      createSnapshot(),
    );

    expect(result).toContain(
      "claimguard_observatory_requests_active 2",
    );
  });

  it("exports total request duration", () => {
    const result = formatObservatoryPrometheusMetrics(
      createSnapshot(),
    );

    expect(result).toContain(
      "claimguard_observatory_request_duration_ms_total 1500",
    );
  });

  it("exports average request duration", () => {
    const result = formatObservatoryPrometheusMetrics(
      createSnapshot(),
    );

    expect(result).toContain(
      "claimguard_observatory_request_duration_ms_average 150",
    );
  });

  it("exports method counters", () => {
    const result = formatObservatoryPrometheusMetrics(
      createSnapshot(),
    );

    expect(result).toContain(
      'claimguard_observatory_requests_by_method_total{method="GET"} 7',
    );

    expect(result).toContain(
      'claimguard_observatory_requests_by_method_total{method="POST"} 3',
    );
  });

  it("exports status-code counters", () => {
    const result = formatObservatoryPrometheusMetrics(
      createSnapshot(),
    );

    expect(result).toContain(
      'claimguard_observatory_responses_by_status_total{status="200"} 8',
    );

    expect(result).toContain(
      'claimguard_observatory_responses_by_status_total{status="404"} 2',
    );
  });

  it("escapes label values", () => {
    const result = formatObservatoryPrometheusMetrics(
      createSnapshot({
        methods: {
          'GET"\\\nTEST': 1,
        },
      }),
    );

    expect(result).toContain(
      'method="GET\\"\\\\\\nTEST"',
    );
  });

  it("returns deterministic output", () => {
    const first = formatObservatoryPrometheusMetrics(
      createSnapshot({
        methods: {
          POST: 2,
          GET: 5,
        },
      }),
    );

    const second = formatObservatoryPrometheusMetrics(
      createSnapshot({
        methods: {
          GET: 5,
          POST: 2,
        },
      }),
    );

    expect(first).toBe(second);
  });

  it("ends output with a newline", () => {
    const result = formatObservatoryPrometheusMetrics(
      createSnapshot(),
    );

    expect(result.endsWith("\n")).toBe(true);
  });

  it("supports empty counters", () => {
    const result = formatObservatoryPrometheusMetrics(
      createSnapshot({
        totalRequests: 0,
        activeRequests: 0,
        totalDurationMs: 0,
        averageDurationMs: 0,
        methods: {},
        statusCodes: {},
      }),
    );

    expect(result).toContain(
      "claimguard_observatory_requests_total 0",
    );

    expect(result).not.toContain(
      '{method="',
    );
  });

  it("rejects non-finite metric values", () => {
    expect(() =>
      formatObservatoryPrometheusMetrics(
        createSnapshot({
          uptimeMs: Number.NaN,
        }),
      ),
    ).toThrow("must have a finite value");
  });

  it("rejects invalid label counters", () => {
    expect(() =>
      formatObservatoryPrometheusMetrics(
        createSnapshot({
          methods: {
            GET: -1,
          },
        }),
      ),
    ).toThrow("invalid counter");
  });
});
