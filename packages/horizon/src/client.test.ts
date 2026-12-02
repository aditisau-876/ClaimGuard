
import { describe, expect, it, vi } from "vitest";

import {
  HorizonApiError,
  HorizonClient,
} from "./client.js";

function jsonResponse(
  data: unknown,
  status = 200,
): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  } as Response;
}

describe("HorizonClient", () => {
  it("uses the mainnet Horizon endpoint by default", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      jsonResponse({
        account_id: "GTEST",
        sequence: "10",
        subentry_count: 0,
        num_sponsoring: 0,
        num_sponsored: 0,
        balances: [],
        flags: {
          auth_required: false,
          auth_revocable: false,
        },
      }),
    );

    const client = new HorizonClient({
      network: "mainnet",
      fetcher: fetcher as typeof fetch,
    });

    await client.getAccount("GTEST");

    expect(fetcher).toHaveBeenCalledWith(
      "https://horizon.stellar.org/accounts/GTEST",
      expect.objectContaining({
        method: "GET",
      }),
    );
  });

  it("uses the testnet Horizon endpoint by default", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      jsonResponse({
        account_id: "GTEST",
        sequence: "10",
        subentry_count: 0,
        num_sponsoring: 0,
        num_sponsored: 0,
        balances: [],
        flags: {
          auth_required: false,
          auth_revocable: false,
        },
      }),
    );

    const client = new HorizonClient({
      network: "testnet",
      fetcher: fetcher as typeof fetch,
    });

    await client.getAccount("GTEST");

    expect(fetcher).toHaveBeenCalledWith(
      "https://horizon-testnet.stellar.org/accounts/GTEST",
      expect.any(Object),
    );
  });

  it("supports a custom Horizon URL", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      jsonResponse({
        account_id: "GTEST",
        sequence: "10",
        subentry_count: 0,
        num_sponsoring: 0,
        num_sponsored: 0,
        balances: [],
        flags: {
          auth_required: false,
          auth_revocable: false,
        },
      }),
    );

    const client = new HorizonClient({
      network: "testnet",
      baseUrl: "https://example.test/horizon/",
      fetcher: fetcher as typeof fetch,
    });

    await client.getAccount("GTEST");

    expect(fetcher).toHaveBeenCalledWith(
      "https://example.test/horizon/accounts/GTEST",
      expect.any(Object),
    );
  });

  it("returns null when an account does not exist", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      jsonResponse({}, 404),
    );

    const client = new HorizonClient({
      network: "testnet",
      fetcher: fetcher as typeof fetch,
    });

    await expect(
      client.getAccount("GNONEXISTENT"),
    ).resolves.toBeNull();
  });

  it("throws HorizonApiError for non-404 HTTP errors", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      jsonResponse({}, 429),
    );

    const client = new HorizonClient({
      network: "testnet",
      fetcher: fetcher as typeof fetch,
    });

    await expect(
      client.getAccount("GTEST"),
    ).rejects.toBeInstanceOf(HorizonApiError);
  });

  it("rejects invalid account response data", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      jsonResponse({
        account_id: "GTEST",
        sequence: 123,
        balances: [],
      }),
    );

    const client = new HorizonClient({
      network: "testnet",
      fetcher: fetcher as typeof fetch,
    });

    await expect(
      client.getAccount("GTEST"),
    ).rejects.toThrow();
  });

  it("reads the latest base reserve in XLM", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      jsonResponse({
        _embedded: {
          records: [
            {
              base_reserve_in_stroops: "5000000",
            },
          ],
        },
      }),
    );

    const client = new HorizonClient({
      network: "testnet",
      fetcher: fetcher as typeof fetch,
    });

    await expect(
      client.getBaseReserve(),
    ).resolves.toBe("0.5000000");
  });

  it("rejects a missing latest ledger", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      jsonResponse({
        _embedded: {
          records: [],
        },
      }),
    );

    const client = new HorizonClient({
      network: "testnet",
      fetcher: fetcher as typeof fetch,
    });

    await expect(
      client.getBaseReserve(),
    ).rejects.toThrow(/latest ledger/i);
  });

  it("reports network errors clearly", async () => {
    const fetcher = vi.fn().mockRejectedValue(
      new Error("Connection refused"),
    );

    const client = new HorizonClient({
      network: "testnet",
      fetcher: fetcher as typeof fetch,
    });

    await expect(
      client.getAccount("GTEST"),
    ).rejects.toThrow(/Unable to reach Horizon/);
  });
});
