
import {
  Account,
  Asset,
  BASE_FEE,
  Claimant,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
} from "@stellar/stellar-sdk";

import type {
  ClaimGuardAnalysis,
  ClaimantInfo,
  Predicate,
} from "@claimguard/shared";

import {
  analyzeClaimGuard,
  decodeTransactionXdr,
  parseClaimableBalanceOperations,
} from "@claimguard/core";

import { buildStellarPredicate } from "./predicate-builder.js";

export type BuilderNetwork = "mainnet" | "testnet";

export interface SafeBalanceBuilderInput {
  network: BuilderNetwork;
  sourceAccount: string;
  sequenceNumber: string;
  asset: {
    code: string;
    issuer?: string;
  };
  amount: string;
  claimants: ClaimantInfo[];
  fee?: string;
  timeoutSeconds?: number;
}

export interface SafeBalanceBuilderResult {
  network: BuilderNetwork;
  transactionXdr: string;
  sourceAccount: string;
  sequenceNumber: string;
  operationCount: number;
  analysis: ClaimGuardAnalysis;
  reviewRequired: boolean;
  blockingFindings: number;
  warningFindings: number;
  generatedAt: string;
}

const MAX_PREDICATE_DEPTH = 32;
const MAX_UINT64 = (1n << 64n) - 1n;

function validateAccountId(
  accountId: string,
  fieldName: string,
): void {
  if (
    !accountId ||
    !StrKey.isValidEd25519PublicKey(accountId)
  ) {
    throw new Error(
      `${fieldName} is not a valid Stellar G... account.`,
    );
  }
}

function validateSequenceNumber(sequenceNumber: string): void {
  if (!/^\d+$/.test(sequenceNumber)) {
    throw new Error(
      "Sequence number must be a non-negative integer string.",
    );
  }

  if (BigInt(sequenceNumber) > (1n << 63n) - 1n) {
    throw new Error(
      "Sequence number exceeds the supported range.",
    );
  }
}

function validateFee(fee: string): void {
  if (!/^\d+$/.test(fee) || BigInt(fee) <= 0n) {
    throw new Error(
      "Transaction fee must be a positive integer stroop value.",
    );
  }
}

function validateAmount(amount: string): void {
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,7})?$/.test(amount)) {
    throw new Error(
      "Amount must be a positive decimal with no more than 7 decimal places.",
    );
  }

  const numericAmount = Number(amount);

  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    throw new Error("Amount must be greater than zero.");
  }
}

function validatePredicate(
  predicate: Predicate,
  depth = 0,
): void {
  if (depth > MAX_PREDICATE_DEPTH) {
    throw new Error(
      `Predicate nesting cannot exceed ${MAX_PREDICATE_DEPTH} levels.`,
    );
  }

  switch (predicate.kind) {
    case "unconditional":
      return;

    case "beforeAbsolute":
      if (
        predicate.timestamp < 0n ||
        predicate.timestamp > MAX_UINT64
      ) {
        throw new Error(
          "Absolute timestamp is outside the unsigned 64-bit range.",
        );
      }
      return;

    case "beforeRelative":
      if (
        predicate.seconds < 0n ||
        predicate.seconds > MAX_UINT64
      ) {
        throw new Error(
          "Relative duration is outside the unsigned 64-bit range.",
        );
      }
      return;

    case "not":
      validatePredicate(predicate.predicate, depth + 1);
      return;

    case "and":
    case "or":
      if (predicate.predicates.length < 2) {
        throw new Error(
          `${predicate.kind.toUpperCase()} requires at least two predicates.`,
        );
      }

      for (const child of predicate.predicates) {
        validatePredicate(child, depth + 1);
      }
      return;

    default: {
      const exhaustiveCheck: never = predicate;
      throw new Error(
        `Unsupported predicate: ${String(exhaustiveCheck)}`,
      );
    }
  }
}

