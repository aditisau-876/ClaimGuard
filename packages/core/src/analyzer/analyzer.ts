
import type {
  ClaimableBalanceOperation,
  ClaimGuardAnalysis,
  RiskFinding,
} from "@claimguard/shared";

import { createFinding } from "../rules/findings.js";
import { summarizeFindings } from "../rules/summary.js";

import {
  containsRelativePredicate,
  getPredicateWindows,
  isPredicateAlwaysTrue,
  isPredicateSatisfiable,
} from "./temporal-analysis.js";

export interface AnalyzerOptions {
  network: ClaimGuardAnalysis["network"];
  analyzedAt?: Date;
  balanceCreatedAt?: number;
}

function makeFinding(
  input: Parameters<typeof createFinding>[0],
): RiskFinding {
  return createFinding(input);
}

function analyzeOperation(
  operation: ClaimableBalanceOperation,
  balanceCreatedAt: number,
): RiskFinding[] {
  const findings: RiskFinding[] = [];

  const sender = operation.sourceAccount;

  const senderClaimant = sender
    ? operation.claimants.find(
        (claimant) => claimant.destination === sender,
      )
    : undefined;

  const satisfiableClaimants = operation.claimants.filter(
    (claimant) =>
      isPredicateSatisfiable(
        claimant.predicate,
        balanceCreatedAt,
      ),
  );

  // CB001 — No claimant can ever claim.
  if (satisfiableClaimants.length === 0) {
    findings.push(
      makeFinding({
        ruleId: "CB001",
        severity: "critical",
        title: "No claimant can ever claim",
        explanation:
          "None of the claimant predicates has a possible claim window under the current temporal analysis.",
        whyItMatters:
          "The claimable balance may become permanently inaccessible, leaving the asset locked on the network.",
        recommendation:
          "Review every claimant predicate. Ensure at least one intended claimant has a valid claim window.",
        evidence: [
          {
            label: "Operation index",
            value: String(operation.operationIndex),
          },
          {
            label: "Claimants examined",
            value: String(operation.claimants.length),
          },
          {
            label: "Satisfiable claimants",
            value: "0",
          },
        ],
        source: "static",
        operationIndex: operation.operationIndex,
      }),
    );
  }

  // CB003 — Sender fallback missing.
  if (sender && !senderClaimant) {
    findings.push(
      makeFinding({
        ruleId: "CB003",
        severity: "high",
        title: "No sender fallback claimant",
        explanation:
          "The operation source account is not included as a claimant.",
        whyItMatters:
          "If the intended recipient cannot claim, the sender may have no way to recover the balance.",
        recommendation:
          "Consider adding the sender as a recovery claimant with a carefully designed predicate.",
        evidence: [
          {
            label: "Operation source",
            value: sender,
          },
          {
            label: "Sender claimant",
            value: "Not present",
          },
        ],
        source: "static",
        operationIndex: operation.operationIndex,
      }),
    );
  }

  // CB006 — Sender can always reclaim.
    // CB006 — Sender can always reclaim.
  if (
    senderClaimant &&
    sender !== undefined &&
    isPredicateAlwaysTrue(
      senderClaimant.predicate,
      balanceCreatedAt,
    )
  ) {
    findings.push(
      makeFinding({
        ruleId: "CB006",
        severity: "medium",
        title: "Sender can always reclaim",
        explanation:
          "The sender is a claimant with an unconditional predicate.",
        whyItMatters:
          "The recipient may not have exclusive control over the balance. The sender can claim it at any time.",
        recommendation:
          "If recipient ownership is intended, use a sender reclaim predicate with an explicit time restriction.",
        evidence: [
          {
            label: "Sender claimant",
            value: sender,
          },
          {
            label: "Sender predicate",
            value: "Always claimable",
          },
        ],
        source: "static",
        operationIndex: operation.operationIndex,
        claimant: sender,
      }),
    );
  }

  // CB002 — Potential terminal lockout.
  const allWindows = operation.claimants.flatMap((claimant) =>
    getPredicateWindows(
      claimant.predicate,
      balanceCreatedAt,
    ),
  );

  const hasPossibleClaim = allWindows.length > 0;

  const noPermanentClaimWindow = allWindows.every(
    (window) => Number.isFinite(window.end),
  );

  if (
    hasPossibleClaim &&
    noPermanentClaimWindow &&
    !senderClaimant
  ) {
    findings.push(
      makeFinding({
        ruleId: "CB002",
        severity: "critical",
        title: "Potential terminal lockout",
        explanation:
          "All detected claimant windows have finite end times, and no sender recovery claimant was detected.",
        whyItMatters:
          "Once every claimant window expires, the balance may no longer be claimable by anyone.",
        recommendation:
          "Consider adding a recovery claimant with a valid long-term or unconditional recovery path. Verify that recovery rules do not undermine recipient ownership.",
        evidence: [
          {
            label: "Claimants examined",
            value: String(operation.claimants.length),
          },
          {
            label: "Claim window status",
            value: "All detected windows have finite end times",
          },
          {
            label: "Sender recovery claimant",
            value: "Not present",
          },
        ],
        source: "static",
        operationIndex: operation.operationIndex,
      }),
    );
  }

  // CB009 — Relative-time approximation.
  for (const currentClaimant of operation.claimants) {
    if (!containsRelativePredicate(currentClaimant.predicate)) {
      continue;
    }

    findings.push(
      makeFinding({
        ruleId: "CB009",
        severity: "medium",
        title: "Relative-time approximation",
        explanation:
          "This claimant uses a relative-time predicate whose evaluation depends on the balance creation timestamp.",
        whyItMatters:
          "Without the exact creation timestamp, the claim window cannot be calculated with complete precision.",
        recommendation:
          "Verify the claimable balance creation time before relying on this relative-time condition.",
        evidence: [
          {
            label: "Relative-time claimant",
            value: currentClaimant.destination ?? "Unknown destination",
          },
          {
            label: "Predicate type",
            value: "Relative-time predicate",
          },
        ],
        source: "static",
        operationIndex: operation.operationIndex,
        ...(currentClaimant.destination
          ? { claimant: currentClaimant.destination }
          : {}),
      }),
    );
  }

  // CB010 — Duplicate claimant destinations.
  const destinationCounts = new Map<string, number>();

  for (const claimant of operation.claimants) {
    destinationCounts.set(
      claimant.destination,
      (destinationCounts.get(claimant.destination) ?? 0) + 1,
    );
  }

  const duplicateDestinations = [...destinationCounts.entries()]
    .filter(([, count]) => count > 1)
    .map(([destination]) => destination);

  if (duplicateDestinations.length > 0) {
    findings.push(
      makeFinding({
        ruleId: "CB010",
        severity: "info",
        title: "Duplicate claimant destinations",
        explanation:
          "The operation contains multiple claimant entries for the same destination account.",
        whyItMatters:
          "Duplicate claimant entries can make the intended recovery and ownership policy harder to understand and audit.",
        recommendation:
          "Review duplicate destinations and consolidate predicates where appropriate.",
        evidence: duplicateDestinations.map((destination) => ({
          label: "Duplicate claimant destination",
          value: destination,
        })),
        source: "static",
        operationIndex: operation.operationIndex,
      }),
    );
  }

  return findings;
}

/**
 * Analyze parsed claimable-balance operations.
 *
 * This is a static analysis pass. Live account, trustline, issuer and
 * reserve checks are performed by the Horizon package in a later batch.
 */
export function analyzeClaimGuard(
  operations: ClaimableBalanceOperation[],
  options: AnalyzerOptions,
): ClaimGuardAnalysis {
  const analyzedAt = options.analyzedAt ?? new Date();

  const balanceCreatedAt =
    options.balanceCreatedAt ??
    Math.floor(analyzedAt.getTime() / 1000);

  const findings = operations.flatMap((operation) =>
    analyzeOperation(operation, balanceCreatedAt),
  );

  return {
    version: "1.0.0",
    analyzedAt: analyzedAt.toISOString(),
    network: options.network,
    operations,
    findings,
    summary: summarizeFindings(findings),
  };
}
