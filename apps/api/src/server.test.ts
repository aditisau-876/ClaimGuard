
import {
  afterEach,
  describe,
  expect,
  it,
} from "vitest";

import { Keypair } from "@stellar/stellar-sdk";

import { buildSafeClaimableBalance } from "@claimguard/builder";
import { createClaimGuardApiServer } from "./server.js";

describe("ClaimGuard Analysis API", () => {
  let api: ReturnType<typeof createClaimGuardApiServer> | null = null;
  let baseUrl: string;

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

  function createBuildInput() {
    return {
      network: "testnet" as const,
      sourceAccount: Keypair.random().publicKey(),
      sequenceNumber: "100",
      asset: {
        code: "XLM",
      },
      amount: "10",
      claimants: [
        {
          destination: Keypair.random().publicKey(),
          predicate: {
            kind: "unconditional" as const,
          },
        },
      ],
    };
  }

  it("returns API health information", async () => {
    await startApi();

    const response = await fetch(`${baseUrl}/health`);
    const payload = await response.json() as {
      status: string;
      service: string;
    };

    expect(response.status).toBe(200);
    expect(payload.status).toBe("ok");
    expect(payload.service).toBe("claimguard-api");
  });

  it("builds an unsigned claimable-balance transaction", async () => {
    await startApi();

    const response = await fetch(
      `${baseUrl}/api/builder/build`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify(createBuildInput()),
      },
    );

    const payload = await response.json() as {
      success: boolean;
      transactionXdr: string;
      operationCount: number;
      signingNotice: string;
      reports: {
        json: {
          product: {
            name: string;
          };
        };
        markdown: string;
      };
    };

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.transactionXdr.length).toBeGreaterThan(20);
    expect(payload.operationCount).toBe(1);
    expect(payload.signingNotice).toContain("unsigned");
    expect(payload.reports.json.product.name).toBe("ClaimGuard");
    expect(payload.reports.markdown).toContain("ClaimGuard Safety Report");
  });

  it("analyzes a transaction XDR and returns parsed operations", async () => {
    await startApi();

    const input = createBuildInput();
    const built = buildSafeClaimableBalance(input);

    const response = await fetch(
      `${baseUrl}/api/inspector/analyze`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          network: "testnet",
          xdr: built.transactionXdr,
        }),
      },
    );

    const payload = await response.json() as {
      success: boolean;
      transaction: {
        operationCount: number;
      };
      parsed: {
        claimableBalanceOperations: number;
        successfullyParsed: number;
        errors: unknown[];
      };
      analysis: {
        network: string;
        operations: unknown[];
      };
      reports: {
        markdown: string;
      };
    };

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.transaction.operationCount).toBe(1);
    expect(payload.parsed.claimableBalanceOperations).toBe(1);
    expect(payload.parsed.successfullyParsed).toBe(1);
    expect(payload.parsed.errors).toHaveLength(0);
    expect(payload.analysis.network).toBe("testnet");
    expect(payload.analysis.operations).toHaveLength(1);
    expect(payload.reports.markdown).toContain("Risk Summary");
  });

  it("rejects an invalid network", async () => {
    await startApi();

    const response = await fetch(
      `${baseUrl}/api/inspector/analyze`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          network: "invalid",
          xdr: "some-xdr",
        }),
      },
    );

    expect(response.status).toBe(400);
  });

  it("returns a structured error for invalid XDR", async () => {
    await startApi();

    const response = await fetch(
      `${baseUrl}/api/inspector/analyze`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          network: "testnet",
          xdr: "not-valid-stellar-xdr",
        }),
      },
    );

    const payload = await response.json() as {
      error: {
        code: string;
        message: string;
      };
    };

    expect(response.status).toBe(422);
    expect(payload.error.code).toBeTruthy();
    expect(payload.error.message).toBeTruthy();
  });

  it("rejects a builder request with no claimants", async () => {
    await startApi();

    const input = {
      ...createBuildInput(),
      claimants: [],
    };

    const response = await fetch(
      `${baseUrl}/api/builder/build`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify(input),
      },
    );

    expect(response.status).toBe(400);
  });

  it("returns 404 for unknown API routes", async () => {
    await startApi();

    const response = await fetch(
      `${baseUrl}/api/unknown`,
    );

    expect(response.status).toBe(404);
  });

  it("rejects requests with a non-JSON content type", async () => {
    await startApi();

    const response = await fetch(
      `${baseUrl}/api/builder/build`,
      {
        method: "POST",
        headers: {
          "content-type": "text/plain",
        },
        body: "not-json",
      },
    );

    const payload = await response.json() as {
      error: { code: string };
    };

    expect(response.status).toBe(415);
    expect(payload.error.code).toBe("UNSUPPORTED_MEDIA_TYPE");
  });

  it("rejects negative predicate timestamps and durations", async () => {
    await startApi();

    const input = {
      ...createBuildInput(),
      claimants: [
        {
          destination: Keypair.random().publicKey(),
          predicate: {
            kind: "beforeRelative",
            seconds: "-60",
          },
        },
      ],
    };

    const response = await fetch(
      `${baseUrl}/api/builder/build`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify(input),
      },
    );

    expect(response.status).toBe(400);
  });

  it("requires at least two children for AND and OR predicates", async () => {
    await startApi();

    const input = {
      ...createBuildInput(),
      claimants: [
        {
          destination: Keypair.random().publicKey(),
          predicate: {
            kind: "and",
            predicates: [
              { kind: "unconditional" },
            ],
          },
        },
      ],
    };

    const response = await fetch(
      `${baseUrl}/api/builder/build`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify(input),
      },
    );

    expect(response.status).toBe(400);
  });

  it("rejects negative transaction timeout values", async () => {
    await startApi();

    const response = await fetch(
      `${baseUrl}/api/builder/build`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          ...createBuildInput(),
          timeoutSeconds: -1,
        }),
      },
    );

    expect(response.status).toBe(400);
  });

  it("returns a structured payload-too-large response", async () => {
    await startApi();

    const response = await fetch(
      `${baseUrl}/api/builder/build`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          payload: "x".repeat(1024 * 1024 + 1),
        }),
      },
    );

    const payload = await response.json() as {
      error: { code: string };
    };

    expect(response.status).toBe(413);
    expect(payload.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("refuses to bind to a non-localhost interface", () => {
    expect(() =>
      createClaimGuardApiServer({
        host: "0.0.0.0",
        port: 4330,
      }),
    ).toThrow("must bind to localhost");
  });
});
