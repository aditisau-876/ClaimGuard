import type {
  RiskFinding,
  RiskSeverity,
} from "@claimguard/shared";

export interface CreateFindingInput {
  ruleId: string;
  severity: RiskSeverity;
  title: string;
  explanation: string;
  whyItMatters: string;
  recommendation: string;
  evidence?: RiskFinding["evidence"];
  source?: RiskFinding["source"];
  operationIndex?: number;
  claimant?: string;
}

export function createFinding(input: CreateFindingInput): RiskFinding {
  return {
    id: `${input.ruleId}-${input.operationIndex ?? "global"}-${crypto.randomUUID()}`,
    ruleId: input.ruleId,
    severity: input.severity,
    title: input.title,
    explanation: input.explanation,
    whyItMatters: input.whyItMatters,
    recommendation: input.recommendation,
    evidence: input.evidence ?? [],
    source: input.source ?? "static",
    ...(input.operationIndex !== undefined
      ? { operationIndex: input.operationIndex }
      : {}),
    ...(input.claimant !== undefined ? { claimant: input.claimant } : {}),
  };
}