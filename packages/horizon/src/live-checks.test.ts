
import { describe, expect, it, vi } from "vitest";

import type {
  ClaimableBalanceOperation,
} from "@claimguard/shared";

import {
  HorizonClient,
} from "./client.js";
import {
  runLiveChecks,
} from "./live-checks.js";

const SENDER = "GSENDER";
const RECIPIENT = "GRECIPIENT";
const ISSUER = "GISSUER";

function accountResponse(
  accountId: string,
  balances: unknown[],
  overrides: Record<string, unknown> = {},
) {
  return {
    account_id: accountId,
    sequence: "100",
    subentry_count: 2,
    num_sponsoring: 0,
    num_sponsored: 0,
    balances,
    flags: {
      auth_required: false,
      auth_revocable: false,
      auth_clawback_enabled: false,
    },
    ...overrides,
  };
}

function createClient(
  accounts: Record<string, unknown>,
) {
  const fetcher = vi.fn(
    async (input: RequestInfo | URL) => {
      const url = String(input);

      if (url.includes("/ledgers?")) {
        return new Response(
          JSON.stringify({
            _embedded: {
              records: [
                {
                  base_reserve_in_stroops: "5000000",
                },
              ],
            },
          }),
          { status: 200 },
        );
      }

      const accountId = decodeURIComponent(
        url.split("/accounts/")[1] ?? "",
      );

      const account = accounts[accountId];

      if (!account) {
        return new Response("Not found", {
          status: 404,
        });
      }

      return new Response(
        JSON.stringify(account),
        { status: 200 },
      );
    },
  );

  return new HorizonClient({
    network: "testnet",
    fetcher: fetcher as typeof fetch,
  });
}

const nativeOperation: ClaimableBalanceOperation = {
  operationIndex: 0,
  sourceAccount: SENDER,
  assetCode: "XLM",
  amount: "10.0000000",
  claimants: [
    {
      destination: RECIPIENT,
      predicate: {
        kind: "unconditional",
      },
    },
  ],
};

const issuedOperation: ClaimableBalanceOperation = {
  operationIndex: 1,
  sourceAccount: SENDER,
  assetCode: "USDC",
  assetIssuer: ISSUER,
  amount: "25.0000000",
  claimants: [
    {
      destination: RECIPIENT,
      predicate: {
        kind: "unconditional",
      },
    },
  ],
};

