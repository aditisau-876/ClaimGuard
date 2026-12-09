
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AddressInfo } from "node:net";
import {
  createObservatoryHttpServer,
} from "./observatory-http-server.js";
import type { ObservatoryApi } from "./observatory-api.js";
import {
  createObservatoryLogger,
} from "./observatory-logger.js";

describe("Observatory request context integration", () => {
  const servers: Array<{
    stop: () => Promise<void>;
    baseUrl: string;
  }> = [];

  async function startTestServer(
    logger = createObservatoryLogger({
      write: () => undefined,
    }),
  ) {
    const api = {
      getOverview: vi.fn(async () => ({})),
      getSnapshot: vi.fn(async () => ({})),
      getHistory: vi.fn(async () => []),
      getResults: vi.fn(async () => []),
      startScan: vi.fn(async () => ({})),
    } as unknown as ObservatoryApi;

    const server = createObservatoryHttpServer(api, {
      host: "127.0.0.1",
      port: 0,
      logger,
    });

    const address = await server.start();
    const baseUrl = `http://127.0.0.1:${(address as AddressInfo).port}`;

    servers.push({
      stop: () => server.stop(),
      baseUrl,
    });

    return { baseUrl, api };
  }

  afterEach(async () => {
    await Promise.all(
      servers.map(async (server) => server.stop()),
    );

    servers.length = 0;
  });

  it("returns the incoming request ID in the response header", async () => {
    const { baseUrl } = await startTestServer();

    const response = await fetch(`${baseUrl}/health/live`, {
      headers: {
        "x-request-id": "integration-request-123",
      },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("x-request-id")).toBe(
      "integration-request-123",
    );
  });

  it("generates a request ID when none is supplied", async () => {
    const { baseUrl } = await startTestServer();

    const response = await fetch(`${baseUrl}/health/live`);

    expect(response.status).toBe(200);
    expect(response.headers.get("x-request-id")).toMatch(
      /^[A-Za-z0-9._:-]{1,128}$/,
    );
  });

  it("replaces an invalid incoming request ID", async () => {
    const { baseUrl } = await startTestServer();

    const response = await fetch(`${baseUrl}/health/live`, {
      headers: {
        "x-request-id": "invalid request id",
      },
    });

    expect(response.status).toBe(200);

    const requestId = response.headers.get("x-request-id");

    expect(requestId).not.toBe("invalid request id");
    expect(requestId).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
  });

  it("logs completed requests with their request ID and status", async () => {
    const write = vi.fn();

    const logger = createObservatoryLogger({ write });
    const { baseUrl } = await startTestServer(logger);

    const response = await fetch(`${baseUrl}/health/live`, {
      headers: {
        "x-request-id": "logged-request-456",
      },
    });

    expect(response.status).toBe(200);

    await vi.waitFor(() => {
      expect(write).toHaveBeenCalledOnce();
    });

    const serializedRecord = write.mock.calls[0]?.[0];

    expect(serializedRecord).toBeDefined();

    const record = JSON.parse(serializedRecord as string) as {
      level: string;
      message: string;
      context?: Record<string, unknown>;
    };

    expect(record.level).toBe("info");
    expect(record.message).toBe(
      "Observatory HTTP request completed",
    );
    expect(record.context).toMatchObject({
      requestId: "logged-request-456",
      method: "GET",
      path: "/health/live",
      statusCode: 200,
    });

    expect(record.context?.durationMs).toEqual(
      expect.any(Number),
    );
  });

  it("does not invoke API handlers for liveness requests", async () => {
    const { baseUrl, api } = await startTestServer();

    const response = await fetch(`${baseUrl}/health/live`);

    expect(response.status).toBe(200);
    expect(api.getOverview).not.toHaveBeenCalled();
    expect(api.getSnapshot).not.toHaveBeenCalled();
  });
});
