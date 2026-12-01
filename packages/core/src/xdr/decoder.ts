import {
  Networks,
  TransactionBuilder,
} from "@stellar/stellar-sdk";

import type { StellarNetwork } from "./input.js";
import { validateXdrInput } from "./input.js";

export type DecodedEnvelopeType =
  | "transaction"
  | "feeBump"
  | "unknown";

export interface DecodedOperation {
  index: number;
  type: string;
  raw: unknown;
}

export interface DecodedTransaction {
  network: StellarNetwork;
  envelopeType: DecodedEnvelopeType;
  sourceAccount: string;
  operations: DecodedOperation[];
  operationCount: number;
  rawTransaction: unknown;
}

export interface XdrDecodeSuccess {
  success: true;
  transaction: DecodedTransaction;
}

export interface XdrDecodeFailure {
  success: false;
  error: string;
  code:
    | "INVALID_INPUT"
    | "INVALID_XDR"
    | "UNSUPPORTED_ENVELOPE"
    | "DECODE_ERROR";
}

export type XdrDecodeResult =
  | XdrDecodeSuccess
  | XdrDecodeFailure;

function getNetworkPassphrase(
  network: Exclude<StellarNetwork, "unknown">,
): string {
  return network === "mainnet"
    ? Networks.PUBLIC
    : Networks.TESTNET;
}

function getTransactionOperations(
  transaction: unknown,
): unknown[] {
  if (
    typeof transaction !== "object" ||
    transaction === null ||
    !("operations" in transaction)
  ) {
    return [];
  }

  const operations = (transaction as { operations?: unknown }).operations;

  return Array.isArray(operations) ? operations : [];
}

function getOperationType(operation: unknown): string {
  if (typeof operation !== "object" || operation === null) {
    return "unknown";
  }

  if ("type" in operation && typeof operation.type === "string") {
    return operation.type;
  }

  return "unknown";
}

function getSourceAccount(transaction: unknown): string {
  if (
    typeof transaction !== "object" ||
    transaction === null ||
    !("source" in transaction)
  ) {
    return "";
  }

  const source = (transaction as { source?: unknown }).source;

  return typeof source === "string" ? source : "";
}

export function decodeTransactionXdr(
  xdr: string,
  network: Exclude<StellarNetwork, "unknown">,
): XdrDecodeResult {
  const validation = validateXdrInput(xdr);

  if (!validation.valid || !validation.normalizedXdr) {
    return {
      success: false,
      code: "INVALID_INPUT",
      error: validation.error ?? "Invalid XDR input.",
    };
  }

  try {
    const decoded = TransactionBuilder.fromXDR(
      validation.normalizedXdr,
      getNetworkPassphrase(network),
    );

    const isFeeBump =
      "innerTransaction" in decoded &&
      typeof decoded.innerTransaction === "object";

    const transaction = isFeeBump
      ? decoded.innerTransaction
      : decoded;

    const operations = getTransactionOperations(transaction);

    const decodedOperations: DecodedOperation[] =
      operations.map((operation, index) => ({
        index,
        type: getOperationType(operation),
        raw: operation,
      }));

    return {
      success: true,
      transaction: {
        network,
        envelopeType: isFeeBump ? "feeBump" : "transaction",
        sourceAccount: getSourceAccount(transaction),
        operations: decodedOperations,
        operationCount: decodedOperations.length,
        rawTransaction: transaction,
      },
    };
  } catch (error: unknown) {
    return {
      success: false,
      code: "INVALID_XDR",
      error:
        error instanceof Error
          ? error.message
          : "Unable to decode the supplied Stellar transaction XDR.",
    };
  }
}