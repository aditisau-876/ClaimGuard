
export type ClaimGuardNetwork = "mainnet" | "testnet";

export interface ClaimGuardApiClientOptions {
  baseUrl: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
}

export interface AnalyzeTransactionRequest {
  network: ClaimGuardNetwork;
  xdr: string;
}

export interface LiveChecksRequest {
  network: ClaimGuardNetwork;
  xdr: string;
}

export interface ClaimGuardApiErrorDetails {
  code?: string;
  message: string;
  details?: unknown;
}

export class ClaimGuardApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly details: unknown;

  constructor(
    status: number,
    error: ClaimGuardApiErrorDetails,
  ) {
    super(error.message);
    this.name = "ClaimGuardApiError";
    this.status = status;
    this.code = error.code;
    this.details = error.details;
  }
}

export class ClaimGuardApiClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetcher: typeof fetch;

  constructor(options: ClaimGuardApiClientOptions) {
    const normalizedBaseUrl = options.baseUrl.trim().replace(/\/+$/, "");

    if (!normalizedBaseUrl) {
      throw new Error("ClaimGuard API baseUrl is required.");
    }

    let parsedUrl: URL;

    try {
      parsedUrl = new URL(normalizedBaseUrl);
    } catch {
      throw new Error("ClaimGuard API baseUrl must be a valid URL.");
    }

    if (
      parsedUrl.protocol !== "http:" &&
      parsedUrl.protocol !== "https:"
    ) {
      throw new Error("ClaimGuard API baseUrl must use HTTP or HTTPS.");
    }

    const timeoutMs = options.timeoutMs ?? 15_000;

    if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
      throw new Error("timeoutMs must be a positive safe integer.");
    }

    this.baseUrl = normalizedBaseUrl;
    this.timeoutMs = timeoutMs;
    this.fetcher = options.fetcher ?? fetch;
  }


  async getHealth<TResponse = unknown>(): Promise<TResponse> {
    return this.get<TResponse>("/health");
  }

  async getOpenApi<TResponse = unknown>(): Promise<TResponse> {
    return this.get<TResponse>("/openapi.json");
  }


  async analyzeTransaction<TResponse = unknown>(
    request: AnalyzeTransactionRequest,
  ): Promise<TResponse> {
    this.validateTransactionRequest(request);

    return this.post<TResponse>(
      "/api/inspector/analyze",
      request,
    );
  }

  async buildBalance<TResponse = unknown>(
    input: Record<string, unknown>,
  ): Promise<TResponse> {
    if (
      !input ||
      typeof input !== "object" ||
      Array.isArray(input)
    ) {
      throw new Error("Builder input must be an object.");
    }

    return this.post<TResponse>("/api/builder/build", input);
  }

  async runLiveChecks<TResponse = unknown>(
    request: LiveChecksRequest,
  ): Promise<TResponse> {
    this.validateTransactionRequest(request);

    return this.post<TResponse>("/api/live-checks", request);
  }

  private validateTransactionRequest(
    request: AnalyzeTransactionRequest | LiveChecksRequest,
  ): void {
    if (request.network !== "mainnet" && request.network !== "testnet") {
      throw new Error("network must be mainnet or testnet.");
    }

    if (typeof request.xdr !== "string" || request.xdr.trim().length === 0) {
      throw new Error("xdr must be a non-empty string.");
    }
  }


  private async get<TResponse>(path: string): Promise<TResponse> {
    const controller = new AbortController();

    const timeout = setTimeout(
      () => controller.abort(),
      this.timeoutMs,
    );

    try {
      const response = await this.fetcher(
        `${this.baseUrl}${path}`,
        {
          method: "GET",
          headers: {
            Accept: "application/json",
          },
          signal: controller.signal,
        },
      );

      const responseText = await response.text();

      let payload: unknown;

      if (responseText.length > 0) {
        try {
          payload = JSON.parse(responseText);
        } catch {
          throw new ClaimGuardApiError(response.status, {
            message: "ClaimGuard API returned invalid JSON.",
            code: "INVALID_API_RESPONSE",
          });
        }
      }

      if (!response.ok) {
        throw new ClaimGuardApiError(response.status, {
          message: `ClaimGuard API request failed with HTTP ${response.status}.`,
          code: "HTTP_ERROR",
          details: payload,
        });
      }

      if (payload === undefined) {
        throw new ClaimGuardApiError(response.status, {
          message: "ClaimGuard API returned an empty response.",
          code: "EMPTY_API_RESPONSE",
        });
      }

      return payload as TResponse;
    } catch (error) {
      if (error instanceof ClaimGuardApiError) {
        throw error;
      }

      if (
        error instanceof Error &&
        (error.name === "AbortError" || controller.signal.aborted)
      ) {
        throw new Error(
          `ClaimGuard API request timed out after ${this.timeoutMs} ms.`,
          { cause: error },
        );
      }

      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }


  private async post<TResponse>(
    path: string,
    body: unknown,
  ): Promise<TResponse> {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      this.timeoutMs,
    );

    try {
      const response = await this.fetcher(`${this.baseUrl}${path}`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const responseText = await response.text();

      let payload: unknown;

      if (responseText.length > 0) {
        try {
          payload = JSON.parse(responseText);
        } catch {
          throw new ClaimGuardApiError(response.status, {
            message: "ClaimGuard API returned invalid JSON.",
            code: "INVALID_API_RESPONSE",
          });
        }
      }

      if (!response.ok) {
        const errorPayload =
          payload &&
          typeof payload === "object" &&
          "error" in payload
            ? (payload as { error?: unknown }).error
            : undefined;

        if (
          errorPayload &&
          typeof errorPayload === "object" &&
          "message" in errorPayload &&
          typeof (errorPayload as { message: unknown }).message === "string"
        ) {
          const apiError = errorPayload as {
            message: string;
            code?: string;
            details?: unknown;
          };

          throw new ClaimGuardApiError(response.status, {
  message: apiError.message,
  ...(apiError.code !== undefined
    ? { code: apiError.code }
    : {}),
  ...(apiError.details !== undefined
    ? { details: apiError.details }
    : {}),
});
        }

        throw new ClaimGuardApiError(response.status, {
          message: `ClaimGuard API request failed with HTTP ${response.status}.`,
          code: "HTTP_ERROR",
          details: payload,
        });
      }

      if (payload === undefined) {
        throw new ClaimGuardApiError(response.status, {
          message: "ClaimGuard API returned an empty response.",
          code: "EMPTY_API_RESPONSE",
        });
      }

      return payload as TResponse;
    } catch (error) {
      if (error instanceof ClaimGuardApiError) {
        throw error;
      }

      if (
        error instanceof Error &&
        (error.name === "AbortError" || controller.signal.aborted)
      ) {
        throw new Error(
          `ClaimGuard API request timed out after ${this.timeoutMs} ms.`,
          { cause: error },
        );
      }

      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
}
