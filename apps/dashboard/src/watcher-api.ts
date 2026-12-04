
export type WatcherQueueStatus = "pending" | "delivered" | "dead";

export interface WatcherAlert {
  id: string;
  type: string;
  balanceId: string;
  createdAt: string;
  message: string;
  claimant?: string;
  deadlineAt?: string;
}

export interface WatcherQueueItem {
  id: string;
  alert: WatcherAlert;
  status: WatcherQueueStatus;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  nextAttemptAt: string;
  lastError: string | null;
}

export interface WatcherQueueStats {
  total: number;
  pending: number;
  ready: number;
  scheduled: number;
  delivered: number;
  dead: number;
}

export interface WatcherBalanceState {
  balanceId: string;
  label?: string;
  status: "tracked" | "not-found" | "error";
  claimability: "claimable" | "not-currently-claimable" | "unknown";
  lastCheckedAt: string;
  asset?: string;
  amount?: string;
  activeClaimants: string[];
  nextDeadlineAt: string | null;
  relativeTimeUnknown: boolean;
  error?: string;
}

export interface WatcherTarget {
  balanceId: string;
  label?: string;
  createdAt?: string;
  alertBeforeSeconds?: number;
}

export interface AddWatcherTargetInput {
  balanceId: string;
  label?: string;
  createdAt?: string;
  alertBeforeSeconds?: number;
}

export interface WatcherStatus {
  scheduler: {
    started: boolean;
    running: boolean;
    intervalMs: number;
    lastRunAt: string | null;
    lastError: string | null;
  };
  lastRunResult: {
    cycle: {
      checked: number;
      notFound: number;
      failed: number;
      alerts: WatcherAlert[];
      snapshot: {
        states: WatcherBalanceState[];
        updatedAt: string;
      };
    };
    delivery: {
      inspected: number;
      delivered: number;
      rescheduled: number;
      dead: number;
      failures: Array<{
        deliveryId: string;
        error: string;
      }>;
    };
  } | null;
  targetCount: number;
}

export class WatcherApiError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = "WatcherApiError";
  }
}

async function request<T>(
  endpoint: string,
  token: string,
  init?: RequestInit,
): Promise<T> {
  let response: Response;

  try {
    response = await fetch(`/api/watcher${endpoint}`, {
      ...init,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        ...(init?.body
          ? { "Content-Type": "application/json" }
          : {}),
        ...init?.headers,
      },
    });
  } catch {
    throw new WatcherApiError(
      "Cannot connect to the ClaimGuard Watcher Operator API.",
      0,
    );
  }

  const payload: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    let message = `Watcher request failed with HTTP ${response.status}.`;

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

    throw new WatcherApiError(message, response.status);
  }

  return payload as T;
}

export const watcherApi = {
  getStatus(token: string) {
    return request<{ status: WatcherStatus }>(
      "/status",
      token,
    );
  },

  getQueueStats(token: string) {
    return request<{ stats: WatcherQueueStats }>(
      "/queue/stats",
      token,
    );
  },

  getQueue(token: string) {
    return request<{
      total: number;
      limit: number;
      offset: number;
      items: WatcherQueueItem[];
    }>("/queue?limit=50&offset=0", token);
  },

  getTargets(token: string) {
    return request<{ targets: WatcherTarget[] }>(
      "/targets",
      token,
    );
  },

  addTarget(token: string, input: AddWatcherTargetInput) {
    return request<{ target: WatcherTarget }>(
      "/targets",
      token,
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    );
  },

  removeTarget(token: string, balanceId: string) {
    return request<{ removed: boolean }>(
      `/targets/${encodeURIComponent(balanceId)}`,
      token,
      { method: "DELETE" },
    );
  },

  runNow(token: string) {
    return request<{ result: WatcherStatus["lastRunResult"] }>(
      "/run",
      token,
      { method: "POST" },
    );
  },

  retryDelivery(token: string, deliveryId: string) {
    return request<{ item: WatcherQueueItem }>(
      `/queue/${encodeURIComponent(deliveryId)}/retry`,
      token,
      { method: "POST" },
    );
  },
};
