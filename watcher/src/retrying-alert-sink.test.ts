
import { describe, expect, it, vi } from "vitest";
import {
  isRetryableDeliveryError,
  RetryingAlertSink,
} from "./retrying-alert-sink.js";
import type { AlertSink } from "./alert-dispatcher.js";
import type { WatchAlert } from "./types.js";

const alert = {} as WatchAlert;

function createSink(
  deliver: AlertSink["deliver"],
): AlertSink {
  return {
    id: "test-sink",
    deliver,
  };
}

describe("RetryingAlertSink", () => {
  it("succeeds without retrying when the first delivery succeeds", async () => {
    const deliver = vi.fn().mockResolvedValue(undefined);
    const sleep = vi.fn().mockResolvedValue(undefined);

    const sink = new RetryingAlertSink(createSink(deliver), {
      maxAttempts: 3,
      baseDelayMs: 100,
      maxDelayMs: 1_000,
      sleep,
    });

    await sink.deliver(alert);

    expect(deliver).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("retries a temporary failure and eventually succeeds", async () => {
    const deliver = vi
      .fn()
      .mockRejectedValueOnce(new Error("Network unavailable"))
      .mockRejectedValueOnce(new Error("Network unavailable"))
      .mockResolvedValueOnce(undefined);

    const delays: number[] = [];

    const sink = new RetryingAlertSink(createSink(deliver), {
      maxAttempts: 3,
      baseDelayMs: 100,
      maxDelayMs: 1_000,
      sleep: async (milliseconds) => {
        delays.push(milliseconds);
      },
    });

    await sink.deliver(alert);

    expect(deliver).toHaveBeenCalledTimes(3);
    expect(delays).toEqual([100, 200]);
  });

  it("stops after the configured maximum attempts", async () => {
    const error = new Error("Network unavailable");
    const deliver = vi.fn().mockRejectedValue(error);

    const sink = new RetryingAlertSink(createSink(deliver), {
      maxAttempts: 3,
      baseDelayMs: 100,
      maxDelayMs: 1_000,
      sleep: vi.fn().mockResolvedValue(undefined),
    });

    await expect(sink.deliver(alert)).rejects.toBe(error);
    expect(deliver).toHaveBeenCalledTimes(3);
  });

  it("does not retry permanent HTTP 4xx failures", async () => {
    const error = new Error("Webhook delivery failed with HTTP 400.");
    const deliver = vi.fn().mockRejectedValue(error);
    const sleep = vi.fn().mockResolvedValue(undefined);

    const sink = new RetryingAlertSink(createSink(deliver), {
      maxAttempts: 5,
      baseDelayMs: 100,
      maxDelayMs: 1_000,
      sleep,
    });

    await expect(sink.deliver(alert)).rejects.toBe(error);

    expect(deliver).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("retries HTTP 408, 429 and 5xx failures", () => {
    expect(
      isRetryableDeliveryError(
        new Error("Webhook delivery failed with HTTP 408."),
      ),
    ).toBe(true);

    expect(
      isRetryableDeliveryError(
        new Error("Webhook delivery failed with HTTP 429."),
      ),
    ).toBe(true);

    expect(
      isRetryableDeliveryError(
        new Error("Webhook delivery failed with HTTP 503."),
      ),
    ).toBe(true);
  });

  it("does not retry ordinary HTTP 4xx failures", () => {
    expect(
      isRetryableDeliveryError(
        new Error("Webhook delivery failed with HTTP 400."),
      ),
    ).toBe(false);

    expect(
      isRetryableDeliveryError(
        new Error("Webhook delivery failed with HTTP 404."),
      ),
    ).toBe(false);
  });

  it("caps exponential backoff at maxDelayMs", async () => {
    const deliver = vi
      .fn()
      .mockRejectedValueOnce(new Error("Network unavailable"))
      .mockRejectedValueOnce(new Error("Network unavailable"))
      .mockRejectedValueOnce(new Error("Network unavailable"))
      .mockResolvedValueOnce(undefined);

    const delays: number[] = [];

    const sink = new RetryingAlertSink(createSink(deliver), {
      maxAttempts: 4,
      baseDelayMs: 500,
      maxDelayMs: 750,
      sleep: async (milliseconds) => {
        delays.push(milliseconds);
      },
    });

    await sink.deliver(alert);

    expect(delays).toEqual([500, 750, 750]);
  });

  it("applies configurable jitter", async () => {
    const deliver = vi
      .fn()
      .mockRejectedValueOnce(new Error("Temporary failure"))
      .mockResolvedValueOnce(undefined);

    const sleep = vi.fn().mockResolvedValue(undefined);

    const sink = new RetryingAlertSink(createSink(deliver), {
      maxAttempts: 2,
      baseDelayMs: 100,
      maxDelayMs: 1_000,
      jitterRatio: 0.5,
      random: () => 0.5,
      sleep,
    });

    await sink.deliver(alert);

    expect(sleep).toHaveBeenCalledWith(100);
  });

  it("calls onRetry with attempt information", async () => {
    const error = new Error("Temporary failure");

    const deliver = vi
      .fn()
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce(undefined);

    const onRetry = vi.fn();

    const sink = new RetryingAlertSink(createSink(deliver), {
      maxAttempts: 2,
      baseDelayMs: 100,
      maxDelayMs: 1_000,
      sleep: vi.fn().mockResolvedValue(undefined),
      onRetry,
    });

    await sink.deliver(alert);

    expect(onRetry).toHaveBeenCalledWith({
      attempt: 1,
      nextDelayMs: 100,
      error,
    });
  });

  it("continues retrying if the retry callback itself fails", async () => {
    const deliver = vi
      .fn()
      .mockRejectedValueOnce(new Error("Temporary failure"))
      .mockResolvedValueOnce(undefined);

    const sink = new RetryingAlertSink(createSink(deliver), {
      maxAttempts: 2,
      baseDelayMs: 100,
      maxDelayMs: 1_000,
      sleep: vi.fn().mockResolvedValue(undefined),
      onRetry: () => {
        throw new Error("Logging failed");
      },
    });

    await expect(sink.deliver(alert)).resolves.toBeUndefined();
    expect(deliver).toHaveBeenCalledTimes(2);
  });

  it("validates retry configuration", () => {
    const base = {
      maxAttempts: 3,
      baseDelayMs: 100,
      maxDelayMs: 1_000,
    };

    expect(
      () =>
        new RetryingAlertSink(createSink(vi.fn()), {
          ...base,
          maxAttempts: 0,
        }),
    ).toThrow("maxAttempts must be a positive safe integer.");

    expect(
      () =>
        new RetryingAlertSink(createSink(vi.fn()), {
          ...base,
          baseDelayMs: -1,
        }),
    ).toThrow("baseDelayMs must be a non-negative safe integer.");

    expect(
      () =>
        new RetryingAlertSink(createSink(vi.fn()), {
          ...base,
          maxDelayMs: -1,
        }),
    ).toThrow("maxDelayMs must be a non-negative safe integer.");

    expect(
      () =>
        new RetryingAlertSink(createSink(vi.fn()), {
          ...base,
          maxDelayMs: 50,
        }),
    ).toThrow(
      "maxDelayMs must be greater than or equal to baseDelayMs.",
    );

    expect(
      () =>
        new RetryingAlertSink(createSink(vi.fn()), {
          ...base,
          jitterRatio: 1.5,
        }),
    ).toThrow("jitterRatio must be between 0 and 1.");
  });
});
