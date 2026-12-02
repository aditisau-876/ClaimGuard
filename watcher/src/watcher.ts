
import {
  getPredicateWindows,
  isPredicateTrueAt,
} from "@claimguard/core";

import type { Predicate } from "@claimguard/shared";

import {
  containsRelativeTime,
  parseHorizonPredicate,
} from "./predicate-parser.js";

import {
  createEmptyWatcherSnapshot,
} from "./store.js";

import {
  HorizonWatchSource,
} from "./horizon-source.js";

import type {
  WatchAlert,
  WatchBalanceState,
  WatchCycleOptions,
  WatchCycleResult,
  WatchSource,
  WatchTarget,
  WatcherSnapshot,
  WatcherStore,
} from "./types.js";

const DEFAULT_ALERT_BEFORE_SECONDS = 24 * 60 * 60;
const DEFAULT_ALERT_HISTORY_LIMIT = 500;

interface ParsedClaimant {
  claimant: string;
  predicate: Predicate;
}

interface ClaimabilityEvaluation {
  claimability: WatchBalanceState["claimability"];
  activeClaimants: string[];
  nextDeadlineAt: string | null;
  relativeTimeUnknown: boolean;
  allKnownWindowsExpired: boolean;
  deadlines: Array<{
    claimant: string;
    timestamp: number;
  }>;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return "An unknown watcher error occurred.";
}

function validateTargets(targets: WatchTarget[]): void {
  if (!Array.isArray(targets)) {
    throw new Error("Watch targets must be an array.");
  }

  const seen = new Set<string>();

  for (const target of targets) {
    if (
      typeof target.balanceId !== "string" ||
      !target.balanceId.trim()
    ) {
      throw new Error(
        "Every watch target must have a claimable balance ID.",
      );
    }

    if (seen.has(target.balanceId)) {
      throw new Error(
        `Duplicate watch target: ${target.balanceId}`,
      );
    }

    seen.add(target.balanceId);

    if (
      target.createdAt !== undefined &&
      !Number.isFinite(Date.parse(target.createdAt))
    ) {
      throw new Error(
        `Invalid createdAt timestamp for ${target.balanceId}.`,
      );
    }

    if (
      target.alertBeforeSeconds !== undefined &&
      (
        !Number.isSafeInteger(target.alertBeforeSeconds) ||
        target.alertBeforeSeconds < 0
      )
    ) {
      throw new Error(
        `alertBeforeSeconds must be a non-negative integer for ${target.balanceId}.`,
      );
    }
  }
}

function makeAlert(
  input: Omit<WatchAlert, "id">,
): WatchAlert {
  return {
    ...input,
    id: [
      input.type,
      input.balanceId,
      input.claimant ?? "",
      input.deadlineAt ?? "",
    ].join(":"),
  };
}

function getPreviousState(
  snapshot: WatcherSnapshot,
  balanceId: string,
): WatchBalanceState | undefined {
  return snapshot.states.find(
    (state) => state.balanceId === balanceId,
  );
}

function evaluateClaimability(
  claimants: ParsedClaimant[],
  createdAtSeconds: number | undefined,
  nowSeconds: number,
): ClaimabilityEvaluation {
  const activeClaimants: string[] = [];

  const deadlines: Array<{
    claimant: string;
    timestamp: number;
  }> = [];

  let relativeTimeUnknown = false;
  let knownWindowsExist = false;
  let anyFutureWindow = false;

  for (const entry of claimants) {
    const claimant = entry.claimant;
    const predicate = entry.predicate;

    if (
      containsRelativeTime(predicate) &&
      createdAtSeconds === undefined
    ) {
      relativeTimeUnknown = true;
      continue;
    }

    const anchor = createdAtSeconds ?? 0;

    const windows = getPredicateWindows(
      predicate,
      anchor,
    );

    if (windows.length > 0) {
      knownWindowsExist = true;
    }

    const active = isPredicateTrueAt(
      predicate,
      anchor,
      nowSeconds,
    );

    if (active) {
      activeClaimants.push(claimant);
    }

    for (const window of windows) {
      if (window.end > nowSeconds) {
        anyFutureWindow = true;
      }

      if (
        active &&
        Number.isFinite(window.end) &&
        window.end > nowSeconds
      ) {
        deadlines.push({
          claimant,
          timestamp: window.end,
        });
      }
    }
  }

  deadlines.sort(
    (first, second) => first.timestamp - second.timestamp,
  );

  const nextDeadline = deadlines[0];

  let claimability: WatchBalanceState["claimability"];

  if (activeClaimants.length > 0) {
    claimability = "claimable";
  } else if (relativeTimeUnknown) {
    claimability = "unknown";
  } else {
    claimability = "not-currently-claimable";
  }

  return {
    claimability,
    activeClaimants,
    nextDeadlineAt: nextDeadline
      ? new Date(
          nextDeadline.timestamp * 1000,
        ).toISOString()
      : null,
    relativeTimeUnknown,
    allKnownWindowsExpired:
      knownWindowsExist &&
      !anyFutureWindow &&
      !relativeTimeUnknown,
    deadlines,
  };
}

