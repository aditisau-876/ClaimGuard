
import { z } from "zod";

const HorizonBalanceSchema = z.object({
  asset_type: z.string(),
  asset_code: z.string().optional(),
  asset_issuer: z.string().optional(),
  balance: z.string(),
  limit: z.string().optional(),
  is_authorized: z.boolean().optional(),
  is_authorized_to_maintain_liabilities: z.boolean().optional(),
});

const HorizonAccountSchema = z.object({
  account_id: z.string(),
  sequence: z.string(),
  subentry_count: z.number().int().nonnegative(),
  num_sponsoring: z.number().int().nonnegative(),
  num_sponsored: z.number().int().nonnegative(),
  balances: z.array(HorizonBalanceSchema),
  flags: z.object({
    auth_required: z.boolean(),
    auth_revocable: z.boolean(),
    auth_clawback_enabled: z.boolean().optional().default(false),
    auth_immutable: z.boolean().optional().default(false),
  }),
});

const HorizonLedgerSchema = z.object({
  base_reserve_in_stroops: z.union([
    z.string(),
    z.number(),
  ]),
});

const HorizonLedgerCollectionSchema = z.object({
  _embedded: z.object({
    records: z.array(HorizonLedgerSchema),
  }),
});

export type HorizonAccountResponse = z.infer<
  typeof HorizonAccountSchema
>;

export interface HorizonClientOptions {
  network: "mainnet" | "testnet";
  baseUrl?: string;
  fetcher?: typeof fetch;
}

export class HorizonApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly endpoint: string,
  ) {
    super(message);
    this.name = "HorizonApiError";
  }
}

export class HorizonClient {
  private readonly baseUrl: string;
  private readonly fetcher: typeof fetch;

  constructor(options: HorizonClientOptions) {
    this.baseUrl =
      options.baseUrl?.replace(/\/+$/, "") ??
      (options.network === "mainnet"
        ? "https://horizon.stellar.org"
        : "https://horizon-testnet.stellar.org");

    this.fetcher = options.fetcher ?? fetch;
  }

  private async getJson(
    endpoint: string,
  ): Promise<unknown> {
    const url = `${this.baseUrl}${endpoint}`;

    let response: Response;

    try {
      response = await this.fetcher(url, {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unknown network error";

      throw new Error(
        `Unable to reach Horizon: ${message}`,
      );
    }

    if (!response.ok) {
      throw new HorizonApiError(
        `Horizon returned HTTP ${response.status}.`,
        response.status,
        endpoint,
      );
    }

    try {
      return await response.json();
    } catch {
      throw new Error(
        `Horizon returned invalid JSON for ${endpoint}.`,
      );
    }
  }

  async getAccount(
    accountId: string,
  ): Promise<HorizonAccountResponse | null> {
    if (!accountId.trim()) {
      throw new Error("Account ID is required.");
    }

    const endpoint =
      `/accounts/${encodeURIComponent(accountId)}`;

    let response: unknown;

    try {
      response = await this.getJson(endpoint);
    } catch (error) {
      if (
        error instanceof HorizonApiError &&
        error.status === 404
      ) {
        return null;
      }

      throw error;
    }

    return HorizonAccountSchema.parse(response);
  }

  async getBaseReserve(): Promise<string> {
    const response = await this.getJson(
      "/ledgers?order=desc&limit=1",
    );

    const parsed =
      HorizonLedgerCollectionSchema.parse(response);

    const latestLedger = parsed._embedded.records[0];

    if (!latestLedger) {
      throw new Error(
        "Horizon did not return a latest ledger.",
      );
    }

    const stroops = Number(
      latestLedger.base_reserve_in_stroops,
    );

    if (
      !Number.isSafeInteger(stroops) ||
      stroops <= 0
    ) {
      throw new Error(
        "Horizon returned an invalid base reserve.",
      );
    }

    return (stroops / 10_000_000).toFixed(7);
  }
}
