
import { describe, expect, it } from "vitest";
import {
  createObservatoryMetrics,
} from "./observatory-metrics.js";

describe("Observatory metrics", () => {
  it("starts with zero request counters", () => {
    const metrics = createObservatoryMetrics({
      clock: () => 1000,
    });

    expect(metrics.snapshot()).toMatchObject({
      startedAt: 1000,
      uptimeMs: 0,
      totalRequests: 0,
      activeRequests: 0,
      totalDurationMs: 0,
      averageDurationMs: 0,
      methods: {},
      statusCodes: {},
    });
  });

  it("records a completed request", () => {
    let now = 1000;

    const metrics = createObservatoryMetrics({
      clock: () => now,
    });

    const complete = metrics.beginRequest("GET");

    now = 1050;
    complete(200);

    expect(metrics.snapshot()).toMatchObject({
      totalRequests: 1,
      activeRequests: 0,
      totalDurationMs: 50,
      averageDurationMs: 50,
      methods: { GET: 1 },
      statusCodes: { "200": 1 },
    });
  });

  it("tracks active requests", () => {
    const metrics = createObservatoryMetrics({
      clock: () => 1000,
    });

    const complete = metrics.beginRequest("POST");

    expect(metrics.snapshot().activeRequests).toBe(1);

    complete(201);

    expect(metrics.snapshot().activeRequests).toBe(0);
  });

  it("tracks multiple HTTP methods", () => {
    const metrics = createObservatoryMetrics({
      clock: () => 1000,
    });

    metrics.beginRequest("GET")(200);
    metrics.beginRequest("POST")(201);
    metrics.beginRequest("GET")(404);

    expect(metrics.snapshot().methods).toEqual({
      GET: 2,
      POST: 1,
    });
  });

  it("tracks multiple response status codes", () => {
    const metrics = createObservatoryMetrics({
      clock: () => 1000,
    });

    metrics.beginRequest("GET")(200);
    metrics.beginRequest("GET")(404);
    metrics.beginRequest("POST")(400);
    metrics.beginRequest("POST")(500);

    expect(metrics.snapshot().statusCodes).toEqual({
      "200": 1,
      "400": 1,
      "404": 1,
      "500": 1,
    });
  });

  it("calculates average request duration", () => {
    let now = 1000;

    const metrics = createObservatoryMetrics({
      clock: () => now,
    });

    const first = metrics.beginRequest("GET");
    now = 1020;
    first(200);

    const second = metrics.beginRequest("GET");
    now = 1060;
    second(200);

    expect(metrics.snapshot()).toMatchObject({
      totalRequests: 2,
      totalDurationMs: 60,
      averageDurationMs: 30,
    });
  });

  it("calculates uptime independently of request duration", () => {
    let now = 1000;

    const metrics = createObservatoryMetrics({
      clock: () => now,
    });

    now = 5000;

    expect(metrics.snapshot().uptimeMs).toBe(4000);
  });

  it("does not count a request more than once", () => {
    const metrics = createObservatoryMetrics({
      clock: () => 1000,
    });

    const complete = metrics.beginRequest("GET");

    complete(200);
    complete(500);

    expect(metrics.snapshot()).toMatchObject({
      totalRequests: 1,
      statusCodes: { "200": 1 },
    });
  });

  it("normalizes invalid methods", () => {
    const metrics = createObservatoryMetrics({
      clock: () => 1000,
    });

    metrics.beginRequest(undefined)(200);
    metrics.beginRequest("invalid method")(200);

    expect(metrics.snapshot().methods).toEqual({
      UNKNOWN: 2,
    });
  });

  it("normalizes invalid status codes", () => {
    const metrics = createObservatoryMetrics({
      clock: () => 1000,
    });

    metrics.beginRequest("GET")(999);

    expect(metrics.snapshot().statusCodes).toEqual({
      UNKNOWN: 1,
    });
  });

  it("does not expose mutable internal counter maps", () => {
    const metrics = createObservatoryMetrics({
      clock: () => 1000,
    });

    metrics.beginRequest("GET")(200);

    const first = metrics.snapshot();

    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.methods)).toBe(true);
    expect(Object.isFrozen(first.statusCodes)).toBe(true);

    expect(() => {
      (first.methods as Record<string, number>).GET = 999;
    }).toThrow();

    expect(metrics.snapshot().methods).toEqual({
      GET: 1,
    });
  });

  it("rejects an invalid initial clock", () => {
    expect(() =>
      createObservatoryMetrics({
        clock: () => NaN,
      }),
    ).toThrow("The metrics clock returned an invalid timestamp.");
  });

  it("rejects an invalid clock when taking a snapshot", () => {
    let now = 1000;

    const metrics = createObservatoryMetrics({
      clock: () => now,
    });

    now = Infinity;

    expect(() => metrics.snapshot()).toThrow(
      "The metrics clock returned an invalid timestamp.",
    );
  });
});
