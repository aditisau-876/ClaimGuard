
import { describe, expect, it } from "vitest";
import type { ClaimGuardAnalysis } from "@claimguard/shared";
import {
  createJsonReport,
  serializeJsonReport,
} from "./json-report.js";
import {
  createMarkdownReport,
  serializeMarkdownReport,
} from "./markdown-report.js";

const sampleAnalysis: ClaimGuardAnalysis = {
  version: "0.1.0",
  analyzedAt: "2026-12-02T04:00:00.000Z",
  network: "testnet",
  operations: [
    {
      operationIndex: 0,
      sourceAccount: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
      assetCode: "XLM",
      amount: "25.0000000",
      claimants: [
        {
          destination:
            "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
          predicate: {
            kind: "unconditional",
          },
        },
      ],
    },
  ],
  findings: [
    {
      id: "finding-1",
      ruleId: "CB006",
      severity: "medium",
      title: "Sender can always reclaim",
      explanation: "The sender has an unconditional claim path.",
      whyItMatters:
        "The recipient does not have exclusive control over the balance.",
      recommendation:
        "Confirm that sender recovery is intentional.",
      evidence: [
        {
          label: "Sender",
          value:
            "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
        },
      ],
      source: "static",
      operationIndex: 0,
    },
  ],
  summary: {
    critical: 0,
    high: 0,
    medium: 1,
    low: 0,
    info: 0,
    total: 1,
  },
};

const fixedDate = new Date("2026-12-02T05:00:00.000Z");

describe("JSON report", () => {
  it("creates a versioned report envelope", () => {
    const report = createJsonReport(sampleAnalysis, {
      generatedAt: fixedDate,
    });

    expect(report.schemaVersion).toBe("1.0.0");
    expect(report.generatedAt).toBe("2026-12-02T05:00:00.000Z");
    expect(report.product.name).toBe("ClaimGuard");
    expect(report.analysis).toEqual(sampleAnalysis);
    expect(report.limitations).toBeDefined();
  });

  it("can omit the limitations section", () => {
    const report = createJsonReport(sampleAnalysis, {
      generatedAt: fixedDate,
      includeLimitations: false,
    });

    expect("limitations" in report).toBe(false);
  });

  it("serializes valid formatted JSON with a trailing newline", () => {
    const output = serializeJsonReport(sampleAnalysis, {
      generatedAt: fixedDate,
    });

    expect(output.endsWith("\n")).toBe(true);
    expect(() => JSON.parse(output)).not.toThrow();

    const parsed = JSON.parse(output) as {
      analysis: ClaimGuardAnalysis;
    };

    expect(parsed.analysis).toEqual(sampleAnalysis);
  });

  it("rejects an invalid report generation date", () => {
    expect(() =>
      createJsonReport(sampleAnalysis, {
        generatedAt: new Date("invalid"),
      }),
    ).toThrow("generatedAt must be a valid Date.");
  });
});

describe("Markdown report", () => {
  it("includes report metadata and risk summary", () => {
    const output = createMarkdownReport(sampleAnalysis, {
      generatedAt: fixedDate,
    });

    expect(output).toContain("# ClaimGuard Safety Report");
    expect(output).toContain("**Network:** testnet");
    expect(output).toContain("| Critical | 0 |");
    expect(output).toContain("| Medium | 1 |");
    expect(output).toContain("| **Total** | **1** |");
  });

  it("includes operation and claimant details", () => {
    const output = createMarkdownReport(sampleAnalysis, {
      generatedAt: fixedDate,
    });

    expect(output).toContain("### Operation 1");
    expect(output).toContain("**Asset:** XLM");
    expect(output).toContain("**Amount:** `25.0000000`");
    expect(output).toContain("**Claimants**");
    expect(output).toContain("`unconditional`");
  });

  it("includes finding explanation, impact, recommendation, and evidence", () => {
    const output = createMarkdownReport(sampleAnalysis, {
      generatedAt: fixedDate,
    });

    expect(output).toContain("Sender can always reclaim");
    expect(output).toContain("The sender has an unconditional claim path.");
    expect(output).toContain(
      "The recipient does not have exclusive control over the balance.",
    );
    expect(output).toContain(
      "Confirm that sender recovery is intentional.",
    );
    expect(output).toContain("| Sender |");
  });

  it("includes the important limitations by default", () => {
    const output = createMarkdownReport(sampleAnalysis, {
      generatedAt: fixedDate,
    });

    expect(output).toContain("## Important Limitations");
    expect(output).toContain(
      "cannot predict whether a recipient will actually claim",
    );
  });

  it("can omit the limitations section", () => {
    const output = createMarkdownReport(sampleAnalysis, {
      generatedAt: fixedDate,
      includeLimitations: false,
    });

    expect(output).not.toContain("## Important Limitations");
  });

  it("handles an analysis with no operations and no findings", () => {
    const emptyAnalysis: ClaimGuardAnalysis = {
      ...sampleAnalysis,
      operations: [],
      findings: [],
      summary: {
        critical: 0,
        high: 0,
        medium: 0,
        low: 0,
        info: 0,
        total: 0,
      },
    };

    const output = serializeMarkdownReport(emptyAnalysis, {
      generatedAt: fixedDate,
    });

    expect(output).toContain("No claimable-balance operations");
    expect(output).toContain("No findings were reported");
  });

  it("escapes table separators and line breaks in evidence", () => {
    const analysis: ClaimGuardAnalysis = {
      ...sampleAnalysis,
      findings: [
        {
          ...sampleAnalysis.findings[0]!,
          evidence: [
            {
              label: "Asset | issuer",
              value: "Line one\nLine two",
            },
          ],
        },
      ],
    };

    const output = createMarkdownReport(analysis, {
      generatedAt: fixedDate,
    });

    expect(output).toContain("Asset \\| issuer");
    expect(output).toContain("Line one<br>Line two");
  });

  it("rejects an invalid report generation date", () => {
    expect(() =>
      createMarkdownReport(sampleAnalysis, {
        generatedAt: new Date("invalid"),
      }),
    ).toThrow("generatedAt must be a valid Date.");
  });
});
