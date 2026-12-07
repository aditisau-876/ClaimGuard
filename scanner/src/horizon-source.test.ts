
import { describe, expect, it, vi } from "vitest";

import {
  HorizonSource,
} from "./horizon-source.js";

function createPayload() {
  return {
    _embedded: {
      records: [
        {
          id: "balance-1",
          asset: "native",
          amount: "100.0000000",
          paging_token: "token-1",
          claimants: [
            {
              destination:
                "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
              predicate: { unconditional: true },
            },
          ],
        },
      ],
    },
    _links: {
      next: {
        href:
          "https://horizon.stellar.org/claimable_balances?cursor=token-1",
      },
    },
  };
}


function createResponse(
  body: unknown,
  status = 200,
  headers?: HeadersInit,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    ...(headers !== undefined ? { headers } : {}),
  });
}


function createFetcher(
  response: Response,
): typeof fetch {
  return vi.fn<typeof fetch>().mockResolvedValue(response);
}

describe("HorizonSource", () => {
  it("requests claimable balances with the expected query parameters", async () => {
    const fetcher = createFetcher(createResponse(createPayload()));
    const source = new HorizonSource(
      "https://horizon.stellar.org/",
      fetcher,
    );

    const result = await source.getClaimableBalances(
      "previous-token",
      50,
    );

    expect(fetcher).toHaveBeenCalledTimes(1);

    const [requestedUrl, requestOptions] =
      vi.mocked(fetcher).mock.calls[0]!;

    const url = new URL(String(requestedUrl));

    expect(url.pathname).toBe("/claimable_balances");
    expect(url.searchParams.get("limit")).toBe("50");
    expect(url.searchParams.get("order")).toBe("asc");
    expect(url.searchParams.get("cursor")).toBe("previous-token");

    expect(requestOptions?.method).toBe("GET");
    expect(requestOptions?.headers).toEqual({
      Accept: "application/json",
    });
    expect(requestOptions?.signal).toBeInstanceOf(AbortSignal);

    expect(result.records).toHaveLength(1);
    expect(result.nextUrl).toContain("cursor=token-1");
  });

  it("allows localhost HTTP for development", async () => {
    const fetcher = createFetcher(
      createResponse({
        _embedded: { records: [] },
      }),
    );

    const source = new HorizonSource(
      "http://127.0.0.1:8000",
      fetcher,
    );

    await expect(
      source.getClaimableBalances(null),
    ).resolves.toEqual({ records: [] });
  });

  it("rejects public HTTP URLs", () => {
    expect(
      () => new HorizonSource("http://horizon.stellar.org"),
    ).toThrow("Horizon URL must use HTTPS");
  });

  it("rejects unsupported URL protocols", () => {
    expect(
      () => new HorizonSource("ftp://horizon.stellar.org"),
    ).toThrow("Horizon URL must use HTTPS");
  });

  it("rejects invalid URLs", () => {
    expect(
      () => new HorizonSource("not-a-url"),
    ).toThrow("Horizon URL must be a valid absolute URL");
  });

  it("rejects URL credentials", () => {
    expect(
      () =>
        new HorizonSource(
          "https://user:password@horizon.stellar.org",
        ),
    ).toThrow("Horizon URL must not contain credentials");
  });

  it("rejects URL query strings and fragments", () => {
    expect(
      () =>
        new HorizonSource(
          "https://horizon.stellar.org?token=secret",
        ),
    ).toThrow(
      "Horizon URL must not contain a query string or fragment",
    );

    expect(
      () =>
        new HorizonSource(
          "https://horizon.stellar.org#fragment",
        ),
    ).toThrow(
      "Horizon URL must not contain a query string or fragment",
    );
  });

  it("rejects invalid page limits", async () => {
    const source = new HorizonSource(
      undefined,
      createFetcher(createResponse(createPayload())),
    );

    await expect(
      source.getClaimableBalances(null, 0),
    ).rejects.toThrow(
      "Horizon page limit must be between 1 and 200",
    );

    await expect(
      source.getClaimableBalances(null, 201),
    ).rejects.toThrow(
      "Horizon page limit must be between 1 and 200",
    );

    await expect(
      source.getClaimableBalances(null, 1.5),
    ).rejects.toThrow(
      "Horizon page limit must be between 1 and 200",
    );
  });

  it("rejects an invalid response without records", async () => {
  const source = new HorizonSource(
    "https://horizon-testnet.stellar.org",
    createFetcher(createResponse({})),
  );

  await expect(
    source.getClaimableBalances(null),
  ).rejects.toThrow(
    "Horizon returned an invalid claimable balances response",
  );
});

  it("rejects malformed claimable balance records", async () => {
    const source = new HorizonSource(
      undefined,
      createFetcher(
        createResponse({
          _embedded: {
            records: [
              {
                id: "balance-1",
                asset: "native",
                amount: "100",
                claimants: "not-an-array",
              },
            ],
          },
        }),
      ),
    );

    await expect(
      source.getClaimableBalances(null),
    ).rejects.toThrow(
      "Horizon returned a malformed claimable balance record",
    );
  });

  it("rejects claimants without a destination or predicate", async () => {
    const source = new HorizonSource(
      undefined,
      createFetcher(
        createResponse({
          _embedded: {
            records: [
              {
                id: "balance-1",
                asset: "native",
                amount: "100",
                claimants: [
                  {
                    destination: "",
                    predicate: { unconditional: true },
                  },
                ],
              },
            ],
          },
        }),
      ),
    );

    await expect(
      source.getClaimableBalances(null),
    ).rejects.toThrow(
      "Horizon returned a malformed claimable balance record",
    );
  });

  it("rejects malformed optional record fields", async () => {
    const source = new HorizonSource(
      undefined,
      createFetcher(
        createResponse({
          _embedded: {
            records: [
              {
                id: "balance-1",
                asset: "native",
                amount: "100",
                sponsor: 123,
                claimants: [],
              },
            ],
          },
        }),
      ),
    );

    await expect(
      source.getClaimableBalances(null),
    ).rejects.toThrow(
      "Horizon returned a malformed claimable balance record",
    );
  });

  it("rejects pagination links to another host", async () => {
    const payload = createPayload();

    payload._links.next.href =
      "https://example.com/claimable_balances?cursor=token-1";

    const source = new HorizonSource(
      undefined,
      createFetcher(createResponse(payload)),
    );

    await expect(
      source.getClaimableBalances(null),
    ).rejects.toThrow(
      "Horizon returned a pagination link to an unexpected host",
    );
  });

  it("rejects malformed pagination links", async () => {
    const source = new HorizonSource(
      undefined,
      createFetcher(
        createResponse({
          _embedded: { records: [] },
          _links: {
            next: {
              href: 123,
            },
          },
        }),
      ),
    );

    await expect(
      source.getClaimableBalances(null),
    ).rejects.toThrow(
      "Horizon returned an invalid pagination link",
    );
  });

  it("retries temporary network failures", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockRejectedValueOnce(new Error("Temporary network failure"))
      .mockResolvedValueOnce(
        createResponse({
          _embedded: { records: [] },
        }),
      );

    const source = new HorizonSource(
      undefined,
      fetcher,
      {
        maxRetries: 1,
        retryBaseDelayMs: 0,
        maxRetryDelayMs: 0,
      },
    );

    const result = await source.getClaimableBalances(null);

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result.records).toEqual([]);
  });

  it("retries HTTP 503 responses", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response("Unavailable", {
          status: 503,
          statusText: "Service Unavailable",
        }),
      )
      .mockResolvedValueOnce(
        createResponse({
          _embedded: { records: [] },
        }),
      );

    const source = new HorizonSource(
      undefined,
      fetcher,
      {
        maxRetries: 1,
        retryBaseDelayMs: 0,
        maxRetryDelayMs: 0,
      },
    );

    const result = await source.getClaimableBalances(null);

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result.records).toEqual([]);
  });

  it("does not retry non-retryable HTTP errors", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("Bad Request", {
        status: 400,
        statusText: "Bad Request",
      }),
    );

    const source = new HorizonSource(
      undefined,
      fetcher,
      {
        maxRetries: 3,
        retryBaseDelayMs: 0,
        maxRetryDelayMs: 0,
      },
    );

    await expect(
      source.getClaimableBalances(null),
    ).rejects.toThrow("HTTP 400 Bad Request");

    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("respects a zero-second Retry-After header", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response("Rate limited", {
          status: 429,
          headers: {
            "Retry-After": "0",
          },
        }),
      )
      .mockResolvedValueOnce(
        createResponse({
          _embedded: { records: [] },
        }),
      );

    const source = new HorizonSource(
      undefined,
      fetcher,
      {
        maxRetries: 1,
        retryBaseDelayMs: 100,
        maxRetryDelayMs: 500,
      },
    );

    await expect(
      source.getClaimableBalances(null),
    ).resolves.toEqual({ records: [] });

    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("aborts requests that exceed the configured timeout", async () => {
    const fetcher = vi.fn<typeof fetch>(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => {
              reject(new DOMException("Aborted", "AbortError"));
            },
            { once: true },
          );
        }),
    );

    const source = new HorizonSource(
      undefined,
      fetcher,
      {
        timeoutMs: 5,
        maxRetries: 0,
      },
    );

    await expect(
      source.getClaimableBalances(null),
    ).rejects.toThrow(
      "Horizon request timed out after 5 ms",
    );
  });

  it("rejects invalid retry configuration", () => {
    expect(
      () =>
        new HorizonSource(
          undefined,
          fetch,
          { maxRetries: 6 },
        ),
    ).toThrow(
      "Horizon maxRetries must be an integer between 0 and 5",
    );

    expect(
      () =>
        new HorizonSource(
          undefined,
          fetch,
          { timeoutMs: 0 },
        ),
    ).toThrow(
      "Horizon timeoutMs must be an integer between 1 and 120000",
    );

    expect(
      () =>
        new HorizonSource(
          undefined,
          fetch,
          {
            retryBaseDelayMs: 500,
            maxRetryDelayMs: 100,
          },
        ),
    ).toThrow(
      "Horizon maxRetryDelayMs must be an integer greater than or equal to retryBaseDelayMs",
    );
  });
});