export class ClaimableBalanceWatcher {
  private cycleInProgress = false;

  constructor(
    private readonly store: WatcherStore,
    private readonly source: WatchSource =
      new HorizonWatchSource(),
  ) {}

  async runCycle(
    targets: WatchTarget[],
    options: WatchCycleOptions = {},
  ): Promise<WatchCycleResult> {
    if (this.cycleInProgress) {
      throw new Error(
        "A watcher cycle is already running in this instance.",
      );
    }

    validateTargets(targets);

    const now = options.now ?? new Date();

    if (!Number.isFinite(now.getTime())) {
      throw new Error(
        "Watcher cycle received an invalid date.",
      );
    }

    const defaultAlertBeforeSeconds =
      options.defaultAlertBeforeSeconds ??
      DEFAULT_ALERT_BEFORE_SECONDS;

    const alertHistoryLimit =
      options.alertHistoryLimit ??
      DEFAULT_ALERT_HISTORY_LIMIT;

    if (
      !Number.isSafeInteger(defaultAlertBeforeSeconds) ||
      defaultAlertBeforeSeconds < 0
    ) {
      throw new Error(
        "defaultAlertBeforeSeconds must be a non-negative integer.",
      );
    }

    if (
      !Number.isInteger(alertHistoryLimit) ||
      alertHistoryLimit < 1
    ) {
      throw new Error(
        "alertHistoryLimit must be a positive integer.",
      );
    }

    this.cycleInProgress = true;

    try {
      const previousSnapshot =
        (await this.store.load()) ??
        createEmptyWatcherSnapshot();

      const nowIso = now.toISOString();
      const nowSeconds = Math.floor(
        now.getTime() / 1000,
      );

      const newStates: WatchBalanceState[] = [];
      const newAlerts: WatchAlert[] = [];

      const emittedKeys = new Set(
        previousSnapshot.emittedAlertKeys,
      );

      let notFound = 0;
      let failed = 0;

      const addAlert = (alert: WatchAlert): void => {
        if (emittedKeys.has(alert.id)) {
          return;
        }

        emittedKeys.add(alert.id);
        newAlerts.push(alert);
      };

      for (const target of targets) {
        const previousState = getPreviousState(
          previousSnapshot,
          target.balanceId,
        );

        let balance;

        try {
          balance = await this.source.getClaimableBalance(
            target.balanceId,
          );
        } catch (error: unknown) {
          failed += 1;

          const message = getErrorMessage(error);

          newStates.push({
            balanceId: target.balanceId,
            ...(target.label !== undefined
              ? { label: target.label }
              : {}),
            status: "error",
            claimability: "unknown",
            lastCheckedAt: nowIso,
            activeClaimants: [],
            nextDeadlineAt: null,
            relativeTimeUnknown: false,
            error: message,
          });

          if (previousState?.status !== "error") {
            addAlert(
              makeAlert({
                type: "check-failed",
                balanceId: target.balanceId,
                createdAt: nowIso,
                message:
                  `Could not check claimable balance ${target.balanceId}: ${message}`,
              }),
            );
          }

          continue;
        }

        if (!balance) {
          notFound += 1;

          newStates.push({
            balanceId: target.balanceId,
            ...(target.label !== undefined
              ? { label: target.label }
              : {}),
            status: "not-found",
            claimability: "unknown",
            lastCheckedAt: nowIso,
            activeClaimants: [],
            nextDeadlineAt: null,
            relativeTimeUnknown: false,
          });

          if (previousState?.status !== "not-found") {
            addAlert(
              makeAlert({
                type: "balance-not-found",
                balanceId: target.balanceId,
                createdAt: nowIso,
                message:
                  `Claimable balance ${target.balanceId} was not found on Horizon. It may have been claimed or otherwise removed.`,
              }),
            );
          }

          continue;
        }

        try {
          const createdAtSeconds =
            target.createdAt !== undefined
              ? Math.floor(
                  Date.parse(target.createdAt) / 1000,
                )
              : undefined;

          const parsedClaimants: ParsedClaimant[] =
            balance.claimants.map((claimant) => ({
              claimant: claimant.destination,
              predicate: parseHorizonPredicate(
                claimant.predicate,
              ),
            }));

          const evaluation = evaluateClaimability(
            parsedClaimants,
            createdAtSeconds,
            nowSeconds,
          );

          const state: WatchBalanceState = {
            balanceId: target.balanceId,
            ...(target.label !== undefined
              ? { label: target.label }
              : {}),
            status: "tracked",
            claimability: evaluation.claimability,
            lastCheckedAt: nowIso,
            asset: balance.asset,
            amount: balance.amount,
            ...(balance.last_modified_ledger !== undefined
              ? {
                  lastModifiedLedger:
                    balance.last_modified_ledger,
                }
              : {}),
            activeClaimants: evaluation.activeClaimants,
            nextDeadlineAt: evaluation.nextDeadlineAt,
            relativeTimeUnknown:
              evaluation.relativeTimeUnknown,
          };

          newStates.push(state);

          const alertBeforeSeconds =
            target.alertBeforeSeconds ??
            defaultAlertBeforeSeconds;

          for (const deadline of evaluation.deadlines) {
            const secondsRemaining =
              deadline.timestamp - nowSeconds;

            if (
              secondsRemaining > 0 &&
              secondsRemaining <= alertBeforeSeconds
            ) {
              const deadlineAt = new Date(
                deadline.timestamp * 1000,
              ).toISOString();

              addAlert(
                makeAlert({
                  type: "deadline-approaching",
                  balanceId: target.balanceId,
                  claimant: deadline.claimant,
                  deadlineAt,
                  createdAt: nowIso,
                  message:
                    `Claim window for ${deadline.claimant} is due to expire at ${deadlineAt}.`,
                }),
              );
            }
          }

          if (
            evaluation.allKnownWindowsExpired &&
            previousState?.claimability === "claimable"
          ) {
            addAlert(
              makeAlert({
                type: "all-claim-windows-expired",
                balanceId: target.balanceId,
                createdAt: nowIso,
                message:
                  `All known claim windows for balance ${target.balanceId} have expired.`,
              }),
            );
          }

          if (evaluation.relativeTimeUnknown) {
            addAlert(
              makeAlert({
                type: "relative-time-unknown",
                balanceId: target.balanceId,
                createdAt: nowIso,
                message:
                  `Balance ${target.balanceId} has relative-time predicates, but no exact creation timestamp was supplied. Its relative deadlines cannot be calculated reliably.`,
              }),
            );
          }
        } catch (error: unknown) {
          failed += 1;

          const message = getErrorMessage(error);

          newStates.push({
            balanceId: target.balanceId,
            ...(target.label !== undefined
              ? { label: target.label }
              : {}),
            status: "error",
            claimability: "unknown",
            lastCheckedAt: nowIso,
            activeClaimants: [],
            nextDeadlineAt: null,
            relativeTimeUnknown: false,
            error: message,
          });

          if (previousState?.status !== "error") {
            addAlert(
              makeAlert({
                type: "check-failed",
                balanceId: target.balanceId,
                createdAt: nowIso,
                message:
                  `Could not analyze claimable balance ${target.balanceId}: ${message}`,
              }),
            );
          }
        }
      }

      const alerts = [
        ...newAlerts,
        ...previousSnapshot.alerts,
      ].slice(0, alertHistoryLimit);

      const snapshot: WatcherSnapshot = {
        version: 1,
        updatedAt: nowIso,
        states: newStates,
        alerts,
        emittedAlertKeys: [...emittedKeys].slice(
          -alertHistoryLimit * 4,
        ),
      };

      await this.store.save(snapshot);

      return {
        checked: targets.length,
        notFound,
        failed,
        alerts: newAlerts,
        snapshot,
      };
    } finally {
      this.cycleInProgress = false;
    }
  }
}
