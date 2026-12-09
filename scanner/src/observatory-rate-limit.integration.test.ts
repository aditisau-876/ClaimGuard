
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { ObservatoryApi } from "./observatory-api.js";

import {
  createObservatoryHttpServer,
} from "./observatory-http-server.js";

function createApiMock(): ObservatoryApi {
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
  } as unknown as ObservatoryApi;
}

describe("Observatory HTTP rate limiting", () => {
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

  it("allows requests below the POST rate limit", async () => {
    const api = createApiMock();

    await startTestServer(api);

    const response = await fetch(
      `${baseUrl}/api/observatory/scans`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          checkpointPath: "./data/test-checkpoint.json",
        }),
      },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("ratelimit-limit")).toBe("10");
    expect(response.headers.get("ratelimit-remaining")).toBe("9");
  });

  it("rejects requests after the POST rate limit", async () => {
    const api = createApiMock();

    await startTestServer(api);

    let lastResponse: Response | undefined;

    for (let index = 0; index < 11; index += 1) {
      lastResponse = await fetch(
        `${baseUrl}/api/observatory/scans`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
          },
          body: JSON.stringify({
            checkpointPath: "./data/test-checkpoint.json",
          }),
        },
      );
    }

    expect(lastResponse?.status).toBe(429);
    expect(lastResponse?.headers.get("retry-after")).toBeTruthy();

    const payload = await lastResponse?.json() as {
      error?: { message?: string };
    };

    expect(payload.error?.message).toContain("Too many requests");

    expect(api.startScan).toHaveBeenCalledTimes(10);
  });

  it("does not execute the scan handler for a rate-limited request", async () => {
    const api = createApiMock();

    await startTestServer(api);

    for (let index = 0; index < 11; index += 1) {
      await fetch(`${baseUrl}/api/observatory/scans`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          checkpointPath: "./data/test-checkpoint.json",
        }),
      });
    }

    expect(api.startScan).toHaveBeenCalledTimes(10);
  });

  it("includes security headers in rate-limit responses", async () => {
    const api = createApiMock();

    await startTestServer(api);

    let response: Response | undefined;

    for (let index = 0; index < 11; index += 1) {
      response = await fetch(
        `${baseUrl}/api/observatory/scans`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
          },
          body: JSON.stringify({
            checkpointPath: "./data/test-checkpoint.json",
          }),
        },
      );
    }

    expect(response?.status).toBe(429);

    expect(
      response?.headers.get("x-content-type-options"),
    ).toBe("nosniff");

    expect(
      response?.headers.get("cache-control"),
    ).toBe("no-store");
  });
});
