
import { describe, expect, it } from "vitest";

import type {
  ClaimableBalanceOperation,
  Predicate,
} from "@claimguard/shared";

import { analyzeClaimGuard } from "./analyzer.js";
import {
  containsRelativePredicate,
  getPredicateWindows,
  isPredicateAlwaysTrue,
  isPredicateSatisfiable,
  isPredicateTrueAt,
} from "./temporal-analysis.js";

const unconditional: Predicate = {
  kind: "unconditional",
};

const beforeAbsolute: Predicate = {
  kind: "beforeAbsolute",
  timestamp: 2_000n,
};

const beforeRelative: Predicate = {
  kind: "beforeRelative",
  seconds: 3_600n,
};

function createOperation(
  overrides: Partial<ClaimableBalanceOperation> = {},
): ClaimableBalanceOperation {
  return {
    operationIndex: 0,
    sourceAccount: "GSENDER",
    assetCode: "XLM",
    amount: "10.0000000",
    claimants: [
      {
        destination: "GRECIPIENT",
        predicate: unconditional,
      },
    ],
    ...overrides,
  };
}

describe("temporal analysis", () => {
  it("returns an unlimited window for unconditional predicates", () => {
    expect(getPredicateWindows(unconditional, 1_000)).toEqual([
      {
        start: Number.NEGATIVE_INFINITY,
        end: Number.POSITIVE_INFINITY,
      },
    ]);
  });

  it("calculates absolute time windows", () => {
    expect(getPredicateWindows(beforeAbsolute, 1_000)).toEqual([
      {
        start: Number.NEGATIVE_INFINITY,
        end: 2_000,
      },
    ]);
  });

  it("calculates relative time windows from creation time", () => {
    expect(getPredicateWindows(beforeRelative, 1_000)).toEqual([
      {
        start: Number.NEGATIVE_INFINITY,
        end: 4_600,
      },
    ]);
  });

  it("evaluates not predicates using temporal complements", () => {
    const predicate: Predicate = {
      kind: "not",
      predicate: beforeAbsolute,
    };

    expect(getPredicateWindows(predicate, 1_000)).toEqual([
      {
        start: 2_000,
        end: Number.POSITIVE_INFINITY,
      },
    ]);
  });

  it("calculates AND intersections", () => {
    const predicate: Predicate = {
      kind: "and",
      predicates: [
        {
          kind: "beforeAbsolute",
          timestamp: 3_000n,
        },
        {
          kind: "beforeAbsolute",
          timestamp: 2_000n,
        },
      ],
    };

    expect(getPredicateWindows(predicate, 1_000)).toEqual([
      {
        start: Number.NEGATIVE_INFINITY,
        end: 2_000,
      },
    ]);
  });

  it("calculates OR unions", () => {
    const predicate: Predicate = {
      kind: "or",
      predicates: [
        {
          kind: "beforeAbsolute",
          timestamp: 1_000n,
        },
        {
          kind: "not",
          predicate: {
            kind: "beforeAbsolute",
            timestamp: 2_000n,
          },
        },
      ],
    };

    expect(getPredicateWindows(predicate, 1_000)).toEqual([
      {
        start: Number.NEGATIVE_INFINITY,
        end: 1_000,
      },
      {
        start: 2_000,
        end: Number.POSITIVE_INFINITY,
      },
    ]);
  });

  it("detects contradictory predicates", () => {
    const predicate: Predicate = {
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
    };

    expect(isPredicateSatisfiable(predicate, 500)).toBe(false);
  });

  it("detects predicates that are always true", () => {
    expect(
      isPredicateAlwaysTrue(unconditional, 1_000),
    ).toBe(true);

    expect(
      isPredicateAlwaysTrue(beforeAbsolute, 1_000),
    ).toBe(false);
  });

  it("evaluates a predicate at a particular timestamp", () => {
    expect(
      isPredicateTrueAt(beforeAbsolute, 1_000, 1_500),
    ).toBe(true);

    expect(
      isPredicateTrueAt(beforeAbsolute, 1_000, 2_500),
    ).toBe(false);
  });

  it("detects relative predicates inside nested expressions", () => {
    const nested: Predicate = {
      kind: "and",
      predicates: [
        unconditional,
        {
          kind: "not",
          predicate: beforeRelative,
        },
      ],
    };

    expect(containsRelativePredicate(nested)).toBe(true);
    expect(containsRelativePredicate(beforeAbsolute)).toBe(false);
  });
});

