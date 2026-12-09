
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

import type {
  ObservatoryOverview,
} from "./observatory-types.js";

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
      id: "shutdown-test",
      status: "completed",
    }),

    ...overrides,
  } as unknown as ObservatoryApi;
}

describe("Observatory HTTP graceful shutdown", () => {
  const instances: Array<
    ReturnType<typeof createObservatoryHttpServer>
  > = [];

  async function startTestServer(
    api: ObservatoryApi,
    shutdownTimeoutMs?: number,
  ) {
    const instance = createObservatoryHttpServer(api, {
      host: "127.0.0.1",
      port: 0,
      ...(shutdownTimeoutMs !== undefined
        ? { shutdownTimeoutMs }
        : {}),
    });

    instances.push(instance);

    const address = await instance.start();

    return {
      instance,
      baseUrl: `http://127.0.0.1:${
        (address as AddressInfo).port
      }`,
    };
  }

  afterEach(async () => {
    await Promise.all(
      instances.map(async (instance) => {
        await instance.stop();
      }),
    );

    instances.length = 0;
  });

  it("closes the HTTP server gracefully", async () => {
    const api = createApiMock();
    const { instance } = await startTestServer(api);

    expect(instance.server.listening).toBe(true);

    await instance.stop();

    expect(instance.server.listening).toBe(false);
  });

  it("allows stop to be called more than once", async () => {
    const api = createApiMock();
    const { instance } = await startTestServer(api);

    await instance.stop();

    await expect(instance.stop()).resolves.toBeUndefined();

    expect(instance.server.listening).toBe(false);
  });

  it("waits for an active request to finish before completing shutdown", async () => {
    let markRequestStarted!: () => void;
    let releaseOverview!: (value: ObservatoryOverview) => void;

    const requestStarted = new Promise<void>((resolve) => {
      markRequestStarted = resolve;
    });

    const pendingOverview = new Promise<ObservatoryOverview>(
      (resolve) => {
        releaseOverview = resolve;
      },
    );

    const api = createApiMock({
      getOverview: vi.fn(() => {
        markRequestStarted();
        return pendingOverview;
      }),
    });

    const { instance, baseUrl } = await startTestServer(api);

    try {
      const responsePromise = fetch(
        `${baseUrl}/health/ready`,
      );

      await requestStarted;

      const shutdownPromise = instance.stop();

      expect(instance.server.listening).toBe(false);

      releaseOverview({
        status: "idle",
        historyCount: 0,
      } as ObservatoryOverview);

      const response = await responsePromise;

      expect(response.status).toBe(200);

      await shutdownPromise;

      expect(instance.server.listening).toBe(false);
    } finally {
      releaseOverview({
        status: "idle",
        historyCount: 0,
      } as ObservatoryOverview);
    }
  });

  it("force-closes active connections when the shutdown timeout expires", async () => {
    let markRequestStarted!: () => void;
    let releaseOverview!: (value: ObservatoryOverview) => void;

    const requestStarted = new Promise<void>((resolve) => {
      markRequestStarted = resolve;
    });

    const pendingOverview = new Promise<ObservatoryOverview>(
      (resolve) => {
        releaseOverview = resolve;
      },
    );

    const api = createApiMock({
      getOverview: vi.fn(() => {
        markRequestStarted();
        return pendingOverview;
      }),
    });

    const { instance, baseUrl } = await startTestServer(
      api,
      25,
    );

    try {
      const responsePromise = fetch(
        `${baseUrl}/health/ready`,
      );

      const responseAssertion = expect(
        responsePromise,
      ).rejects.toThrow();

      await requestStarted;

      await instance.stop();

      expect(instance.server.listening).toBe(false);

      releaseOverview({
        status: "idle",
        historyCount: 0,
      } as ObservatoryOverview);

      await responseAssertion;
    } finally {
      releaseOverview({
        status: "idle",
        historyCount: 0,
      } as ObservatoryOverview);
    }
  });

  it("can restart the server after graceful shutdown", async () => {
    const api = createApiMock();
    const { instance } = await startTestServer(api);

    await instance.stop();

    expect(instance.server.listening).toBe(false);

    const address = await instance.start();

    expect(instance.server.listening).toBe(true);

    const baseUrl = `http://127.0.0.1:${address.port}`;

    const response = await fetch(
      `${baseUrl}/health/live`,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "alive",
    });

    await instance.stop();

    expect(instance.server.listening).toBe(false);
  });
});
