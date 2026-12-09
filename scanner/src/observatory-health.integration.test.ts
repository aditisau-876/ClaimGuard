
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type {
  ObservatoryApi,
} from "./observatory-api.js";

import {
  createObservatoryHttpServer,
} from "./observatory-http-server.js";

function createApiMock(
  overrides: Partial<ObservatoryApi> = {},
): ObservatoryApi {
  return {
    getOverview: vi.fn().mockResolvedValue({
      status: "idle",
      historyCount: 0,
    }),

    getSnapshot: vi.fn().mockResolvedValue({
      status: "idle",
      history: [],
    }),

    getHistory: vi.fn().mockResolvedValue([]),

    getResults: vi.fn().mockResolvedValue([]),

    startScan: vi.fn().mockResolvedValue({
      id: "test-scan",
      status: "completed",
    }),

    ...overrides,
  } as unknown as ObservatoryApi;
}

describe("Observatory health endpoints", () => {
  let stopServer: (() => Promise<void>) | undefined;
  let baseUrl = "";

  async function startTestServer(
    api: ObservatoryApi,
  ): Promise<void> {
    const instance = createObservatoryHttpServer(api, {
      host: "127.0.0.1",
      port: 0,
    });

    const address = await instance.start();

    baseUrl = `http://127.0.0.1:${address.port}`;
    stopServer = () => instance.stop();
  }

  afterEach(async () => {
    await stopServer?.();
    stopServer = undefined;
  });

  it("reports liveness without accessing the API store", async () => {
    const api = createApiMock();

    await startTestServer(api);

    const response = await fetch(
      `${baseUrl}/health/live`,
    );

    expect(response.status).toBe(200);

    expect(await response.json()).toEqual({
      status: "alive",
    });

    expect(api.getOverview).not.toHaveBeenCalled();
  });

  it("reports readiness when the API store is accessible", async () => {
    const api = createApiMock();

    await startTestServer(api);

    const response = await fetch(
      `${baseUrl}/health/ready`,
    );

    expect(response.status).toBe(200);

    expect(await response.json()).toEqual({
      status: "ready",
    });

    expect(api.getOverview).toHaveBeenCalledTimes(1);
  });

  it("reports unavailable when the API store fails", async () => {
    const api = createApiMock({
      getOverview: vi.fn().mockRejectedValue(
        new Error("Private database failure"),
      ),
    });

    await startTestServer(api);

    const response = await fetch(
      `${baseUrl}/health/ready`,
    );

    expect(response.status).toBe(503);

    const payload = (await response.json()) as {
  status?: string;
  message?: string;
  error?: {
    message?: string;
  };
};

    expect(payload.message).toBe(
  "Observatory dependencies are not ready.",
);

    expect(payload.message).not.toContain(
  "Private database failure",
);
  });

  it("does not expose internal dependency errors", async () => {
    const api = createApiMock({
      getOverview: vi.fn().mockRejectedValue(
        new Error("C:\\private\\secrets\\database.json"),
      ),
    });

    await startTestServer(api);

    const response = await fetch(
      `${baseUrl}/health/ready`,
    );

    const payload = (await response.json()) as {
  status?: string;
  message?: string;
  error?: {
    message?: string;
  };
};

    expect(payload.message).toBe(
  "Observatory dependencies are not ready.",
);

expect(payload.message).not.toContain("private");
expect(payload.message).not.toContain("database.json");
  });

  it("includes security headers on health responses", async () => {
    const api = createApiMock();

    await startTestServer(api);

    const response = await fetch(
      `${baseUrl}/health/live`,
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

  it("rejects unsupported methods on health routes", async () => {
    const api = createApiMock();

    await startTestServer(api);

    const response = await fetch(
      `${baseUrl}/health/live`,
      {
        method: "POST",
      },
    );

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET");
  });

  it("keeps liveness independent from readiness failures", async () => {
    const api = createApiMock({
      getOverview: vi.fn().mockRejectedValue(
        new Error("Store unavailable"),
      ),
    });

    await startTestServer(api);

    const readiness = await fetch(
      `${baseUrl}/health/ready`,
    );

    const liveness = await fetch(
      `${baseUrl}/health/live`,
    );

    expect(readiness.status).toBe(503);
    expect(liveness.status).toBe(200);
  });
});
