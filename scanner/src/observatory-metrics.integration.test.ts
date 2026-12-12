
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { AddressInfo } from "node:net";

import {
  createObservatoryHttpServer,
} from "./observatory-http-server.js";

import type {
  ObservatoryApi,
} from "./observatory-api.js";

describe("Observatory metrics HTTP integration", () => {
  const runningServers: Array<{
    stop: () => Promise<void>;
  }> = [];

  async function startServer() {
    const api = {
      getOverview: vi.fn(async () => ({
        status: "idle",
      })),
      getSnapshot: vi.fn(async () => ({
        status: "idle",
      })),
      getHistory: vi.fn(async () => []),
      getResults: vi.fn(async () => []),
      startScan: vi.fn(async () => ({
        status: "running",
      })),
    } as unknown as ObservatoryApi;

    const server = createObservatoryHttpServer(api, {
      host: "127.0.0.1",
      port: 0,
    });

    const address = await server.start();

    runningServers.push({
      stop: () => server.stop(),
    });

    return {
      api,
      baseUrl: `http://127.0.0.1:${(address as AddressInfo).port}`,
    };
  }

  afterEach(async () => {
    await Promise.all(
      runningServers.map((server) => server.stop()),
    );

    runningServers.length = 0;
  });

  it("exposes the operational metrics endpoint", async () => {
    const { baseUrl } = await startServer();

    const response = await fetch(
      `${baseUrl}/health/metrics`,
    );

    expect(response.status).toBe(200);

    const payload = await response.json() as {
      startedAt: number;
      uptimeMs: number;
      totalRequests: number;
      activeRequests: number;
      totalDurationMs: number;
      averageDurationMs: number;
      methods: Record<string, number>;
      statusCodes: Record<string, number>;
    };

    expect(payload.startedAt).toEqual(expect.any(Number));
    expect(payload.uptimeMs).toEqual(expect.any(Number));
    expect(payload.totalRequests).toBe(0);
    expect(payload.activeRequests).toBe(1);
    expect(payload.methods).toEqual({});
    expect(payload.statusCodes).toEqual({});
  });

  it("includes previously completed requests in metrics", async () => {
    const { baseUrl } = await startServer();

    const firstResponse = await fetch(
      `${baseUrl}/health/live`,
    );

    expect(firstResponse.status).toBe(200);

    const metricsResponse = await fetch(
      `${baseUrl}/health/metrics`,
    );

    const payload = await metricsResponse.json() as {
      totalRequests: number;
      methods: Record<string, number>;
      statusCodes: Record<string, number>;
    };

    // The metrics endpoint's own request is still active
    // when its snapshot is created.
    expect(payload.totalRequests).toBe(1);
    expect(payload.methods).toEqual({
      GET: 1,
    });
    expect(payload.statusCodes).toEqual({
      "200": 1,
    });
  });

  it("records HTTP error responses", async () => {
    const { baseUrl } = await startServer();

    const response = await fetch(
      `${baseUrl}/unknown-route`,
    );

    expect(response.status).toBe(404);

    const metricsResponse = await fetch(
      `${baseUrl}/health/metrics`,
    );

    const payload = await metricsResponse.json() as {
      totalRequests: number;
      statusCodes: Record<string, number>;
    };

    expect(payload.totalRequests).toBe(1);
    expect(payload.statusCodes).toEqual({
      "404": 1,
    });
  });

  it("keeps metrics independent of Observatory API calls", async () => {
    const { baseUrl, api } = await startServer();

    const response = await fetch(
      `${baseUrl}/health/metrics`,
    );

    expect(response.status).toBe(200);
    expect(api.getOverview).not.toHaveBeenCalled();
    expect(api.getSnapshot).not.toHaveBeenCalled();
  });

  it("returns security headers on the metrics endpoint", async () => {
    const { baseUrl } = await startServer();

    const response = await fetch(
      `${baseUrl}/health/metrics`,
    );

    expect(response.headers.get("cache-control")).toBe(
      "no-store",
    );

    expect(
      response.headers.get("x-content-type-options"),
    ).toBe("nosniff");

    expect(
      response.headers.get("x-frame-options"),
    ).toBe("DENY");
  });

  it("returns a request correlation ID", async () => {
    const { baseUrl } = await startServer();

    const response = await fetch(
      `${baseUrl}/health/metrics`,
      {
        headers: {
          "x-request-id": "metrics-test-123",
        },
      },
    );

    expect(response.headers.get("x-request-id")).toBe(
      "metrics-test-123",
    );
  });

  it("rejects POST requests to the metrics endpoint", async () => {
    const { baseUrl } = await startServer();

    const response = await fetch(
      `${baseUrl}/health/metrics`,
      {
        method: "POST",
      },
    );

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET");
  });
});