describe("runLiveChecks", () => {
  it("recognizes an existing recipient account", async () => {
    const client = createClient({
      [SENDER]: accountResponse(SENDER, [
        {
          asset_type: "native",
          balance: "1000.0000000",
        },
      ]),
      [RECIPIENT]: accountResponse(RECIPIENT, [
        {
          asset_type: "native",
          balance: "100.0000000",
        },
      ]),
    });

    const result = await runLiveChecks({
      client,
      operations: [nativeOperation],
    });

    expect(
      result.accountChecks.find(
        (account) => account.accountId === RECIPIENT,
      )?.exists,
    ).toBe(true);

    expect(
      result.findings.some(
        (finding) => finding.ruleId === "CB007",
      ),
    ).toBe(false);
  });

  it("reports a recipient account that does not exist", async () => {
    const client = createClient({
      [SENDER]: accountResponse(SENDER, [
        {
          asset_type: "native",
          balance: "1000.0000000",
        },
      ]),
    });

    const result = await runLiveChecks({
      client,
      operations: [nativeOperation],
    });

    expect(
      result.findings.some(
        (finding) => finding.ruleId === "CB007",
      ),
    ).toBe(true);
  });

  it("reports a missing issued-asset trustline", async () => {
    const client = createClient({
      [SENDER]: accountResponse(SENDER, [
        {
          asset_type: "native",
          balance: "1000.0000000",
        },
        {
          asset_type: "credit4",
          asset_code: "USDC",
          asset_issuer: ISSUER,
          balance: "100.0000000",
        },
      ]),
      [RECIPIENT]: accountResponse(RECIPIENT, [
        {
          asset_type: "native",
          balance: "100.0000000",
        },
      ]),
      [ISSUER]: accountResponse(ISSUER, [
        {
          asset_type: "native",
          balance: "1000.0000000",
        },
      ]),
    });

    const result = await runLiveChecks({
      client,
      operations: [issuedOperation],
    });

    expect(
      result.findings.some(
        (finding) => finding.ruleId === "CB004",
      ),
    ).toBe(true);
  });

  it("reports an unauthorized issued-asset trustline", async () => {
    const client = createClient({
      [SENDER]: accountResponse(SENDER, [
        {
          asset_type: "native",
          balance: "1000.0000000",
        },
        {
          asset_type: "credit4",
          asset_code: "USDC",
          asset_issuer: ISSUER,
          balance: "100.0000000",
        },
      ]),
      [RECIPIENT]: accountResponse(RECIPIENT, [
        {
          asset_type: "native",
          balance: "100.0000000",
        },
        {
          asset_type: "credit4",
          asset_code: "USDC",
          asset_issuer: ISSUER,
          balance: "0.0000000",
          is_authorized: false,
        },
      ]),
      [ISSUER]: accountResponse(ISSUER, [
        {
          asset_type: "native",
          balance: "1000.0000000",
        },
      ]),
    });

    const result = await runLiveChecks({
      client,
      operations: [issuedOperation],
    });

    expect(
      result.findings.some(
        (finding) => finding.ruleId === "CB004",
      ),
    ).toBe(true);
  });

  it("reports issuer authorization and clawback controls", async () => {
    const client = createClient({
      [SENDER]: accountResponse(SENDER, [
        {
          asset_type: "native",
          balance: "1000.0000000",
        },
        {
          asset_type: "credit4",
          asset_code: "USDC",
          asset_issuer: ISSUER,
          balance: "100.0000000",
        },
      ]),
      [RECIPIENT]: accountResponse(RECIPIENT, [
        {
          asset_type: "native",
          balance: "100.0000000",
        },
        {
          asset_type: "credit4",
          asset_code: "USDC",
          asset_issuer: ISSUER,
          balance: "10.0000000",
          is_authorized: true,
        },
      ]),
      [ISSUER]: accountResponse(
        ISSUER,
        [
          {
            asset_type: "native",
            balance: "1000.0000000",
          },
        ],
        {
          flags: {
            auth_required: true,
            auth_revocable: true,
            auth_clawback_enabled: true,
          },
        },
      ),
    });

    const result = await runLiveChecks({
      client,
      operations: [issuedOperation],
    });

    expect(
      result.assetChecks[0]?.authRequired,
    ).toBe(true);

    expect(
      result.assetChecks[0]?.clawbackEnabled,
    ).toBe(true);

    expect(
      result.findings.some(
        (finding) => finding.ruleId === "CB008",
      ),
    ).toBe(true);
  });

  it("calculates the sender's existing minimum balance", async () => {
    const client = createClient({
      [SENDER]: accountResponse(SENDER, [
        {
          asset_type: "native",
          balance: "100.0000000",
        },
      ]),
      [RECIPIENT]: accountResponse(RECIPIENT, [
        {
          asset_type: "native",
          balance: "100.0000000",
        },
      ]),
    });

    const result = await runLiveChecks({
      client,
      operations: [nativeOperation],
    });

    expect(result.reserveChecks).toHaveLength(1);

    // 2 base reserves + 2 subentries = 4 × 0.5 XLM.
    expect(
      result.reserveChecks[0]?.minimumBalance,
    ).toBe("2.0000000");

    expect(
      result.reserveChecks[0]?.availableBalance,
    ).toBe("98.0000000");

    expect(
      result.reserveChecks[0]?.sufficient,
    ).toBe(true);
  });

  it("reports insufficient native XLM after the current reserve", async () => {
    const client = createClient({
      [SENDER]: accountResponse(SENDER, [
        {
          asset_type: "native",
          balance: "5.0000000",
        },
      ]),
      [RECIPIENT]: accountResponse(RECIPIENT, [
        {
          asset_type: "native",
          balance: "100.0000000",
        },
      ]),
    });

    const largeNativeOperation: ClaimableBalanceOperation = {
      ...nativeOperation,
      amount: "10.0000000",
    };

    const result = await runLiveChecks({
      client,
      operations: [largeNativeOperation],
    });

    expect(
      result.findings.some(
        (finding) =>
          finding.ruleId === "CB005" &&
          finding.id.includes("RESERVE"),
      ),
    ).toBe(true);
  });

  it("reports insufficient issued-asset funds for the sender", async () => {
    const client = createClient({
      [SENDER]: accountResponse(SENDER, [
        {
          asset_type: "native",
          balance: "1000.0000000",
        },
        {
          asset_type: "credit4",
          asset_code: "USDC",
          asset_issuer: ISSUER,
          balance: "5.0000000",
        },
      ]),
      [RECIPIENT]: accountResponse(RECIPIENT, [
        {
          asset_type: "native",
          balance: "100.0000000",
        },
        {
          asset_type: "credit4",
          asset_code: "USDC",
          asset_issuer: ISSUER,
          balance: "100.0000000",
          is_authorized: true,
        },
      ]),
      [ISSUER]: accountResponse(ISSUER, [
        {
          asset_type: "native",
          balance: "1000.0000000",
        },
      ]),
    });

    const result = await runLiveChecks({
      client,
      operations: [issuedOperation],
    });

    expect(
      result.findings.some(
        (finding) =>
          finding.ruleId === "CB005" &&
          finding.id.includes("ASSET"),
      ),
    ).toBe(true);
  });

  it("returns an unknown finding instead of treating network errors as success", async () => {
    const client = new HorizonClient({
      network: "testnet",
      fetcher: vi.fn().mockRejectedValue(
        new Error("Network unavailable"),
      ) as typeof fetch,
    });

    const result = await runLiveChecks({
      client,
      operations: [nativeOperation],
    });

    expect(
      result.findings.some(
        (finding) => finding.ruleId === "LIVE_UNKNOWN",
      ),
    ).toBe(true);

    expect(result.checkedAt).toBeTruthy();
  });
});
