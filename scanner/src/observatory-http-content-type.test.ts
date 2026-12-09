
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  request as httpRequest,
} from "node:http";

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
      id: "content-type-test",
      status: "completed",
    }),
  } as unknown as ObservatoryApi;
}

describe("Observatory HTTP content-type security", () => {
  let stopServer: (() => Promise<void>) | undefined;
  let baseUrl: string;

  async function startTestServer(
    api: ObservatoryApi,
  ): Promise<void> {
    const instance = createObservatoryHttpServer(api, {
      host: "127.0.0.1",
      port: 0,
    });

    const address = await instance.start();

    stopServer = () => instance.stop();

    baseUrl = `http://127.0.0.1:${(address as AddressInfo).port}`;
  }

  async function postScan(
    body: string,
    contentType?: string,
  ): Promise<Response> {
    const headers: Record<string, string> = {};

    if (contentType !== undefined) {
      headers["content-type"] = contentType;
    }

    return fetch(`${baseUrl}/api/observatory/scans`, {
      method: "POST",
      headers,
      body,
    });
  }

  async function postWithDeclaredLength(
    body: string,
    declaredLength: number,
  ): Promise<number> {
    const url = new URL(`${baseUrl}/api/observatory/scans`);

    return new Promise<number>((resolve, reject) => {
      const request = httpRequest(
        {
          hostname: url.hostname,
          port: Number(url.port),
          path: url.pathname,
          method: "POST",
          headers: {
            "content-type": "application/json",
            "content-length": String(declaredLength),
            connection: "close",
          },
        },
        (response) => {
          response.resume();

          response.on("end", () => {
            resolve(response.statusCode ?? 0);
          });

          response.on("error", reject);
        },
      );

      request.on("error", reject);

      request.end(body);
    });
  }

  const validRequest = JSON.stringify({
    checkpointPath: "./data/content-type-test.json",
    pageLimit: 100,
  });

  afterEach(async () => {
    await stopServer?.();
    stopServer = undefined;
  });

  it("rejects a request without a content type", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await postScan(validRequest);

    expect(response.status).toBe(415);
    expect(api.startScan).not.toHaveBeenCalled();
  });

  it("rejects text/plain requests", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await postScan(
      validRequest,
      "text/plain",
    );

    expect(response.status).toBe(415);
    expect(api.startScan).not.toHaveBeenCalled();
  });

  it("rejects form-encoded requests", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await postScan(
      validRequest,
      "application/x-www-form-urlencoded",
    );

    expect(response.status).toBe(415);
    expect(api.startScan).not.toHaveBeenCalled();
  });

  it("accepts application/json", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await postScan(
      validRequest,
      "application/json",
    );

    expect(response.status).toBe(200);
    expect(api.startScan).toHaveBeenCalledTimes(1);
  });

  it("accepts JSON with a UTF-8 charset", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await postScan(
      validRequest,
      "application/json; charset=utf-8",
    );

    expect(response.status).toBe(200);
    expect(api.startScan).toHaveBeenCalledTimes(1);
  });

  it("accepts vendor-specific JSON media types", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await postScan(
      validRequest,
      "application/vnd.claimguard.scan+json",
    );

    expect(response.status).toBe(200);
    expect(api.startScan).toHaveBeenCalledTimes(1);
  });

  it("rejects an oversized declared content length", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const statusCode = await postWithDeclaredLength(
      validRequest,
      70 * 1024,
    );

    expect(statusCode).toBe(413);
    expect(api.startScan).not.toHaveBeenCalled();
  });

  it("does not start a scan for malformed JSON", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await postScan(
      "{invalid-json",
      "application/json",
    );

    expect(response.status).toBe(400);
    expect(api.startScan).not.toHaveBeenCalled();
  });

  it("returns a structured error for unsupported media types", async () => {
    const api = createApiMock();
    await startTestServer(api);

    const response = await postScan(
      validRequest,
      "text/plain",
    );

    const payload = await response.json() as {
      error: { message: string };
    };

    expect(payload.error.message).toBe(
      "Content-Type must be application/json.",
    );
  });
});
