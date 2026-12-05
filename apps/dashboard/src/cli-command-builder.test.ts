
import { describe, expect, it } from "vitest";

import {
  createCliCommand,
  type CliCommandInput,
} from "./cli-command-builder";

describe("createCliCommand", () => {
  const baseInput: CliCommandInput = {
    operation: "check",
    filePath: "sample-transaction.xdr",
    network: "testnet",
    format: "markdown",
  };

  it("generates the check command", () => {
    const result = createCliCommand(baseInput);

    expect(result.buildCommand).toBe(
      "pnpm --filter @claimguard/cli build",
    );

    expect(result.executionCommand).toContain(
      "check 'sample-transaction.xdr'",
    );

    expect(result.executionCommand).toContain(
      "--network testnet",
    );

    expect(result.executionCommand).toContain(
      "--format markdown",
    );
  });

  it("generates the inspect command", () => {
    const result = createCliCommand({
      ...baseInput,
      operation: "inspect",
      network: "mainnet",
    });

    expect(result.executionCommand).toContain(
      "inspect 'sample-transaction.xdr'",
    );

    expect(result.executionCommand).toContain(
      "--network mainnet",
    );

    expect(result.executionCommand).not.toContain("--format");
  });

  it("generates the build command", () => {
    const result = createCliCommand({
      ...baseInput,
      operation: "build",
      filePath: "builder-config.json",
    });

    expect(result.executionCommand).toBe(
      "pnpm --filter @claimguard/cli exec node dist/index.js build 'builder-config.json'",
    );
  });

  it("supports output paths for check", () => {
    const result = createCliCommand({
      ...baseInput,
      outputPath: "reports/safety-report.md",
    });

    expect(result.executionCommand).toContain(
      "--output 'reports/safety-report.md'",
    );
  });

  it("escapes single quotes in PowerShell paths", () => {
    const result = createCliCommand({
      ...baseInput,
      filePath: "my user's transaction.xdr",
    });

    expect(result.executionCommand).toContain(
      "'my user''s transaction.xdr'",
    );
  });

  it("rejects an empty file path", () => {
    expect(() =>
      createCliCommand({
        ...baseInput,
        filePath: " ",
      }),
    ).toThrow("File path is required.");
  });

  it("rejects newline characters in paths", () => {
    expect(() =>
      createCliCommand({
        ...baseInput,
        filePath: "transaction.xdr\nmalicious-command",
      }),
    ).toThrow("contains invalid characters.");
  });

  it("does not add output options to inspect", () => {
    const result = createCliCommand({
      ...baseInput,
      operation: "inspect",
      outputPath: "report.json",
    });

    expect(result.executionCommand).not.toContain("--output");
  });

  it("returns build and execution commands separately", () => {
    const result = createCliCommand(baseInput);

    expect(result.fullCommand).toBe(
      `${result.buildCommand}\n${result.executionCommand}`,
    );
  });
});
