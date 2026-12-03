
export type RiskSeverity =
  | "critical"
  | "high"
  | "medium"
  | "low"
  | "info";

export interface HorizonClaimant {
  destination: string;
  predicate: unknown;
}

export interface HorizonClaimableBalance {
  id: string;
  asset: string;
  amount: string;
  sponsor?: string;
  last_modified_ledger?: number;
  paging_token?: string;
  claimants: HorizonClaimant[];
}

export interface HorizonPage {
  records: HorizonClaimableBalance[];
  nextUrl?: string;
}

export interface HorizonBalanceSource {
  getClaimableBalances(
    cursor: string | null,
    limit?: number,
  ): Promise<HorizonPage>;
}

export interface RiskEvidence {
  label: string;
  value: string;
}

export interface RiskFinding {
  ruleId: string;
  severity: RiskSeverity;
  title: string;
  description: string;
  explanation?: string;
  whyItMatters?: string;
  recommendation?: string;
  evidence?: RiskEvidence[];
  source?: "static" | "live";
  operationIndex?: number;
  claimant?: string;
}

export interface ScannedBalance {
  balanceId: string;
  asset: string;
  amount: string;
  findings: RiskFinding[];
}

export interface RiskStatistics {
  scanned: number;
  critical: number;
  high: number;
  medium: number;
  low: number;
  info: number;
  balancesWithFindings: number;
}

export interface ScannerCheckpoint {
  version: 1;
  horizonUrl: string;
  lastPagingToken: string | null;
  scannedCount: number;
  statistics: RiskStatistics;
  updatedAt: string;
}

export interface CheckpointStore {
  load(): Promise<ScannerCheckpoint | null>;
  save(checkpoint: ScannerCheckpoint): Promise<void>;
}

export interface ScanOptions {
  horizonUrl?: string;
  pageLimit?: number;
  maxRecords?: number;
  requestDelayMs?: number;
  checkpointPath: string;
  checkpointEveryPages?: number;
  resume?: boolean;
  scanId?: string;
}

export interface ScanResult {
  scanId: string;
  completed: boolean;
  stoppedBecauseOfLimit: boolean;
  scannedThisRun: number;
  checkpoint: ScannerCheckpoint;
}