describe("analyzeClaimGuard", () => {
  const analyzedAt = new Date("2026-12-01T12:00:00.000Z");
  const creationTime = Math.floor(analyzedAt.getTime() / 1000);

  it("returns a correctly structured analysis report", () => {
    const report = analyzeClaimGuard(
      [createOperation()],
      {
        network: "mainnet",
        analyzedAt,
        balanceCreatedAt: creationTime,
      },
    );

    expect(report.version).toBe("1.0.0");
    expect(report.network).toBe("mainnet");
    expect(report.analyzedAt).toBe(
      "2026-12-01T12:00:00.000Z",
    );
    expect(report.operations).toHaveLength(1);
    expect(report.summary.total).toBe(report.findings.length);
  });

  it("detects CB001 when all claimant predicates are impossible", () => {
    const impossible: Predicate = {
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
    };

    const report = analyzeClaimGuard(
      [
        createOperation({
          claimants: [
            {
              destination: "GRECIPIENT",
              predicate: impossible,
            },
          ],
        }),
      ],
      {
        network: "mainnet",
        analyzedAt,
        balanceCreatedAt: creationTime,
      },
    );

    expect(
      report.findings.some(
        (finding) => finding.ruleId === "CB001",
      ),
    ).toBe(true);
  });

  it("detects CB003 when sender fallback is missing", () => {
    const report = analyzeClaimGuard(
      [
        createOperation({
          claimants: [
            {
              destination: "GRECIPIENT",
              predicate: unconditional,
            },
          ],
        }),
      ],
      {
        network: "mainnet",
        analyzedAt,
        balanceCreatedAt: creationTime,
      },
    );

    expect(
      report.findings.some(
        (finding) => finding.ruleId === "CB003",
      ),
    ).toBe(true);
  });

  it("does not report CB003 when sender is a claimant", () => {
    const report = analyzeClaimGuard(
      [
        createOperation({
          claimants: [
            {
              destination: "GRECIPIENT",
              predicate: unconditional,
            },
            {
              destination: "GSENDER",
              predicate: {
                kind: "not",
                predicate: {
                  kind: "beforeAbsolute",
                  timestamp: 2_000_000_000n,
                },
              },
            },
          ],
        }),
      ],
      {
        network: "mainnet",
        analyzedAt,
        balanceCreatedAt: creationTime,
      },
    );

    expect(
      report.findings.some(
        (finding) => finding.ruleId === "CB003",
      ),
    ).toBe(false);
  });

  it("detects CB006 for an unconditional sender claimant", () => {
    const report = analyzeClaimGuard(
      [
        createOperation({
          claimants: [
            {
              destination: "GRECIPIENT",
              predicate: unconditional,
            },
            {
              destination: "GSENDER",
              predicate: unconditional,
            },
          ],
        }),
      ],
      {
        network: "mainnet",
        analyzedAt,
        balanceCreatedAt: creationTime,
      },
    );

    expect(
      report.findings.some(
        (finding) => finding.ruleId === "CB006",
      ),
    ).toBe(true);
  });

  it("detects CB002 when all claim windows expire without sender recovery", () => {
    const report = analyzeClaimGuard(
      [
        createOperation({
          claimants: [
            {
              destination: "GRECIPIENT",
              predicate: {
                kind: "beforeAbsolute",
                timestamp: 2_000_000_000n,
              },
            },
          ],
        }),
      ],
      {
        network: "mainnet",
        analyzedAt,
        balanceCreatedAt: creationTime,
      },
    );

    expect(
      report.findings.some(
        (finding) => finding.ruleId === "CB002",
      ),
    ).toBe(true);
  });

  it("detects CB009 for relative-time predicates", () => {
    const report = analyzeClaimGuard(
      [
        createOperation({
          claimants: [
            {
              destination: "GRECIPIENT",
              predicate: beforeRelative,
            },
          ],
        }),
      ],
      {
        network: "mainnet",
        analyzedAt,
        balanceCreatedAt: creationTime,
      },
    );

    expect(
      report.findings.some(
        (finding) => finding.ruleId === "CB009",
      ),
    ).toBe(true);
  });

  it("detects duplicate claimant destinations with CB010", () => {
    const report = analyzeClaimGuard(
      [
        createOperation({
          claimants: [
            {
              destination: "GRECIPIENT",
              predicate: unconditional,
            },
            {
              destination: "GRECIPIENT",
              predicate: beforeAbsolute,
            },
          ],
        }),
      ],
      {
        network: "mainnet",
        analyzedAt,
        balanceCreatedAt: creationTime,
      },
    );

    expect(
      report.findings.some(
        (finding) => finding.ruleId === "CB010",
      ),
    ).toBe(true);
  });

  it("keeps each finding linked to its operation index", () => {
    const report = analyzeClaimGuard(
      [
        createOperation({
          operationIndex: 4,
          claimants: [
            {
              destination: "GRECIPIENT",
              predicate: unconditional,
            },
          ],
        }),
      ],
      {
        network: "mainnet",
        analyzedAt,
        balanceCreatedAt: creationTime,
      },
    );

    expect(
      report.findings.every(
        (finding) => finding.operationIndex === 4,
      ),
    ).toBe(true);
  });
});
