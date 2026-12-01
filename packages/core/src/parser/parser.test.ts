
import { describe, expect, it } from "vitest";

import { parseClaimPredicate } from "./predicate-parser.js";
import { parseClaimableBalanceOperations } from "./operation-parser.js";

function mockPredicate(name: string, accessor?: string, value?: unknown): object {
  return {
    switch: () => ({ name }),
    ...(accessor && value !== undefined
      ? {
          [accessor]: () => value,
        }
      : {}),
  };
}

const unconditional = mockPredicate("claimPredicateUnconditional");

const absolutePredicate = mockPredicate(
  "claimPredicateBeforeAbsoluteTime",
  "absBefore",
  1_800_000_000,
);

const relativePredicate = mockPredicate(
  "claimPredicateBeforeRelativeTime",
  "relBefore",
  3600,
);

describe("parseClaimPredicate", () => {
  it("parses unconditional predicate", () => {
    const result = parseClaimPredicate(unconditional);

    expect(result).toEqual({ kind: "unconditional" });
  });

  it("parses absolute time predicate", () => {
    const result = parseClaimPredicate(absolutePredicate);

    expect(result).toEqual({
      kind: "beforeAbsolute",
      timestamp: 1_800_000_000n,
    });
  });

  it("parses relative time predicate", () => {
    const result = parseClaimPredicate(relativePredicate);

    expect(result).toEqual({
      kind: "beforeRelative",
      seconds: 3600n,
    });
  });

  it("parses not predicate", () => {
    const predicate = {
      switch: () => ({ name: "claimPredicateNot" }),
      notPredicate: () => unconditional,
    };

    expect(parseClaimPredicate(predicate)).toEqual({
      kind: "not",
      predicate: { kind: "unconditional" },
    });
  });

  it("parses and predicate", () => {
    const predicate = {
      switch: () => ({ name: "claimPredicateAnd" }),
      andPredicates: () => [unconditional, absolutePredicate],
    };

    expect(parseClaimPredicate(predicate)).toEqual({
      kind: "and",
      predicates: [
        { kind: "unconditional" },
        {
          kind: "beforeAbsolute",
          timestamp: 1_800_000_000n,
        },
      ],
    });
  });

  it("parses or predicate", () => {
    const predicate = {
      switch: () => ({ name: "claimPredicateOr" }),
      orPredicates: () => [unconditional, relativePredicate],
    };

    expect(parseClaimPredicate(predicate)).toEqual({
      kind: "or",
      predicates: [
        { kind: "unconditional" },
        {
          kind: "beforeRelative",
          seconds: 3600n,
        },
      ],
    });
  });

  it("rejects unknown predicate types", () => {
    const predicate = {
      switch: () => ({ name: "unknownPredicate" }),
    };

    expect(() => parseClaimPredicate(predicate)).toThrow();
  });

  it("rejects excessively deep predicates", () => {
    let predicate: object = unconditional;

    for (let i = 0; i < 40; i++) {
      predicate = {
        switch: () => ({ name: "claimPredicateNot" }),
        notPredicate: () => predicate,
      };
    }

    expect(() => parseClaimPredicate(predicate)).toThrow();
  });
});

describe("parseClaimableBalanceOperations", () => {
  const mockOperation = (operation: object) => ({
    type: "createClaimableBalance",
    ...operation,
  });

  it("parses native asset claimable balance operation", () => {
    const operations = [
      mockOperation({
        asset: { assetType: "native" },
        amount: "10.5000000",
        claimants: [
          {
            destination: "GDESTINATION",
            predicate: unconditional,
          },
        ],
      }),
    ];

    const result = parseClaimableBalanceOperations(
      operations,
      "GSOURCE",
    );

    expect(result.errors).toEqual([]);
    expect(result.totalOperations).toBe(1);
    expect(result.claimableBalanceOperations).toBe(1);

    expect(result.operations).toHaveLength(1);
    expect(result.operations[0]).toMatchObject({
      operationIndex: 0,
      assetCode: "XLM",
      amount: "10.5000000",
      claimants: [
        {
          destination: "GDESTINATION",
          predicate: { kind: "unconditional" },
        },
      ],
    });
  });

  it("parses issued asset operation", () => {
    const operations = [
      mockOperation({
        asset: {
          assetType: "credit_alphanum4",
          code: "USD",
          issuer: "GISSUER",
        },
        amount: "25.0000000",
        claimants: [
          {
            destination: "GRECIPIENT",
            predicate: unconditional,
          },
        ],
      }),
    ];

    const result = parseClaimableBalanceOperations(
      operations,
      "GSOURCE",
    );

    expect(result.errors).toEqual([]);
    expect(result.operations[0]).toMatchObject({
      assetCode: "USD",
      assetIssuer: "GISSUER",
      amount: "25.0000000",
    });
  });

  it("uses the transaction source as operation source fallback", () => {
    const operations = [
      mockOperation({
        asset: { assetType: "native" },
        amount: "5.0000000",
        claimants: [
          {
            destination: "GRECIPIENT",
            predicate: unconditional,
          },
        ],
      }),
    ];

    const result = parseClaimableBalanceOperations(
      operations,
      "GSOURCE",
    );

    expect(result.operations[0]?.sourceAccount).toBe("GSOURCE");
  });

  it("uses an explicit operation source when available", () => {
    const operations = [
      mockOperation({
        source: "GOPSOURCE",
        asset: { assetType: "native" },
        amount: "5.0000000",
        claimants: [
          {
            destination: "GRECIPIENT",
            predicate: unconditional,
          },
        ],
      }),
    ];

    const result = parseClaimableBalanceOperations(
      operations,
      "GSOURCE",
    );

    expect(result.operations[0]?.sourceAccount).toBe("GOPSOURCE");
  });

  it("ignores non-claimable-balance operations", () => {
    const operations = [
      { type: "payment", amount: "10" },
      mockOperation({
        asset: { assetType: "native" },
        amount: "5.0000000",
        claimants: [
          {
            destination: "GRECIPIENT",
            predicate: unconditional,
          },
        ],
      }),
    ];

    const result = parseClaimableBalanceOperations(
      operations,
      "GSOURCE",
    );

    expect(result.totalOperations).toBe(2);
    expect(result.claimableBalanceOperations).toBe(1);
    expect(result.operations).toHaveLength(1);
    expect(result.operations[0]?.operationIndex).toBe(1);
  });

  it("reports malformed claimant data", () => {
    const operations = [
      mockOperation({
        asset: { assetType: "native" },
        amount: "5.0000000",
        claimants: [{ destination: "", predicate: unconditional }],
      }),
    ];

    const result = parseClaimableBalanceOperations(
      operations,
      "GSOURCE",
    );

    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("reports malformed operation data", () => {
    const operations = [
      mockOperation({
        asset: undefined,
        amount: undefined,
        claimants: undefined,
      }),
    ];

    const result = parseClaimableBalanceOperations(
      operations,
      "GSOURCE",
    );

    expect(result.errors.length).toBeGreaterThan(0);
  });
});
