
import { describe, expect, it, vi } from "vitest";
import {
  ClaimGuardApiClient,
  ClaimGuardApiError,
} from "./client.js";

function jsonResponse(
  payload: unknown,
  status = 200,
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json",
    },
  });
}

function createClient(
  fetcher: typeof fetch,
  options: { timeoutMs?: number } = {},
): ClaimGuardApiClient {
  return new ClaimGuardApiClient({
    baseUrl: "http://127.0.0.1:4330/",
    fetcher,
    ...options,
  });
}

describe("ClaimGuardApiClient", () => {
  it("normalizes the base URL and calls the inspector endpoint", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({ success: true }),
    );

    const client = createClient(fetcher);

    const result = await client.analyzeTransaction({
      network: "testnet",
      xdr: "sample-xdr",
    });

    expect(result).toEqual({ success: true });
    expect(fetcher).toHaveBeenCalledOnce();

    const [url, options] = fetcher.mock.calls[0]!;

    expect(url).toBe(
      "http://127.0.0.1:4330/api/inspector/analyze",
    );
    expect(options?.method).toBe("POST");
    expect(options?.headers).toEqual({
      Accept: "application/json",
      "Content-Type": "application/json",
    });
    expect(JSON.parse(String(options?.body))).toEqual({
      network: "testnet",
      xdr: "sample-xdr",
    });
  });

  it("calls the balance builder endpoint", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({ xdr: "unsigned-xdr" }),
    );

    const client = createClient(fetcher);
    const input = {
      network: "testnet",
      sourceAccount: "GTEST",
    };

    const result = await client.buildBalance(input);

    expect(result).toEqual({ xdr: "unsigned-xdr" });
    expect(fetcher.mock.calls[0]?.[0]).toBe(
      "http://127.0.0.1:4330/api/builder/build",
    );
    expect(
      JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body)),
    ).toEqual(input);
  });

  it("calls the live checks endpoint", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({ liveChecks: [] }),
    );

    const client = createClient(fetcher);

    const result = await client.runLiveChecks({
      network: "mainnet",
      xdr: "sample-xdr",
    });

    expect(result).toEqual({ liveChecks: [] });
    expect(fetcher.mock.calls[0]?.[0]).toBe(
      "http://127.0.0.1:4330/api/live-checks",
    );
  });

  it("rejects unsupported networks before making a request", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const client = createClient(fetcher);

    await expect(
      client.analyzeTransaction({
        network: "future-network" as "testnet",
        xdr: "sample-xdr",
      }),
    ).rejects.toThrow("network must be mainnet or testnet.");

    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects an empty XDR before making a request", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const client = createClient(fetcher);

    await expect(
      client.runLiveChecks({
        network: "testnet",
        xdr: "   ",
      }),
    ).rejects.toThrow("xdr must be a non-empty string.");

    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects invalid builder input", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const client = createClient(fetcher);

    await expect(
      client.buildBalance([] as unknown as Record<string, unknown>),
    ).rejects.toThrow("Builder input must be an object.");

    expect(fetcher).not.toHaveBeenCalled();
  });

  it("preserves structured API errors", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(
        {
          error: {
            code: "INVALID_XDR",
            message: "The supplied XDR is invalid.",
            details: { field: "xdr" },
          },
        },
        400,
      ),
    );

    const client = createClient(fetcher);

    try {
      await client.analyzeTransaction({
        network: "testnet",
        xdr: "bad-xdr",
      });

      throw new Error("Expected API request to fail.");
    } catch (error) {
      expect(error).toBeInstanceOf(ClaimGuardApiError);

      const apiError = error as ClaimGuardApiError;

      expect(apiError.status).toBe(400);
      expect(apiError.code).toBe("INVALID_XDR");
      expect(apiError.message).toBe(
        "The supplied XDR is invalid.",
      );
      expect(apiError.details).toEqual({ field: "xdr" });
    }
  });

  it("handles an unstructured HTTP error", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({ message: "Unavailable" }, 503),
    );

    const client = createClient(fetcher);

    await expect(
      client.analyzeTransaction({
        network: "testnet",
        xdr: "sample-xdr",
      }),
    ).rejects.toMatchObject({
      name: "ClaimGuardApiError",
      status: 503,
      code: "HTTP_ERROR",
    });
  });

  it("rejects invalid JSON responses", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("not-json", { status: 200 }),
    );

    const client = createClient(fetcher);

    await expect(
      client.analyzeTransaction({
        network: "testnet",
        xdr: "sample-xdr",
      }),
    ).rejects.toMatchObject({
      name: "ClaimGuardApiError",
      code: "INVALID_API_RESPONSE",
    });
  });

  it("rejects empty successful responses", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, { status: 204 }),
    );

    const client = createClient(fetcher);

    await expect(
      client.analyzeTransaction({
        network: "testnet",
        xdr: "sample-xdr",
      }),
    ).rejects.toMatchObject({
      name: "ClaimGuardApiError",
      code: "EMPTY_API_RESPONSE",
    });
  });

  it("rejects invalid base URLs", () => {
    expect(
      () =>
        new ClaimGuardApiClient({
          baseUrl: "not-a-url",
        }),
    ).toThrow("ClaimGuard API baseUrl must be a valid URL.");
  });

  it("rejects non-HTTP base URLs", () => {
    expect(
      () =>
        new ClaimGuardApiClient({
          baseUrl: "file:///tmp/claimguard",
        }),
    ).toThrow("ClaimGuard API baseUrl must use HTTP or HTTPS.");
  });

  it("rejects invalid timeout values", () => {
    expect(
      () =>
        new ClaimGuardApiClient({
          baseUrl: "http://127.0.0.1:4330",
          timeoutMs: 0,
        }),
    ).toThrow("timeoutMs must be a positive safe integer.");
  });

  it("rejects a missing base URL", () => {
    expect(
      () =>
        new ClaimGuardApiClient({
          baseUrl: "   ",
        }),
    ).toThrow("ClaimGuard API baseUrl is required.");
  });
});
