
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  observatoryApi,
  ObservatoryApiError,
} from "./api.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Observatory API client", () => {
  it("retrieves the Observatory overview", async () => {
    const payload = {
      status: "idle",
      historyCount: 0,
      statistics: {
        scanned: 0,
        critical: 0,
        high: 0,
        medium: 0,
        low: 0,
        info: 0,
        balancesWithFindings: 0,
      },
    };

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: {
          "content-type": "application/json",
        },
      }),
    );

    vi.stubGlobal("fetch", fetchMock);

    const result = await observatoryApi.getOverview();

    expect(result.status).toBe("idle");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/observatory/overview",
    );
  });

  it("passes result filters as query parameters", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify([]), {
        status: 200,
        headers: {
          "content-type": "application/json",
        },
      }),
    );

    vi.stubGlobal("fetch", fetchMock);

    await observatoryApi.getResults({
      severity: "critical",
      ruleId: "CB001",
      scanId: "scan-001",
      limit: 25,
      offset: 5,
    });

    const requestedUrl = String(
      fetchMock.mock.calls[0]?.[0],
    );

    expect(requestedUrl).toContain("severity=critical");
    expect(requestedUrl).toContain("ruleId=CB001");
    expect(requestedUrl).toContain("scanId=scan-001");
    expect(requestedUrl).toContain("limit=25");
    expect(requestedUrl).toContain("offset=5");
  });

  it("sends scan configuration as JSON", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: "scan-001",
          status: "completed",
        }),
        {
          status: 200,
          headers: {
            "content-type": "application/json",
          },
        },
      ),
    );

    vi.stubGlobal("fetch", fetchMock);

    await observatoryApi.startScan({
      checkpointPath: "data/testnet.json",
      pageLimit: 100,
      maxRecords: 50,
      requestDelayMs: 250,
      resume: true,
    });

    const options = fetchMock.mock.calls[0]?.[1];

    expect(options?.method).toBe("POST");

    expect(JSON.parse(String(options?.body))).toEqual({
      checkpointPath: "data/testnet.json",
      pageLimit: 100,
      maxRecords: 50,
      requestDelayMs: 250,
      resume: true,
    });
  });

  it("converts HTTP errors into ObservatoryApiError", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            message: "Invalid scan configuration.",
          },
        }),
        {
          status: 400,
          headers: {
            "content-type": "application/json",
          },
        },
      ),
    );

    vi.stubGlobal("fetch", fetchMock);

    await expect(
      observatoryApi.getOverview(),
    ).rejects.toMatchObject({
      name: "ObservatoryApiError",
      message: "Invalid scan configuration.",
      statusCode: 400,
    });
  });

  it("handles an unavailable API server", async () => {
    const fetchMock = vi.fn().mockRejectedValue(
      new Error("Network error"),
    );

    vi.stubGlobal("fetch", fetchMock);

    await expect(
      observatoryApi.getOverview(),
    ).rejects.toBeInstanceOf(ObservatoryApiError);
  });
});
