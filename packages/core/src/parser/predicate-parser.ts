
import type { Predicate } from "@claimguard/shared";

const MAX_PREDICATE_DEPTH = 32;

type XdrLike = Record<string, unknown>;

function isRecord(value: unknown): value is XdrLike {
  return typeof value === "object" && value !== null;
}

/**
 * Supports both:
 * - Stellar SDK 17.x class-based XDR properties
 * - Older method-based XDR accessors
 */
function readXdrValue(
  value: unknown,
  propertyName: string,
  legacyMethodName?: string,
): unknown {
  if (!isRecord(value)) {
    return undefined;
  }

  // SDK 17.x: XDR union arms are exposed as properties.
  if (propertyName in value) {
    const propertyValue = value[propertyName];

    if (typeof propertyValue === "function") {
      return (propertyValue as () => unknown).call(value);
    }

    if (propertyValue !== undefined) {
      return propertyValue;
    }
  }

  // Older SDK: XDR union arms were exposed as methods.
  if (legacyMethodName) {
    const legacyValue = value[legacyMethodName];

    if (typeof legacyValue === "function") {
      return (legacyValue as () => unknown).call(value);
    }
  }

  return undefined;
}

function getPredicateName(predicate: unknown): string {
  if (!isRecord(predicate)) {
    return "";
  }

  // Stellar SDK 17.x: discriminated union property.
  if (typeof predicate.type === "string") {
    return predicate.type;
  }

  // Compatibility with older SDK versions.
  const switchValue = readXdrValue(
    predicate,
    "switch",
  );

  if (
    isRecord(switchValue) &&
    typeof switchValue.name === "string"
  ) {
    return switchValue.name;
  }

  if (typeof switchValue === "string") {
    return switchValue;
  }

  return "";
}

function toBigInt(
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

  if (
    value !== null &&
    typeof value === "object"
  ) {
    const stringValue = value.toString();

    if (/^-?\d+$/.test(stringValue)) {
      return BigInt(stringValue);
    }
  }

  throw new Error(
    `Unable to parse predicate ${fieldName} value.`,
  );
}

function normalizePredicateName(name: string): string {
  return name
    .replace(/[^a-zA-Z0-9]/g, "")
    .toLowerCase();
}

export function parseClaimPredicate(
  xdrPredicate: unknown,
  depth = 0,
): Predicate {
  if (depth > MAX_PREDICATE_DEPTH) {
    throw new Error(
      `Claim predicate nesting exceeds ${MAX_PREDICATE_DEPTH} levels.`,
    );
  }

  const originalName = getPredicateName(xdrPredicate);

  const predicateName = normalizePredicateName(
    originalName,
  );

  switch (predicateName) {
    case "claimpredicateunconditional":
    case "unconditional":
      return {
        kind: "unconditional",
      };

    case "claimpredicatebeforeabsolutetime":
    case "beforeabsolutetime": {
      const value = readXdrValue(
        xdrPredicate,
        "absBefore",
      );

      return {
        kind: "beforeAbsolute",
        timestamp: toBigInt(
          value,
          "absolute time",
        ),
      };
    }

    case "claimpredicatebeforerelativetime":
    case "beforerelativetime": {
      const value = readXdrValue(
        xdrPredicate,
        "relBefore",
      );

      return {
        kind: "beforeRelative",
        seconds: toBigInt(
          value,
          "relative time",
        ),
      };
    }

    case "claimpredicatenot":
    case "not": {
      const child = readXdrValue(
        xdrPredicate,
        "notPredicate",
      );

      if (child === undefined || child === null) {
        throw new Error(
          "NOT predicate has no child predicate.",
        );
      }

      return {
        kind: "not",
        predicate: parseClaimPredicate(
          child,
          depth + 1,
        ),
      };
    }

    case "claimpredicateand":
    case "and": {
      const children = readXdrValue(
        xdrPredicate,
        "andPredicates",
      );

      if (
        !Array.isArray(children) ||
        children.length !== 2
      ) {
        throw new Error(
          "AND predicate must contain exactly two children.",
        );
      }

      return {
        kind: "and",
        predicates: children.map((child) =>
          parseClaimPredicate(
            child,
            depth + 1,
          ),
        ),
      };
    }

    case "claimpredicateor":
    case "or": {
      const children = readXdrValue(
        xdrPredicate,
        "orPredicates",
      );

      if (
        !Array.isArray(children) ||
        children.length !== 2
      ) {
        throw new Error(
          "OR predicate must contain exactly two children.",
        );
      }

      return {
        kind: "or",
        predicates: children.map((child) =>
          parseClaimPredicate(
            child,
            depth + 1,
          ),
        ),
      };
    }

    default:
      throw new Error(
        `Unsupported Stellar claim predicate: ${originalName || "unknown"}.`,
      );
  }
}
