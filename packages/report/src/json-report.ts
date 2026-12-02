
import type { ClaimGuardAnalysis } from "@claimguard/shared";

export const REPORT_SCHEMA_VERSION = "1.0.0";

export interface JsonReportOptions {
  generatedAt?: Date;
  includeLimitations?: boolean;
}

export interface ClaimGuardJsonReport {
  schemaVersion: string;
  generatedAt: string;
  product: {
    name: "ClaimGuard";
    purpose: string;
  };
  analysis: ClaimGuardAnalysis;
  limitations?: string[];
}

const DEFAULT_LIMITATIONS = [
  "Static analysis evaluates claimant predicates and transaction structure. It cannot determine whether a recipient will actually claim a balance.",
  "A successful static analysis does not guarantee that a claimable balance can be claimed under every future network condition.",
  "Live account, trustline, issuer, and reserve checks are separate from static transaction analysis.",
  "ClaimGuard does not sign or submit transactions and never requires secret keys.",
];

function validateGeneratedAt(value: Date): string {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new Error("generatedAt must be a valid Date.");
  }

  return value.toISOString();
}

/**
 * Creates a versioned, machine-readable ClaimGuard report.
 *
 * The input analysis is preserved as-is so downstream consumers
 * can inspect every finding and its original evidence.
 */
export function createJsonReport(
  analysis: ClaimGuardAnalysis,
  options: JsonReportOptions = {},
): ClaimGuardJsonReport {
  const generatedAt = validateGeneratedAt(
    options.generatedAt ?? new Date(),
  );

  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    generatedAt,
    product: {
      name: "ClaimGuard",
      purpose: "Claimable Balance Safety Analysis for Stellar",
    },
    analysis,
    ...(options.includeLimitations === false
      ? {}
      : { limitations: [...DEFAULT_LIMITATIONS] }),
  };
}

/**
 * Serializes a ClaimGuard report as formatted JSON.
 * A trailing newline is included for shell and file compatibility.
 */
export function serializeJsonReport(
  analysis: ClaimGuardAnalysis,
  options: JsonReportOptions = {},
): string {
  const report = createJsonReport(analysis, options);

  return `${JSON.stringify(report, null, 2)}\n`;
}
