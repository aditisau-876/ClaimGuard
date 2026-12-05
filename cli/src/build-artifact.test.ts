
import { describe, expect, it } from "vitest";
import {
  createBuildArtifact,
  serializeBuildArtifact,
  type BuildArtifactInput,
} from "./build-artifact.js";

function createInput(): BuildArtifactInput {
  return {
    network: "testnet",
    transactionXdr: "AAAA_UNSIGNED_TRANSACTION_XDR",
    sourceAccount: "GABCDEFGHIJKLMNOPQRSTUVWXYZ234567",
    sequenceNumber: "42",
    operationCount: 1,
    analysis: {
      riskScore: 25,
      evidence: [
        {
          code: "CB006",
          severity: "medium",
          value: 12345678901234567890n,
        },
      ],
    },
    reviewRequired: true,
    blockingFindings: [],
    warningFindings: [
      {
        code: "CB006",
        severity: "medium",
        message: "Review the recovery conditions.",
      },
    ],
    reports: {
      json: { status: "review-required" },
      markdown: "# ClaimGuard Safety Report\n\nReview required.",
    },
    generatedAt: "2026-12-05T12:00:00.000Z",
  };
}

describe("build artifact", () => {
  it("creates a versioned unsigned transaction artifact", () => {
    const artifact = createBuildArtifact(createInput());

    expect(artifact.schemaVersion).toBe(1);
    expect(artifact.product).toBe("ClaimGuard");
    expect(artifact.artifactType).toBe(
      "unsigned-claimable-balance-transaction",
    );
    expect(artifact.transaction.signed).toBe(false);
    expect(artifact.transaction.xdr).toBe(
      "AAAA_UNSIGNED_TRANSACTION_XDR",
    );
  });

  it("preserves the network and transaction metadata", () => {
    const artifact = createBuildArtifact(createInput());

    expect(artifact.network).toBe("testnet");
    expect(artifact.transaction.sourceAccount).toBe(
      "GABCDEFGHIJKLMNOPQRSTUVWXYZ234567",
    );
    expect(artifact.transaction.sequenceNumber).toBe("42");
    expect(artifact.transaction.operationCount).toBe(1);
  });

  it("preserves safety findings and analysis", () => {
    const artifact = createBuildArtifact(createInput());

    expect(artifact.safety.reviewRequired).toBe(true);
    expect(artifact.safety.blockingFindings).toEqual([]);
    expect(artifact.safety.warningFindings).toHaveLength(1);
    expect(artifact.safety.analysis).toBeDefined();
  });

  it("preserves both report formats", () => {
    const artifact = createBuildArtifact(createInput());

    expect(artifact.reports.json).toEqual({
      status: "review-required",
    });
    expect(artifact.reports.markdown).toContain(
      "ClaimGuard Safety Report",
    );
  });

  it("rejects empty transaction XDR", () => {
    expect(() =>
      createBuildArtifact({
        ...createInput(),
        transactionXdr: " ",
      }),
    ).toThrow("Transaction XDR must not be empty.");
  });

  it("rejects an empty source account", () => {
    expect(() =>
      createBuildArtifact({
        ...createInput(),
        sourceAccount: "",
      }),
    ).toThrow("Source account must not be empty.");
  });

  it("rejects an empty sequence number", () => {
    expect(() =>
      createBuildArtifact({
        ...createInput(),
        sequenceNumber: "",
      }),
    ).toThrow("Sequence number must not be empty.");
  });

  it("rejects invalid operation counts", () => {
    for (const operationCount of [
      0,
      -1,
      1.5,
      Number.MAX_SAFE_INTEGER + 1,
    ]) {
      expect(() =>
        createBuildArtifact({
          ...createInput(),
          operationCount,
        }),
      ).toThrow("Operation count must be a positive safe integer.");
    }
  });

  it("rejects an invalid generated-at date", () => {
    expect(() =>
      createBuildArtifact({
        ...createInput(),
        generatedAt: "not-a-date",
      }),
    ).toThrow("Generated-at value must be a valid date.");
  });

  it("serializes bigint values without throwing", () => {
    const artifact = createBuildArtifact(createInput());
    const serialized = serializeBuildArtifact(artifact);
    const parsed = JSON.parse(serialized) as {
      safety: {
        analysis: {
          evidence: Array<{ value: string }>;
        };
      };
    };

    expect(parsed.safety.analysis.evidence[0]?.value).toBe(
      "12345678901234567890",
    );
  });

  it("includes the unsigned transaction security notice", () => {
    const artifact = createBuildArtifact(createInput());

    expect(artifact.securityNotice).toContain("unsigned transaction");
    expect(artifact.securityNotice).toContain("secret keys");
  });

  it("produces readable formatted JSON", () => {
    const artifact = createBuildArtifact(createInput());
    const serialized = serializeBuildArtifact(artifact);

    expect(serialized).toContain('\n  "schemaVersion": 1');
    expect(serialized.endsWith("\n")).toBe(false);
  });
});
