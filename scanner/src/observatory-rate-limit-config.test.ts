
import { describe, expect, it } from "vitest";

import {
  DEFAULT_OBSERVATORY_RATE_LIMITS,
  resolveObservatoryRateLimitConfig,
} from "./observatory-rate-limit-config.js";

describe("Observatory rate limit configuration", () => {
  it("uses secure defaults when no configuration is provided", () => {
    expect(
      resolveObservatoryRateLimitConfig(),
    ).toEqual({
      readRequestsPerMinute: 120,
      writeRequestsPerMinute: 10,
      maxEntries: 1000,
    });
  });

  it("exposes immutable default configuration", () => {
    expect(
      Object.isFrozen(DEFAULT_OBSERVATORY_RATE_LIMITS),
    ).toBe(true);
  });

  it("allows custom read limits", () => {
    expect(
      resolveObservatoryRateLimitConfig({
        readRequestsPerMinute: 200,
      }).readRequestsPerMinute,
    ).toBe(200);
  });

  it("allows custom write limits", () => {
    expect(
      resolveObservatoryRateLimitConfig({
        writeRequestsPerMinute: 25,
      }).writeRequestsPerMinute,
    ).toBe(25);
  });

  it("allows custom bucket capacity", () => {
    expect(
      resolveObservatoryRateLimitConfig({
        maxEntries: 5000,
      }).maxEntries,
    ).toBe(5000);
  });

  it("preserves defaults for unspecified values", () => {
    expect(
      resolveObservatoryRateLimitConfig({
        writeRequestsPerMinute: 20,
      }),
    ).toEqual({
      readRequestsPerMinute: 120,
      writeRequestsPerMinute: 20,
      maxEntries: 1000,
    });
  });

  it("rejects null configuration", () => {
    expect(
      () => resolveObservatoryRateLimitConfig(null as never),
    ).toThrow(/must be an object/);
  });

  it("rejects array configuration", () => {
    expect(
      () => resolveObservatoryRateLimitConfig([] as never),
    ).toThrow(/must be an object/);
  });

  it("rejects unknown configuration properties", () => {
    expect(
      () =>
        resolveObservatoryRateLimitConfig({
          unknownOption: 10,
        } as never),
    ).toThrow(/Unsupported rate limit option/);
  });

  it.each([
    0,
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    100_001,
  ])("rejects invalid read limit %s", (value) => {
    expect(
      () =>
        resolveObservatoryRateLimitConfig({
          readRequestsPerMinute: value,
        }),
    ).toThrow(/readRequestsPerMinute/);
  });

  it.each([
    0,
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    100_001,
  ])("rejects invalid write limit %s", (value) => {
    expect(
      () =>
        resolveObservatoryRateLimitConfig({
          writeRequestsPerMinute: value,
        }),
    ).toThrow(/writeRequestsPerMinute/);
  });

  it.each([
    0,
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    100_001,
  ])("rejects invalid bucket capacity %s", (value) => {
    expect(
      () =>
        resolveObservatoryRateLimitConfig({
          maxEntries: value,
        }),
    ).toThrow(/maxEntries/);
  });

  it("does not mutate the caller's configuration", () => {
    const input = {
      readRequestsPerMinute: 300,
      writeRequestsPerMinute: 30,
      maxEntries: 2000,
    };

    const original = { ...input };

    resolveObservatoryRateLimitConfig(input);

    expect(input).toEqual(original);
  });

  it("returns a frozen resolved configuration", () => {
    const config = resolveObservatoryRateLimitConfig();

    expect(Object.isFrozen(config)).toBe(true);
  });
});
