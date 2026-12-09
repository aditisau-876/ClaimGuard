
import { describe, expect, it, vi } from "vitest";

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

    const listenersToCall = [...signalListeners];

    for (const listener of listenersToCall) {
      signalListeners.delete(listener);
      listener();
    }
  }

  listenerCount(signal: ObservatoryShutdownSignal): number {
    return this.listeners.get(signal)?.size ?? 0;
  }
}

describe("Observatory process lifecycle", () => {
  it("runs the shutdown operation successfully", async () => {
    const stop = vi.fn().mockResolvedValue(undefined);
    const onMessage = vi.fn();

    const controller = createObservatoryShutdownController({
      stop,
      onMessage,
    });

    await controller.shutdown("SIGINT");

    expect(stop).toHaveBeenCalledTimes(1);
    expect(controller.isShuttingDown()).toBe(true);

    expect(onMessage).toHaveBeenCalledWith(
      "Received SIGINT. Stopping Observatory API...",
    );

    expect(onMessage).toHaveBeenCalledWith(
      "Observatory API stopped successfully.",
    );
  });

  it("does not run shutdown more than once", async () => {
    const stop = vi.fn().mockResolvedValue(undefined);

    const controller = createObservatoryShutdownController({
      stop,
    });

    await controller.shutdown("SIGINT");
    await controller.shutdown("SIGTERM");

    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("returns the same in-progress shutdown promise", async () => {
    let releaseStop!: () => void;

    const stop = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          releaseStop = resolve;
        }),
    );

    const controller = createObservatoryShutdownController({
      stop,
    });

    const firstShutdown = controller.shutdown("SIGINT");
    const secondShutdown = controller.shutdown("SIGTERM");

    expect(firstShutdown).toBe(secondShutdown);
    expect(stop).toHaveBeenCalledTimes(1);

    releaseStop();

    await Promise.all([firstShutdown, secondShutdown]);
  });

  it("sets a non-zero exit code when shutdown fails", async () => {
    const stop = vi
      .fn()
      .mockRejectedValue(new Error("Shutdown failed"));

    const onError = vi.fn();
    const setExitCode = vi.fn();

    const controller = createObservatoryShutdownController({
      stop,
      onError,
      setExitCode,
    });

    await controller.shutdown("SIGTERM");

    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "Shutdown failed",
      }),
    );

    expect(setExitCode).toHaveBeenCalledWith(1);
  });

  it("normalizes non-Error shutdown failures", async () => {
    const stop = vi.fn().mockRejectedValue("unexpected failure");
    const onError = vi.fn();

    const controller = createObservatoryShutdownController({
      stop,
      onError,
    });

    await controller.shutdown("SIGINT");

    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "unexpected failure",
      }),
    );

    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(Error);
  });

  it("registers SIGINT and SIGTERM handlers", async () => {
    const source = new FakeSignalSource();
    const stop = vi.fn().mockResolvedValue(undefined);

    const controller = createObservatoryShutdownController({
      stop,
    });

    registerObservatoryShutdownSignals(controller, source);

    expect(source.listenerCount("SIGINT")).toBe(1);
    expect(source.listenerCount("SIGTERM")).toBe(1);

    source.emit("SIGTERM");

    await controller.shutdown("SIGINT");

    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("removes registered signal handlers", () => {
    const source = new FakeSignalSource();

    const controller = createObservatoryShutdownController({
      stop: vi.fn().mockResolvedValue(undefined),
    });

    const unregister = registerObservatoryShutdownSignals(
      controller,
      source,
    );

    expect(source.listenerCount("SIGINT")).toBe(1);
    expect(source.listenerCount("SIGTERM")).toBe(1);

    unregister();

    expect(source.listenerCount("SIGINT")).toBe(0);
    expect(source.listenerCount("SIGTERM")).toBe(0);
  });

  it("does not set an error exit code after successful shutdown", async () => {
    const setExitCode = vi.fn();

    const controller = createObservatoryShutdownController({
      stop: vi.fn().mockResolvedValue(undefined),
      setExitCode,
    });

    await controller.shutdown("SIGTERM");

    expect(setExitCode).not.toHaveBeenCalled();
  });
});
