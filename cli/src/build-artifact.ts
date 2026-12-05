
export interface BuildArtifactInput {
  network: "mainnet" | "testnet";
  transactionXdr: string;
  sourceAccount: string;
  sequenceNumber: string;
  operationCount: number;
  analysis: unknown;
  reviewRequired: boolean;
  blockingFindings: unknown[];
  warningFindings: unknown[];
  reports: {
    json: unknown;
    markdown: string;
  };
  generatedAt: string;
}

export interface BuildArtifact {
  schemaVersion: 1;
  product: "ClaimGuard";
  artifactType: "unsigned-claimable-balance-transaction";
  network: "mainnet" | "testnet";
  generatedAt: string;
  transaction: {
    xdr: string;
    sourceAccount: string;
    sequenceNumber: string;
    operationCount: number;
    signed: false;
  };
  safety: {
    reviewRequired: boolean;
    blockingFindings: unknown[];
    warningFindings: unknown[];
    analysis: unknown;
  };
  reports: {
    json: unknown;
    markdown: string;
  };
  securityNotice: string;
}

export function createBuildArtifact(
  input: BuildArtifactInput,
): BuildArtifact {
  if (input.transactionXdr.trim() === "") {
    throw new Error("Transaction XDR must not be empty.");
  }

  if (input.sourceAccount.trim() === "") {
    throw new Error("Source account must not be empty.");
  }

  if (input.sequenceNumber.trim() === "") {
    throw new Error("Sequence number must not be empty.");
  }

  if (
    !Number.isSafeInteger(input.operationCount) ||
    input.operationCount < 1
  ) {
    throw new Error("Operation count must be a positive safe integer.");
  }

  if (!Array.isArray(input.blockingFindings)) {
    throw new Error("Blocking findings must be an array.");
  }

  if (!Array.isArray(input.warningFindings)) {
    throw new Error("Warning findings must be an array.");
  }

  if (Number.isNaN(Date.parse(input.generatedAt))) {
    throw new Error("Generated-at value must be a valid date.");
  }

  return {
    schemaVersion: 1,
    product: "ClaimGuard",
    artifactType: "unsigned-claimable-balance-transaction",
    network: input.network,
    generatedAt: input.generatedAt,
    transaction: {
      xdr: input.transactionXdr,
      sourceAccount: input.sourceAccount,
      sequenceNumber: input.sequenceNumber,
      operationCount: input.operationCount,
      signed: false,
    },
    safety: {
      reviewRequired: input.reviewRequired,
      blockingFindings: input.blockingFindings,
      warningFindings: input.warningFindings,
      analysis: input.analysis,
    },
    reports: {
      json: input.reports.json,
      markdown: input.reports.markdown,
    },
    securityNotice:
      "This artifact contains an unsigned transaction. Review the transaction and all safety findings before signing. ClaimGuard does not store secret keys, sign transactions, or submit transactions to the Stellar network.",
  };
}

export function serializeBuildArtifact(
  artifact: BuildArtifact,
): string {
  return JSON.stringify(
    artifact,
    (_key: string, value: unknown) =>
      typeof value === "bigint" ? value.toString() : value,
    2,
  );
}
