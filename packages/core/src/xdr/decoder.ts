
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

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null;
}

function getNetworkPassphrase(
  network: Exclude<StellarNetwork, "unknown">,
): string {
  return network === "mainnet"
    ? Networks.PUBLIC
    : Networks.TESTNET;
}

function getTransactionOperations(
  transaction: unknown,
): unknown[] | null {
  if (!isRecord(transaction)) {
    return null;
  }

  const operations = transaction.operations;

  return Array.isArray(operations) ? operations : null;
}

function getOperationType(operation: unknown): string {
  if (!isRecord(operation)) {
    return "unknown";
  }

  return typeof operation.type === "string"
    ? operation.type
    : "unknown";
}

function getSourceAccount(transaction: unknown): string {
  if (!isRecord(transaction)) {
    return "";
  }

  const source = transaction.source;

  if (typeof source === "string") {
    return source;
  }

  // Some SDK representations expose the account through an object.
  if (isRecord(source)) {
    const accountId = source.accountId;

    if (typeof accountId === "string") {
      return accountId;
    }
  }

  return "";
}

interface UnwrappedTransaction {
  transaction: unknown;
  envelopeType: "transaction" | "feeBump";
}

function unwrapTransaction(
  decoded: unknown,
): UnwrappedTransaction | null {
  if (!isRecord(decoded)) {
    return null;
  }

  const innerTransaction = decoded.innerTransaction;

  // FeeBumpTransaction contains the original transaction.
  if (isRecord(innerTransaction)) {
    const innerOperations =
      getTransactionOperations(innerTransaction);

    if (innerOperations !== null) {
      return {
        transaction: innerTransaction,
        envelopeType: "feeBump",
      };
    }

    return null;
  }

  // Ordinary transaction envelope.
  if (getTransactionOperations(decoded) !== null) {
    return {
      transaction: decoded,
      envelopeType: "transaction",
    };
  }

  return null;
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
    // SDK 17.x uses the fromXdr spelling.
    const decoded = TransactionBuilder.fromXdr(
      validation.normalizedXdr,
      getNetworkPassphrase(network),
    );

    const unwrapped = unwrapTransaction(decoded);

    if (!unwrapped) {
      return {
        success: false,
        code: "UNSUPPORTED_ENVELOPE",
        error:
          "The supplied XDR does not contain a supported Stellar transaction envelope.",
      };
    }

    const operations = getTransactionOperations(
      unwrapped.transaction,
    );

    if (operations === null) {
      return {
        success: false,
        code: "UNSUPPORTED_ENVELOPE",
        error:
          "Unable to read operations from the decoded transaction.",
      };
    }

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
        envelopeType: unwrapped.envelopeType,
        sourceAccount: getSourceAccount(
          unwrapped.transaction,
        ),
        operations: decodedOperations,
        operationCount: decodedOperations.length,
        rawTransaction: unwrapped.transaction,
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
