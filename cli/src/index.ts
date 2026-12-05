
import { readFile } from "node:fs/promises";
import * as path from "node:path";
import { Command } from "commander";

import {
  analyzeClaimGuard,
  decodeTransactionXdr,
  parseClaimableBalanceOperations,
} from "@claimguard/core";

import {
  buildSafeClaimableBalance,
  type SafeBalanceBuilderInput,
} from "@claimguard/builder";

import {
  createMarkdownReport,
  serializeJsonReport,
} from "@claimguard/report";

import { getCliExitCode } from "./exit-code.js";
import { atomicWriteTextFile } from "./atomic-output.js";
import {
  createBuildArtifact,
  serializeBuildArtifact,
} from "./build-artifact.js";

type Network = "mainnet" | "testnet";
type OutputFormat = "json" | "markdown";

interface CliOptions {
  network: Network;
  format?: OutputFormat;
  output?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseNetwork(value: string): Network {
  if (value !== "mainnet" && value !== "testnet") {
    throw new Error('Network must be either "mainnet" or "testnet".');
  }

  return value;
}

function parseFormat(value: string): OutputFormat {
  if (value !== "json" && value !== "markdown") {
    throw new Error('Format must be either "json" or "markdown".');
  }

  return value;
}

function readRequiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`Missing or invalid "${field}".`);
  }

  return value.trim();
}

function parsePredicate(value: unknown, depth = 0): unknown {
  if (depth > 32) {
    throw new Error("Predicate nesting exceeds the maximum depth of 32.");
  }

  if (!isRecord(value) || typeof value.kind !== "string") {
    throw new Error("Each claimant must contain a valid predicate object.");
  }

  switch (value.kind) {
    case "unconditional":
      return { kind: "unconditional" };

    case "beforeAbsolute":
      return {
        kind: "beforeAbsolute",
        timestamp: parseBigIntValue(value.timestamp, "predicate timestamp"),
      };

    case "beforeRelative":
      return {
        kind: "beforeRelative",
        seconds: parseBigIntValue(value.seconds, "predicate seconds"),
      };

    case "not":
      return {
        kind: "not",
        predicate: parsePredicate(value.predicate, depth + 1),
      };

    case "and":
    case "or": {
      if (!Array.isArray(value.predicates) || value.predicates.length === 0) {
        throw new Error(
          `Predicate "${value.kind}" requires a non-empty predicates array.`,
        );
      }

      return {
        kind: value.kind,
        predicates: value.predicates.map((item) =>
          parsePredicate(item, depth + 1),
        ),
      };
    }

    default:
      throw new Error(`Unsupported predicate kind: ${value.kind}`);
  }
}

function parseBigIntValue(value: unknown, field: string): bigint {
  if (
    typeof value !== "string" &&
    typeof value !== "number" &&
    typeof value !== "bigint"
  ) {
    throw new Error(`Invalid ${field}. Use an integer or an integer string.`);
  }

  try {
    return BigInt(value);
  } catch {
    throw new Error(`Invalid ${field}. Use a valid integer.`);
  }
}

function parseBuildConfiguration(value: unknown): SafeBalanceBuilderInput {
  if (!isRecord(value)) {
    throw new Error("Build configuration must be a JSON object.");
  }

  const network = parseNetwork(
    readRequiredString(value.network, "network"),
  );

  const sourceAccount = readRequiredString(
    value.sourceAccount,
    "sourceAccount",
  );

  const sequenceNumber = readRequiredString(
    String(value.sequenceNumber ?? ""),
    "sequenceNumber",
  );

  if (!isRecord(value.asset)) {
    throw new Error('The "asset" field must be an object.');
  }

  const assetCode = readRequiredString(value.asset.code, "asset.code");

  const assetIssuer =
    value.asset.issuer === undefined
      ? undefined
      : readRequiredString(value.asset.issuer, "asset.issuer");

  const amount = readRequiredString(value.amount, "amount");

  if (!Array.isArray(value.claimants) || value.claimants.length === 0) {
    throw new Error("At least one claimant is required.");
  }

  const claimants = value.claimants.map((item, index) => {
    if (!isRecord(item)) {
      throw new Error(`Invalid claimant at position ${index}.`);
    }

    return {
      destination: readRequiredString(
        item.destination,
        `claimants[${index}].destination`,
      ),
      predicate: parsePredicate(item.predicate),
    };
  });

  const input: SafeBalanceBuilderInput = {
    network,
    sourceAccount,
    sequenceNumber,
    asset: {
      code: assetCode,
      ...(assetIssuer !== undefined ? { issuer: assetIssuer } : {}),
    },
    amount,
    claimants: claimants as SafeBalanceBuilderInput["claimants"],
    ...(typeof value.fee === "string" ? { fee: value.fee } : {}),
    ...(typeof value.timeoutSeconds === "number"
      ? { timeoutSeconds: value.timeoutSeconds }
      : {}),
  };

  return input;
}

