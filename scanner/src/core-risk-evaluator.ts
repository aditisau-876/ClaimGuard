import { analyzeClaimGuard } from "@claimguard/core";

import type {
  ClaimableBalanceOperation,
  Predicate,
} from "@claimguard/shared";

import type {
  HorizonClaimableBalance,
  RiskFinding,
} from "./types.js";

const MAX_PREDICATE_DEPTH = 32;

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readInteger(
  value: unknown,
  fieldName: string,
): bigint {
  if (typeof value === "bigint") {
    return value;
  }

  if (
    typeof value === "number" &&
    Number.isSafeInteger(value)
  ) {
    return BigInt(value);
  }

  if (
    typeof value === "string" &&
    /^-?\d+$/.test(value)
  ) {
    return BigInt(value);
  }

  throw new Error(
    `Horizon predicate has an invalid ${fieldName} value.`,
  );
}

function parseHorizonPredicate(
  value: unknown,
  depth = 0,
): Predicate {
  if (depth > MAX_PREDICATE_DEPTH) {
    throw new Error(
      `Horizon predicate nesting exceeds ${MAX_PREDICATE_DEPTH} levels.`,
    );
  }

  if (!isRecord(value)) {
    throw new Error("Horizon returned an invalid claimant predicate.");
  }

  const supportedKeys = [
    "unconditional",
    "abs_before",
    "rel_before",
    "not",
    "and",
    "or",
  ];

  const presentKeys = supportedKeys.filter((key) =>
    Object.prototype.hasOwnProperty.call(value, key),
  );

  if (presentKeys.length !== 1) {
    throw new Error(
      "Horizon predicate must contain exactly one supported predicate type.",
    );
  }

  const predicateType = presentKeys[0]!;

  switch (predicateType) {
    case "unconditional":
      if (value.unconditional !== true) {
        throw new Error(
          "Horizon unconditional predicate must be true.",
        );
      }

      return { kind: "unconditional" };

    case "abs_before":
      return {
        kind: "beforeAbsolute",
        timestamp: readInteger(
          value.abs_before,
          "abs_before",
        ),
      };

    case "rel_before":
      return {
        kind: "beforeRelative",
        seconds: readInteger(
          value.rel_before,
          "rel_before",
        ),
      };

    case "not":
      return {
        kind: "not",
        predicate: parseHorizonPredicate(
          value.not,
          depth + 1,
        ),
      };

    case "and":
    case "or": {
      const children = value[predicateType];

      if (!Array.isArray(children) || children.length !== 2) {
        throw new Error(
          `Horizon ${predicateType.toUpperCase()} predicate must contain exactly two children.`,
        );
      }

      const predicates = children.map((child) =>
        parseHorizonPredicate(child, depth + 1),
      );

      return predicateType === "and"
        ? { kind: "and", predicates }
        : { kind: "or", predicates };
    }

    default:
      throw new Error("Unsupported Horizon predicate type.");
  }
}

function parseHorizonAsset(asset: string): {
  assetCode: string;
  assetIssuer?: string;
} {
  if (asset === "native") {
    return {
      assetCode: "XLM",
    };
  }

  const separatorIndex = asset.lastIndexOf(":");

  if (separatorIndex <= 0 || separatorIndex === asset.length - 1) {
    throw new Error(
      `Horizon returned an invalid asset identifier: ${asset}`,
    );
  }

  const assetCode = asset.slice(0, separatorIndex);
  const assetIssuer = asset.slice(separatorIndex + 1);

  if (!assetCode.trim() || !assetIssuer.trim()) {
    throw new Error(
      `Horizon returned an invalid asset identifier: ${asset}`,
    );
  }

  return {
    assetCode,
    assetIssuer,
  };
}

function toClaimableBalanceOperation(
  balance: HorizonClaimableBalance,
): ClaimableBalanceOperation {
  if (!balance.id || !balance.asset || !balance.amount) {
    throw new Error(
      "Horizon returned a claimable balance with missing required fields.",
    );
  }

  if (!Array.isArray(balance.claimants) || balance.claimants.length === 0) {
    throw new Error(
      `Claimable balance ${balance.id} has no claimant records.`,
    );
  }

  const asset = parseHorizonAsset(balance.asset);

  return {
    operationIndex: 0,
    assetCode: asset.assetCode,
    ...(asset.assetIssuer !== undefined
      ? { assetIssuer: asset.assetIssuer }
      : {}),
    amount: balance.amount,
    claimants: balance.claimants.map((claimant, index) => {
      if (
        typeof claimant.destination !== "string" ||
        claimant.destination.trim() === ""
      ) {
        throw new Error(
          `Claimable balance ${balance.id} has an invalid claimant at position ${index}.`,
        );
      }

      return {
        destination: claimant.destination,
        predicate: parseHorizonPredicate(claimant.predicate),
      };
    }),
  };
}

/**
 * Run the existing ClaimGuard Core analyzer against one Horizon
 * claimable-balance record.
 *
 * Horizon does not expose the original create-claimable-balance
 * operation source account as a reliable field. Therefore, this
 * adapter intentionally does not infer sourceAccount from sponsor.
 *
 * CB002 is omitted because the Core implementation currently uses
 * the absence of a sender claimant when evaluating terminal lockout.
 * Without the original operation source, that absence cannot be
 * established safely.
 */
export function evaluateHorizonBalance(
  balance: HorizonClaimableBalance,
): RiskFinding[] {
  const operation = toClaimableBalanceOperation(balance);

  const analysis = analyzeClaimGuard(
    [operation],
    {
      network: "unknown",
    },
  );

  return analysis.findings
    .filter((finding) => finding.ruleId !== "CB002")
    .map((finding) => ({
      ruleId: finding.ruleId,
      severity: finding.severity,
      title: finding.title,
      description: finding.explanation,
      explanation: finding.explanation,
      whyItMatters: finding.whyItMatters,
      recommendation: finding.recommendation,
      evidence: finding.evidence.map((item) => ({
        label: item.label,
        value: item.value,
      })),
      source: finding.source,
      ...(finding.operationIndex !== undefined
        ? { operationIndex: finding.operationIndex }
        : {}),
      ...(finding.claimant !== undefined
        ? { claimant: finding.claimant }
        : {}),
    }));
}
