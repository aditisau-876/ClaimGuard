import {
  afterEach,
  describe,
  expect,
  it,
} from "vitest";

import { createClaimGuardApiServer } from "./server.js";

describe("ClaimGuard API rate-limit integration", () => {
  let api: ReturnType<typeof createClaimGuardApiServer> | null = null;
  let baseUrl = "";

  afterEach(async () => {
    if (api !== null) {
      await api.stop();
      api = null;
    }
  });

  async function startApi(): Promise<void> {
    api = createClaimGuardApiServer({
      host: "127.0.0.1",
      port: 0,
    });

    const address = await api.start();

    baseUrl = `http://127.0.0.1:${address.port}`;
  }

  it("allows write requests within the configured limit", async () => {
    await startApi();

    const response = await fetch(`${baseUrl}/api/unknown`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({ test: true }),
    });

    expect(response.status).toBe(404);

    expect(response.headers.get("x-ratelimit-limit")).toBe("60");
    expect(response.headers.get("x-ratelimit-remaining")).toBe("59");
    expect(response.headers.get("x-ratelimit-reset")).toBeTruthy();
  });

  it("blocks write requests after 60 requests in one minute", async () => {
    await startApi();

    let lastResponse: Response | null = null;

    for (let index = 0; index < 61; index += 1) {
      lastResponse = await fetch(`${baseUrl}/api/unknown`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          request: index + 1,
        }),
      });
    }

    expect(lastResponse).not.toBeNull();
    expect(lastResponse?.status).toBe(429);

    expect(lastResponse?.headers.get("x-ratelimit-limit")).toBe("60");
    expect(lastResponse?.headers.get("x-ratelimit-remaining")).toBe("0");

    expect(
      Number(lastResponse?.headers.get("retry-after")),
    ).toBeGreaterThanOrEqual(1);

    const payload = await lastResponse?.json() as {
      success: boolean;
      error: {
        code: string;
        message: string;
      };
    };

    expect(payload.success).toBe(false);
    expect(payload.error.code).toBe("RATE_LIMIT_EXCEEDED");
    expect(payload.error.message).toContain("Too many requests");
  });

  it("blocks read requests after 120 requests in one minute", async () => {
    await startApi();

    let lastResponse: Response | null = null;

    for (let index = 0; index < 121; index += 1) {
      lastResponse = await fetch(`${baseUrl}/api/unknown`);
    }

    expect(lastResponse).not.toBeNull();
    expect(lastResponse?.status).toBe(429);

    expect(lastResponse?.headers.get("x-ratelimit-limit")).toBe("120");
    expect(lastResponse?.headers.get("x-ratelimit-remaining")).toBe("0");

    const payload = await lastResponse?.json() as {
      success: boolean;
      error: {
        code: string;
      };
    };

    expect(payload.success).toBe(false);
    expect(payload.error.code).toBe("RATE_LIMIT_EXCEEDED");
  });

  it("does not apply API rate limits to the health endpoint", async () => {
    await startApi();

    let lastResponse: Response | null = null;

    for (let index = 0; index < 125; index += 1) {
      lastResponse = await fetch(`${baseUrl}/health`);
    }

    expect(lastResponse).not.toBeNull();
    expect(lastResponse?.status).toBe(200);

    const payload = await lastResponse?.json() as {
      status: string;
      service: string;
    };

    expect(payload.status).toBe("ok");
    expect(payload.service).toBe("claimguard-api");

    expect(lastResponse?.headers.get("x-ratelimit-limit")).toBeNull();
  });

  it("returns security headers when a request is rate limited", async () => {
    await startApi();

    let lastResponse: Response | null = null;

    for (let index = 0; index < 61; index += 1) {
      lastResponse = await fetch(`${baseUrl}/api/unknown`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({ index }),
      });
    }

    expect(lastResponse?.status).toBe(429);

    expect(
      lastResponse?.headers.get("cache-control"),
    ).toBe("no-store");

    expect(
      lastResponse?.headers.get("x-content-type-options"),
    ).toBe("nosniff");

    expect(
      lastResponse?.headers.get("content-type"),
    ).toContain("application/json");
  });
});