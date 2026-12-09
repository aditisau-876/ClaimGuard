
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

describe("Observatory HTTP error handling integration", () => {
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

  it("does not expose internal API exception messages", async () => {
    const api = createApiMock({
      getOverview: vi.fn().mockRejectedValue(
        new Error(
          "Database failed at C:\\private\\secrets\\database.json",
        ),
      ),
    });

    await startTestServer(api);

    const response = await fetch(
      `${baseUrl}/api/observatory/overview`,
    );

    expect(response.status).toBe(500);

    const body = await response.json() as {
      error?: {
        message?: string;
      };
    };

    expect(body.error?.message).toBe(
      "An unexpected server error occurred.",
    );

    expect(body.error?.message).not.toContain(
      "private",
    );

    expect(body.error?.message).not.toContain(
      "database.json",
    );
  });

  it("continues serving requests after an API handler fails", async () => {
    const getOverview = vi.fn()
      .mockRejectedValueOnce(
        new Error("Internal storage failure"),
      )
      .mockResolvedValueOnce({
        status: "idle",
        historyCount: 0,
      });

    const api = createApiMock({
      getOverview,
    });

    await startTestServer(api);

    const firstResponse = await fetch(
      `${baseUrl}/api/observatory/overview`,
    );

    expect(firstResponse.status).toBe(500);

    const secondResponse = await fetch(
      `${baseUrl}/api/observatory/overview`,
    );

    expect(secondResponse.status).toBe(200);

    expect(getOverview).toHaveBeenCalledTimes(2);
  });

  it("sanitizes unexpected scan-start failures", async () => {
    const api = createApiMock({
      startScan: vi.fn().mockRejectedValue(
        new Error("Internal checkpoint path failure"),
      ),
    });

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

    expect(response.status).toBe(500);

    const body = await response.json() as {
      error?: {
        message?: string;
      };
    };

    expect(body.error?.message).toBe(
      "An unexpected server error occurred.",
    );

    expect(body.error?.message).not.toContain(
      "checkpoint path",
    );
  });

  it("keeps client validation errors as HTTP 400", async () => {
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
          checkpointPath: "",
        }),
      },
    );

    expect(response.status).toBe(400);

    const body = await response.json() as {
      error?: {
        message?: string;
      };
    };

    expect(body.error?.message).toContain(
      "checkpointPath",
    );
  });

  it("keeps unexpected failures in JSON error format", async () => {
    const api = createApiMock({
      getSnapshot: vi.fn().mockRejectedValue(
        new Error("Unexpected internal exception"),
      ),
    });

    await startTestServer(api);

    const response = await fetch(
      `${baseUrl}/api/observatory/snapshot`,
    );

    expect(response.status).toBe(500);

    expect(
      response.headers.get("content-type"),
    ).toContain("application/json");

    const body = await response.json() as {
      error?: {
        message?: string;
      };
    };

    expect(body).toEqual({
      error: {
        message: "An unexpected server error occurred.",
      },
    });

    expect(
      response.headers.get("cache-control"),
    ).toBe("no-store");

    expect(
      response.headers.get("x-content-type-options"),
    ).toBe("nosniff");
  });
});
