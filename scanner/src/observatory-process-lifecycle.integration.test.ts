
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ObservatoryApi } from "./observatory-api.js";
import { createObservatoryHttpServer } from "./observatory-http-server.js";
import {
  createObservatoryShutdownController,
  registerObservatoryShutdownSignals,
  type ObservatoryShutdownSignal,
  type ObservatorySignalSource,
} from "./observatory-process-lifecycle.js";

class FakeSignalSource implements ObservatorySignalSource {
  private readonly listeners = new Map<
    ObservatoryShutdownSignal,
    Set<() => void>
  >();

  once(
    signal: ObservatoryShutdownSignal,
    listener: () => void,
  ): this {
    const signalListeners = this.listeners.get(signal) ?? new Set();

    signalListeners.add(listener);
    this.listeners.set(signal, signalListeners);

    return this;
  }

  off(
    signal: ObservatoryShutdownSignal,
    listener: () => void,
  ): this {
    this.listeners.get(signal)?.delete(listener);
    return this;
  }

  emit(signal: ObservatoryShutdownSignal): void {
    const signalListeners = this.listeners.get(signal);

    if (!signalListeners) {
      return;
    }

    for (const listener of [...signalListeners]) {
      signalListeners.delete(listener);
      listener();
    }
  }

  listenerCount(signal: ObservatoryShutdownSignal): number {
    return this.listeners.get(signal)?.size ?? 0;
  }
}

function createApiMock(): ObservatoryApi {
  return {
    getOverview: vi.fn().mockResolvedValue({}),
    getSnapshot: vi.fn().mockResolvedValue({}),
    getHistory: vi.fn().mockResolvedValue([]),
    getResults: vi.fn().mockResolvedValue([]),
    startScan: vi.fn().mockResolvedValue({}),
  } as unknown as ObservatoryApi;
}

describe("Observatory process lifecycle integration", () => {
  const activeServers: Array<{
    stop: () => Promise<void>;
  }> = [];

  async function createStartedServer() {
    const api = createApiMock();

    const httpServer = createObservatoryHttpServer(api, {
      host: "127.0.0.1",
      port: 0,
      shutdownTimeoutMs: 2_000,
    });

    await httpServer.start();

    activeServers.push(httpServer);

    return httpServer;
  }

  afterEach(async () => {
    await Promise.all(
      activeServers.map(async (server) => {
        await server.stop().catch(() => undefined);
      }),
    );

    activeServers.length = 0;
  });

  it("stops the running Observatory server after SIGINT", async () => {
    const httpServer = await createStartedServer();
    const source = new FakeSignalSource();
    const onMessage = vi.fn();

    const controller = createObservatoryShutdownController({
      stop: () => httpServer.stop(),
      onMessage,
    });

    const unregister = registerObservatoryShutdownSignals(
      controller,
      source,
    );

    try {
      expect(source.listenerCount("SIGINT")).toBe(1);

      source.emit("SIGINT");

      await controller.shutdown("SIGINT");

      expect(controller.isShuttingDown()).toBe(true);

      expect(onMessage).toHaveBeenCalledWith(
        "Received SIGINT. Stopping Observatory API...",
      );

      expect(onMessage).toHaveBeenCalledWith(
        "Observatory API stopped successfully.",
      );
    } finally {
      unregister();
    }
  });

  it("stops the running Observatory server after SIGTERM", async () => {
    const httpServer = await createStartedServer();
    const source = new FakeSignalSource();

    const controller = createObservatoryShutdownController({
      stop: () => httpServer.stop(),
    });

    const unregister = registerObservatoryShutdownSignals(
      controller,
      source,
    );

    try {
      expect(source.listenerCount("SIGTERM")).toBe(1);

      source.emit("SIGTERM");

      await controller.shutdown("SIGTERM");

      expect(controller.isShuttingDown()).toBe(true);
    } finally {
      unregister();
    }
  });

  it("does not stop the server more than once when both signals arrive", async () => {
    const httpServer = await createStartedServer();
    const source = new FakeSignalSource();

    const stop = vi.fn(() => httpServer.stop());

    const controller = createObservatoryShutdownController({
      stop,
    });

    const unregister = registerObservatoryShutdownSignals(
      controller,
      source,
    );

    try {
      source.emit("SIGINT");
      source.emit("SIGTERM");

      await controller.shutdown("SIGINT");

      expect(stop).toHaveBeenCalledTimes(1);
      expect(controller.isShuttingDown()).toBe(true);
    } finally {
      unregister();
    }
  });

  it("reports a shutdown failure and sets the process exit code", async () => {
    const httpServer = await createStartedServer();
    const source = new FakeSignalSource();
    const onError = vi.fn();
    const setExitCode = vi.fn();

    const controller = createObservatoryShutdownController({
      stop: async () => {
        throw new Error("Simulated shutdown failure");
      },
      onError,
      setExitCode,
    });

    const unregister = registerObservatoryShutdownSignals(
      controller,
      source,
    );

    try {
      source.emit("SIGTERM");

      await controller.shutdown("SIGTERM");

      expect(onError).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "Simulated shutdown failure",
        }),
      );

      expect(setExitCode).toHaveBeenCalledWith(1);
    } finally {
      unregister();
      await httpServer.stop();
    }
  });
});
