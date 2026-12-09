
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { AddressInfo } from "node:net";

import { createObservatoryHttpServer } from "./observatory-http-server.js";
import type { ObservatoryApi } from "./observatory-api.js";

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
      id: "scan-method-test",
      status: "completed",
    }),
  } as unknown as ObservatoryApi;
}

describe("Observatory HTTP method integration", () => {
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

  it.each([
    ["/api/observatory/overview", "POST", "GET"],
    ["/api/observatory/snapshot", "POST", "GET"],
    ["/api/observatory/history", "POST", "GET"],
    ["/api/observatory/results", "POST", "GET"],
    ["/api/observatory/scans", "GET", "POST"],
  ])(
    "returns 405 and Allow: %s for an unsupported method on %s",
    async (pathname, method, expectedAllow) => {
      const api = createApiMock();
      await startTestServer(api);

      const response = await fetch(`${baseUrl}${pathname}`, {
        method,
      });

      expect(response.status).toBe(405);
      expect(response.headers.get("allow")).toBe(expectedAllow);
    },
  );

  it("does not execute overview when POST is used", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await fetch(
      `${baseUrl}/api/observatory/overview`,
      {
        method: "POST",
      },
    );

    expect(response.status).toBe(405);
    expect(api.getOverview).not.toHaveBeenCalled();
  });

  it("does not start a scan when GET is used", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await fetch(
      `${baseUrl}/api/observatory/scans`,
      {
        method: "GET",
      },
    );

    expect(response.status).toBe(405);
    expect(api.startScan).not.toHaveBeenCalled();
  });

  it("returns a structured JSON error for unsupported methods", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await fetch(
      `${baseUrl}/api/observatory/scans`,
      {
        method: "GET",
      },
    );

    expect(response.status).toBe(405);
    expect(response.headers.get("content-type")).toContain(
      "application/json",
    );

    await expect(response.json()).resolves.toMatchObject({
      error: {
        message: "Method not allowed.",
      },
    });
  });

  it("does not add an Allow header for an unknown route", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await fetch(
      `${baseUrl}/api/observatory/unknown`,
      {
        method: "DELETE",
      },
    );

    expect(response.headers.get("allow")).toBeNull();
  });
});
