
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

function hasOwn(value: UnknownRecord, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function parseUnsignedInteger(
  value: unknown,
  fieldName: string,
): bigint {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error(
        `Horizon predicate has an invalid ${fieldName} value.`,
      );
    }

    return BigInt(value);
  }

  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    throw new Error(
      `Horizon predicate has an invalid ${fieldName} value.`,
    );
  }

  return BigInt(value);
}

function parseAbsoluteTimestamp(
  value: unknown,
): bigint {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(
      "Horizon predicate has an invalid abs_before value.",
    );
  }

  const normalized = value.trim();

  // Support older Horizon representations containing Unix seconds.
  if (/^\d+$/.test(normalized)) {
    return BigInt(normalized);
  }

  // Current Horizon representations may contain ISO-8601 timestamps.
  const milliseconds = Date.parse(normalized);

  if (!Number.isFinite(milliseconds)) {
    throw new Error(
      "Horizon predicate has an invalid abs_before timestamp.",
    );
  }

  return BigInt(Math.floor(milliseconds / 1000));
}

function parseAbsolutePredicate(
  value: UnknownRecord,
): Predicate {
  const epochKeys = ["abs_before_epoch", "absBeforeEpoch"];
  const timestampKeys = ["abs_before", "absBefore"];

  const epochKey = epochKeys.find((key) => hasOwn(value, key));
  const timestampKey = timestampKeys.find((key) => hasOwn(value, key));

  if (epochKey !== undefined) {
    return {
      kind: "beforeAbsolute",
      timestamp: parseUnsignedInteger(
        value[epochKey],
        epochKey,
      ),
    };
  }

  if (timestampKey !== undefined) {
    return {
      kind: "beforeAbsolute",
      timestamp: parseAbsoluteTimestamp(value[timestampKey]),
    };
  }

  throw new Error("Absolute-time predicate is missing its timestamp.");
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

  const unconditionalKeys = ["unconditional"];
  const absoluteKeys = [
    "abs_before",
    "abs_before_epoch",
    "absBefore",
    "absBeforeEpoch",
  ];
  const relativeKeys = ["rel_before", "relBefore"];
  const notKeys = ["not"];
  const andKeys = ["and"];
  const orKeys = ["or"];

  const groups = [
    unconditionalKeys,
    absoluteKeys,
    relativeKeys,
    notKeys,
    andKeys,
    orKeys,
  ];

  const presentGroups = groups.filter((group) =>
    group.some((key) => hasOwn(value, key)),
  );

  if (presentGroups.length !== 1) {
    throw new Error(
      "Predicate must contain exactly one supported predicate type.",
    );
  }

  const group = presentGroups[0]!;

  if (group === unconditionalKeys) {
    if (value.unconditional !== true) {
      throw new Error(
        "Unconditional predicate must have a true value.",
      );
    }

    return { kind: "unconditional" };
  }

  if (group === absoluteKeys) {
    return parseAbsolutePredicate(value);
  }

  if (group === relativeKeys) {
    const key = group.find((candidate) => hasOwn(value, candidate))!;

    return {
      kind: "beforeRelative",
      seconds: parseUnsignedInteger(value[key], key),
    };
  }

  if (group === notKeys) {
    return {
      kind: "not",
      predicate: parseHorizonPredicate(value.not, depth + 1),
    };
  }

  if (group === andKeys || group === orKeys) {
    const key = group[0]!;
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

  throw new Error("Unsupported predicate type.");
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
