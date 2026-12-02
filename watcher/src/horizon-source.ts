
import type {
  HorizonWatchBalance,
  WatchSource,
} from "./types.js";

const DEFAULT_MAINNET_URL = "https://horizon.stellar.org";

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function parseBalance(value: unknown): HorizonWatchBalance {
  if (!isRecord(value)) {
    throw new Error("Horizon returned an invalid claimable balance.");
  }

  if (
    typeof value.id !== "string" ||
    typeof value.asset !== "string" ||
    typeof value.amount !== "string" ||
    !Array.isArray(value.claimants)
  ) {
    throw new Error(
      "Horizon returned a claimable balance with invalid required fields.",
    );
  }

  const claimants = value.claimants.map((item, index) => {
    if (
      !isRecord(item) ||
      typeof item.destination !== "string" ||
      !("predicate" in item)
    ) {
      throw new Error(
        `Horizon returned an invalid claimant at position ${index}.`,
      );
    }

    return {
      destination: item.destination,
      predicate: item.predicate,
    };
  });

  if (
    value.last_modified_ledger !== undefined &&
    (
      typeof value.last_modified_ledger !== "number" ||
      !Number.isInteger(value.last_modified_ledger) ||
      value.last_modified_ledger < 0
    )
  ) {
    throw new Error(
      "Horizon returned an invalid last_modified_ledger value.",
    );
  }

  return {
    id: value.id,
    asset: value.asset,
    amount: value.amount,
    claimants,
    ...(typeof value.last_modified_ledger === "number"
      ? { last_modified_ledger: value.last_modified_ledger }
      : {}),
  };
}

export class HorizonWatchSource implements WatchSource {
  private readonly baseUrl: string;

  constructor(
    horizonUrl = DEFAULT_MAINNET_URL,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    this.baseUrl = horizonUrl.replace(/\/+$/, "");

    const parsedUrl = new URL(this.baseUrl);

    if (
      parsedUrl.protocol !== "https:" &&
      parsedUrl.hostname !== "localhost" &&
      parsedUrl.hostname !== "127.0.0.1"
    ) {
      throw new Error(
        "Horizon URL must use HTTPS, except for localhost development.",
      );
    }
  }

  async getClaimableBalance(
    balanceId: string,
  ): Promise<HorizonWatchBalance | null> {
    if (!balanceId.trim()) {
      throw new Error("Claimable balance ID is required.");
    }

    const endpoint =
      `${this.baseUrl}/claimable_balances/${encodeURIComponent(balanceId)}`;

    let response: Response;

    try {
      response = await this.fetcher(endpoint, {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
      });
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : "Unknown network error";

      throw new Error(
        `Unable to reach Horizon: ${message}`,
      );
    }

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      throw new Error(
        `Horizon request failed: HTTP ${response.status} ${response.statusText}`,
      );
    }

    let payload: unknown;

    try {
      payload = await response.json();
    } catch {
      throw new Error(
        "Horizon returned invalid JSON for the claimable balance.",
      );
    }

    return parseBalance(payload);
  }
}