function validateInput(input: SafeBalanceBuilderInput): void {
  validateAccountId(input.sourceAccount, "Source account");
  validateSequenceNumber(input.sequenceNumber);
  validateAmount(input.amount);

  if (!input.asset.code.trim()) {
    throw new Error("Asset code is required.");
  }

  if (input.asset.code === "XLM") {
    if (input.asset.issuer) {
      throw new Error(
        "Native XLM must not include an asset issuer.",
      );
    }
  } else {
    if (!input.asset.issuer) {
      throw new Error(
        "An issuer account is required for a non-native asset.",
      );
    }

    validateAccountId(input.asset.issuer, "Asset issuer");
  }

  if (
    !Array.isArray(input.claimants) ||
    input.claimants.length === 0
  ) {
    throw new Error("At least one claimant is required.");
  }

  for (const [index, claimant] of input.claimants.entries()) {
    validateAccountId(
      claimant.destination,
      `Claimant ${index + 1}`,
    );

    validatePredicate(claimant.predicate);
  }

  validateFee(input.fee ?? BASE_FEE);

  const timeout = input.timeoutSeconds ?? 180;

  if (!Number.isSafeInteger(timeout) || timeout <= 0) {
    throw new Error(
      "Timeout must be a positive safe integer in seconds.",
    );
  }
}

function buildAsset(input: SafeBalanceBuilderInput): Asset {
  if (input.asset.code === "XLM") {
    return Asset.native();
  }

  return new Asset(
    input.asset.code,
    input.asset.issuer!,
  );
}

function buildClaimants(
  claimants: ClaimantInfo[],
): Claimant[] {
  return claimants.map(
    (claimant) =>
      new Claimant(
        claimant.destination,
        buildStellarPredicate(claimant.predicate),
      ),
  );
}

function getNetworkPassphrase(network: BuilderNetwork): string {
  return network === "mainnet"
    ? Networks.PUBLIC
    : Networks.TESTNET;
}

/**
 * Builds an unsigned Create Claimable Balance transaction.
 *
 * This API accepts public account information only.
 * It does not sign or submit the transaction.
 */
export function buildSafeClaimableBalance(
  input: SafeBalanceBuilderInput,
): SafeBalanceBuilderResult {
  validateInput(input);

  const source = new Account(
    input.sourceAccount,
    input.sequenceNumber,
  );

  const operation = Operation.createClaimableBalance({
    asset: buildAsset(input),
    amount: input.amount,
    claimants: buildClaimants(input.claimants),
  });

  const transaction = new TransactionBuilder(source, {
    fee: input.fee ?? BASE_FEE,
    networkPassphrase: getNetworkPassphrase(input.network),
  })
    .addOperation(operation)
    .setTimeout(input.timeoutSeconds ?? 180)
    .build();

  // Intentionally unsigned. No signing or submission occurs here.
  const transactionXdr = transaction.toXDR();

  // Decode the generated XDR again before trusting the result.
  const decoded = decodeTransactionXdr(
    transactionXdr,
    input.network,
  );

  if (!decoded.success) {
    throw new Error(
      `Generated transaction failed XDR validation: ${decoded.error}`,
    );
  }

  const parsed = parseClaimableBalanceOperations(
    decoded.transaction.operations.map(
      (decodedOperation) => decodedOperation.raw,
    ),
    decoded.transaction.sourceAccount,
  );

  if (parsed.errors.length > 0) {
    const details = parsed.errors
      .map(
        (error) =>
          `Operation ${error.operationIndex}: ${error.message}`,
      )
      .join("; ");

    throw new Error(
      `Generated transaction could not be parsed: ${details}`,
    );
  }

  if (parsed.operations.length !== 1) {
    throw new Error(
      "Generated transaction did not contain exactly one claimable-balance operation.",
    );
  }

  const analysis = analyzeClaimGuard(
    parsed.operations,
    {
      network: input.network,
      analyzedAt: new Date(),
    },
  );

  const blockingFindings = analysis.findings.filter(
    (finding) =>
      finding.severity === "critical" ||
      finding.severity === "high",
  ).length;

  const warningFindings = analysis.findings.filter(
    (finding) =>
      finding.severity === "medium" ||
      finding.severity === "low" ||
      finding.severity === "info",
  ).length;

  return {
    network: input.network,
    transactionXdr,
    sourceAccount: input.sourceAccount,
    sequenceNumber: input.sequenceNumber,
    operationCount: transaction.operations.length,
    analysis,
    reviewRequired: blockingFindings > 0,
    blockingFindings,
    warningFindings,
    generatedAt: new Date().toISOString(),
  };
}
