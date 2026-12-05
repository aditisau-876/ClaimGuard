import { describe, expect, it } from "vitest";

import { createRateLimiter } from "./rate-limiter.js";

describe("createRateLimiter", () => {
  it("allows requests up to the configured limit", () => {
    const limiter = createRateLimiter({
      windowMs: 60_000,
      maxRequests: 3,
      now: () => 1_000,
    });

    expect(limiter.check("client-a")).toMatchObject({
      allowed: true,
      limit: 3,
      remaining: 2,
    });

    expect(limiter.check("client-a")).toMatchObject({
      allowed: true,
      limit: 3,
      remaining: 1,
    });

    expect(limiter.check("client-a")).toMatchObject({
      allowed: true,
      limit: 3,
      remaining: 0,
    });
  });

  it("blocks requests after the configured limit", () => {
    const limiter = createRateLimiter({
      windowMs: 60_000,
      maxRequests: 2,
      now: () => 10_000,
    });

    limiter.check("client-a");
    limiter.check("client-a");

    expect(limiter.check("client-a")).toMatchObject({
      allowed: false,
      limit: 2,
      remaining: 0,
      resetAt: 70_000,
      retryAfterSeconds: 60,
    });
  });

  it("keeps separate limits for different clients", () => {
    const limiter = createRateLimiter({
      windowMs: 60_000,
      maxRequests: 1,
      now: () => 10_000,
    });

    expect(limiter.check("client-a").allowed).toBe(true);
    expect(limiter.check("client-b").allowed).toBe(true);
    expect(limiter.check("client-a").allowed).toBe(false);
  });

  it("resets a client's quota after the window expires", () => {
    let currentTime = 10_000;

    const limiter = createRateLimiter({
      windowMs: 1_000,
      maxRequests: 1,
      now: () => currentTime,
    });

    expect(limiter.check("client-a").allowed).toBe(true);
    expect(limiter.check("client-a").allowed).toBe(false);

    currentTime = 11_000;

    expect(limiter.check("client-a")).toMatchObject({
      allowed: true,
      remaining: 0,
      resetAt: 12_000,
    });
  });

  it("removes expired entries before enforcing the entry limit", () => {
    let currentTime = 0;

    const limiter = createRateLimiter({
      windowMs: 1_000,
      maxRequests: 1,
      maxEntries: 1,
      now: () => currentTime,
    });

    expect(limiter.check("client-a").allowed).toBe(true);
    expect(limiter.size()).toBe(1);

    currentTime = 1_000;

    expect(limiter.check("client-b").allowed).toBe(true);
    expect(limiter.size()).toBe(1);
  });

  it("does not evict active entries when the entry limit is reached", () => {
    const limiter = createRateLimiter({
      windowMs: 60_000,
      maxRequests: 2,
      maxEntries: 1,
      now: () => 10_000,
    });

    expect(limiter.check("client-a").allowed).toBe(true);

    expect(limiter.check("client-b")).toMatchObject({
      allowed: false,
      limit: 2,
      remaining: 0,
    });

    expect(limiter.size()).toBe(1);
    expect(limiter.check("client-a").allowed).toBe(true);
  });

  it("supports clearing all client windows", () => {
    const limiter = createRateLimiter({
      windowMs: 60_000,
      maxRequests: 2,
      now: () => 10_000,
    });

    limiter.check("client-a");
    limiter.check("client-b");

    expect(limiter.size()).toBe(2);

    limiter.clear();

    expect(limiter.size()).toBe(0);
    expect(limiter.check("client-a").allowed).toBe(true);
  });

  it("rejects invalid configuration", () => {
    expect(() =>
      createRateLimiter({
        windowMs: 0,
        maxRequests: 10,
      }),
    ).toThrow("windowMs must be a positive safe integer.");

    expect(() =>
      createRateLimiter({
        windowMs: 1_000,
        maxRequests: 0,
      }),
    ).toThrow("maxRequests must be a positive safe integer.");

    expect(() =>
      createRateLimiter({
        windowMs: 1_000,
        maxRequests: 10,
        maxEntries: 0,
      }),
    ).toThrow("maxEntries must be a positive safe integer.");
  });

  it("rejects invalid client keys", () => {
    const limiter = createRateLimiter({
      windowMs: 60_000,
      maxRequests: 10,
    });

    expect(() => limiter.check("")).toThrow(
      "Rate-limit key must contain 1–256 characters.",
    );

    expect(() => limiter.check("a".repeat(257))).toThrow(
      "Rate-limit key must contain 1–256 characters.",
    );
  });

  it("rejects a non-finite clock value", () => {
    const limiter = createRateLimiter({
      windowMs: 60_000,
      maxRequests: 10,
      now: () => Number.NaN,
    });

    expect(() => limiter.check("client-a")).toThrow(
      "Rate-limiter clock returned an invalid time.",
    );
  });
});