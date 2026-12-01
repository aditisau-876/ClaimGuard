import { describe, expect, it } from "vitest";
import { evaluatePredicate } from "./evaluate.js";
import type { Predicate } from "@claimguard/shared";

describe("evaluatePredicate", () => {
  const context = {
    balanceCreatedAt: 1_000,
    currentTime: 1_500,
  };

  it("evaluates unconditional predicates as true", () => {
    const predicate: Predicate = { kind: "unconditional" };

    expect(evaluatePredicate(predicate, context)).toBe(true);
  });

  it("evaluates absolute deadlines", () => {
    const predicate: Predicate = {
      kind: "beforeAbsolute",
      timestamp: 2_000n,
    };

    expect(evaluatePredicate(predicate, context)).toBe(true);

    expect(
      evaluatePredicate(predicate, {
        ...context,
        currentTime: 2_000,
      }),
    ).toBe(false);
  });

  it("evaluates relative deadlines from balance creation time", () => {
    const predicate: Predicate = {
      kind: "beforeRelative",
      seconds: 600n,
    };

    expect(evaluatePredicate(predicate, context)).toBe(true);

    expect(
      evaluatePredicate(predicate, {
        ...context,
        currentTime: 1_600,
      }),
    ).toBe(false);
  });

  it("evaluates NOT predicates", () => {
    const predicate: Predicate = {
      kind: "not",
      predicate: {
        kind: "unconditional",
      },
    };

    expect(evaluatePredicate(predicate, context)).toBe(false);
  });

  it("evaluates AND predicates", () => {
    const predicate: Predicate = {
      kind: "and",
      predicates: [
        { kind: "unconditional" },
        { kind: "beforeAbsolute", timestamp: 2_000n },
      ],
    };

    expect(evaluatePredicate(predicate, context)).toBe(true);
  });

  it("evaluates OR predicates", () => {
    const predicate: Predicate = {
      kind: "or",
      predicates: [
        {
          kind: "beforeAbsolute",
          timestamp: 1_000n,
        },
        {
          kind: "unconditional",
        },
      ],
    };

    expect(evaluatePredicate(predicate, context)).toBe(true);
  });

  it("returns true for empty AND and false for empty OR", () => {
    expect(
      evaluatePredicate(
        { kind: "and", predicates: [] },
        context,
      ),
    ).toBe(true);

    expect(
      evaluatePredicate(
        { kind: "or", predicates: [] },
        context,
      ),
    ).toBe(false);
  });
});