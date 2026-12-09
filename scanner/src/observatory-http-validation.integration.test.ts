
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

function createApiMock(): ObservatoryApi {
  return {
    getOverview: vi.fn().mockResolvedValue({ status: "idle" }),
    getSnapshot: vi.fn().mockResolvedValue({ status: "idle" }),
    getHistory: vi.fn().mockResolvedValue([]),
    getResults: vi.fn().mockResolvedValue([]),
    startScan: vi.fn().mockResolvedValue({
      id: "integration-test",
      status: "completed",
    }),
  } as unknown as ObservatoryApi;
}

describe("Observatory HTTP request validation integration", () => {
  let stopServer: (() => Promise<void>) | undefined;
  let baseUrl: string;

  async function startTestServer(api: ObservatoryApi): Promise<void> {
    const instance = createObservatoryHttpServer(api, {
      host: "127.0.0.1",
      port: 0,
    });

    const address = await instance.start();

    stopServer = () => instance.stop();

    baseUrl = `http://127.0.0.1:${(address as AddressInfo).port}`;
  }

  async function postScan(body: string): Promise<Response> {
    return fetch(`${baseUrl}/api/observatory/scans`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body,
    });
  }

  afterEach(async () => {
    await stopServer?.();
    stopServer = undefined;
  });

  it("returns 400 for an unsupported scan option", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await postScan(JSON.stringify({
      checkpointPath: "./data/test-checkpoint.json",
      privateKey: "must-never-be-accepted",
    }));

    expect(response.status).toBe(400);
    expect(api.startScan).not.toHaveBeenCalled();

    const payload = await response.json() as {
      error: { message: string };
    };

    expect(payload.error.message).toContain(
      "Unsupported scan option",
    );
  });

  it("returns 400 for an invalid Horizon URL", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await postScan(JSON.stringify({
      checkpointPath: "./data/test-checkpoint.json",
      horizonUrl: "http://example.com",
    }));

    expect(response.status).toBe(400);
    expect(api.startScan).not.toHaveBeenCalled();
  });

  it("returns 400 for a page limit outside the allowed range", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await postScan(JSON.stringify({
      checkpointPath: "./data/test-checkpoint.json",
      pageLimit: 201,
    }));

    expect(response.status).toBe(400);
    expect(api.startScan).not.toHaveBeenCalled();
  });

  it("returns 400 for malformed JSON", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await postScan("{invalid-json");

    expect(response.status).toBe(400);
    expect(api.startScan).not.toHaveBeenCalled();
  });

  it("returns 413 when the request body exceeds the limit", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const oversizedBody = JSON.stringify({
      checkpointPath: "./data/test-checkpoint.json",
      extra: "x".repeat(70 * 1024),
    });

    const response = await postScan(oversizedBody);

    expect(response.status).toBe(413);
    expect(api.startScan).not.toHaveBeenCalled();
  });

  it("does not call the scan API when checkpointPath is missing", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await postScan(JSON.stringify({
      pageLimit: 100,
    }));

    expect(response.status).toBe(400);
    expect(api.startScan).not.toHaveBeenCalled();
  });

  it("accepts a valid scan request", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const request = {
      checkpointPath: "./data/test-checkpoint.json",
      pageLimit: 100,
      maxRecords: 25,
      requestDelayMs: 0,
      resume: true,
    };

    const response = await postScan(JSON.stringify(request));

    expect(response.status).toBe(200);
    expect(api.startScan).toHaveBeenCalledWith(request);
  });
});
