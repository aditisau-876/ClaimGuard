import { describe, expect, it } from "vitest";
import {
  normalizeIntervals,
  unionIntervals,
  intersectIntervals,
  complementIntervals,
  intervalContains,
  intervalDuration,
} from "./intervals.js";

describe("interval mathematics", () => {
  it("merges overlapping intervals", () => {
    expect(
      normalizeIntervals([
        { start: 0, end: 10 },
        { start: 5, end: 15 },
        { start: 12, end: 20 },
      ]),
    ).toEqual([{ start: 0, end: 20 }]);
  });

  it("merges adjacent intervals", () => {
    expect(
      normalizeIntervals([
        { start: 0, end: 5 },
        { start: 5, end: 10 },
      ]),
    ).toEqual([{ start: 0, end: 10 }]);
  });

  it("removes invalid intervals", () => {
    expect(
      normalizeIntervals([
        { start: 5, end: 5 },
        { start: 10, end: 3 },
        { start: 0, end: 4 },
      ]),
    ).toEqual([{ start: 0, end: 4 }]);
  });

  it("calculates union", () => {
    expect(
      unionIntervals(
        [{ start: 0, end: 10 }],
        [{ start: 5, end: 15 }],
      ),
    ).toEqual([{ start: 0, end: 15 }]);
  });

  it("calculates intersection", () => {
    expect(
      intersectIntervals(
        [{ start: 0, end: 10 }],
        [{ start: 5, end: 15 }],
      ),
    ).toEqual([{ start: 5, end: 10 }]);
  });

  it("calculates complement within bounds", () => {
    expect(
      complementIntervals(
        [{ start: 3, end: 7 }],
        { start: 0, end: 10 },
      ),
    ).toEqual([
      { start: 0, end: 3 },
      { start: 7, end: 10 },
    ]);
  });

  it("checks interval membership using half-open bounds", () => {
    const intervals = [{ start: 10, end: 20 }];

    expect(intervalContains(intervals, 10)).toBe(true);
    expect(intervalContains(intervals, 19)).toBe(true);
    expect(intervalContains(intervals, 20)).toBe(false);
  });

  it("calculates duration", () => {
    expect(
      intervalDuration([
        { start: 0, end: 10 },
        { start: 20, end: 30 },
      ]),
    ).toBe(20);
  });
});