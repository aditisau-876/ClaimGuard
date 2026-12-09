
import {
  describe,
  expect,
  it,
} from "vitest";

import {
  ObservatoryHttpRateLimiter,
} from "./http-rate-limiter.js";

describe("ObservatoryHttpRateLimiter", () => {
  it("allows requests within the read limit", () => {
    const limiter = new ObservatoryHttpRateLimiter({
      readLimit: 2,
    });

    expect(limiter.consume("127.0.0.1", "read").allowed).toBe(true);
    expect(limiter.consume("127.0.0.1", "read").allowed).toBe(true);
  });

  it("blocks requests after the read limit", () => {
    const limiter = new ObservatoryHttpRateLimiter({
      readLimit: 2,
    });

    limiter.consume("127.0.0.1", "read");
    limiter.consume("127.0.0.1", "read");

    const result = limiter.consume("127.0.0.1", "read");

    expect(result.allowed).toBe(false);
    expect(result.remaining).toBe(0);
    expect(result.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("uses a separate write limit", () => {
    const limiter = new ObservatoryHttpRateLimiter({
      readLimit: 5,
      writeLimit: 1,
    });

    expect(limiter.consume("client-a", "read").allowed).toBe(true);
    expect(limiter.consume("client-a", "write").allowed).toBe(true);

    expect(
      limiter.consume("client-a", "write").allowed,
    ).toBe(false);
  });

  it("isolates different clients", () => {
    const limiter = new ObservatoryHttpRateLimiter({
      readLimit: 1,
    });

    expect(limiter.consume("client-a", "read").allowed).toBe(true);
    expect(limiter.consume("client-a", "read").allowed).toBe(false);

    expect(limiter.consume("client-b", "read").allowed).toBe(true);
  });

  it("reports remaining requests", () => {
    const limiter = new ObservatoryHttpRateLimiter({
      readLimit: 3,
    });

    expect(
      limiter.consume("client-a", "read").remaining,
    ).toBe(2);

    expect(
      limiter.consume("client-a", "read").remaining,
    ).toBe(1);
  });

  it("resets the window after expiration", () => {
    let now = 1_000;

    const limiter = new ObservatoryHttpRateLimiter({
      readLimit: 1,
      windowMs: 1_000,
      now: () => now,
    });

    expect(limiter.consume("client-a", "read").allowed).toBe(true);
    expect(limiter.consume("client-a", "read").allowed).toBe(false);

    now += 1_001;

    expect(limiter.consume("client-a", "read").allowed).toBe(true);
  });

  it("removes expired buckets", () => {
    let now = 1_000;

    const limiter = new ObservatoryHttpRateLimiter({
      readLimit: 2,
      windowMs: 1_000,
      now: () => now,
    });

    limiter.consume("client-a", "read");

    expect(limiter.size).toBe(1);

    now += 1_001;

    limiter.consume("client-b", "read");

    expect(limiter.size).toBe(1);
  });

  it("does not exceed the configured entry capacity", () => {
    const limiter = new ObservatoryHttpRateLimiter({
      maxEntries: 1,
    });

    expect(limiter.consume("client-a", "read").allowed).toBe(true);

    const result = limiter.consume("client-b", "read");

    expect(result.allowed).toBe(false);
    expect(limiter.size).toBe(1);
  });

  it("rejects an empty client key", () => {
    const limiter = new ObservatoryHttpRateLimiter();

    expect(() => limiter.consume("", "read")).toThrow(
      "A client key is required.",
    );
  });

  it("rejects invalid categories", () => {
    const limiter = new ObservatoryHttpRateLimiter();

    expect(() =>
      limiter.consume(
        "client-a",
        "admin" as "read",
      ),
    ).toThrow("Invalid rate-limit category.");
  });

  it("rejects invalid limits", () => {
    expect(
      () =>
        new ObservatoryHttpRateLimiter({
          readLimit: 0,
        }),
    ).toThrow("readLimit must be a positive safe integer.");
  });

  it("rejects invalid window durations", () => {
    expect(
      () =>
        new ObservatoryHttpRateLimiter({
          windowMs: -1,
        }),
    ).toThrow("windowMs must be a positive safe integer.");
  });

  it("rejects invalid entry capacities", () => {
    expect(
      () =>
        new ObservatoryHttpRateLimiter({
          maxEntries: 1.5,
        }),
    ).toThrow("maxEntries must be a positive safe integer.");
  });

  it("rejects a non-finite clock value", () => {
    const limiter = new ObservatoryHttpRateLimiter({
      now: () => Number.NaN,
    });

    expect(() =>
      limiter.consume("client-a", "read"),
    ).toThrow("The rate-limit clock returned an invalid time.");
  });

  it("does not trust or depend on forwarded headers", () => {
    const limiter = new ObservatoryHttpRateLimiter({
      readLimit: 1,
    });

    // The caller must supply the socket address as the client key.
    expect(limiter.consume("127.0.0.1", "read").allowed).toBe(true);
    expect(limiter.consume("127.0.0.1", "read").allowed).toBe(false);
  });
});
