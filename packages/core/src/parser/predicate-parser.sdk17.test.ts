
import { describe, expect, it } from "vitest";

import type { Predicate } from "@claimguard/shared";
import { parseClaimPredicate } from "./predicate-parser.js";

/**
 * SDK 17-style XDR union representation:
 * - `type` identifies the active union arm.
 * - The active arm is exposed as a property.
 *
 * These fixtures intentionally use that shape rather than the
 * older switch()/accessor-method representation.
 */

describe("parseClaimPredicate — Stellar SDK 17 format", () => {
  it("parses an unconditional predicate", () => {
    expect(
      parseClaimPredicate({
        type: "claimPredicateUnconditional",
      }),
    ).toEqual({
      kind: "unconditional",
    });
  });

  it("parses an absolute-time predicate", () => {
    expect(
      parseClaimPredicate({
        type: "claimPredicateBeforeAbsoluteTime",
        absBefore: 1_800_000_000,
      }),
    ).toEqual({
      kind: "beforeAbsolute",
      timestamp: 1_800_000_000n,
    });
  });

  it("preserves a large absolute timestamp as bigint", () => {
    const timestamp = 9_000_000_000_000_000n;

    expect(
      parseClaimPredicate({
        type: "claimPredicateBeforeAbsoluteTime",
        absBefore: timestamp,
      }),
    ).toEqual({
      kind: "beforeAbsolute",
      timestamp,
    });
  });

  it("parses a relative-time predicate", () => {
    expect(
      parseClaimPredicate({
        type: "claimPredicateBeforeRelativeTime",
        relBefore: 86_400,
      }),
    ).toEqual({
      kind: "beforeRelative",
      seconds: 86_400n,
    });
  });

  it("parses a NOT predicate", () => {
    expect(
      parseClaimPredicate({
        type: "claimPredicateNot",
        notPredicate: {
          type: "claimPredicateUnconditional",
        },
      }),
    ).toEqual({
      kind: "not",
      predicate: {
        kind: "unconditional",
      },
    });
  });

  it("parses an AND predicate", () => {
    expect(
      parseClaimPredicate({
        type: "claimPredicateAnd",
        andPredicates: [
          {
            type: "claimPredicateBeforeAbsoluteTime",
            absBefore: 2_000,
          },
          {
            type: "claimPredicateBeforeRelativeTime",
            relBefore: 300,
          },
        ],
      }),
    ).toEqual({
      kind: "and",
      predicates: [
        {
          kind: "beforeAbsolute",
          timestamp: 2_000n,
        },
        {
          kind: "beforeRelative",
          seconds: 300n,
        },
      ],
    });
  });

  it("parses an OR predicate", () => {
    expect(
      parseClaimPredicate({
        type: "claimPredicateOr",
        orPredicates: [
          {
            type: "claimPredicateUnconditional",
          },
          {
            type: "claimPredicateBeforeAbsoluteTime",
            absBefore: 3_000,
          },
        ],
      }),
    ).toEqual({
      kind: "or",
      predicates: [
        {
          kind: "unconditional",
        },
        {
          kind: "beforeAbsolute",
          timestamp: 3_000n,
        },
      ],
    });
  });

  it("parses nested combinations of predicates", () => {
    const parsed = parseClaimPredicate({
      type: "claimPredicateAnd",
      andPredicates: [
        {
          type: "claimPredicateBeforeAbsoluteTime",
          absBefore: 5_000,
        },
        {
          type: "claimPredicateNot",
          notPredicate: {
            type: "claimPredicateBeforeRelativeTime",
            relBefore: 60,
          },
        },
      ],
    });

    expect(parsed).toEqual({
      kind: "and",
      predicates: [
        {
          kind: "beforeAbsolute",
          timestamp: 5_000n,
        },
        {
          kind: "not",
          predicate: {
            kind: "beforeRelative",
            seconds: 60n,
          },
        },
      ],
    });
  });

  it("rejects an unknown SDK union type", () => {
    expect(() =>
      parseClaimPredicate({
        type: "claimPredicateUnknown",
      }),
    ).toThrow();
  });

  it("rejects an absolute-time predicate without its value", () => {
    expect(() =>
      parseClaimPredicate({
        type: "claimPredicateBeforeAbsoluteTime",
      }),
    ).toThrow();
  });

  it("rejects a relative-time predicate without its value", () => {
    expect(() =>
      parseClaimPredicate({
        type: "claimPredicateBeforeRelativeTime",
      }),
    ).toThrow();
  });

  it("rejects a NOT predicate without a child", () => {
    expect(() =>
      parseClaimPredicate({
        type: "claimPredicateNot",
      }),
    ).toThrow();
  });

  it("rejects AND predicates that do not contain exactly two children", () => {
    expect(() =>
      parseClaimPredicate({
        type: "claimPredicateAnd",
        andPredicates: [
          {
            type: "claimPredicateUnconditional",
          },
        ],
      }),
    ).toThrow();
  });

  it("rejects OR predicates that do not contain exactly two children", () => {
    expect(() =>
      parseClaimPredicate({
        type: "claimPredicateOr",
        orPredicates: [],
      }),
    ).toThrow();
  });

  it("rejects excessively nested SDK predicates", () => {
    let predicate: unknown = {
      type: "claimPredicateUnconditional",
    };

    for (let index = 0; index < 40; index += 1) {
      predicate = {
        type: "claimPredicateNot",
        notPredicate: predicate,
      };
    }

    expect(() => parseClaimPredicate(predicate)).toThrow(
      /nesting exceeds/i,
    );
  });

  it("returns only the controlled internal Predicate representation", () => {
    const parsed: Predicate = parseClaimPredicate({
      type: "claimPredicateBeforeAbsoluteTime",
      absBefore: 1_900_000_000,
    });

    expect(parsed).toEqual({
      kind: "beforeAbsolute",
      timestamp: 1_900_000_000n,
    });
  });
});
