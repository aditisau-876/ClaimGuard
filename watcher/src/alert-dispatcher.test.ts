import { describe, expect, it, vi } from "vitest";
import { AlertDispatcher, type AlertSink } from "./alert-dispatcher.js";
import type { WatchAlert } from "./types.js";

const createAlert = (): WatchAlert =>
  ({}) as WatchAlert;

describe("AlertDispatcher", () => {
  it("delivers every alert to every configured sink", async () => {
    const first = vi.fn().mockResolvedValue(undefined);
    const second = vi.fn().mockResolvedValue(undefined);

    const dispatcher = new AlertDispatcher([
      { id: "first", deliver: first },
      { id: "second", deliver: second },
    ]);

    const alerts = [createAlert(), createAlert()];

    const report = await dispatcher.dispatch(alerts);

    expect(first).toHaveBeenCalledTimes(2);
    expect(second).toHaveBeenCalledTimes(2);
    expect(report).toEqual({
      alertCount: 2,
      attempted: 4,
      delivered: 4,
      failed: 0,
      failures: [],
    });
  });

  it("isolates a failed sink from other sinks", async () => {
    const failingSink: AlertSink = {
      id: "failing",
      deliver: vi.fn().mockRejectedValue(new Error("Delivery failed")),
    };

    const workingSink: AlertSink = {
      id: "working",
      deliver: vi.fn().mockResolvedValue(undefined),
    };

    const dispatcher = new AlertDispatcher([
      failingSink,
      workingSink,
    ]);

    const report = await dispatcher.dispatch([createAlert()]);

    expect(workingSink.deliver).toHaveBeenCalledTimes(1);
    expect(report.attempted).toBe(2);
    expect(report.delivered).toBe(1);
    expect(report.failed).toBe(1);
    expect(report.failures[0]).toMatchObject({
      alertIndex: 0,
      sinkId: "failing",
      error: "Delivery failed",
    });
  });

  it("returns an empty report when no sinks are configured", async () => {
    const dispatcher = new AlertDispatcher([]);

    const report = await dispatcher.dispatch([createAlert()]);

    expect(report).toEqual({
      alertCount: 1,
      attempted: 0,
      delivered: 0,
      failed: 0,
      failures: [],
    });
  });

  it("rejects duplicate sink IDs", () => {
    expect(
      () =>
        new AlertDispatcher([
          { id: "duplicate", deliver: vi.fn() },
          { id: "duplicate", deliver: vi.fn() },
        ]),
    ).toThrow("Duplicate alert sink id: duplicate");
  });

  it("rejects empty sink IDs", () => {
    expect(
      () =>
        new AlertDispatcher([
          { id: " ", deliver: vi.fn() },
        ]),
    ).toThrow("Every alert sink must have a non-empty id.");
  });
});