
import { describe, expect, it, vi } from "vitest";
import { ClaimGuardApiClient } from "./client.js";

function createClient(fetcher: typeof fetch): ClaimGuardApiClient {
  return new ClaimGuardApiClient({
    baseUrl: "http://127.0.0.1:4330",
    fetcher,
  });
}

describe("ClaimGuard API client health methods", () => {
  it("retrieves API health information", async () => {
    const health = {
      status: "ok",
      service: "claimguard-api",
    };

    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify(health), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      }),
    );

    const client = createClient(fetcher);
    const result = await client.getHealth();

    expect(result).toEqual(health);
    expect(fetcher).toHaveBeenCalledOnce();

    const [url, options] = fetcher.mock.calls[0]!;

    expect(url).toBe("http://127.0.0.1:4330/health");
    expect(options?.method).toBe("GET");
  });

  it("retrieves the published OpenAPI specification", async () => {
    const specification = {
      openapi: "3.1.0",
      info: {
        title: "ClaimGuard API",
      },
    };

    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify(specification), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      }),
    );

    const client = createClient(fetcher);
    const result = await client.getOpenApi();

    expect(result).toEqual(specification);
    expect(fetcher.mock.calls[0]?.[0]).toBe(
      "http://127.0.0.1:4330/openapi.json",
    );
  });

  it("rejects unsuccessful health requests", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({ error: "Service unavailable" }),
        { status: 503 },
      ),
    );

    const client = createClient(fetcher);

    await expect(client.getHealth()).rejects.toMatchObject({
      name: "ClaimGuardApiError",
      status: 503,
      code: "HTTP_ERROR",
    });
  });

  it("rejects invalid JSON from the health endpoint", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("invalid-json", { status: 200 }),
    );

    const client = createClient(fetcher);

    await expect(client.getHealth()).rejects.toMatchObject({
      name: "ClaimGuardApiError",
      code: "INVALID_API_RESPONSE",
    });
  });

  it("rejects empty successful health responses", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, { status: 204 }),
    );

    const client = createClient(fetcher);

    await expect(client.getHealth()).rejects.toMatchObject({
      name: "ClaimGuardApiError",
      code: "EMPTY_API_RESPONSE",
    });
  });
});
