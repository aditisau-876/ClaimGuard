
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  createWatcherOperatorHttpServer,
} from "./operator-http-server.js";

import type {
  DeliveryQueueItem,
  DeliveryQueueStats,
} from "./delivery-queue-types.js";

import type {
  WatchAlert,
} from "./types.js";

const OPERATOR_TOKEN =
  "claimguard-test-operator-token-0123456789";

const sampleAlert = {
  id: "alert-1",
  type: "check-failed",
  balanceId: "balance-123",
  createdAt: "2026-12-04T10:00:00.000Z",
  message: "A monitoring check failed.",
} as WatchAlert;

const sampleItem: DeliveryQueueItem = {
  id: "delivery-123",
  alert: sampleAlert,
  status: "dead",
  attempts: 3,
  createdAt: "2026-12-04T10:00:00.000Z",
  updatedAt: "2026-12-04T10:05:00.000Z",
  nextAttemptAt: "2026-12-04T10:05:00.000Z",
  lastError: "Delivery failed.",
};

const sampleStats: DeliveryQueueStats = {
  total: 1,
  pending: 0,
  ready: 0,
  scheduled: 0,
  delivered: 0,
  dead: 1,
};

describe("Watcher Operator HTTP API", () => {
  let baseUrl: string;
  let server: ReturnType<typeof createWatcherOperatorHttpServer>;

  const getQueueItems = vi.fn<() => Promise<DeliveryQueueItem[]>>();
  const getQueueStats = vi.fn<() => Promise<DeliveryQueueStats>>();
  const retryDeadDelivery = vi.fn<
    (id: string) => Promise<DeliveryQueueItem>
  >();

  const runNow = vi.fn<() => Promise<unknown>>();

  beforeEach(async () => {
    getQueueItems.mockResolvedValue([sampleItem]);
    getQueueStats.mockResolvedValue(sampleStats);
    retryDeadDelivery.mockResolvedValue({
      ...sampleItem,
      status: "pending",
      attempts: 0,
      lastError: null,
    });

    runNow.mockResolvedValue({
      cycle: {
        checked: 1,
        notFound: 0,
        failed: 0,
        alerts: [],
        snapshot: {
          version: 1,
          updatedAt: "2026-12-04T10:00:00.000Z",
          states: [],
          alerts: [],
          emittedAlertKeys: [],
        },
      },
      delivery: {
        inspected: 0,
        delivered: 0,
        rescheduled: 0,
        dead: 0,
        failures: [],
      },
    });

    server = createWatcherOperatorHttpServer(
      {
        getQueueItems,
        getQueueStats,
        retryDeadDelivery,
      } as never,
      {
        status: {
          scheduler: {
            started: true,
            running: false,
            intervalMs: 30_000,
            lastRunAt: null,
            lastError: null,
          },
          lastRunResult: null,
          targetCount: 1,
        },
        runNow,
      } as never,
      {
        port: 0,
        host: "127.0.0.1",
        operatorToken: OPERATOR_TOKEN,
      },
    );

    const address = await server.start();
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    await server.stop();

    vi.clearAllMocks();
  });

  function authorizedHeaders(): HeadersInit {
    return {
      Authorization: `Bearer ${OPERATOR_TOKEN}`,
    };
  }

  it("rejects requests without an operator token", async () => {
    const response = await fetch(
      `${baseUrl}/api/watcher/status`,
    );

    expect(response.status).toBe(401);
  });

  it("rejects an invalid operator token", async () => {
    const response = await fetch(
      `${baseUrl}/api/watcher/status`,
      {
        headers: {
          Authorization: "Bearer invalid-token",
        },
      },
    );

    expect(response.status).toBe(401);
  });

  it("returns watcher scheduler status", async () => {
    const response = await fetch(
      `${baseUrl}/api/watcher/status`,
      {
        headers: authorizedHeaders(),
      },
    );

    expect(response.status).toBe(200);

    const payload = await response.json() as {
      status: {
        targetCount: number;
        scheduler: {
          started: boolean;
        };
      };
    };

    expect(payload.status.targetCount).toBe(1);
    expect(payload.status.scheduler.started).toBe(true);
  });

  it("returns queue statistics", async () => {
    const response = await fetch(
      `${baseUrl}/api/watcher/queue/stats`,
      {
        headers: authorizedHeaders(),
      },
    );

    expect(response.status).toBe(200);

    const payload = await response.json() as {
      stats: DeliveryQueueStats;
    };

    expect(payload.stats.dead).toBe(1);
    expect(getQueueStats).toHaveBeenCalledTimes(1);
  });

  it("returns paginated queue items", async () => {
    const response = await fetch(
      `${baseUrl}/api/watcher/queue?limit=10&offset=0`,
      {
        headers: authorizedHeaders(),
      },
    );

    expect(response.status).toBe(200);

    const payload = await response.json() as {
      total: number;
      items: DeliveryQueueItem[];
    };

    expect(payload.total).toBe(1);
    expect(payload.items[0]?.id).toBe("delivery-123");
  });

  it("filters queue items by status", async () => {
    const response = await fetch(
      `${baseUrl}/api/watcher/queue?status=dead`,
      {
        headers: authorizedHeaders(),
      },
    );

    expect(response.status).toBe(200);

    const payload = await response.json() as {
      items: DeliveryQueueItem[];
    };

    expect(payload.items).toHaveLength(1);
    expect(payload.items[0]?.status).toBe("dead");
  });

  it("rejects invalid queue filters", async () => {
    const response = await fetch(
      `${baseUrl}/api/watcher/queue?status=unknown`,
      {
        headers: authorizedHeaders(),
      },
    );

    expect(response.status).toBe(400);
  });

  it("rejects invalid pagination values", async () => {
    const response = await fetch(
      `${baseUrl}/api/watcher/queue?limit=5000`,
      {
        headers: authorizedHeaders(),
      },
    );

    expect(response.status).toBe(400);
  });

  it("manually retries a dead-letter item", async () => {
    const response = await fetch(
      `${baseUrl}/api/watcher/queue/delivery-123/retry`,
      {
        method: "POST",
        headers: authorizedHeaders(),
      },
    );

    expect(response.status).toBe(200);

    const payload = await response.json() as {
      item: DeliveryQueueItem;
    };

    expect(payload.item.status).toBe("pending");
    expect(payload.item.attempts).toBe(0);

    expect(retryDeadDelivery).toHaveBeenCalledWith(
      "delivery-123",
    );
  });

  it("triggers a watcher cycle", async () => {
    const response = await fetch(
      `${baseUrl}/api/watcher/run`,
      {
        method: "POST",
        headers: authorizedHeaders(),
      },
    );

    expect(response.status).toBe(200);
    expect(runNow).toHaveBeenCalledTimes(1);
  });

  it("returns a conflict when the watcher cycle fails", async () => {
    runNow.mockResolvedValueOnce(null);

    const response = await fetch(
      `${baseUrl}/api/watcher/run`,
      {
        method: "POST",
        headers: authorizedHeaders(),
      },
    );

    expect(response.status).toBe(409);
  });

  it("returns 404 for unknown routes", async () => {
    const response = await fetch(
      `${baseUrl}/api/watcher/unknown`,
      {
        headers: authorizedHeaders(),
      },
    );

    expect(response.status).toBe(404);
  });

  it("rejects non-localhost binding", () => {
    expect(() =>
      createWatcherOperatorHttpServer(
        {} as never,
        {} as never,
        {
          host: "0.0.0.0",
          operatorToken: OPERATOR_TOKEN,
        },
      ),
    ).toThrow("must bind to localhost");
  });

  it("requires a sufficiently long operator token", () => {
    expect(() =>
      createWatcherOperatorHttpServer(
        {} as never,
        {} as never,
        {
          operatorToken: "short",
        },
      ),
    ).toThrow("at least 32 characters");
  });
});
