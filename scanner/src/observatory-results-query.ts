
import type { RiskSeverity } from "./types.js";
import type { ScanResultQuery } from "./result-store.js";

const ALLOWED_PARAMETERS = new Set([
  "scanId",
  "severity",
  "ruleId",
  "limit",
  "offset",
]);

const VALID_SEVERITIES = new Set<RiskSeverity>([
  "critical",
  "high",
  "medium",
  "low",
  "info",
]);

function getSingleParameter(
  url: URL,
  name: string,
): string | null {
  const values = url.searchParams.getAll(name);

  if (values.length > 1) {
    throw new Error(
      `Query parameter "${name}" must not be repeated.`,
    );
  }

  return values[0] ?? null;
}

function parseLimit(value: string | null): number {
  if (value === null) {
    return 100;
  }

  if (!/^\d+$/.test(value)) {
    throw new Error("Result limit must be an integer.");
  }

  const parsed = Number(value);

  if (
    !Number.isSafeInteger(parsed) ||
    parsed < 1 ||
    parsed > 1000
  ) {
    throw new Error(
      "Result limit must be between 1 and 1000.",
    );
  }

  return parsed;
}

function parseOffset(value: string | null): number {
  if (value === null) {
    return 0;
  }

  if (!/^\d+$/.test(value)) {
    throw new Error(
      "Result offset must be a non-negative integer.",
    );
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed)) {
    throw new Error(
      "Result offset is outside the supported range.",
    );
  }

  return parsed;
}

function validateIdentifier(
  value: string | null,
  name: string,
  maximumLength: number,
): void {
  if (value === null) {
    return;
  }

  if (value.trim().length === 0) {
    throw new Error(`${name} cannot be empty.`);
  }

  if (value !== value.trim()) {
    throw new Error(`${name} cannot contain surrounding whitespace.`);
  }

  if (value.length > maximumLength) {
    throw new Error(
      `${name} cannot exceed ${maximumLength} characters.`,
    );
  }

  if (/[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error(`${name} contains invalid control characters.`);
  }
}

export function parseObservatoryResultsQuery(
  url: URL,
): ScanResultQuery {
  for (const key of url.searchParams.keys()) {
    if (!ALLOWED_PARAMETERS.has(key)) {
      throw new Error(
        `Unsupported results query parameter: ${key}.`,
      );
    }
  }

  const scanId = getSingleParameter(url, "scanId");
  const severity = getSingleParameter(url, "severity");
  const ruleId = getSingleParameter(url, "ruleId");
  const limit = getSingleParameter(url, "limit");
  const offset = getSingleParameter(url, "offset");

  validateIdentifier(scanId, "scanId", 128);
  validateIdentifier(ruleId, "ruleId", 64);

  if (
    severity !== null &&
    !VALID_SEVERITIES.has(severity as RiskSeverity)
  ) {
    throw new Error("Invalid severity filter.");
  }

  const query: ScanResultQuery = {
    limit: parseLimit(limit),
    offset: parseOffset(offset),
  };

  if (scanId !== null) {
    query.scanId = scanId;
  }

  if (ruleId !== null) {
    query.ruleId = ruleId;
  }

  if (severity !== null) {
    query.severity = severity as RiskSeverity;
  }

  return query;
}
