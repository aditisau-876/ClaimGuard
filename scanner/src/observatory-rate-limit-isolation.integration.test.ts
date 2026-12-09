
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

describe("Observatory rate-limit isolation", () => {
  let stopServer: (() => Promise<void>) | undefined;
  let baseUrl = "";

  async function startTestServer(
    api: ObservatoryApi,
    rateLimit: {
      readRequestsPerMinute?: number;
      writeRequestsPerMinute?: number;
      maxEntries?: number;
    },
  ): Promise<void> {
    const instance = createObservatoryHttpServer(api, {
      host: "127.0.0.1",
      port: 0,
      rateLimit,
    });

    const address = await instance.start();

    baseUrl = `http://127.0.0.1:${address.port}`;
    stopServer = () => instance.stop();
  }

  afterEach(async () => {
    await stopServer?.();
    stopServer = undefined;
  });

  it("enforces the configured GET request limit", async () => {
    const api = createApiMock();

    await startTestServer(api, {
      readRequestsPerMinute: 2,
      writeRequestsPerMinute: 10,
    });

    const first = await fetch(
      `${baseUrl}/api/observatory/overview`,
    );

    const second = await fetch(
      `${baseUrl}/api/observatory/overview`,
    );

    const third = await fetch(
      `${baseUrl}/api/observatory/overview`,
    );

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(third.status).toBe(429);

    expect(
      third.headers.get("ratelimit-limit"),
    ).toBe("2");

    expect(api.getOverview).toHaveBeenCalledTimes(2);
  });

  it("keeps GET and POST limits independent", async () => {
    const api = createApiMock();

    await startTestServer(api, {
      readRequestsPerMinute: 2,
      writeRequestsPerMinute: 2,
    });

    const readOne = await fetch(
      `${baseUrl}/api/observatory/overview`,
    );

    const readTwo = await fetch(
      `${baseUrl}/api/observatory/overview`,
    );

    const writeOne = await fetch(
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

    const writeTwo = await fetch(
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

    expect(readOne.status).toBe(200);
    expect(readTwo.status).toBe(200);
    expect(writeOne.status).toBe(200);
    expect(writeTwo.status).toBe(200);

    expect(
      api.getOverview,
    ).toHaveBeenCalledTimes(2);

    expect(
      api.startScan,
    ).toHaveBeenCalledTimes(2);
  });

  it("uses the configured write limit instead of the default", async () => {
    const api = createApiMock();

    await startTestServer(api, {
      readRequestsPerMinute: 120,
      writeRequestsPerMinute: 1,
    });

    const first = await fetch(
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

    const second = await fetch(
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

    expect(first.status).toBe(200);
    expect(second.status).toBe(429);

    expect(
      second.headers.get("ratelimit-limit"),
    ).toBe("1");

    expect(api.startScan).toHaveBeenCalledTimes(1);
  });

  it("does not trust a spoofed X-Forwarded-For header", async () => {
    const api = createApiMock();

    await startTestServer(api, {
      readRequestsPerMinute: 1,
      writeRequestsPerMinute: 10,
    });

    const first = await fetch(
      `${baseUrl}/api/observatory/overview`,
      {
        headers: {
          "x-forwarded-for": "203.0.113.10",
        },
      },
    );

    const second = await fetch(
      `${baseUrl}/api/observatory/overview`,
      {
        headers: {
          "x-forwarded-for": "198.51.100.20",
        },
      },
    );

    expect(first.status).toBe(200);
    expect(second.status).toBe(429);

    expect(api.getOverview).toHaveBeenCalledTimes(1);
  });

  it("returns rate-limit headers on successful GET requests", async () => {
    const api = createApiMock();

    await startTestServer(api, {
      readRequestsPerMinute: 7,
      writeRequestsPerMinute: 3,
    });

    const response = await fetch(
      `${baseUrl}/api/observatory/overview`,
    );

    expect(response.status).toBe(200);

    expect(
      response.headers.get("ratelimit-limit"),
    ).toBe("7");

    expect(
      response.headers.get("ratelimit-remaining"),
    ).toBe("6");

    expect(
      response.headers.get("ratelimit-reset"),
    ).toBeTruthy();
  });

  it("returns rate-limit headers on successful POST requests", async () => {
    const api = createApiMock();

    await startTestServer(api, {
      readRequestsPerMinute: 7,
      writeRequestsPerMinute: 3,
    });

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

    expect(
      response.headers.get("ratelimit-limit"),
    ).toBe("3");

    expect(
      response.headers.get("ratelimit-remaining"),
    ).toBe("2");
  });

  it("does not execute GET handlers after the limit is reached", async () => {
    const api = createApiMock();

    await startTestServer(api, {
      readRequestsPerMinute: 1,
    });

    await fetch(
      `${baseUrl}/api/observatory/overview`,
    );

    const rejected = await fetch(
      `${baseUrl}/api/observatory/overview`,
    );

    expect(rejected.status).toBe(429);
    expect(api.getOverview).toHaveBeenCalledTimes(1);
  });

  it("preserves security headers on rejected GET requests", async () => {
    const api = createApiMock();

    await startTestServer(api, {
      readRequestsPerMinute: 1,
    });

    await fetch(
      `${baseUrl}/api/observatory/overview`,
    );

    const response = await fetch(
      `${baseUrl}/api/observatory/overview`,
    );

    expect(response.status).toBe(429);

    expect(
      response.headers.get("cache-control"),
    ).toBe("no-store");

    expect(
      response.headers.get("x-content-type-options"),
    ).toBe("nosniff");

    expect(
      response.headers.get("x-frame-options"),
    ).toBe("DENY");
  });
});
