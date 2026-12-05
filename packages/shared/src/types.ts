
export type RiskSeverity = "critical" | "high" | "medium" | "low" | "info";

export type AnalysisSource = "static" | "live";

export interface RiskEvidence {
  label: string;
  value: string;
}

export interface RiskFinding {
  id: string;
  ruleId: string;
  severity: RiskSeverity;
  title: string;
  explanation: string;
  whyItMatters: string;
  recommendation: string;
  evidence: RiskEvidence[];
  source: AnalysisSource;
  operationIndex?: number;
  claimant?: string;
}

export interface RiskRuleDefinition {
  id: string;
  severity: RiskSeverity;
  title: string;
  description: string;
}

export interface ClaimantInfo {
  destination: string;
  predicate: Predicate;
}

export interface ClaimableBalanceOperation {
  operationIndex: number;
  sourceAccount?: string;
  assetCode: string;
  assetIssuer?: string;
  amount: string;
  claimants: ClaimantInfo[];
}

export interface AnalysisSummary {
  critical: number;
  high: number;
  medium: number;
  low: number;
  info: number;
  total: number;
}

export interface ClaimGuardAnalysis {
  version: string;
  analyzedAt: string;
  network: "mainnet" | "testnet" | "unknown";
  operations: ClaimableBalanceOperation[];
  findings: RiskFinding[];
  summary: AnalysisSummary;
}

export type Predicate =
  | { kind: "unconditional" }
  | { kind: "beforeAbsolute"; timestamp: bigint }
  | { kind: "beforeRelative"; seconds: bigint }
  | { kind: "not"; predicate: Predicate }
  | { kind: "and"; predicates: Predicate[] }
  | { kind: "or"; predicates: Predicate[] };

export interface TimeInterval {
  start: number;
  end: number;
}

export interface ClaimabilityWindow {
  claimant: string;
  intervals: TimeInterval[];
}

export interface AccountInfo {
  accountId: string;
  exists: boolean;
  sequence?: string;
  balances: AccountBalance[];
}

export interface AccountBalance {
  assetCode: string;
  assetIssuer?: string;
  balance: string;
  limit?: string;
  isAuthorized?: boolean;
  isAuthorizedToMaintainLiabilities?: boolean;
}

/**
 * Issuer-level asset controls.
 *
 * These fields describe the issuer account's flags.
 * They do not represent recipient trustline authorization.
 */
export interface AssetInfo {
  assetCode: string;
  assetIssuer: string;
  authRequired: boolean;
  authRevocable: boolean;
  clawbackEnabled: boolean;
}

export interface ReserveInfo {
  baseReserve: string;
  minimumBalance: string;
  availableBalance: string;
  requiredBalance: string;
  sufficient: boolean;
}

export interface LiveCheckResult {
  accountChecks: AccountInfo[];
  assetChecks: AssetInfo[];
  reserveChecks: ReserveInfo[];
  findings: RiskFinding[];
  checkedAt: string;
}
