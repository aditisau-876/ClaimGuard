
import type {
  ObservatoryMetricsSnapshot,
} from "./observatory-metrics.js";

function escapeLabelValue(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n");
}

function formatMetric(
  name: string,
  value: number,
): string {
  if (!Number.isFinite(value)) {
    throw new Error(
      `Prometheus metric "${name}" must have a finite value.`,
    );
  }

  return `${name} ${value}`;
}

function formatLabelMetric(
  name: string,
  labelName: string,
  counters: Readonly<Record<string, number>>,
): string[] {
  return Object.entries(counters)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([label, value]) => {
      if (!Number.isFinite(value) || value < 0) {
        throw new Error(
          `Prometheus metric "${name}" contains an invalid counter.`,
        );
      }

      return (
        `${name}{${labelName}="${escapeLabelValue(label)}"} ${value}`
      );
    });
}

export function formatObservatoryPrometheusMetrics(
  snapshot: ObservatoryMetricsSnapshot,
): string {
  const lines: string[] = [];

  lines.push(
    "# HELP claimguard_observatory_uptime_ms Server uptime in milliseconds.",
    "# TYPE claimguard_observatory_uptime_ms gauge",
    formatMetric(
      "claimguard_observatory_uptime_ms",
      snapshot.uptimeMs,
    ),
  );

  lines.push(
    "# HELP claimguard_observatory_requests_total Total completed HTTP requests.",
    "# TYPE claimguard_observatory_requests_total counter",
    formatMetric(
      "claimguard_observatory_requests_total",
      snapshot.totalRequests,
    ),
  );

  lines.push(
    "# HELP claimguard_observatory_requests_active Active HTTP requests.",
    "# TYPE claimguard_observatory_requests_active gauge",
    formatMetric(
      "claimguard_observatory_requests_active",
      snapshot.activeRequests,
    ),
  );

  lines.push(
    "# HELP claimguard_observatory_request_duration_ms_total Total completed request duration in milliseconds.",
    "# TYPE claimguard_observatory_request_duration_ms_total counter",
    formatMetric(
      "claimguard_observatory_request_duration_ms_total",
      snapshot.totalDurationMs,
    ),
  );

  lines.push(
    "# HELP claimguard_observatory_request_duration_ms_average Average completed request duration in milliseconds.",
    "# TYPE claimguard_observatory_request_duration_ms_average gauge",
    formatMetric(
      "claimguard_observatory_request_duration_ms_average",
      snapshot.averageDurationMs,
    ),
  );

  lines.push(
    "# HELP claimguard_observatory_requests_by_method_total Completed requests grouped by HTTP method.",
    "# TYPE claimguard_observatory_requests_by_method_total counter",
  );

  lines.push(
    ...formatLabelMetric(
      "claimguard_observatory_requests_by_method_total",
      "method",
      snapshot.methods,
    ),
  );

  lines.push(
    "# HELP claimguard_observatory_responses_by_status_total Completed responses grouped by HTTP status code.",
    "# TYPE claimguard_observatory_responses_by_status_total counter",
  );

  lines.push(
    ...formatLabelMetric(
      "claimguard_observatory_responses_by_status_total",
      "status",
      snapshot.statusCodes,
    ),
  );

  return `${lines.join("\n")}\n`;
}
