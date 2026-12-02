import type {
  HorizonClaimableBalance,
  HorizonPage,
} from "./types.js";

const DEFAULT_HORIZON_URL = "https://horizon.stellar.org";

interface HorizonResponse {
  _embedded?: {
    records?: HorizonClaimableBalance[];
  };
  _links?: {
    next?: {
      href?: string;
    };
  };
}

export class HorizonSource {
  private readonly baseUrl: string;

  constructor(
    horizonUrl = DEFAULT_HORIZON_URL,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    this.baseUrl = horizonUrl.replace(/\/+$/, "");
  }

  async getClaimableBalances(
    cursor: string | null,
    limit = 200,
  ): Promise<HorizonPage> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      throw new Error("Horizon page limit must be between 1 and 200.");
    }

    const url = new URL(
      `${this.baseUrl}/claimable_balances`,
    );

    url.searchParams.set("limit", String(limit));
    url.searchParams.set("order", "asc");

    if (cursor) {
      url.searchParams.set("cursor", cursor);
    }

    const response = await this.fetcher(url.toString(), {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      throw new Error(
        `Horizon request failed: HTTP ${response.status} ${response.statusText}`,
      );
    }

    const payload = (await response.json()) as HorizonResponse;

    const records = payload._embedded?.records;

    if (!Array.isArray(records)) {
      throw new Error("Horizon returned an invalid claimable balances response.");
    }

    for (const record of records) {
      if (
        typeof record.id !== "string" ||
        typeof record.asset !== "string" ||
        typeof record.amount !== "string" ||
        !Array.isArray(record.claimants)
      ) {
        throw new Error("Horizon returned a malformed claimable balance record.");
      }
    }

    return {
      records,
      ...(typeof payload._links?.next?.href === "string"
        ? { nextUrl: payload._links.next.href }
        : {}),
    };
  }
}