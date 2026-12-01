import type { Predicate } from "@claimguard/shared";

export interface PredicateEvaluationContext {
  balanceCreatedAt: number;
  currentTime: number;
}

export function evaluatePredicate(
  predicate: Predicate,
  context: PredicateEvaluationContext,
): boolean {
  switch (predicate.kind) {
    case "unconditional":
      return true;

    case "beforeAbsolute":
      return context.currentTime < Number(predicate.timestamp);

    case "beforeRelative":
      return (
        context.currentTime <
        context.balanceCreatedAt + Number(predicate.seconds)
      );

    case "not":
      return !evaluatePredicate(predicate.predicate, context);

    case "and":
      return predicate.predicates.every((child) =>
        evaluatePredicate(child, context),
      );

    case "or":
      return predicate.predicates.some((child) =>
        evaluatePredicate(child, context),
      );
  }
}