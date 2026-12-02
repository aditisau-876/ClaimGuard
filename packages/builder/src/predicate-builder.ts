
import { Claimant } from "@stellar/stellar-sdk";

import type { Predicate } from "@claimguard/shared";

const MAX_UINT64 = (1n << 64n) - 1n;

function validateUnsignedInteger(
  value: bigint,
  fieldName: string,
): string {
  if (value < 0n || value > MAX_UINT64) {
    throw new Error(
      `${fieldName} must be between 0 and the maximum unsigned 64-bit integer.`,
    );
  }

  return value.toString();
}

/**
 * Convert ClaimGuard's predicate AST into a Stellar SDK predicate.
 *
 * Stellar AND/OR predicates are binary. ClaimGuard supports arrays,
 * so multiple children are combined into a binary tree.
 */
export function buildStellarPredicate(
  predicate: Predicate,
): ReturnType<typeof Claimant.predicateUnconditional> {
  switch (predicate.kind) {
    case "unconditional":
      return Claimant.predicateUnconditional();

    case "beforeAbsolute":
      return Claimant.predicateBeforeAbsoluteTime(
        validateUnsignedInteger(
          predicate.timestamp,
          "Absolute timestamp",
        ),
      );

    case "beforeRelative":
      return Claimant.predicateBeforeRelativeTime(
        validateUnsignedInteger(
          predicate.seconds,
          "Relative duration",
        ),
      );

    case "not":
      return Claimant.predicateNot(
        buildStellarPredicate(predicate.predicate),
      );

    case "and": {
      if (predicate.predicates.length < 2) {
        throw new Error(
          "An AND predicate must contain at least two child predicates.",
        );
      }

      const [first, second, ...remaining] =
        predicate.predicates;

      if (!first || !second) {
        throw new Error("Invalid AND predicate.");
      }

      let result = Claimant.predicateAnd(
        buildStellarPredicate(first),
        buildStellarPredicate(second),
      );

      for (const child of remaining) {
        result = Claimant.predicateAnd(
          result,
          buildStellarPredicate(child),
        );
      }

      return result;
    }

    case "or": {
      if (predicate.predicates.length < 2) {
        throw new Error(
          "An OR predicate must contain at least two child predicates.",
        );
      }

      const [first, second, ...remaining] =
        predicate.predicates;

      if (!first || !second) {
        throw new Error("Invalid OR predicate.");
      }

      let result = Claimant.predicateOr(
        buildStellarPredicate(first),
        buildStellarPredicate(second),
      );

      for (const child of remaining) {
        result = Claimant.predicateOr(
          result,
          buildStellarPredicate(child),
        );
      }

      return result;
    }

    default: {
      const exhaustiveCheck: never = predicate;
      throw new Error(
        `Unsupported predicate: ${String(exhaustiveCheck)}`,
      );
    }
  }
}
