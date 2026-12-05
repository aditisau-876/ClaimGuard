
import { describe, expect, it } from "vitest";

import {
  validateBuilderConfigText,
} from "./builder-config";

const validConfiguration = {
  network: "testnet",
  sourceAccount: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
  sequenceNumber: "123456",
  asset: {
    code: "XLM",
  },
  amount: "10.0000000",
  claimants: [
    {
      destination:
        "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
      predicate: {
        kind: "beforeAbsolute",
        timestamp: "1893456000",
      },
    },
  ],
};

function asJson(value: unknown): string {
  return JSON.stringify(value);
}

describe("validateBuilderConfigText", () => {
  it("accepts a valid builder configuration", () => {
    const result = validateBuilderConfigText(
      asJson(validConfiguration),
    );

    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
    expect(result.configuration).toBeDefined();
  });

  it("rejects invalid JSON", () => {
    const result = validateBuilderConfigText("{invalid");

    expect(result.valid).toBe(false);
    expect(result.errors).toContain(
      "Configuration is not valid JSON.",
    );
  });

  it("rejects a non-object configuration", () => {
    const result = validateBuilderConfigText("[]");

    expect(result.valid).toBe(false);
    expect(result.errors).toContain(
      "Configuration must be a JSON object.",
    );
  });

  it("rejects an unsupported network", () => {
    const result = validateBuilderConfigText(
      asJson({
        ...validConfiguration,
        network: "local",
      }),
    );

    expect(result.valid).toBe(false);
    expect(result.errors).toContain(
      'network: expected "mainnet" or "testnet".',
    );
  });

  it("requires an asset object", () => {
    const result = validateBuilderConfigText(
      asJson({
        ...validConfiguration,
        asset: "XLM",
      }),
    );

    expect(result.valid).toBe(false);
    expect(result.errors).toContain(
      "asset: expected an object.",
    );
  });

  it("requires at least one claimant", () => {
    const result = validateBuilderConfigText(
      asJson({
        ...validConfiguration,
        claimants: [],
      }),
    );

    expect(result.valid).toBe(false);
    expect(result.errors).toContain(
      "claimants: at least one claimant is required.",
    );
  });

  it("rejects an unsupported predicate kind", () => {
    const result = validateBuilderConfigText(
      asJson({
        ...validConfiguration,
        claimants: [
          {
            destination: "GDESTINATION",
            predicate: {
              kind: "unknown",
            },
          },
        ],
      }),
    );

    expect(result.valid).toBe(false);
    expect(result.errors.some((error) =>
      error.includes('unsupported predicate kind "unknown"'),
    )).toBe(true);
  });

  it("accepts nested AND and OR predicates", () => {
    const result = validateBuilderConfigText(
      asJson({
        ...validConfiguration,
        claimants: [
          {
            destination: "GDESTINATION",
            predicate: {
              kind: "and",
              predicates: [
                {
                  kind: "beforeAbsolute",
                  timestamp: "1893456000",
                },
                {
                  kind: "or",
                  predicates: [
                    { kind: "unconditional" },
                    {
                      kind: "beforeRelative",
                      seconds: "86400",
                    },
                  ],
                },
              ],
            },
          },
        ],
      }),
    );

    expect(result.valid).toBe(true);
  });

  it("rejects a non-integer relative duration", () => {
    const result = validateBuilderConfigText(
      asJson({
        ...validConfiguration,
        claimants: [
          {
            destination: "GDESTINATION",
            predicate: {
              kind: "beforeRelative",
              seconds: "1.5",
            },
          },
        ],
      }),
    );

    expect(result.valid).toBe(false);
    expect(result.errors.some((error) =>
      error.includes("claimants[0].predicate.seconds"),
    )).toBe(true);
  });

  it("rejects an empty AND or OR predicate list", () => {
    const result = validateBuilderConfigText(
      asJson({
        ...validConfiguration,
        claimants: [
          {
            destination: "GDESTINATION",
            predicate: {
              kind: "and",
              predicates: [],
            },
          },
        ],
      }),
    );

    expect(result.valid).toBe(false);
    expect(result.errors.some((error) =>
      error.includes("predicates: expected a non-empty array"),
    )).toBe(true);
  });

  it("rejects an invalid timeout", () => {
    const result = validateBuilderConfigText(
      asJson({
        ...validConfiguration,
        timeoutSeconds: 1.5,
      }),
    );

    expect(result.valid).toBe(false);
    expect(result.errors).toContain(
      "timeoutSeconds: expected a safe integer.",
    );
  });

  it("accepts optional fee and timeout values", () => {
    const result = validateBuilderConfigText(
      asJson({
        ...validConfiguration,
        fee: "100",
        timeoutSeconds: 30,
      }),
    );

    expect(result.valid).toBe(true);
  });

  it("rejects a predicate nested beyond the supported depth", () => {
    let predicate: Record<string, unknown> = {
      kind: "unconditional",
    };

    for (let index = 0; index < 35; index += 1) {
      predicate = {
        kind: "not",
        predicate,
      };
    }

    const result = validateBuilderConfigText(
      asJson({
        ...validConfiguration,
        claimants: [
          {
            destination: "GDESTINATION",
            predicate,
          },
        ],
      }),
    );

    expect(result.valid).toBe(false);
    expect(result.errors.some((error) =>
      error.includes("predicate nesting exceeds 32 levels"),
    )).toBe(true);
  });
});
