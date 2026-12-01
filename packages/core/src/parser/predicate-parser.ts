import type { Predicate } from "@claimguard/shared";

const MAX_PREDICATE_DEPTH = 32;

type XdrLike = Record<string, unknown>;

function isRecord(value: unknown): value is XdrLike {
  return typeof value === "object" && value !== null;
}

function callMethod(
  value: unknown,
  methodName: string,
): unknown {
  if (!isRecord(value)) {
    return undefined;
  }

  const method = value[methodName];

  if (typeof method !== "function") {
    return undefined;
  }

  return (method as () => unknown).call(value);
}

function getPredicateName(predicate: unknown): string {
  const switchValue = callMethod(predicate, "switch");

  if (isRecord(switchValue) && typeof switchValue.name === "string") {
    return switchValue.name;
  }

  return "";
}

function toBigInt(value: unknown, fieldName: string): bigint {
  if (typeof value === "bigint") {
    return value;
  }

  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return BigInt(value);
  }

  if (typeof value === "string" && /^-?\d+$/.test(value)) {
    return BigInt(value);
  }

  if (value && typeof value === "object") {
    const stringValue = value.toString();

    if (/^-?\d+$/.test(stringValue)) {
      return BigInt(stringValue);
    }
  }

  throw new Error(`Unable to parse predicate ${fieldName} value.`);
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

  const predicateName = normalizePredicateName(
    getPredicateName(xdrPredicate),
  );

  switch (predicateName) {
    case "claimpredicateunconditional":
    case "unconditional":
      return {
        kind: "unconditional",
      };

    case "claimpredicatebeforeabsolutetime":
    case "beforeabsolutetime": {
      const value = callMethod(xdrPredicate, "absBefore");

      return {
        kind: "beforeAbsolute",
        timestamp: toBigInt(value, "absolute time"),
      };
    }

    case "claimpredicatebeforerelativetime":
    case "beforerelativetime": {
      const value = callMethod(xdrPredicate, "relBefore");

      return {
        kind: "beforeRelative",
        seconds: toBigInt(value, "relative time"),
      };
    }

    case "claimpredicatenot":
    case "not": {
      const child = callMethod(xdrPredicate, "notPredicate");

      if (!child) {
        throw new Error("NOT predicate has no child predicate.");
      }

      return {
        kind: "not",
        predicate: parseClaimPredicate(child, depth + 1),
      };
    }

    case "claimpredicateand":
    case "and": {
      const children = callMethod(xdrPredicate, "andPredicates");

      if (!Array.isArray(children) || children.length !== 2) {
        throw new Error("AND predicate must contain exactly two children.");
      }

      return {
        kind: "and",
        predicates: children.map((child) =>
          parseClaimPredicate(child, depth + 1),
        ),
      };
    }

    case "claimpredicateor":
    case "or": {
      const children = callMethod(xdrPredicate, "orPredicates");

      if (!Array.isArray(children) || children.length !== 2) {
        throw new Error("OR predicate must contain exactly two children.");
      }

      return {
        kind: "or",
        predicates: children.map((child) =>
          parseClaimPredicate(child, depth + 1),
        ),
      };
    }

    default:
      throw new Error(
        `Unsupported Stellar claim predicate: ${getPredicateName(xdrPredicate) || "unknown"}.`,
      );
  }
}