async function readXdrFile(filePath: string): Promise<string> {
  const resolvedPath = path.resolve(filePath);
  const content = await readFile(resolvedPath, "utf8");
  const xdr = content.trim();

  if (!xdr) {
    throw new Error("The supplied XDR file is empty.");
  }

  return xdr;
}

async function writeOutput(
  content: string,
  outputPath?: string,
): Promise<void> {
  if (!outputPath) {
    process.stdout.write(`${content}\n`);
    return;
  }

  const resolvedPath = path.resolve(outputPath);

  await atomicWriteTextFile(resolvedPath, content);

  process.stdout.write(`Output written to: ${resolvedPath}\n`);
}

function setExitStatus(status: "success" | "risk" | "error"): void {
  process.exitCode = getCliExitCode(status);
}

async function runCheck(
  xdrFile: string,
  options: CliOptions,
): Promise<void> {
  const xdr = await readXdrFile(xdrFile);

  const decoded = decodeTransactionXdr(xdr, options.network);

  if (!decoded.success) {
    throw new Error(
      `XDR decoding failed (${decoded.code}): ${decoded.error}`,
    );
  }

  const parsed = parseClaimableBalanceOperations(
    decoded.transaction.operations.map((operation) => operation.raw),
    decoded.transaction.sourceAccount,
  );

  if (parsed.errors.length > 0) {
    const details = parsed.errors
      .map((item) => `Operation ${item.operationIndex}: ${item.message}`)
      .join("\n");

    throw new Error(
      `One or more claimable-balance operations could not be parsed:\n${details}`,
    );
  }

  if (parsed.operations.length === 0) {
    throw new Error(
      "The transaction contains no createClaimableBalance operations.",
    );
  }

  const analysis = analyzeClaimGuard(parsed.operations, {
    network: options.network,
  });

  const format = options.format ?? "markdown";

  const report =
    format === "json"
      ? serializeJsonReport(analysis)
      : createMarkdownReport(analysis);

  await writeOutput(report, options.output);

  const hasBlockingFindings = analysis.findings.some(
    (finding) =>
      finding.severity === "critical" ||
      finding.severity === "high",
  );

  setExitStatus(hasBlockingFindings ? "risk" : "success");
}

async function runInspect(
  xdrFile: string,
  network: Network,
): Promise<void> {
  const xdr = await readXdrFile(xdrFile);

  const decoded = decodeTransactionXdr(xdr, network);

  if (!decoded.success) {
    throw new Error(
      `XDR decoding failed (${decoded.code}): ${decoded.error}`,
    );
  }

  const parsed = parseClaimableBalanceOperations(
    decoded.transaction.operations.map((operation) => operation.raw),
    decoded.transaction.sourceAccount,
  );

  const result = {
    network: decoded.transaction.network,
    envelopeType: decoded.transaction.envelopeType,
    sourceAccount: decoded.transaction.sourceAccount,
    operationCount: decoded.transaction.operationCount,
    operations: decoded.transaction.operations.map((operation) => ({
      index: operation.index,
      type: operation.type,
    })),
    claimableBalanceOperations: parsed.claimableBalanceOperations,
    parsedClaimableBalanceOperations: parsed.operations.length,
    parsingErrors: parsed.errors,
  };

  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);

  if (parsed.errors.length > 0) {
    setExitStatus("risk");
    return;
  }

  setExitStatus("success");
}

