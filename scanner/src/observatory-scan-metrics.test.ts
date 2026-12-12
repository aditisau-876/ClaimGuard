
import {
  describe,
  expect,
  it,
} from "vitest";

import {
  createObservatoryScanMetrics,
} from "./observatory-scan-metrics.js";

describe("Observatory scan metrics", () => {
  it("starts with zero counters", () => {
    const metrics = createObservatoryScanMetrics({
      clock: () => 1_000,
    });

    expect(metrics.snapshot()).toEqual({
      totalScans: 0,
      activeScans: 0,
      completedScans: 0,
      failedScans: 0,
      totalRecordsProcessed: 0,
      totalDurationMs: 0,
      averageDurationMs: 0,
      lastStartedAt: null,
      lastFinishedAt: null,
    });
  });

  it("records a newly started scan", () => {
    const metrics = createObservatoryScanMetrics({
      clock: () => 1_000,
    });

    metrics.beginScan();

    const snapshot = metrics.snapshot();

    expect(snapshot.totalScans).toBe(1);
    expect(snapshot.activeScans).toBe(1);
    expect(snapshot.lastStartedAt).toBe(1_000);
  });

  it("records successful completion", () => {
    let now = 1_000;

    const metrics = createObservatoryScanMetrics({
      clock: () => now,
    });

    const scan = metrics.beginScan();

    now = 1_500;
    scan.finish("completed");

    const snapshot = metrics.snapshot();

    expect(snapshot.totalScans).toBe(1);
    expect(snapshot.activeScans).toBe(0);
    expect(snapshot.completedScans).toBe(1);
    expect(snapshot.failedScans).toBe(0);
    expect(snapshot.totalDurationMs).toBe(500);
    expect(snapshot.averageDurationMs).toBe(500);
    expect(snapshot.lastFinishedAt).toBe(1_500);
  });

  it("records failed scans", () => {
    let now = 2_000;

    const metrics = createObservatoryScanMetrics({
      clock: () => now,
    });

    const scan = metrics.beginScan();

    now = 2_300;
    scan.finish("failed");

    const snapshot = metrics.snapshot();

    expect(snapshot.failedScans).toBe(1);
    expect(snapshot.completedScans).toBe(0);
    expect(snapshot.activeScans).toBe(0);
    expect(snapshot.totalDurationMs).toBe(300);
  });

  it("tracks processed records incrementally", () => {
    const metrics = createObservatoryScanMetrics();

    const scan = metrics.beginScan();

    scan.recordProgress(10);
    scan.recordProgress(25);
    scan.recordProgress(40);

    expect(
      metrics.snapshot().totalRecordsProcessed,
    ).toBe(40);
  });

  it("does not double-count repeated progress", () => {
    const metrics = createObservatoryScanMetrics();

    const scan = metrics.beginScan();

    scan.recordProgress(20);
    scan.recordProgress(20);

    expect(
      metrics.snapshot().totalRecordsProcessed,
    ).toBe(20);
  });

  it("supports multiple independent scans", () => {
    let now = 1_000;

    const metrics = createObservatoryScanMetrics({
      clock: () => now,
    });

    const first = metrics.beginScan();
    const second = metrics.beginScan();

    first.recordProgress(10);
    second.recordProgress(15);

    expect(metrics.snapshot().activeScans).toBe(2);

    now = 2_000;
    first.finish("completed");

    now = 3_000;
    second.finish("failed");

    const snapshot = metrics.snapshot();

    expect(snapshot.totalScans).toBe(2);
    expect(snapshot.completedScans).toBe(1);
    expect(snapshot.failedScans).toBe(1);
    expect(snapshot.activeScans).toBe(0);
    expect(snapshot.totalRecordsProcessed).toBe(25);
    expect(snapshot.totalDurationMs).toBe(3_000);
    expect(snapshot.averageDurationMs).toBe(1_500);
  });

  it("does not count a scan twice when finish is repeated", () => {
    const metrics = createObservatoryScanMetrics();

    const scan = metrics.beginScan();

    scan.finish("completed");
    scan.finish("failed");

    const snapshot = metrics.snapshot();

    expect(snapshot.completedScans).toBe(1);
    expect(snapshot.failedScans).toBe(0);
    expect(snapshot.totalScans).toBe(1);
    expect(snapshot.activeScans).toBe(0);
  });

  it("rejects progress updates after completion", () => {
    const metrics = createObservatoryScanMetrics();

    const scan = metrics.beginScan();

    scan.finish("completed");

    expect(() => scan.recordProgress(1)).toThrow(
      "Cannot update progress after a scan has finished.",
    );
  });

  it("rejects decreasing progress", () => {
    const metrics = createObservatoryScanMetrics();

    const scan = metrics.beginScan();

    scan.recordProgress(20);

    expect(() => scan.recordProgress(10)).toThrow(
      "Scan progress cannot move backwards.",
    );
  });

  it.each([
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.MAX_SAFE_INTEGER + 1,
  ])("rejects invalid progress value %s", (value) => {
    const metrics = createObservatoryScanMetrics();

    const scan = metrics.beginScan();

    expect(() => scan.recordProgress(value)).toThrow(
      "Processed record count must be a non-negative safe integer.",
    );
  });

  it("rejects an invalid clock", () => {
    const metrics = createObservatoryScanMetrics({
      clock: () => Number.NaN,
    });

    expect(() => metrics.beginScan()).toThrow(
      "The scan metrics clock returned an invalid timestamp.",
    );
  });

  it("restores validated cumulative metrics after a process restart", () => {
    const restored = createObservatoryScanMetrics({
      clock: () => 5_000,
    });

    restored.restore({
      totalScans: 3,
      activeScans: 0,
      completedScans: 2,
      failedScans: 1,
      totalRecordsProcessed: 125,
      totalDurationMs: 9_000,
      averageDurationMs: 3_000,
      lastStartedAt: 1_000,
      lastFinishedAt: 4_000,
    });

    expect(restored.snapshot()).toEqual({
      totalScans: 3,
      activeScans: 0,
      completedScans: 2,
      failedScans: 1,
      totalRecordsProcessed: 125,
      totalDurationMs: 9_000,
      averageDurationMs: 3_000,
      lastStartedAt: 1_000,
      lastFinishedAt: 4_000,
    });

    expect(() => restored.restore({
      totalScans: 1,
      activeScans: 1,
      completedScans: 0,
      failedScans: 0,
      totalRecordsProcessed: 0,
      totalDurationMs: 0,
      averageDurationMs: 0,
      lastStartedAt: 1_000,
      lastFinishedAt: null,
    })).toThrow("Scan metrics can only be restored before scan activity begins.");
  });

  it("rejects inconsistent persisted metrics", () => {
    const metrics = createObservatoryScanMetrics();

    expect(() => metrics.restore({
      totalScans: 2,
      activeScans: 0,
      completedScans: 1,
      failedScans: 0,
      totalRecordsProcessed: 0,
      totalDurationMs: 0,
      averageDurationMs: 0,
      lastStartedAt: null,
      lastFinishedAt: null,
    })).toThrow("Cannot restore invalid Observatory scan metrics.");
  });

  it("returns immutable snapshots", () => {
    const metrics = createObservatoryScanMetrics();

    const snapshot = metrics.snapshot();

    expect(Object.isFrozen(snapshot)).toBe(true);
  });

  it("does not allow invalid record counts to change metrics", () => {
    const metrics = createObservatoryScanMetrics();

    const scan = metrics.beginScan();

    expect(() => scan.recordProgress(-1)).toThrow();

    expect(
      metrics.snapshot().totalRecordsProcessed,
    ).toBe(0);

    expect(metrics.snapshot().activeScans).toBe(1);
  });

  it("handles zero-duration scans", () => {
    const metrics = createObservatoryScanMetrics({
      clock: () => 1_000,
    });

    const scan = metrics.beginScan();

    scan.finish("completed");

    expect(
      metrics.snapshot().totalDurationMs,
    ).toBe(0);
  });
});
