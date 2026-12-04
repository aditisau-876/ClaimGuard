
import { describe, expect, it } from "vitest";
import {
  containsRelativeTime,
  parseHorizonPredicate,
} from "./predicate-parser.js";

describe("parseHorizonPredicate", () => {
  it("parses an unconditional predicate", () => {
    expect(
      parseHorizonPredicate({ unconditional: true }),
    ).toEqual({ kind: "unconditional" });
  });

  it("parses an absolute ISO timestamp", () => {
    expect(
      parseHorizonPredicate({
        abs_before: "2026-12-04T16:20:00Z",
      }),
    ).toEqual({
      kind: "beforeAbsolute",
      timestamp: BigInt(
        Math.floor(Date.parse("2026-12-04T16:20:00Z") / 1000),
      ),
    });
  });

  it("prefers Horizon's absolute epoch field when both fields exist", () => {
    expect(
      parseHorizonPredicate({
        abs_before: "2026-12-04T16:20:00Z",
        abs_before_epoch: "1796401200",
      }),
    ).toEqual({
      kind: "beforeAbsolute",
      timestamp: 1796401200n,
    });
  });

  it("supports the camelCase absolute timestamp representation", () => {
    expect(
      parseHorizonPredicate({
        absBefore: "2026-12-04T16:20:00Z",
        absBeforeEpoch: "1796401200",
      }),
    ).toEqual({
      kind: "beforeAbsolute",
      timestamp: 1796401200n,
    });
  });

  it("supports legacy numeric absolute timestamps", () => {
    expect(
      parseHorizonPredicate({ abs_before: "1796401200" }),
    ).toEqual({
      kind: "beforeAbsolute",
      timestamp: 1796401200n,
    });
  });

  it("rejects an invalid absolute timestamp", () => {
    expect(() =>
      parseHorizonPredicate({ abs_before: "not-a-date" }),
    ).toThrow("invalid abs_before timestamp");
  });

  it("rejects an invalid absolute epoch", () => {
    expect(() =>
      parseHorizonPredicate({
        abs_before: "2026-12-04T16:20:00Z",
        abs_before_epoch: "invalid",
      }),
    ).toThrow("invalid abs_before_epoch");
  });

  it("parses a relative predicate", () => {
    expect(
      parseHorizonPredicate({ rel_before: "3600" }),
    ).toEqual({
      kind: "beforeRelative",
      seconds: 3600n,
    });
  });

  it("supports a numeric relative predicate", () => {
    expect(
      parseHorizonPredicate({ rel_before: 3600 }),
    ).toEqual({
      kind: "beforeRelative",
      seconds: 3600n,
    });
  });

  it("supports camelCase relative predicates", () => {
    expect(
      parseHorizonPredicate({ relBefore: "3600" }),
    ).toEqual({
      kind: "beforeRelative",
      seconds: 3600n,
    });
  });

  it("parses NOT predicates", () => {
    expect(
      parseHorizonPredicate({
        not: { unconditional: true },
      }),
    ).toEqual({
      kind: "not",
      predicate: { kind: "unconditional" },
    });
  });

  it("parses AND predicates", () => {
    expect(
      parseHorizonPredicate({
        and: [
          { rel_before: "3600" },
          { abs_before_epoch: "1796401200" },
        ],
      }),
    ).toEqual({
      kind: "and",
      predicates: [
        { kind: "beforeRelative", seconds: 3600n },
        { kind: "beforeAbsolute", timestamp: 1796401200n },
      ],
    });
  });

  it("parses OR predicates", () => {
    expect(
      parseHorizonPredicate({
        or: [
          { unconditional: true },
          { rel_before: "3600" },
        ],
      }),
    ).toEqual({
      kind: "or",
      predicates: [
        { kind: "unconditional" },
        { kind: "beforeRelative", seconds: 3600n },
      ],
    });
  });

  it("rejects multiple different predicate types", () => {
    expect(() =>
      parseHorizonPredicate({
        unconditional: true,
        rel_before: "3600",
      }),
    ).toThrow("exactly one supported predicate type");
  });

  it("rejects malformed predicate objects", () => {
    expect(() => parseHorizonPredicate(null)).toThrow(
      "invalid claimant predicate",
    );
  });

  it("rejects AND with fewer than two children", () => {
    expect(() =>
      parseHorizonPredicate({
        and: [{ unconditional: true }],
      }),
    ).toThrow("AND predicate must contain at least two children");
  });

  it("rejects excessive nesting", () => {
    let predicate: unknown = { unconditional: true };

    for (let index = 0; index < 34; index += 1) {
      predicate = { not: predicate };
    }

    expect(() => parseHorizonPredicate(predicate)).toThrow(
      "Predicate nesting exceeds 32 levels",
    );
  });
});

describe("containsRelativeTime", () => {
  it("returns true for a relative predicate", () => {
    expect(
      containsRelativeTime(
        parseHorizonPredicate({ rel_before: "3600" }),
      ),
    ).toBe(true);
  });

  it("finds relative predicates nested inside AND", () => {
    expect(
      containsRelativeTime(
        parseHorizonPredicate({
          and: [
            { unconditional: true },
            { rel_before: "3600" },
          ],
        }),
      ),
    ).toBe(true);
  });

  it("finds relative predicates nested inside NOT", () => {
    expect(
      containsRelativeTime(
        parseHorizonPredicate({
          not: { rel_before: "3600" },
        }),
      ),
    ).toBe(true);
  });

  it("returns false for an absolute predicate", () => {
    expect(
      containsRelativeTime(
        parseHorizonPredicate({
          abs_before_epoch: "1796401200",
        }),
      ),
    ).toBe(false);
  });
});