async function runBuild(
  configFile: string,
  outputPath?: string,
): Promise<void> {
  const resolvedPath = path.resolve(configFile);

  const rawConfiguration = await readFile(
    resolvedPath,
    "utf8",
  );

  let parsedConfiguration: unknown;

  try {
    parsedConfiguration = JSON.parse(rawConfiguration);
  } catch {
    throw new Error("Build configuration is not valid JSON.");
  }

  const input = parseBuildConfiguration(parsedConfiguration);

  const result = buildSafeClaimableBalance(input);

  // Extract the actual finding objects from the analysis.
  // The builder's blockingFindings and warningFindings are counts.
  const allFindings = result.analysis.findings;

  const blockingFindings = allFindings.filter(
    (finding) =>
      finding.severity === "critical" ||
      finding.severity === "high",
  );

  const warningFindings = allFindings.filter(
    (finding) =>
      finding.severity !== "critical" &&
      finding.severity !== "high",
  );

  const artifact = createBuildArtifact({
    network: result.network,
    transactionXdr: result.transactionXdr,
    sourceAccount: result.sourceAccount,
    sequenceNumber: result.sequenceNumber,
    operationCount: result.operationCount,
    analysis: result.analysis,
    reviewRequired: result.reviewRequired,
    blockingFindings,
    warningFindings,
    reports: {
      json: serializeJsonReport(result.analysis),
      markdown: createMarkdownReport(result.analysis),
    },
    generatedAt: result.generatedAt,
  });

  const output = serializeBuildArtifact(artifact);

  await writeOutput(output, outputPath);

  if (
    result.reviewRequired ||
    result.blockingFindings > 0
  ) {
    setExitStatus("risk");
    return;
  }

  setExitStatus("success");
}

const program = new Command();

program
  .name("claimguard")
  .description("Claimable Balance Safety Kit for Stellar")
  .version("0.1.0");

program
  .command("check")
  .description(
    "Analyze claimable-balance operations in a transaction XDR file.",
  )
  .argument(
    "<xdr-file>",
    "Path to a file containing base64 transaction XDR",
  )
  .requiredOption(
    "-n, --network <network>",
    "Stellar network: mainnet or testnet",
    "testnet",
  )
  .option(
    "-f, --format <format>",
    "Report format: json or markdown",
    "markdown",
  )
  .option(
    "-o, --output <file>",
    "Write the report to a file instead of stdout",
  )
  .action(
    async (
      xdrFile: string,
      rawOptions: Record<string, unknown>,
    ) => {
      try {
        const options: CliOptions = {
          network: parseNetwork(String(rawOptions.network)),
          format: parseFormat(String(rawOptions.format)),
          ...(typeof rawOptions.output === "string"
            ? { output: rawOptions.output }
            : {}),
        };

        await runCheck(xdrFile, options);
      } catch (error: unknown) {
        process.stderr.write(
          `${
            error instanceof Error
              ? error.message
              : "Unexpected CLI error."
          }\n`,
        );

        setExitStatus("error");
      }
    },
  );

program
  .command("inspect")
  .description("Decode and inspect a Stellar transaction XDR file.")
  .argument(
    "<xdr-file>",
    "Path to a file containing base64 transaction XDR",
  )
  .requiredOption(
    "-n, --network <network>",
    "Stellar network: mainnet or testnet",
    "testnet",
  )
  .action(
    async (
      xdrFile: string,
      rawOptions: Record<string, unknown>,
    ) => {
      try {
        await runInspect(
          xdrFile,
          parseNetwork(String(rawOptions.network)),
        );
      } catch (error: unknown) {
        process.stderr.write(
          `${
            error instanceof Error
              ? error.message
              : "Unexpected CLI error."
          }\n`,
        );

        setExitStatus("error");
      }
    },
  );

program
  .command("build")
  .description(
    "Build and analyze an unsigned claimable-balance transaction.",
  )
  .argument(
    "<config-file>",
    "Path to the JSON builder configuration",
  )
  .option(
    "-o, --output <file>",
    "Save the complete build artifact to a JSON file",
  )
  .action(
    async (
      configFile: string,
      rawOptions: Record<string, unknown>,
    ) => {
      try {
        const outputPath =
          typeof rawOptions.output === "string"
            ? rawOptions.output
            : undefined;

        await runBuild(configFile, outputPath);
      } catch (error: unknown) {
        process.stderr.write(
          `${
            error instanceof Error
              ? error.message
              : "Unexpected CLI error."
          }\n`,
        );

        setExitStatus("error");
      }
    },
  );

program.parseAsync(process.argv).catch((error: unknown) => {
  process.stderr.write(
    `${
      error instanceof Error
        ? error.message
        : "Unexpected CLI error."
    }\n`,
  );

  setExitStatus("error");
});
