
import type {
  ClaimableBalanceOperation,
  ClaimantInfo,
} from "@claimguard/shared";

import { parseClaimPredicate } from "./predicate-parser.js";

export interface OperationParseError {
  operationIndex: number;
  message: string;
}

export interface ParsedClaimableBalanceOperations {
  operations: ClaimableBalanceOperation[];
  errors: OperationParseError[];
  totalOperations: number;
  claimableBalanceOperations: number;
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null;
}

function readString(value: unknown, fieldName: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`Missing or invalid ${fieldName}.`);
  }

  return value;
}

function callMethod(
  value: UnknownRecord,
  methodName: string,
): unknown {
  const method = value[methodName];

  if (typeof method !== "function") {
    return undefined;
  }

  return (method as () => unknown).call(value);
}

function readAsset(asset: unknown): {
  assetCode: string;
  assetIssuer?: string;
} {
  if (!isRecord(asset)) {
    throw new Error("Invalid asset data.");
  }

  // Stellar SDK Asset instances expose these methods.
  const nativeResult = callMethod(asset, "isNative");

  if (nativeResult === true || asset.assetType === "native") {
    return { assetCode: "XLM" };
  }

  const sdkCode = callMethod(asset, "getCode");
  const sdkIssuer = callMethod(asset, "getIssuer");

  const assetCode = readString(
    typeof sdkCode === "string" ? sdkCode : asset.code,
    "asset code",
  );

  const assetIssuer = readString(
    typeof sdkIssuer === "string" ? sdkIssuer : asset.issuer,
    "asset issuer",
  );

  return {
    assetCode,
    assetIssuer,
  };
}

function readClaimants(value: unknown): ClaimantInfo[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error("Claimable balance operation has no claimants.");
  }

  return value.map((claimant, index) => {
    if (!isRecord(claimant)) {
      throw new Error(`Invalid claimant at position ${index}.`);
    }

    const destination = readString(
      claimant.destination,
      `claimant ${index} destination`,
    );

    if (claimant.predicate === undefined || claimant.predicate === null) {
      throw new Error(`Claimant ${index} has no predicate.`);
    }

    return {
      destination,
      predicate: parseClaimPredicate(claimant.predicate),
    };
  });
}

function parseOperation(
  operation: unknown,
  operationIndex: number,
  transactionSource: string,
): ClaimableBalanceOperation {
  if (!isRecord(operation)) {
    throw new Error("Invalid operation object.");
  }

  if (operation.type !== "createClaimableBalance") {
    throw new Error("Operation is not createClaimableBalance.");
  }

  const asset = readAsset(operation.asset);
  const amount = readString(
    operation.amount,
    "claimable balance amount",
  );
  const claimants = readClaimants(operation.claimants);

  const sourceAccount =
    typeof operation.source === "string" && operation.source.length > 0
      ? operation.source
      : transactionSource;

  return {
    operationIndex,
    ...(sourceAccount ? { sourceAccount } : {}),
    assetCode: asset.assetCode,
    ...(asset.assetIssuer !== undefined
      ? { assetIssuer: asset.assetIssuer }
      : {}),
    amount,
    claimants,
  };
}

export function parseClaimableBalanceOperations(
  operations: unknown[],
  transactionSource: string,
): ParsedClaimableBalanceOperations {
  const parsed: ClaimableBalanceOperation[] = [];
  const errors: OperationParseError[] = [];

  let claimableBalanceOperations = 0;

  operations.forEach((operation, operationIndex) => {
    const isClaimableBalance =
      isRecord(operation) &&
      operation.type === "createClaimableBalance";

    if (!isClaimableBalance) {
      return;
    }

    claimableBalanceOperations += 1;

    try {
      parsed.push(
        parseOperation(
          operation,
          operationIndex,
          transactionSource,
        ),
      );
    } catch (error: unknown) {
      errors.push({
        operationIndex,
        message:
          error instanceof Error
            ? error.message
            : "Unknown operation parsing error.",
      });
    }
  });

  return {
    operations: parsed,
    errors,
    totalOperations: operations.length,
    claimableBalanceOperations,
  };
}
