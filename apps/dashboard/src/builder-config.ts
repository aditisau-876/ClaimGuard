
export interface BuilderConfigValidation {
  valid: boolean;
  errors: string[];
  configuration?: Record<string, unknown>;
}

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isIntegerValue(value: unknown): boolean {
  if (
    typeof value !== "string" &&
    typeof value !== "number"
  ) {
    return false;
  }

  if (typeof value === "number" && !Number.isSafeInteger(value)) {
    return false;
  }

  return /^-?\d+$/.test(String(value));
}

function validatePredicate(
  value: unknown,
  path: string,
  errors: string[],
  depth = 0,
): void {
  if (depth > 32) {
    errors.push(`${path}: predicate nesting exceeds 32 levels.`);
    return;
  }

  if (!isRecord(value) || typeof value.kind !== "string") {
    errors.push(`${path}: expected a predicate object with a kind.`);
    return;
  }

  switch (value.kind) {
    case "unconditional":
      return;

    case "beforeAbsolute":
      if (!isIntegerValue(value.timestamp)) {
        errors.push(
          `${path}.timestamp: expected an integer or integer string.`,
        );
      }
      return;

    case "beforeRelative":
      if (!isIntegerValue(value.seconds)) {
        errors.push(
          `${path}.seconds: expected an integer or integer string.`,
        );
      }
      return;

    case "not":
      validatePredicate(
        value.predicate,
        `${path}.predicate`,
        errors,
        depth + 1,
      );
      return;

    case "and":
    case "or": {
      if (
        !Array.isArray(value.predicates) ||
        value.predicates.length === 0
      ) {
        errors.push(
          `${path}.predicates: expected a non-empty array.`,
        );
        return;
      }

      value.predicates.forEach((predicate, index) => {
        validatePredicate(
          predicate,
          `${path}.predicates[${index}]`,
          errors,
          depth + 1,
        );
      });
      return;
    }

    default:
      errors.push(
        `${path}.kind: unsupported predicate kind "${value.kind}".`,
      );
  }
}

export function validateBuilderConfigText(
  input: string,
): BuilderConfigValidation {
  const errors: string[] = [];

  let parsed: unknown;

  try {
    parsed = JSON.parse(input);
  } catch {
    return {
      valid: false,
      errors: ["Configuration is not valid JSON."],
    };
  }

  if (!isRecord(parsed)) {
    return {
      valid: false,
      errors: ["Configuration must be a JSON object."],
    };
  }

  if (
    parsed.network !== "mainnet" &&
    parsed.network !== "testnet"
  ) {
    errors.push('network: expected "mainnet" or "testnet".');
  }

  if (!isNonEmptyString(parsed.sourceAccount)) {
    errors.push("sourceAccount: a non-empty string is required.");
  }

  if (!isNonEmptyString(parsed.sequenceNumber)) {
    errors.push("sequenceNumber: a non-empty string is required.");
  }

  if (!isNonEmptyString(parsed.amount)) {
    errors.push("amount: a non-empty string is required.");
  }

  if (!isRecord(parsed.asset)) {
    errors.push("asset: expected an object.");
  } else {
    if (!isNonEmptyString(parsed.asset.code)) {
      errors.push("asset.code: a non-empty string is required.");
    }

    if (
      parsed.asset.issuer !== undefined &&
      !isNonEmptyString(parsed.asset.issuer)
    ) {
      errors.push("asset.issuer: expected a non-empty string.");
    }
  }

  if (
    !Array.isArray(parsed.claimants) ||
    parsed.claimants.length === 0
  ) {
    errors.push("claimants: at least one claimant is required.");
  } else {
    parsed.claimants.forEach((claimant, index) => {
      const path = `claimants[${index}]`;

      if (!isRecord(claimant)) {
        errors.push(`${path}: expected an object.`);
        return;
      }

      if (!isNonEmptyString(claimant.destination)) {
        errors.push(
          `${path}.destination: a non-empty string is required.`,
        );
      }

      validatePredicate(
        claimant.predicate,
        `${path}.predicate`,
        errors,
      );
    });
  }

  if (
    parsed.fee !== undefined &&
    typeof parsed.fee !== "string"
  ) {
    errors.push("fee: expected a string.");
  }

  if (
    parsed.timeoutSeconds !== undefined &&
    (
      typeof parsed.timeoutSeconds !== "number" ||
      !Number.isSafeInteger(parsed.timeoutSeconds)
    )
  ) {
    errors.push("timeoutSeconds: expected a safe integer.");
  }

  return errors.length > 0
    ? { valid: false, errors }
    : {
        valid: true,
        errors: [],
        configuration: parsed,
      };
}
