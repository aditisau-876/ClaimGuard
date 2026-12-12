const API_BASE_URL = (
  import.meta.env.VITE_OBSERVATORY_API_URL ?? ""
).replace(/\/+$/, "");

export type RiskSeverity =
  | "critical"
  | "high"
  | "medium"
  | "low"
  | "info";

export type ObservatoryStatus =
  | "idle"
  | "running"
  | "completed"
  | "failed";

export interface RiskEvidence {
  label: string;
  value: string;
}

export interface RiskFinding {
  ruleId: string;
  severity: RiskSeverity;
  title: string;
  description: string;
  explanation?: string;
  whyItMatters?: string;
  recommendation?: string;
  evidence?: RiskEvidence[];
  source?: "static" | "live";
  operationIndex?: number;
  claimant?: string;
}

export interface ScanResultRecord {
  scanId: string;
  scannedAt: string;
  balanceId: string;
  asset: string;
  amount: string;
  findings: RiskFinding[];
}

export interface RiskStatistics {
  scanned: number;
  critical: number;
  high: number;
  medium: number;
  low: number;
  info: number;
  balancesWithFindings: number;
}

export interface ObservatoryScanRecord {
  id: string;
  status: Exclude<ObservatoryStatus, "idle">;
  startedAt: string;
  finishedAt: string | null;
  scannedThisRun: number;
  completed: boolean;
  stoppedBecauseOfLimit: boolean;
  statistics: RiskStatistics;
  error?: string;
}

export interface ObservatoryScanMetricsSnapshot {
  totalScans: number;
  activeScans: number;
  completedScans: number;
  failedScans: number;
  totalRecordsProcessed: number;
  totalDurationMs: number;
  averageDurationMs: number;
  lastStartedAt: number | null;
  lastFinishedAt: number | null;
}

export interface ObservatoryOverview {
  status: ObservatoryStatus;
  lastStartedAt: string | null;
  lastCompletedAt: string | null;
  latestScan: ObservatoryScanRecord | null;
  statistics: RiskStatistics;
  historyCount: number;
  updatedAt: string;
  scanMetrics?: ObservatoryScanMetricsSnapshot;
}

export interface ObservatorySnapshot {
  version: 1;
  status: ObservatoryStatus;
  lastStartedAt: string | null;
  lastCompletedAt: string | null;
  latestScan: ObservatoryScanRecord | null;
  history: ObservatoryScanRecord[];
  updatedAt: string;
}

export interface ResultQuery {
  scanId?: string;
  severity?: RiskSeverity;
  ruleId?: string;
  limit?: number;
  offset?: number;
}

export interface StartScanRequest {
  checkpointPath: string;
  pageLimit: number;
  maxRecords?: number;
  requestDelayMs: number;
  resume: boolean;
}

export class ObservatoryApiError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = "ObservatoryApiError";
  }
}

async function request<T>(
  endpoint: string,
  init?: RequestInit,
): Promise<T> {
  let response: Response;

  try {
    response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...init,
      headers: {
        Accept: "application/json",
        ...(init?.body
          ? { "Content-Type": "application/json" }
          : {}),
        ...init?.headers,
      },
    });
  } catch {
    throw new ObservatoryApiError(
      `Cannot connect to the Observatory API at ${API_BASE_URL}.`,
      0,
    );
  }

  const payload: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    let message = `Request failed with status ${response.status}.`;

    if (
      typeof payload === "object" &&
      payload !== null &&
      "error" in payload
    ) {
      const error = payload.error;

      if (
        typeof error === "object" &&
        error !== null &&
        "message" in error &&
        typeof error.message === "string"
      ) {
        message = error.message;
      }
    }

    throw new ObservatoryApiError(
      message,
      response.status,
    );
  }

  return payload as T;
}

export const observatoryApi = {
  getOverview(): Promise<ObservatoryOverview> {
    return request("/api/observatory/overview");
  },

  getSnapshot(): Promise<ObservatorySnapshot> {
    return request("/api/observatory/snapshot");
  },

  getHistory(): Promise<ObservatoryScanRecord[]> {
    return request("/api/observatory/history");
  },

  getResults(
    query: ResultQuery = {},
  ): Promise<ScanResultRecord[]> {
    const params = new URLSearchParams();

    if (query.scanId) {
      params.set("scanId", query.scanId);
    }

    if (query.severity) {
      params.set("severity", query.severity);
    }

    if (query.ruleId) {
      params.set("ruleId", query.ruleId);
    }

    if (query.limit !== undefined) {
      params.set("limit", String(query.limit));
    }

    if (query.offset !== undefined) {
      params.set("offset", String(query.offset));
    }

    const suffix = params.size > 0
      ? `?${params.toString()}`
      : "";

    return request(`/api/observatory/results${suffix}`);
  },

  startScan(
    options: StartScanRequest,
  ): Promise<ObservatoryScanRecord> {
    return request("/api/observatory/scans", {
      method: "POST",
      body: JSON.stringify(options),
    });
  },
};
