
import { describe, expect, it, vi } from "vitest";
import {
  createObservatoryRequestContext,
  resolveObservatoryRequestId,
} from "./observatory-request-context.js";

describe("Observatory request context", () => {
  it("preserves a valid incoming request ID", () => {
    expect(
      resolveObservatoryRequestId("client-request-123"),
    ).toBe("client-request-123");
  });

  it("generates an ID when the header is missing", () => {
    const factory = vi.fn(() => "generated-request-123");

    expect(
      resolveObservatoryRequestId(undefined, factory),
    ).toBe("generated-request-123");

    expect(factory).toHaveBeenCalledOnce();
  });

  it("generates an ID when the header is an array", () => {
    const factory = vi.fn(() => "generated-request-456");

    expect(
      resolveObservatoryRequestId(
        ["first", "second"],
        factory,
      ),
    ).toBe("generated-request-456");
  });

  it.each([
    "",
    "contains spaces",
    "contains\nnewline",
    "contains/slash",
    "a".repeat(129),
  ])("rejects an invalid incoming ID: %s", (value) => {
    const factory = vi.fn(() => "safe-generated-id");

    expect(
      resolveObservatoryRequestId(value, factory),
    ).toBe("safe-generated-id");
  });

  it("accepts permitted punctuation", () => {
    expect(
      resolveObservatoryRequestId("req_123.test:456-abc"),
    ).toBe("req_123.test:456-abc");
  });

  it("rejects an invalid generated ID", () => {
    expect(() =>
      resolveObservatoryRequestId(
        undefined,
        () => "invalid generated id",
      ),
    ).toThrow("The request ID factory returned an invalid ID.");
  });

  it("creates a request context with a timestamp", () => {
    const context = createObservatoryRequestContext(
      "request-789",
      () => 12345,
    );

    expect(context).toEqual({
      requestId: "request-789",
      startedAt: 12345,
    });
  });

  it("generates an ID when creating a context without a header", () => {
    const context = createObservatoryRequestContext(
      undefined,
      () => 100,
      () => "generated-context-id",
    );

    expect(context.requestId).toBe("generated-context-id");
    expect(context.startedAt).toBe(100);
  });

  it("rejects an invalid clock value", () => {
    expect(() =>
      createObservatoryRequestContext(undefined, () => NaN),
    ).toThrow("The request clock returned an invalid timestamp.");
  });

  it("rejects a negative clock value", () => {
    expect(() =>
      createObservatoryRequestContext(undefined, () => -1),
    ).toThrow("The request clock returned an invalid timestamp.");
  });

  it("returns an immutable context", () => {
    const context = createObservatoryRequestContext(
      "immutable-request",
      () => 200,
    );

    expect(Object.isFrozen(context)).toBe(true);
  });
});
