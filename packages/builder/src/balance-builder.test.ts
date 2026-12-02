
import {
  describe,
  expect,
  it,
} from "vitest";

import {
  Keypair,
} from "@stellar/stellar-sdk";

import type {
  Predicate,
} from "@claimguard/shared";

import {
  buildSafeClaimableBalance,
} from "./balance-builder.js";

function createAccountId(): string {
  return Keypair.random().publicKey();
}

const unconditional: Predicate = {
  kind: "unconditional",
};

describe("Safe Balance Builder", () => {
  it("builds an unsigned native XLM claimable balance", () => {
    const sourceAccount = createAccountId();
    const recipient = createAccountId();

    const result = buildSafeClaimableBalance({
      network: "testnet",
      sourceAccount,
      sequenceNumber: "100",
      asset: {
        code: "XLM",
      },
      amount: "10.0000000",
      claimants: [
        {
          destination: recipient,
          predicate: unconditional,
        },
      ],
    });

    expect(result.transactionXdr).toBeTruthy();
    expect(result.network).toBe("testnet");
    expect(result.sourceAccount).toBe(sourceAccount);
    expect(result.sequenceNumber).toBe("100");
    expect(result.operationCount).toBe(1);

    expect(result.analysis.operations).toHaveLength(1);
    expect(result.analysis.operations[0]?.assetCode).toBe("XLM");
    expect(result.analysis.operations[0]?.amount).toBe("10.0000000");
  });

  it("builds an issued-asset claimable balance", () => {
    const sourceAccount = createAccountId();
    const recipient = createAccountId();
    const issuer = createAccountId();

    const result = buildSafeClaimableBalance({
      network: "testnet",
      sourceAccount,
      sequenceNumber: "101",
      asset: {
        code: "USD",
        issuer,
      },
      amount: "25.5000000",
      claimants: [
        {
          destination: recipient,
          predicate: unconditional,
        },
      ],
    });

    expect(result.analysis.operations[0]).toMatchObject({
      assetCode: "USD",
      assetIssuer: issuer,
      amount: "25.5000000",
    });
  });

  it("builds a recipient time window and sender recovery predicate", () => {
    const sourceAccount = createAccountId();
    const recipient = createAccountId();

    const deadline = BigInt(
      Math.floor(Date.now() / 1000) + 86_400,
    );

    const result = buildSafeClaimableBalance({
      network: "testnet",
      sourceAccount,
      sequenceNumber: "102",
      asset: {
        code: "XLM",
      },
      amount: "5",
      claimants: [
        {
          destination: recipient,
          predicate: {
            kind: "beforeAbsolute",
            timestamp: deadline,
          },
        },
        {
          destination: sourceAccount,
          predicate: {
            kind: "not",
            predicate: {
              kind: "beforeAbsolute",
              timestamp: deadline,
            },
          },
        },
      ],
    });

    expect(result.analysis.operations[0]?.claimants).toHaveLength(2);

    expect(
      result.analysis.findings.some(
        (finding) => finding.ruleId === "CB003",
      ),
    ).toBe(false);
  });

  it("rejects an invalid source account", () => {
    expect(() =>
      buildSafeClaimableBalance({
        network: "testnet",
        sourceAccount: "NOT_A_STELLAR_ACCOUNT",
        sequenceNumber: "100",
        asset: {
          code: "XLM",
        },
        amount: "10",
        claimants: [
          {
            destination: createAccountId(),
            predicate: unconditional,
          },
        ],
      }),
    ).toThrow(/Source account/);
  });

  it("rejects an invalid claimant account", () => {
    expect(() =>
      buildSafeClaimableBalance({
        network: "testnet",
        sourceAccount: createAccountId(),
        sequenceNumber: "100",
        asset: {
          code: "XLM",
        },
        amount: "10",
        claimants: [
          {
            destination: "INVALID",
            predicate: unconditional,
          },
        ],
      }),
    ).toThrow(/Claimant 1/);
  });

  it("rejects an issued asset without an issuer", () => {
    expect(() =>
      buildSafeClaimableBalance({
        network: "testnet",
        sourceAccount: createAccountId(),
        sequenceNumber: "100",
        asset: {
          code: "USD",
        },
        amount: "10",
        claimants: [
          {
            destination: createAccountId(),
            predicate: unconditional,
          },
        ],
      }),
    ).toThrow(/issuer account is required/);
  });

  it("rejects amounts with more than seven decimal places", () => {
    expect(() =>
      buildSafeClaimableBalance({
        network: "testnet",
        sourceAccount: createAccountId(),
        sequenceNumber: "100",
        asset: {
          code: "XLM",
        },
        amount: "1.12345678",
        claimants: [
          {
            destination: createAccountId(),
            predicate: unconditional,
          },
        ],
      }),
    ).toThrow(/7 decimal places/);
  });

  it("rejects malformed sequence numbers", () => {
    expect(() =>
      buildSafeClaimableBalance({
        network: "testnet",
        sourceAccount: createAccountId(),
        sequenceNumber: "not-a-number",
        asset: {
          code: "XLM",
        },
        amount: "10",
        claimants: [
          {
            destination: createAccountId(),
            predicate: unconditional,
          },
        ],
      }),
    ).toThrow(/Sequence number/);
  });

  it("rejects predicates with insufficient AND children", () => {
    expect(() =>
      buildSafeClaimableBalance({
        network: "testnet",
        sourceAccount: createAccountId(),
        sequenceNumber: "100",
        asset: {
          code: "XLM",
        },
        amount: "10",
        claimants: [
          {
            destination: createAccountId(),
            predicate: {
              kind: "and",
              predicates: [unconditional],
            },
          },
        ],
      }),
    ).toThrow(/at least two predicates/);
  });
});
