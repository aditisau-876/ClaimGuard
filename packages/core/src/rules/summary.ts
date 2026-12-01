import type {
  AnalysisSummary,
  RiskFinding,
} from "@claimguard/shared";

export function summarizeFindings(
  findings: RiskFinding[],
): AnalysisSummary {
  const summary: AnalysisSummary = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
    total: findings.length,
  };

  for (const finding of findings) {
    summary[finding.severity]++;
  }

  return summary;
}