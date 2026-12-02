
import { describe, expect, it } from "vitest";

import {
  evaluateHorizonBalance,
} from "./core-risk-evaluator.js";

import type {
  HorizonClaimableBalance,
} from "./types.js";

function createBalance(
  claimants: HorizonClaimableBalance["claimants"],
): HorizonClaimableBalance {
  return {
    id: "test-balance-id",
    asset: "USD:GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
    amount: "25.0000000",
    paging_token: "100",
    claimants,
  };
}

const destination =
  "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

describe("Core risk evaluator", () => {
  it("uses Core to detect an impossible claimant configuration", () => {
    const balance = createBalance([
      {
        destination,
        predicate: {
          and: [
            { abs_before: "100" },
            {
              not: {
                abs_before: "100",
              },
            },
          ],
        },
      },
    ]);

    const findings = evaluateHorizonBalance(balance);

    expect(
      findings.some((finding) => finding.ruleId === "CB001"),
    ).toBe(true);
  });

  it("uses Core to detect relative-time approximation", () => {
    const balance = createBalance([
      {
        destination,
        predicate: {
          rel_before: "3600",
        },
      },
    ]);

    const findings = evaluateHorizonBalance(balance);

    expect(
      findings.some((finding) => finding.ruleId === "CB009"),
    ).toBe(true);
  });

  it("does not infer sender-related findings from Horizon sponsor data", () => {
    const balance: HorizonClaimableBalance = {
      ...createBalance([
        {
          destination,
          predicate: {
            abs_before: "200",
          },
        },
      ]),
      sponsor: destination,
    };

    const findings = evaluateHorizonBalance(balance);

    expect(
      findings.some((finding) =>
        ["CB002", "CB003", "CB006"].includes(finding.ruleId),
      ),
    ).toBe(false);
  });

  it("does not report a finding for an unconditional claimant", () => {
    const balance = createBalance([
      {
        destination,
        predicate: {
          unconditional: true,
        },
      },
    ]);

    const findings = evaluateHorizonBalance(balance);

    expect(findings).toEqual([]);
  });

  it("rejects malformed Horizon predicates instead of silently ignoring them", () => {
    const balance = createBalance([
      {
        destination,
        predicate: {
          unknown_predicate: true,
        },
      },
    ]);

    expect(() => evaluateHorizonBalance(balance)).toThrow(
      "Horizon predicate must contain exactly one supported predicate type.",
    );
  });

  it("rejects an invalid asset identifier", () => {
    const balance = createBalance([
      {
        destination,
        predicate: {
          unconditional: true,
        },
      },
    ]);

    balance.asset = "INVALID_ASSET";

    expect(() => evaluateHorizonBalance(balance)).toThrow(
      "Horizon returned an invalid asset identifier: INVALID_ASSET",
    );
  });
});
