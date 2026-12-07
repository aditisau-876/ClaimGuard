
import type {
  HorizonClaimableBalance,
  HorizonPage,
} from "./types.js";

const DEFAULT_HORIZON_URL = "https://horizon.stellar.org";

const RETRYABLE_STATUSES = new Set([
  408,
  429,
  500,
  502,
  503,
  504,
]);

export interface HorizonSourceOptions {
  timeoutMs?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  maxRetryDelayMs?: number;
}

interface HorizonResponse {
  _embedded?: {
    records?: unknown;
  };
  _links?: {
    next?: {
      href?: unknown;
    };
  };
}

interface ResolvedOptions {
  timeoutMs: number;
  maxRetries: number;
  retryBaseDelayMs: number;
  maxRetryDelayMs: number;
}

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function validateHorizonUrl(value: string): URL {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new Error("Horizon URL must be a valid absolute URL.");
  }

  const isLocalhost = [
    "localhost",
    "127.0.0.1",
    "[::1]",
    "::1",
  ].includes(url.hostname.toLowerCase());

  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocalhost)) {
    throw new Error(
      "Horizon URL must use HTTPS. HTTP is allowed only for localhost.",
    );
  }

  if (url.username || url.password) {
    throw new Error("Horizon URL must not contain credentials.");
  }

  if (url.search || url.hash) {
    throw new Error(
      "Horizon URL must not contain a query string or fragment.",
    );
  }

  return url;
}

function resolveOptions(
  options: HorizonSourceOptions,
): ResolvedOptions {
  const resolved: ResolvedOptions = {
    timeoutMs: options.timeoutMs ?? 15_000,
    maxRetries: options.maxRetries ?? 2,
    retryBaseDelayMs: options.retryBaseDelayMs ?? 250,
    maxRetryDelayMs: options.maxRetryDelayMs ?? 3_000,
  };

  if (
    !Number.isSafeInteger(resolved.timeoutMs) ||
    resolved.timeoutMs < 1 ||
    resolved.timeoutMs > 120_000
  ) {
    throw new Error(
      "Horizon timeoutMs must be an integer between 1 and 120000.",
    );
  }

  if (
    !Number.isSafeInteger(resolved.maxRetries) ||
    resolved.maxRetries < 0 ||
    resolved.maxRetries > 5
  ) {
    throw new Error(
      "Horizon maxRetries must be an integer between 0 and 5.",
    );
  }

  if (
    !Number.isSafeInteger(resolved.retryBaseDelayMs) ||
    resolved.retryBaseDelayMs < 0
  ) {
    throw new Error(
      "Horizon retryBaseDelayMs must be a non-negative integer.",
    );
  }

  if (
    !Number.isSafeInteger(resolved.maxRetryDelayMs) ||
    resolved.maxRetryDelayMs < 0 ||
    resolved.maxRetryDelayMs < resolved.retryBaseDelayMs
  ) {
    throw new Error(
      "Horizon maxRetryDelayMs must be an integer greater than or equal to retryBaseDelayMs.",
    );
  }

  return resolved;
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

function getRetryAfterMs(
  response: Response,
  maximum: number,
): number | null {
  const header = response.headers.get("retry-after");

  if (!header) {
    return null;
  }

  const seconds = Number(header);

  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1_000, maximum);
  }

  const date = Date.parse(header);

  if (Number.isFinite(date)) {
    return Math.min(
      Math.max(0, date - Date.now()),
      maximum,
    );
  }

  return null;
}

function validateBalanceRecord(
  value: unknown,
): value is HorizonClaimableBalance {
  if (!isRecord(value)) {
    return false;
  }

  if (
    !isNonEmptyString(value.id) ||
    !isNonEmptyString(value.asset) ||
    !isNonEmptyString(value.amount) ||
    !Array.isArray(value.claimants)
  ) {
    return false;
  }

  if (
    value.sponsor !== undefined &&
    typeof value.sponsor !== "string"
  ) {
    return false;
  }

  if (
    value.paging_token !== undefined &&
    typeof value.paging_token !== "string"
  ) {
    return false;
  }

  if (
    value.last_modified_ledger !== undefined &&
    (
      typeof value.last_modified_ledger !== "number" ||
      !Number.isSafeInteger(value.last_modified_ledger) ||
      value.last_modified_ledger < 0
    )
  ) {
    return false;
  }

  return value.claimants.every((claimant) => {
    return (
      isRecord(claimant) &&
      isNonEmptyString(claimant.destination) &&
      Object.prototype.hasOwnProperty.call(
        claimant,
        "predicate",
      )
    );
  });
}

