
import { describe, expect, it, vi } from "vitest";
import {
  API_HEALTH_ENDPOINT,
  checkApiHealth,
} from "./api-health";

describe("Dashboard API health", () => {
  it("reports a connected API after a successful response", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({ status: "ok" }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      ),
    );

    const result = await checkApiHealth(fetcher);

    expect(result.status).toBe("connected");
    expect(result.error).toBeUndefined();
    expect(fetcher).toHaveBeenCalledOnce();

    expect(fetcher.mock.calls[0]?.[0]).toBe(
      API_HEALTH_ENDPOINT,
    );
  });

  it("reports a disconnected API for HTTP errors", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("Unavailable", {
        status: 503,
      }),
    );

    const result = await checkApiHealth(fetcher);

    expect(result.status).toBe("disconnected");
    expect(result.error).toContain("503");
  });

  it("reports a disconnected API when the request fails", async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(
      new Error("Connection refused"),
    );

    const result = await checkApiHealth(fetcher);

    expect(result.status).toBe("disconnected");
    expect(result.error).toBe("Connection refused");
  });

  it("handles non-Error request failures", async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(
      "Unexpected failure",
    );

    const result = await checkApiHealth(fetcher);

    expect(result.status).toBe("disconnected");
    expect(result.error).toBe(
      "Unable to connect to ClaimGuard API.",
    );
  });

  it("uses GET and requests JSON", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("{}", { status: 200 }),
    );

    await checkApiHealth(fetcher);

    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      method: "GET",
      headers: {
        Accept: "application/json",
      },
    });
  });
});
