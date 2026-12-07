
import type {
  StartObservatoryScanOptions,
} from "./observatory-types.js";

const ALLOWED_FIELDS = new Set([
  "checkpointPath",
  "horizonUrl",
  "pageLimit",
  "maxRecords",
  "requestDelayMs",
  "checkpointEveryPages",
  "resume",
  "scanId",
  "historyLimit",
]);

function isObject(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function positiveSafeInteger(
  value: unknown,
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0
  );
}

function validateOptionalInteger(
  value: unknown,
  name: string,
  minimum: number,
  maximum?: number,
): void {
  if (value === undefined) {
    return;
  }

  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < minimum ||
    (maximum !== undefined && value > maximum)
  ) {
    const range = maximum === undefined
      ? `at least ${minimum}`
      : `between ${minimum} and ${maximum}`;

    throw new Error(`${name} must be an integer ${range}.`);
  }
}

export function parseObservatoryScanRequest(
  value: unknown,
): StartObservatoryScanOptions {
  if (!isObject(value)) {
    throw new Error("Scan options must be a JSON object.");
  }

  for (const key of Object.keys(value)) {
    if (!ALLOWED_FIELDS.has(key)) {
      throw new Error(`Unsupported scan option: ${key}.`);
    }
  }

  if (
    typeof value.checkpointPath !== "string" ||
    value.checkpointPath.trim().length === 0
  ) {
    throw new Error("checkpointPath is required.");
  }

  if (value.checkpointPath.length > 4096) {
    throw new Error("checkpointPath is too long.");
  }

  if (value.horizonUrl !== undefined) {
    if (
      typeof value.horizonUrl !== "string" ||
      value.horizonUrl.trim().length === 0 ||
      value.horizonUrl.length > 2048
    ) {
      throw new Error("horizonUrl must be a valid URL string.");
    }

    let parsedUrl: URL;

    try {
      parsedUrl = new URL(value.horizonUrl);
    } catch {
      throw new Error("horizonUrl must be a valid URL.");
    }

    const localHost =
      parsedUrl.hostname === "localhost" ||
      parsedUrl.hostname === "127.0.0.1" ||
      parsedUrl.hostname === "::1";

    if (
      parsedUrl.protocol !== "https:" &&
      !(parsedUrl.protocol === "http:" && localHost)
    ) {
      throw new Error(
        "horizonUrl must use HTTPS, except for localhost.",
      );
    }

    if (
      parsedUrl.username ||
      parsedUrl.password ||
      parsedUrl.search ||
      parsedUrl.hash
    ) {
      throw new Error(
        "horizonUrl cannot contain credentials, query parameters, or a fragment.",
      );
    }
  }

  validateOptionalInteger(
    value.pageLimit,
    "pageLimit",
    1,
    200,
  );

  validateOptionalInteger(
    value.maxRecords,
    "maxRecords",
    1,
  );

  validateOptionalInteger(
    value.checkpointEveryPages,
    "checkpointEveryPages",
    1,
  );

  validateOptionalInteger(
    value.historyLimit,
    "historyLimit",
    1,
    1000,
  );

  if (value.requestDelayMs !== undefined) {
    if (
      typeof value.requestDelayMs !== "number" ||
      !Number.isFinite(value.requestDelayMs) ||
      value.requestDelayMs < 0 ||
      value.requestDelayMs > 60_000
    ) {
      throw new Error(
        "requestDelayMs must be between 0 and 60000.",
      );
    }
  }

  if (
    value.resume !== undefined &&
    typeof value.resume !== "boolean"
  ) {
    throw new Error("resume must be a boolean.");
  }

  if (value.scanId !== undefined) {
    if (
      typeof value.scanId !== "string" ||
      value.scanId.trim().length === 0 ||
      value.scanId.length > 128
    ) {
      throw new Error(
        "scanId must be a non-empty string of at most 128 characters.",
      );
    }
  }

  const result: StartObservatoryScanOptions = {
    checkpointPath: value.checkpointPath,
  };

  if (typeof value.horizonUrl === "string") {
    result.horizonUrl = value.horizonUrl;
  }

  if (positiveSafeInteger(value.pageLimit)) {
    result.pageLimit = value.pageLimit;
  }

  if (positiveSafeInteger(value.maxRecords)) {
    result.maxRecords = value.maxRecords;
  }

  if (typeof value.requestDelayMs === "number") {
    result.requestDelayMs = value.requestDelayMs;
  }

  if (positiveSafeInteger(value.checkpointEveryPages)) {
    result.checkpointEveryPages = value.checkpointEveryPages;
  }

  if (typeof value.resume === "boolean") {
    result.resume = value.resume;
  }

  if (typeof value.scanId === "string") {
    result.scanId = value.scanId;
  }

  if (positiveSafeInteger(value.historyLimit)) {
    result.historyLimit = value.historyLimit;
  }

  return result;
}
