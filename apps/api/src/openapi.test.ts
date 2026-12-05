import { describe, expect, it } from "vitest";

import { claimGuardOpenApi } from "./openapi.js";

describe("ClaimGuard OpenAPI specification", () => {
  it("uses OpenAPI 3.1", () => {
    expect(claimGuardOpenApi.openapi).toBe("3.1.0");
  });

  it("declares the ClaimGuard API identity", () => {
    expect(claimGuardOpenApi.info.title).toBe("ClaimGuard API");
    expect(claimGuardOpenApi.info.version).toBe("0.1.0");
  });

  it("documents all current API endpoints", () => {
    expect(Object.keys(claimGuardOpenApi.paths).sort()).toEqual([
      "/api/builder/build",
      "/api/inspector/analyze",
      "/api/live-checks",
      "/health",
    ]);
  });

  it("documents the Inspector request schema", () => {
    const schema =
      claimGuardOpenApi.components.schemas
        .TransactionAnalysisRequest;

    expect(schema.required).toContain("network");
    expect(schema.required).toContain("xdr");
  });

  it("documents both supported networks", () => {
    expect(
      claimGuardOpenApi.components.schemas.Network.enum,
    ).toEqual(["mainnet", "testnet"]);
  });

  it("documents all supported predicate kinds", () => {
    const predicate =
      claimGuardOpenApi.components.schemas.Predicate;

    const kinds = predicate.oneOf.map(
      (item) => item.properties.kind.const,
    );

    expect(kinds).toEqual([
      "unconditional",
      "beforeAbsolute",
      "beforeRelative",
      "not",
      "and",
      "or",
    ]);
  });

  it("requires at least two children for AND and OR predicates", () => {
    const predicate =
      claimGuardOpenApi.components.schemas.Predicate;

    const andSchema = predicate.oneOf.find(
      (item) => item.properties.kind.const === "and",
    );

    const orSchema = predicate.oneOf.find(
      (item) => item.properties.kind.const === "or",
    );

    expect(
  andSchema && "predicates" in andSchema.properties
    ? andSchema.properties.predicates.minItems
    : undefined,
).toBe(2);

expect(
  orSchema && "predicates" in orSchema.properties
    ? orSchema.properties.predicates.minItems
    : undefined,
).toBe(2);
  });

  it("documents the Builder required fields", () => {
    const schema =
      claimGuardOpenApi.components.schemas.BuilderRequest;

    expect(schema.required).toEqual([
      "network",
      "sourceAccount",
      "sequenceNumber",
      "amount",
      "asset",
      "claimants",
    ]);
  });

  it("documents unsigned transaction construction", () => {
    const operation =
      claimGuardOpenApi.paths["/api/builder/build"].post;

    expect(operation.description).toContain("does not sign or submit");
  });

  it("documents rate limiting responses", () => {
    const inspector =
      claimGuardOpenApi.paths["/api/inspector/analyze"].post;

    expect(inspector.responses["429"]).toBeDefined();
    expect(
      claimGuardOpenApi.components.responses.RateLimited.headers[
        "Retry-After"
      ],
    ).toBeDefined();
  });

  it("documents the live Horizon endpoint", () => {
    const operation =
      claimGuardOpenApi.paths["/api/live-checks"].post;

    expect(operation.operationId).toBe("runLiveChecks");
    expect(operation.responses["502"]).toBeDefined();
  });

  it("documents JSON error responses", () => {
    const schema =
      claimGuardOpenApi.components.schemas.ErrorResponse;

    expect(schema.required).toContain("success");
    expect(schema.required).toContain("error");
  });
});