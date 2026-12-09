
import { describe, expect, it } from "vitest";

import {
  ObservatoryRateLimiter,
} from "./observatory-rate-limiter.js";

describe("ObservatoryRateLimiter", () => {
  it("allows requests within the configured limit", () => {
    const limiter = new ObservatoryRateLimiter();

    expect(
      limiter.consume("client-a", 3, 60_000, 1000),
    ).toMatchObject({
      allowed: true,
      remaining: 2,
    });

    expect(
      limiter.consume("client-a", 3, 60_000, 1000),
    ).toMatchObject({
      allowed: true,
      remaining: 1,
    });

    expect(
      limiter.consume("client-a", 3, 60_000, 1000),
    ).toMatchObject({
      allowed: true,
      remaining: 0,
    });
  });

  it("rejects requests after the limit is reached", () => {
    const limiter = new ObservatoryRateLimiter();

    limiter.consume("client-a", 2, 60_000, 1000);
    limiter.consume("client-a", 2, 60_000, 1000);

    expect(
      limiter.consume("client-a", 2, 60_000, 1000),
    ).toMatchObject({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 60,
    });
  });

  it("resets a bucket after its time window expires", () => {
    const limiter = new ObservatoryRateLimiter();

    limiter.consume("client-a", 1, 1000, 1000);

    expect(
      limiter.consume("client-a", 1, 1000, 1500).allowed,
    ).toBe(false);

    expect(
      limiter.consume("client-a", 1, 1000, 2000),
    ).toMatchObject({
      allowed: true,
      remaining: 0,
    });
  });

  it("keeps different clients isolated", () => {
    const limiter = new ObservatoryRateLimiter();

    limiter.consume("client-a", 1, 60_000, 1000);

    expect(
      limiter.consume("client-a", 1, 60_000, 1000).allowed,
    ).toBe(false);

    expect(
      limiter.consume("client-b", 1, 60_000, 1000).allowed,
    ).toBe(true);
  });

  it("keeps different rate-limit keys isolated", () => {
    const limiter = new ObservatoryRateLimiter();

    limiter.consume("client-a:read", 1, 60_000, 1000);

    expect(
      limiter.consume("client-a:write", 1, 60_000, 1000).allowed,
    ).toBe(true);
  });

  it("removes expired buckets", () => {
    const limiter = new ObservatoryRateLimiter();

    limiter.consume("client-a", 5, 1000, 1000);
    limiter.consume("client-b", 5, 1000, 1000);

    expect(limiter.size).toBe(2);

    limiter.consume("client-c", 5, 1000, 2000);

    expect(limiter.size).toBe(1);
  });

  it("fails closed when the bucket capacity is exhausted", () => {
    const limiter = new ObservatoryRateLimiter({
      maxEntries: 1,
    });

    limiter.consume("client-a", 5, 60_000, 1000);

    expect(
      limiter.consume("client-b", 5, 60_000, 1000),
    ).toMatchObject({
      allowed: false,
      remaining: 0,
    });

    expect(limiter.size).toBe(1);
  });

  it("rejects invalid constructor capacity", () => {
    expect(
      () => new ObservatoryRateLimiter({ maxEntries: 0 }),
    ).toThrow(/maxEntries/);
  });

  it("rejects invalid rate-limit arguments", () => {
    const limiter = new ObservatoryRateLimiter();

    expect(
      () => limiter.consume("", 5, 1000),
    ).toThrow(/key is required/);

    expect(
      () => limiter.consume("client-a", 0, 1000),
    ).toThrow(/positive safe integer/);

    expect(
      () => limiter.consume("client-a", 5, 0),
    ).toThrow(/positive safe integer/);

    expect(
      () => limiter.consume("client-a", 5, 1000, -1),
    ).toThrow(/non-negative safe integer/);
  });
});
