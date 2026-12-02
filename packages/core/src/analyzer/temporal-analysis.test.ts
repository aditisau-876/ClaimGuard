
import { describe, expect, it } from "vitest";

import type { Predicate } from "@claimguard/shared";

import { evaluatePredicate } from "../predicates/evaluate.js";
import {
  containsRelativePredicate,
  getPredicateWindows,
  hasClaimWindowAfter,
  isPredicateAlwaysTrue,
  isPredicateSatisfiable,
  isPredicateTrueAt,
} from "./temporal-analysis.js";

const CREATED_AT = 1_000;

function isInsideWindows(
  windows: Array<{ start: number; end: number }>,
  timestamp: number,
): boolean {
  return windows.some(
    (window) =>
      timestamp >= window.start &&
      timestamp < window.end,
  );
}

describe("temporal analysis regression tests", () => {
  describe("claim-window boundaries", () => {
    it("uses an inclusive start and exclusive absolute deadline", () => {
      const predicate: Predicate = {
        kind: "beforeAbsolute",
        timestamp: 2_000n,
      };

      const windows = getPredicateWindows(predicate, CREATED_AT);

      expect(isInsideWindows(windows, 1_999)).toBe(true);
      expect(isInsideWindows(windows, 2_000)).toBe(false);
      expect(isInsideWindows(windows, 2_001)).toBe(false);
    });

    it("uses the balance creation time for relative deadlines", () => {
      const predicate: Predicate = {
        kind: "beforeRelative",
        seconds: 600n,
      };

      const windows = getPredicateWindows(predicate, CREATED_AT);

      expect(isInsideWindows(windows, 1_599)).toBe(true);
      expect(isInsideWindows(windows, 1_600)).toBe(false);
    });
  });

  describe("predicate combinations", () => {
    it("returns the full timeline for an unconditional predicate", () => {
      const predicate: Predicate = { kind: "unconditional" };

      expect(getPredicateWindows(predicate, CREATED_AT)).toEqual([
        {
          start: Number.NEGATIVE_INFINITY,
          end: Number.POSITIVE_INFINITY,
        },
      ]);

      expect(isPredicateAlwaysTrue(predicate, CREATED_AT)).toBe(true);
    });

    it("returns no claim window for NOT unconditional", () => {
      const predicate: Predicate = {
        kind: "not",
        predicate: { kind: "unconditional" },
      };

      expect(getPredicateWindows(predicate, CREATED_AT)).toEqual([]);
      expect(isPredicateSatisfiable(predicate, CREATED_AT)).toBe(false);
    });

    it("returns the full timeline for NOT of an impossible predicate", () => {
      const predicate: Predicate = {
        kind: "not",
        predicate: {
          kind: "and",
          predicates: [
            {
              kind: "beforeAbsolute",
              timestamp: 1_000n,
            },
            {
              kind: "not",
              predicate: {
                kind: "beforeAbsolute",
                timestamp: 1_000n,
              },
            },
          ],
        },
      };

      expect(isPredicateAlwaysTrue(predicate, CREATED_AT)).toBe(true);
    });

    it("intersects AND predicate windows", () => {
      const predicate: Predicate = {
        kind: "and",
        predicates: [
          {
            kind: "beforeAbsolute",
            timestamp: 2_000n,
          },
          {
            kind: "beforeAbsolute",
            timestamp: 1_500n,
          },
        ],
      };

      expect(getPredicateWindows(predicate, CREATED_AT)).toEqual([
        {
          start: Number.NEGATIVE_INFINITY,
          end: 1_500,
        },
      ]);
    });

    it("unions OR predicate windows", () => {
      const predicate: Predicate = {
        kind: "or",
        predicates: [
          {
            kind: "beforeAbsolute",
            timestamp: 1_500n,
          },
          {
            kind: "beforeAbsolute",
            timestamp: 2_000n,
          },
        ],
      };

      expect(getPredicateWindows(predicate, CREATED_AT)).toEqual([
        {
          start: Number.NEGATIVE_INFINITY,
          end: 2_000,
        },
      ]);
    });

    it("handles empty AND and OR consistently with boolean evaluation", () => {
      const emptyAnd: Predicate = {
        kind: "and",
        predicates: [],
      };

      const emptyOr: Predicate = {
        kind: "or",
        predicates: [],
      };

      expect(isPredicateAlwaysTrue(emptyAnd, CREATED_AT)).toBe(true);
      expect(isPredicateSatisfiable(emptyOr, CREATED_AT)).toBe(false);
    });

    it("handles nested NOT, AND and OR combinations", () => {
      const predicate: Predicate = {
        kind: "and",
        predicates: [
          {
            kind: "beforeAbsolute",
            timestamp: 3_000n,
          },
          {
            kind: "or",
            predicates: [
              {
                kind: "beforeRelative",
                seconds: 500n,
              },
              {
                kind: "not",
                predicate: {
                  kind: "beforeAbsolute",
                  timestamp: 1_200n,
                },
              },
            ],
          },
        ],
      };

      const windows = getPredicateWindows(predicate, CREATED_AT);

      for (const timestamp of [
        999, 1_000, 1_199, 1_200, 1_499, 1_500, 2_000, 2_999, 3_000,
      ]) {
        expect(isInsideWindows(windows, timestamp)).toBe(
          evaluatePredicate(predicate, {
            balanceCreatedAt: CREATED_AT,
            currentTime: timestamp,
          }),
        );
      }
    });
  });

  describe("analysis helper functions", () => {
    it("detects relative predicates inside nested combinations", () => {
      const predicate: Predicate = {
        kind: "and",
        predicates: [
          {
            kind: "beforeAbsolute",
            timestamp: 2_000n,
          },
          {
            kind: "not",
            predicate: {
              kind: "beforeRelative",
              seconds: 60n,
            },
          },
        ],
      };

      expect(containsRelativePredicate(predicate)).toBe(true);
    });

    it("does not report relative predicates when none exist", () => {
      const predicate: Predicate = {
        kind: "or",
        predicates: [
          { kind: "unconditional" },
          {
            kind: "beforeAbsolute",
            timestamp: 2_000n,
          },
        ],
      };

      expect(containsRelativePredicate(predicate)).toBe(false);
    });

    it("checks whether a predicate is true at a timestamp", () => {
      const predicate: Predicate = {
        kind: "beforeAbsolute",
        timestamp: 2_000n,
      };

      expect(
        isPredicateTrueAt(predicate, CREATED_AT, 1_999),
      ).toBe(true);

      expect(
        isPredicateTrueAt(predicate, CREATED_AT, 2_000),
      ).toBe(false);
    });

    it("checks whether any claim window remains after a timestamp", () => {
      const predicate: Predicate = {
        kind: "beforeAbsolute",
        timestamp: 2_000n,
      };

      expect(
        hasClaimWindowAfter(predicate, CREATED_AT, 1_999),
      ).toBe(true);

      expect(
        hasClaimWindowAfter(predicate, CREATED_AT, 2_000),
      ).toBe(false);
    });
  });

  describe("window and direct-evaluation consistency", () => {
    const predicates: Predicate[] = [
      { kind: "unconditional" },
      {
        kind: "beforeAbsolute",
        timestamp: 1_500n,
      },
      {
        kind: "beforeRelative",
        seconds: 500n,
      },
      {
        kind: "not",
        predicate: {
          kind: "beforeAbsolute",
          timestamp: 1_500n,
        },
      },
      {
        kind: "and",
        predicates: [
          {
            kind: "beforeAbsolute",
            timestamp: 2_000n,
          },
          {
            kind: "beforeRelative",
            seconds: 500n,
          },
        ],
      },
      {
        kind: "or",
        predicates: [
          {
            kind: "beforeAbsolute",
            timestamp: 1_200n,
          },
          {
            kind: "beforeRelative",
            seconds: 700n,
          },
        ],
      },
      {
        kind: "not",
        predicate: {
          kind: "or",
          predicates: [
            {
              kind: "beforeAbsolute",
              timestamp: 1_500n,
            },
            {
              kind: "beforeRelative",
              seconds: 500n,
            },
          ],
        },
      },
    ];

    it("matches direct evaluation across a range of timestamps", () => {
      for (const predicate of predicates) {
        const windows = getPredicateWindows(predicate, CREATED_AT);

        for (
          let timestamp = 900;
          timestamp <= 2_200;
          timestamp += 10
        ) {
          const directResult = evaluatePredicate(predicate, {
            balanceCreatedAt: CREATED_AT,
            currentTime: timestamp,
          });

          expect(isInsideWindows(windows, timestamp)).toBe(directResult);
        }
      }
    });
  });
});
