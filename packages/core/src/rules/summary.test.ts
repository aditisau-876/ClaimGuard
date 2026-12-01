import { describe, expect, it } from "vitest";
import { summarizeFindings } from "./summary.js";
import type { RiskFinding } from "@claimguard/shared";

describe("summarizeFindings", () => {
  it("counts findings by severity", () => {
    const findings: RiskFinding[] = [
      {
        id: "1",
        ruleId: "CB001",
        severity: "critical",
        title: "Critical finding",
        explanation: "Test",
        whyItMatters: "Test",
        recommendation: "Test",
        evidence: [],
        source: "static",
      },
      {
        id: "2",
        ruleId: "CB003",
        severity: "high",
        title: "High finding",
        explanation: "Test",
        whyItMatters: "Test",
        recommendation: "Test",
        evidence: [],
        source: "static",
      },
      {
        id: "3",
        ruleId: "CB010",
        severity: "info",
        title: "Informational finding",
        explanation: "Test",
        whyItMatters: "Test",
        recommendation: "Test",
        evidence: [],
        source: "static",
      },
    ];

    expect(summarizeFindings(findings)).toEqual({
      critical: 1,
      high: 1,
      medium: 0,
      low: 0,
      info: 1,
      total: 3,
    });
  });

  it("returns zero counts for an empty report", () => {
    expect(summarizeFindings([])).toEqual({
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
      info: 0,
      total: 0,
    });
  });
});