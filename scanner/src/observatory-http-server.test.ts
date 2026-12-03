
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  createObservatoryHttpServer,
} from "./observatory-http-server.js";

import type {
  ObservatoryApi,
} from "./observatory-api.js";

import type {
  AddressInfo,
} from "node:net";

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
      id: "scan-http-test",
      status: "completed",
    }),
  } as unknown as ObservatoryApi;
}

describe("Observatory HTTP server", () => {
  let stopServer: (() => Promise<void>) | undefined;
  let baseUrl: string;

  async function startTestServer(api: ObservatoryApi) {
    const instance = createObservatoryHttpServer(api, {
      host: "127.0.0.1",
      port: 0,
    });

    const address = await instance.start();

    stopServer = () => instance.stop();

    baseUrl = `http://127.0.0.1:${(address as AddressInfo).port}`;

    return instance;
  }

  afterEach(async () => {
    await stopServer?.();
    stopServer = undefined;
  });

  it("serves the Observatory overview", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await fetch(
      `${baseUrl}/api/observatory/overview`,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: "idle",
    });

    expect(api.getOverview).toHaveBeenCalledTimes(1);
  });

  it("serves scan history", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await fetch(
      `${baseUrl}/api/observatory/history`,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
    expect(api.getHistory).toHaveBeenCalledTimes(1);
  });

  it("forwards result filters", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await fetch(
      `${baseUrl}/api/observatory/results?severity=critical&ruleId=CB001&limit=25&offset=5`,
    );

    expect(response.status).toBe(200);

    expect(api.getResults).toHaveBeenCalledWith({
      severity: "critical",
      ruleId: "CB001",
      limit: 25,
      offset: 5,
    });
  });

  it("rejects an invalid severity filter", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await fetch(
      `${baseUrl}/api/observatory/results?severity=urgent`,
    );

    expect(response.status).toBe(400);
    expect(api.getResults).not.toHaveBeenCalled();
  });

  it("rejects invalid pagination values", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await fetch(
      `${baseUrl}/api/observatory/results?limit=0`,
    );

    expect(response.status).toBe(400);
    expect(api.getResults).not.toHaveBeenCalled();
  });

  it("returns 404 for an unknown Observatory route", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await fetch(
      `${baseUrl}/api/observatory/unknown`,
    );

    expect(response.status).toBe(404);
  });

  it("returns 405 for an unsupported HTTP method", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await fetch(
      `${baseUrl}/api/observatory/overview`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({}),
      },
    );

    expect(response.status).toBe(405);
  });

  it("starts a scan through the HTTP API", async () => {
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
          checkpointPath: "./data/http-test-checkpoint.json",
          pageLimit: 100,
          maxRecords: 10,
        }),
      },
    );

    expect(response.status).toBe(200);

    expect(api.startScan).toHaveBeenCalledWith({
      checkpointPath: "./data/http-test-checkpoint.json",
      pageLimit: 100,
      maxRecords: 10,
    });
  });

  it("rejects a scan request without a checkpoint path", async () => {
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
          pageLimit: 100,
        }),
      },
    );

    expect(response.status).toBe(400);
    expect(api.startScan).not.toHaveBeenCalled();
  });

  it("rejects binding to a non-localhost address", () => {
    const api = createApiMock();

    expect(() =>
      createObservatoryHttpServer(api, {
        host: "0.0.0.0",
        port: 4318,
      }),
    ).toThrow(
      "The unauthenticated Observatory server must bind to localhost.",
    );
  });
});
