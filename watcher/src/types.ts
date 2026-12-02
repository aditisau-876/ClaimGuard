
export type WatchClaimability =
  | "claimable"
  | "not-currently-claimable"
  | "unknown";

export type WatchRecordStatus =
  | "tracked"
  | "not-found"
  | "error";

export type WatchAlertType =
  | "deadline-approaching"
  | "all-claim-windows-expired"
  | "balance-not-found"
  | "relative-time-unknown"
  | "check-failed";

export interface WatchTarget {
  balanceId: string;
  label?: string;

  /**
   * Exact creation time as an ISO-8601 timestamp.
   * Required to evaluate relative-time predicates accurately.
   */
  createdAt?: string;

  /**
   * Emit a deadline warning when the next known expiry is
   * within this many seconds. Defaults to 24 hours.
   */
  alertBeforeSeconds?: number;
}

export interface HorizonWatchClaimant {
  destination: string;
  predicate: unknown;
}

export interface HorizonWatchBalance {
  id: string;
  asset: string;
  amount: string;
  last_modified_ledger?: number;
  claimants: HorizonWatchClaimant[];
}

export interface WatchSource {
  getClaimableBalance(
    balanceId: string,
  ): Promise<HorizonWatchBalance | null>;
}

export interface WatchBalanceState {
  balanceId: string;
  label?: string;
  status: WatchRecordStatus;
  claimability: WatchClaimability;
  lastCheckedAt: string;
  asset?: string;
  amount?: string;
  lastModifiedLedger?: number;
  activeClaimants: string[];
  nextDeadlineAt: string | null;
  relativeTimeUnknown: boolean;
  error?: string;
}

export interface WatchAlert {
  id: string;
  type: WatchAlertType;
  balanceId: string;
  createdAt: string;
  message: string;
  claimant?: string;
  deadlineAt?: string;
}

export interface WatcherSnapshot {
  version: 1;
  updatedAt: string;
  states: WatchBalanceState[];
  alerts: WatchAlert[];
  emittedAlertKeys: string[];
}

export interface WatcherStore {
  load(): Promise<WatcherSnapshot | null>;
  save(snapshot: WatcherSnapshot): Promise<void>;
}

export interface WatchCycleOptions {
  now?: Date;
  defaultAlertBeforeSeconds?: number;
  alertHistoryLimit?: number;
}

export interface WatchCycleResult {
  checked: number;
  notFound: number;
  failed: number;
  alerts: WatchAlert[];
  snapshot: WatcherSnapshot;
}

export interface WatcherDependencies {
  source?: WatchSource;
  store?: WatcherStore;
}
