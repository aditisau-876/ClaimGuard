
import { describe, expect, it, vi } from "vitest";

import {
  HorizonWatchSource,
} from "./horizon-source.js";

describe("HorizonWatchSource", () => {
  it("loads and validates a claimable balance", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: "balance-123",
          asset: "native",
          amount: "10.0000000",
          last_modified_ledger: 12345,
          claimants: [
            {
              destination:
                "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
              predicate: {
                unconditional: true,
              },
            },
          ],
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      ),
    );

    const source = new HorizonWatchSource(
      "https://horizon.stellar.org/",
      fetcher,
    );

    const result = await source.getClaimableBalance(
      "balance-123",
    );

    expect(result?.id).toBe("balance-123");
    expect(result?.asset).toBe("native");
    expect(result?.claimants).toHaveLength(1);

    expect(fetcher).toHaveBeenCalledWith(
      "https://horizon.stellar.org/claimable_balances/balance-123",
      expect.objectContaining({
        method: "GET",
      }),
    );
  });

  it("returns null when Horizon responds with 404", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, {
        status: 404,
      }),
    );

    const source = new HorizonWatchSource(
      "https://horizon.stellar.org",
      fetcher,
    );

    await expect(
      source.getClaimableBalance("missing-balance"),
    ).resolves.toBeNull();
  });

  it("rejects malformed Horizon responses", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: "balance-123",
          asset: "native",
          amount: "10.0000000",
          claimants: "invalid",
        }),
        {
          status: 200,
        },
      ),
    );

    const source = new HorizonWatchSource(
      "https://horizon.stellar.org",
      fetcher,
    );

    await expect(
      source.getClaimableBalance("balance-123"),
    ).rejects.toThrow(
      "Horizon returned a claimable balance with invalid required fields.",
    );
  });

  it("rejects insecure non-local Horizon URLs", () => {
    expect(
      () => new HorizonWatchSource("http://example.com"),
    ).toThrow(
      "Horizon URL must use HTTPS, except for localhost development.",
    );
  });

  it("encodes the balance ID in the request URL", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, {
        status: 404,
      }),
    );

    const source = new HorizonWatchSource(
      "https://horizon.stellar.org",
      fetcher,
    );

    await source.getClaimableBalance("balance/id");

    expect(fetcher).toHaveBeenCalledWith(
      "https://horizon.stellar.org/claimable_balances/balance%2Fid",
      expect.anything(),
    );
  });
});
