
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type {
  AddressInfo,
} from "node:net";

import type {
  ObservatoryApi,
} from "./observatory-api.js";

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
      id: "security-test-scan",
      status: "completed",
    }),
  } as unknown as ObservatoryApi;
}

function expectSecurityHeaders(response: Response): void {
  expect(response.headers.get("cache-control")).toBe("no-store");

  expect(
    response.headers.get("content-security-policy"),
  ).toBe(
    "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  );

  expect(
    response.headers.get("cross-origin-resource-policy"),
  ).toBe("same-origin");

  expect(
    response.headers.get("permissions-policy"),
  ).toBe("camera=(), microphone=(), geolocation=()");

  expect(
    response.headers.get("referrer-policy"),
  ).toBe("no-referrer");

  expect(
    response.headers.get("x-content-type-options"),
  ).toBe("nosniff");

  expect(
    response.headers.get("x-frame-options"),
  ).toBe("DENY");

  expect(
    response.headers.get("x-permitted-cross-domain-policies"),
  ).toBe("none");

  expect(
    response.headers.get("access-control-allow-origin"),
  ).toBeNull();
}

describe("Observatory HTTP security header integration", () => {
  let stopServer: (() => Promise<void>) | undefined;
  let baseUrl: string;

  async function startTestServer(
    api: ObservatoryApi = createApiMock(),
  ): Promise<void> {
    const instance = createObservatoryHttpServer(api, {
      host: "127.0.0.1",
      port: 0,
    });

    const address = await instance.start();

    stopServer = () => instance.stop();

    baseUrl = `http://127.0.0.1:${(address as AddressInfo).port}`;
  }

  afterEach(async () => {
    await stopServer?.();
    stopServer = undefined;
  });

  it("includes security headers on successful GET responses", async () => {
    await startTestServer();

    const response = await fetch(
      `${baseUrl}/api/observatory/overview`,
    );

    expect(response.status).toBe(200);
    expectSecurityHeaders(response);
  });

  it("includes security headers on validation errors", async () => {
    await startTestServer();

    const response = await fetch(
      `${baseUrl}/api/observatory/results?severity=urgent`,
    );

    expect(response.status).toBe(400);
    expectSecurityHeaders(response);
  });

  it("includes security headers on method errors", async () => {
    await startTestServer();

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
    expectSecurityHeaders(response);
    expect(response.headers.get("allow")).toBe("GET");
  });

  it("includes security headers on not-found responses", async () => {
    await startTestServer();

    const response = await fetch(
      `${baseUrl}/api/observatory/unknown`,
    );

    expect(response.status).toBe(404);
    expectSecurityHeaders(response);
  });

  it("includes security headers on unsupported content-type errors", async () => {
    await startTestServer();

    const response = await fetch(
      `${baseUrl}/api/observatory/scans`,
      {
        method: "POST",
        body: JSON.stringify({
          checkpointPath: "./data/security-test.json",
        }),
      },
    );

    expect(response.status).toBe(415);
    expectSecurityHeaders(response);
  });

  it("returns JSON error bodies with security headers", async () => {
    await startTestServer();

    const response = await fetch(
      `${baseUrl}/api/observatory/results?severity=urgent`,
    );

    const body = await response.json() as {
      error?: {
        message?: string;
      };
    };

    expect(response.headers.get("content-type")).toContain(
      "application/json",
    );

    expect(body.error?.message).toBeDefined();
    expectSecurityHeaders(response);
  });
});
