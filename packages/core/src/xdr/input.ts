
export type StellarNetwork =
  | "mainnet"
  | "testnet"
  | "unknown";

export interface XdrDecodeInput {
  xdr: string;
  network: Exclude<StellarNetwork, "unknown">;
}

export interface XdrValidationResult {
  valid: boolean;
  normalizedXdr?: string;
  error?: string;
}

const MAX_XDR_LENGTH = 100_000;

export function validateXdrInput(
  input: string,
): XdrValidationResult {
  if (typeof input !== "string") {
    return {
      valid: false,
      error: "Transaction XDR input must be a string.",
    };
  }

  const normalized = input.replace(/\s/g, "");

  if (!normalized) {
    return {
      valid: false,
      error: "Transaction XDR input is empty.",
    };
  }

  if (normalized.length > MAX_XDR_LENGTH) {
    return {
      valid: false,
      error: `XDR input exceeds the maximum allowed length of ${MAX_XDR_LENGTH} characters.`,
    };
  }

  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) {
    return {
      valid: false,
      error: "XDR input contains invalid Base64 characters or padding.",
    };
  }

  if (normalized.length % 4 !== 0) {
    return {
      valid: false,
      error: "XDR Base64 length is invalid.",
    };
  }

  // Reject impossible Base64 padding combinations.
  const paddingIndex = normalized.indexOf("=");

  if (
    paddingIndex !== -1 &&
    paddingIndex < normalized.length - 2
  ) {
    return {
      valid: false,
      error: "XDR Base64 padding is invalid.",
    };
  }

  return {
    valid: true,
    normalizedXdr: normalized,
  };
}
