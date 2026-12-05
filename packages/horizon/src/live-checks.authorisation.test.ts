
import { describe, expect, it, vi } from "vitest";

import type { ClaimableBalanceOperation } from "@claimguard/shared";

import { HorizonClient } from "./client.js";
import { runLiveChecks } from "./live-checks.js";

const RECIPIENT = "GRECIPIENT";
const ISSUER = "GISSUER";

function accountResponse(
  accountId: string,
  balances: unknown[],
  flags = {
    auth_required: false,
    auth_revocable: false,
    auth_clawback_enabled: false,
  },
) {
  return {
    account_id: accountId,
    sequence: "100",
    subentry_count: 0,
    num_sponsoring: 0,
    num_sponsored: 0,
    balances,
    flags,
  };
}

function createClient(accounts: Record<string, unknown>) {
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);

    if (url.includes("/ledgers?")) {
      return new Response(
        JSON.stringify({
          _embedded: {
            records: [{ base_reserve_in_stroops: "5000000" }],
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
      return new Response("Not found", { status: 404 });
    }

    return new Response(JSON.stringify(account), { status: 200 });
  });

  return new HorizonClient({
    network: "testnet",
    fetcher: fetcher as typeof fetch,
  });
}

const operation: ClaimableBalanceOperation = {
  operationIndex: 0,
  assetCode: "USDC",
  assetIssuer: ISSUER,
  amount: "10.0000000",
  claimants: [
    {
      destination: RECIPIENT,
      predicate: { kind: "unconditional" },
    },
  ],
};

describe("live authorization semantics", () => {
  it("reports unknown when Horizon omits the recipient trustline authorization flag", async () => {
    const client = createClient({
      [RECIPIENT]: accountResponse(RECIPIENT, [
        {
          asset_type: "credit4",
          asset_code: "USDC",
          asset_issuer: ISSUER,
          balance: "0.0000000",
        },
      ]),
      [ISSUER]: accountResponse(
        ISSUER,
        [],
        {
          auth_required: true,
          auth_revocable: true,
          auth_clawback_enabled: false,
        },
      ),
    });

    const result = await runLiveChecks({
      client,
      operations: [operation],
    });

    expect(
      result.findings.some(
        (finding) =>
          finding.ruleId === "LIVE_UNKNOWN" &&
          finding.explanation.includes("authorization status"),
      ),
    ).toBe(true);

    expect(
      result.findings.some(
        (finding) =>
          finding.ruleId === "CB004" &&
          finding.title === "Recipient trustline is not authorized",
      ),
    ).toBe(false);
  });

  it("does not represent issuer flags as recipient authorization", async () => {
    const client = createClient({
      [RECIPIENT]: accountResponse(RECIPIENT, [
        {
          asset_type: "credit4",
          asset_code: "USDC",
          asset_issuer: ISSUER,
          balance: "0.0000000",
          is_authorized: true,
        },
      ]),
      [ISSUER]: accountResponse(
        ISSUER,
        [],
        {
          auth_required: true,
          auth_revocable: true,
          auth_clawback_enabled: true,
        },
      ),
    });

    const result = await runLiveChecks({
      client,
      operations: [operation],
    });

    expect(result.assetChecks).toHaveLength(1);
    expect("isAuthorized" in result.assetChecks[0]!).toBe(false);
    expect(result.assetChecks[0]?.authRequired).toBe(true);
    expect(result.assetChecks[0]?.authRevocable).toBe(true);
    expect(result.assetChecks[0]?.clawbackEnabled).toBe(true);
  });
});
