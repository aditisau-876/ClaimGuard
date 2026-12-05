
export type CliOperation = "check" | "inspect" | "build";

export type CliNetwork = "mainnet" | "testnet";

export type CliFormat = "json" | "markdown";

export interface CliCommandInput {
  operation: CliOperation;
  filePath: string;
  network: CliNetwork;
  format: CliFormat;
  outputPath?: string;
}

export interface CliCommandResult {
  buildCommand: string;
  executionCommand: string;
  fullCommand: string;
}

function quotePowerShell(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function validatePath(value: string, field: string): string {
  const trimmed = value.trim();

  if (!trimmed) {
    throw new Error(`${field} is required.`);
  }

  if (/[\r\n\0]/.test(trimmed)) {
    throw new Error(`${field} contains invalid characters.`);
  }

  return trimmed;
}

export function createCliCommand(
  input: CliCommandInput,
): CliCommandResult {
  const filePath = validatePath(input.filePath, "File path");

  const buildCommand = "pnpm --filter @claimguard/cli build";

  const executable =
    "pnpm --filter @claimguard/cli exec node dist/index.js";

  let executionCommand: string;

  if (input.operation === "build") {
    executionCommand = [
      executable,
      "build",
      quotePowerShell(filePath),
    ].join(" ");
  } else {
    const argumentsList = [
      executable,
      input.operation,
      quotePowerShell(filePath),
      "--network",
      input.network,
    ];

    if (input.operation === "check") {
      argumentsList.push("--format", input.format);

      if (input.outputPath?.trim()) {
        const outputPath = validatePath(
          input.outputPath,
          "Output path",
        );

        argumentsList.push(
          "--output",
          quotePowerShell(outputPath),
        );
      }
    }

    executionCommand = argumentsList.join(" ");
  }

  return {
    buildCommand,
    executionCommand,
    fullCommand: `${buildCommand}\n${executionCommand}`,
  };
}
