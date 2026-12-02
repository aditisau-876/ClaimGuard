
import type {
  ClaimGuardAnalysis,
} from "@claimguard/shared";

import {
  decodeTransactionXdr,
  type StellarNetwork,
  type XdrDecodeFailure,
} from "../xdr/index.js";

import {
  parseClaimableBalanceOperations,
  type ParsedClaimableBalanceOperations,
} from "../parser/index.js";

import {
  analyzeClaimGuard,
  type AnalyzerOptions,
} from "../analyzer/index.js";

/**
 * Options for analyzing an XDR transaction through the full pipeline.
 */
export interface AnalyzeXdrOptions {
  network: Exclude<StellarNetwork, "unknown">;
  analyzedAt?: Date;
  balanceCreatedAt?: number;
}

/**
 * Successful end-to-end XDR analysis result.
 */
export interface AnalyzeXdrSuccess {
  success: true;

  network: Exclude<StellarNetwork, "unknown">;

  decodedTransaction: {
    envelopeType: string;
    sourceAccount: string;
    operationCount: number;
  };

  parsed: ParsedClaimableBalanceOperations;

  analysis: ClaimGuardAnalysis;

  warnings: string[];
}

/**
 * Failed XDR analysis result.
 *
 * At this stage, failures are decoding/input failures.
 * Parsing errors are returned as warnings in a successful result
 * because the remaining operations can still be analyzed.
 */
export interface AnalyzeXdrFailure {
  success: false;
  stage: "decode";
  code: XdrDecodeFailure["code"];
  error: string;
}

/**
 * Combined result of the complete XDR-to-analysis pipeline.
 */
export type AnalyzeXdrResult =
  | AnalyzeXdrSuccess
  | AnalyzeXdrFailure;

/**
 * Analyze a Stellar transaction XDR from beginning to end.
 *
 * Pipeline:
 *
 * 1. Decode transaction XDR.
 * 2. Extract decoded operations.
 * 3. Parse claimable-balance operations.
 * 4. Run ClaimGuard static risk analysis.
 * 5. Return analysis, parsing errors and metadata.
 *
 * This function does not submit transactions or access private keys.
 */
export function analyzeXdr(
  xdr: string,
  options: AnalyzeXdrOptions,
): AnalyzeXdrResult {
  // Step 1: Decode the supplied transaction XDR.
  const decodeResult = decodeTransactionXdr(
    xdr,
    options.network,
  );

  if (!decodeResult.success) {
    return {
      success: false,
      stage: "decode",
      code: decodeResult.code,
      error: decodeResult.error,
    };
  }

  const transaction = decodeResult.transaction;

  // Step 2: Extract the raw decoded operations for the parser.
  const rawOperations = transaction.operations.map(
    (operation) => operation.raw,
  );

  // Step 3: Parse claimable-balance operations.
  const parsed = parseClaimableBalanceOperations(
    rawOperations,
    transaction.sourceAccount,
  );

  // Step 4: Run static risk analysis.
  const analyzerOptions: AnalyzerOptions = {
    network: options.network,
    ...(options.analyzedAt
      ? { analyzedAt: options.analyzedAt }
      : {}),
    ...(options.balanceCreatedAt !== undefined
      ? { balanceCreatedAt: options.balanceCreatedAt }
      : {}),
  };

  const analysis = analyzeClaimGuard(
    parsed.operations,
    analyzerOptions,
  );

  // Step 5: Convert parser errors into readable warnings.
  const warnings = parsed.errors.map(
    (parseError) =>
      `Operation ${parseError.operationIndex}: ${parseError.message}`,
  );

  return {
    success: true,
    network: options.network,

    decodedTransaction: {
      envelopeType: transaction.envelopeType,
      sourceAccount: transaction.sourceAccount,
      operationCount: transaction.operationCount,
    },

    parsed,
    analysis,
    warnings,
  };
}