export class HorizonSource {
  private readonly baseUrl: string;
  private readonly options: ResolvedOptions;

  constructor(
    horizonUrl = DEFAULT_HORIZON_URL,
    private readonly fetcher: typeof fetch = fetch,
    options: HorizonSourceOptions = {},
  ) {
    const parsedUrl = validateHorizonUrl(horizonUrl);

    this.baseUrl = parsedUrl.toString().replace(/\/+$/, "");
    this.options = resolveOptions(options);
  }

  private async request(
    url: string,
  ): Promise<Response> {
    for (
      let attempt = 0;
      attempt <= this.options.maxRetries;
      attempt += 1
    ) {
      const controller = new AbortController();
      let timedOut = false;

      const timeout = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, this.options.timeoutMs);

      let response: Response | undefined;
      let requestError: unknown;

      try {
        response = await this.fetcher(url, {
          method: "GET",
          headers: {
            Accept: "application/json",
          },
          signal: controller.signal,
        });
      } catch (error: unknown) {
        requestError = error;
      } finally {
        clearTimeout(timeout);
      }

      if (response?.ok) {
        return response;
      }

      const retryableStatus =
        response !== undefined &&
        RETRYABLE_STATUSES.has(response.status);

      const retryableNetworkError =
        response === undefined;

      const canRetry =
        attempt < this.options.maxRetries &&
        (retryableStatus || retryableNetworkError);

      if (!canRetry) {
        if (response) {
          throw new Error(
            `Horizon request failed: HTTP ${response.status} ${response.statusText}`,
          );
        }

        if (timedOut) {
          throw new Error(
            `Horizon request timed out after ${this.options.timeoutMs} ms.`,
          );
        }

        const message =
          requestError instanceof Error
            ? requestError.message
            : "Unknown network error.";

        throw new Error(
          `Horizon network request failed: ${message}`,
        );
      }

      const exponentialDelay = Math.min(
        this.options.retryBaseDelayMs * 2 ** attempt,
        this.options.maxRetryDelayMs,
      );

      const retryAfter =
        response
          ? getRetryAfterMs(
              response,
              this.options.maxRetryDelayMs,
            )
          : null;

      const delay =
        retryAfter ?? exponentialDelay;

      await wait(delay);
    }

    throw new Error("Horizon request failed after all retries.");
  }

  async getClaimableBalances(
    cursor: string | null,
    limit = 200,
  ): Promise<HorizonPage> {
    if (
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 200
    ) {
      throw new Error(
        "Horizon page limit must be between 1 and 200.",
      );
    }

    if (cursor !== null && typeof cursor !== "string") {
      throw new Error("Horizon cursor must be a string or null.");
    }

    const url = new URL(
      `${this.baseUrl}/claimable_balances`,
    );

    url.searchParams.set("limit", String(limit));
    url.searchParams.set("order", "asc");

    if (cursor) {
      url.searchParams.set("cursor", cursor);
    }

    const response = await this.request(url.toString());

    let payload: HorizonResponse;

    try {
      payload = (await response.json()) as HorizonResponse;
    } catch {
      throw new Error(
        "Horizon returned invalid JSON for claimable balances.",
      );
    }

    const records = payload._embedded?.records;

    if (!Array.isArray(records)) {
      throw new Error(
        "Horizon returned an invalid claimable balances response.",
      );
    }

    for (const record of records) {
      if (!validateBalanceRecord(record)) {
        throw new Error(
          "Horizon returned a malformed claimable balance record.",
        );
      }
    }

    const nextHref = payload._links?.next?.href;

    if (nextHref !== undefined) {
      if (typeof nextHref !== "string" || !nextHref.trim()) {
        throw new Error(
          "Horizon returned an invalid pagination link.",
        );
      }

      let nextUrl: URL;

      try {
        nextUrl = new URL(nextHref, this.baseUrl);
      } catch {
        throw new Error(
          "Horizon returned an invalid pagination link.",
        );
      }

      const baseOrigin = new URL(this.baseUrl).origin;

      if (nextUrl.origin !== baseOrigin) {
        throw new Error(
          "Horizon returned a pagination link to an unexpected host.",
        );
      }

      return {
        records,
        nextUrl: nextUrl.toString(),
      };
    }

    return { records };
  }
}
