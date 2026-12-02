
import { describe, expect, it } from "vitest";

import {
  Asset,
  Claimant,
  Operation,
} from "@stellar/stellar-sdk";

import {
  analyzeXdr,
} from "../pipeline/index.js";

import {
  createClaimableBalanceFixture,
  createFixtureAccount,
} from "./stellar-xdr-fixtures.js";

describe("real Stellar XDR integration fixtures", () => {
  it("analyzes a sender-recovery claimable balance from real XDR", () => {
    const sender = createFixtureAccount();
    const recipient = createFixtureAccount();

    const fixture = createClaimableBalanceFixture({
      network: "testnet",
      sourceAccount: sender,
      claimants: [
        new Claimant(
          recipient,
          Claimant.predicateUnconditional(),
        ),
        new Claimant(
          sender,
          Claimant.predicateUnconditional(),
        ),
      ],
    });

    const result = analyzeXdr(
      fixture.xdr,
      {
        network: fixture.network,
        analyzedAt: new Date("2026-01-01T00:00:00.000Z"),
      },
    );
    console.log(
  "\n========== REAL XDR PARSER DIAGNOSTIC ==========",
);

console.log(
  "Parsed claimable balance count:",
  result.success
    ? result.parsed.claimableBalanceOperations
    : "Pipeline failed",
);

console.log(
  "Parsed operations:",
  result.success
    ? result.parsed.operations
    : result.error,
);

console.log(
  "Parser errors:",
  result.success
    ? result.parsed.errors
    : result.error,
);

console.log(
  "================================================\n",
);

    expect(result.success).toBe(true);

    if (!result.success) {
      throw new Error(
        `Expected real XDR to decode: ${result.error}`,
      );
    }

    expect(result.decodedTransaction.operationCount).toBe(1);
    expect(result.parsed.claimableBalanceOperations).toBe(1);
    expect(result.parsed.operations).toHaveLength(1);
    expect(result.warnings).toEqual([]);

    const ruleIds = result.analysis.findings.map(
      (finding) => finding.ruleId,
    );

    // Sender has an unconditional recovery claimant.
    expect(ruleIds).toContain("CB006");

    // Sender fallback is present, so CB003 should not be raised.
    expect(ruleIds).not.toContain("CB003");

    // The recipient also has an unconditional claim path.
    expect(ruleIds).not.toContain("CB001");
  });

  it("detects missing sender recovery and finite claim windows from real XDR", () => {
    const sender = createFixtureAccount();
    const recipient = createFixtureAccount();

    const fixture = createClaimableBalanceFixture({
      network: "testnet",
      sourceAccount: sender,
      claimants: [
        new Claimant(
          recipient,
          Claimant.predicateBeforeAbsoluteTime(
            "1800000000",
          ),
        ),
      ],
    });

    const result = analyzeXdr(
      fixture.xdr,
      {
        network: fixture.network,
        analyzedAt: new Date("2026-01-01T00:00:00.000Z"),
        balanceCreatedAt: 1700000000,
      },
    );

    expect(result.success).toBe(true);

    if (!result.success) {
      throw new Error(
        `Expected real XDR to decode: ${result.error}`,
      );
    }

    const ruleIds = result.analysis.findings.map(
      (finding) => finding.ruleId,
    );

    expect(ruleIds).toContain("CB003");
    expect(ruleIds).toContain("CB002");
    expect(ruleIds).not.toContain("CB001");
  });

  it("parses relative-time predicates from real Stellar XDR", () => {
    const sender = createFixtureAccount();
    const recipient = createFixtureAccount();

    const fixture = createClaimableBalanceFixture({
      network: "testnet",
      sourceAccount: sender,
      claimants: [
        new Claimant(
          recipient,
          Claimant.predicateBeforeRelativeTime("3600"),
        ),
      ],
    });

    const result = analyzeXdr(
      fixture.xdr,
      {
        network: fixture.network,
        analyzedAt: new Date("2026-01-01T00:00:00.000Z"),
        balanceCreatedAt: 1767225600,
      },
    );

    expect(result.success).toBe(true);

    if (!result.success) {
      throw new Error(
        `Expected real XDR to decode: ${result.error}`,
      );
    }

    const ruleIds = result.analysis.findings.map(
      (finding) => finding.ruleId,
    );

    expect(ruleIds).toContain("CB009");
    expect(result.parsed.claimableBalanceOperations).toBe(1);
  });

  it("extracts claimable balance operations when other operations are present", () => {
    const sender = createFixtureAccount();
    const recipient = createFixtureAccount();
    const paymentRecipient = createFixtureAccount();

    const payment = Operation.payment({destination: paymentRecipient,asset: Asset.native(),amount: "1",});

    const fixture = createClaimableBalanceFixture({
      network: "testnet",
      sourceAccount: sender,
      claimants: [
        new Claimant(
          recipient,
          Claimant.predicateUnconditional(),
        ),
      ],
      additionalOperations: [payment],
    });

    const result = analyzeXdr(
      fixture.xdr,
      {
        network: fixture.network,
        analyzedAt: new Date("2026-01-01T00:00:00.000Z"),
      },
    );

    expect(result.success).toBe(true);

    if (!result.success) {
      throw new Error(
        `Expected real XDR to decode: ${result.error}`,
      );
    }

    expect(result.decodedTransaction.operationCount).toBe(2);
    expect(result.parsed.totalOperations).toBe(2);
    expect(result.parsed.claimableBalanceOperations).toBe(1);
    expect(result.parsed.operations).toHaveLength(1);
  });
});
