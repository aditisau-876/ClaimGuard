
import { describe, expect, it, vi } from "vitest";

import {
  createObservatoryLogger,
  type ObservatoryLogLevel,
} from "./observatory-logger.js";

describe("Observatory structured logger", () => {
  const fixedDate = new Date("2026-12-09T12:00:00.000Z");

  function createTestLogger() {
    const write = vi.fn<
      (serializedRecord: string, level: ObservatoryLogLevel) => void
    >();

    const logger = createObservatoryLogger({
      write,
      clock: () => new Date(fixedDate),
    });

    return { logger, write };
  }

  it("writes structured informational logs", () => {
    const { logger, write } = createTestLogger();

    logger.info("Observatory started");

    expect(write).toHaveBeenCalledTimes(1);

    const [serialized, level] = write.mock.calls[0]!;

    expect(level).toBe("info");
    expect(JSON.parse(serialized)).toEqual({
      timestamp: fixedDate.toISOString(),
      level: "info",
      message: "Observatory started",
    });
  });

  it("writes debug logs", () => {
    const { logger, write } = createTestLogger();

    logger.debug("Debug event");

    expect(write.mock.calls[0]?.[1]).toBe("debug");
  });

  it("writes warning logs", () => {
    const { logger, write } = createTestLogger();

    logger.warn("Slow request");

    expect(write.mock.calls[0]?.[1]).toBe("warn");
  });

  it("writes error logs", () => {
    const { logger, write } = createTestLogger();

    logger.error("Request failed");

    expect(write.mock.calls[0]?.[1]).toBe("error");
  });

  it("includes structured context", () => {
    const { logger, write } = createTestLogger();

    logger.info("Scan completed", {
      scanId: "scan-123",
      scannedCount: 25,
    });

    const record = JSON.parse(
      write.mock.calls[0]![0],
    );

    expect(record.context).toEqual({
      scanId: "scan-123",
      scannedCount: 25,
    });
  });

  it("serializes Error values safely", () => {
    const { logger, write } = createTestLogger();

    logger.error("Scan failed", {
      error: new Error("Horizon unavailable"),
    });

    const record = JSON.parse(
      write.mock.calls[0]![0],
    );

    expect(record.context.error).toEqual({
      name: "Error",
      message: "Horizon unavailable",
    });
  });

  it("serializes bigint values as strings", () => {
    const { logger, write } = createTestLogger();

    logger.info("Ledger processed", {
      ledger: 12345678901234567890n,
    });

    const record = JSON.parse(
      write.mock.calls[0]![0],
    );

    expect(record.context.ledger).toBe(
      "12345678901234567890",
    );
  });

  it("handles circular context references", () => {
    const { logger, write } = createTestLogger();

    const context: Record<string, unknown> = {
      event: "test",
    };

    context.self = context;

    expect(() => {
      logger.info("Circular context", context);
    }).not.toThrow();

    const record = JSON.parse(
      write.mock.calls[0]![0],
    );

    expect(record.context.self).toBe("[Circular]");
  });

  it("does not mutate supplied context", () => {
    const { logger } = createTestLogger();

    const context = {
      scanId: "scan-456",
      nested: {
        count: 10,
      },
    };

    const original = structuredClone(context);

    logger.info("Context test", context);

    expect(context).toEqual(original);
  });

  it("rejects an empty message", () => {
    const { logger, write } = createTestLogger();

    expect(() => logger.info("  ")).toThrow(
      "A non-empty log message is required.",
    );

    expect(write).not.toHaveBeenCalled();
  });

  it("rejects an invalid clock result", () => {
    const write = vi.fn();

    const logger = createObservatoryLogger({
      write,
      clock: () => new Date(Number.NaN),
    });

    expect(() => logger.info("Test")).toThrow(
      "The logger clock returned an invalid date.",
    );

    expect(write).not.toHaveBeenCalled();
  });

  it("returns an immutable logger", () => {
    const { logger } = createTestLogger();

    expect(Object.isFrozen(logger)).toBe(true);
  });
});
