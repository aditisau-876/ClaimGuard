
import type { Predicate } from "@claimguard/shared";

const MAX_PREDICATE_DEPTH = 32;

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function parseUnsignedInteger(
  value: unknown,
  fieldName: string,
): bigint {
  if (
    typeof value !== "string" ||
    !/^\d+$/.test(value)
  ) {
    throw new Error(
      `Horizon predicate has an invalid ${fieldName} value.`,
    );
  }

  return BigInt(value);
}

export function parseHorizonPredicate(
  value: unknown,
  depth = 0,
): Predicate {
  if (depth > MAX_PREDICATE_DEPTH) {
    throw new Error(
      `Predicate nesting exceeds ${MAX_PREDICATE_DEPTH} levels.`,
    );
  }

  if (!isRecord(value)) {
    throw new Error(
      "Horizon returned an invalid claimant predicate.",
    );
  }

  const supportedKeys = [
    "unconditional",
    "abs_before",
    "rel_before",
    "not",
    "and",
    "or",
  ];

  const presentKeys = supportedKeys.filter((key) =>
    Object.prototype.hasOwnProperty.call(value, key),
  );

  if (presentKeys.length !== 1) {
    throw new Error(
      "Predicate must contain exactly one supported predicate type.",
    );
  }

  const key = presentKeys[0]!;

  switch (key) {
    case "unconditional":
      if (value.unconditional !== true) {
        throw new Error(
          "Unconditional predicate must have a true value.",
        );
      }

      return { kind: "unconditional" };

    case "abs_before":
      return {
        kind: "beforeAbsolute",
        timestamp: parseUnsignedInteger(
          value.abs_before,
          "abs_before",
        ),
      };

    case "rel_before":
      return {
        kind: "beforeRelative",
        seconds: parseUnsignedInteger(
          value.rel_before,
          "rel_before",
        ),
      };

    case "not":
      return {
        kind: "not",
        predicate: parseHorizonPredicate(
          value.not,
          depth + 1,
        ),
      };

    case "and":
    case "or": {
      const children = value[key];

      if (!Array.isArray(children) || children.length < 2) {
        throw new Error(
          `${key.toUpperCase()} predicate must contain at least two children.`,
        );
      }

      const predicates = children.map((child) =>
        parseHorizonPredicate(child, depth + 1),
      );

      return key === "and"
        ? { kind: "and", predicates }
        : { kind: "or", predicates };
    }

    default:
      throw new Error("Unsupported predicate type.");
  }
}

export function containsRelativeTime(
  predicate: Predicate,
): boolean {
  switch (predicate.kind) {
    case "beforeRelative":
      return true;

    case "not":
      return containsRelativeTime(predicate.predicate);

    case "and":
    case "or":
      return predicate.predicates.some(containsRelativeTime);

    case "unconditional":
    case "beforeAbsolute":
      return false;
  }
}
