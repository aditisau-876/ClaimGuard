
import path from "node:path";

export interface ObservatoryRuntimeConfig {
  port: number;
  dataDirectory: string;
  shutdownTimeoutMs: number;
}

export interface ObservatoryRuntimeConfigInput {
  port?: string;
  dataDirectory?: string;
  shutdownTimeoutMs?: string;
}

const DEFAULT_PORT = 4318;
const DEFAULT_DATA_DIRECTORY = "data";
const DEFAULT_SHUTDOWN_TIMEOUT_MS = 10_000;

function parseInteger(
  value: string | undefined,
  fallback: number,
  name: string,
  minimum: number,
  maximum: number,
): number {
  if (value === undefined || value.trim() === "") {
    return fallback;
  }

  if (!/^\d+$/.test(value.trim())) {
    throw new Error(`${name} must be a positive integer.`);
  }

  const parsed = Number(value);

  if (
    !Number.isSafeInteger(parsed) ||
    parsed < minimum ||
    parsed > maximum
  ) {
    throw new Error(
      `${name} must be between ${minimum} and ${maximum}.`,
    );
  }

  return parsed;
}

export function resolveObservatoryRuntimeConfig(
  input: ObservatoryRuntimeConfigInput = {},
  cwd: string = process.cwd(),
): ObservatoryRuntimeConfig {
  if (typeof cwd !== "string" || cwd.trim() === "") {
    throw new Error("A valid working directory is required.");
  }

  const port = parseInteger(
    input.port,
    DEFAULT_PORT,
    "OBSERVATORY_PORT",
    1,
    65_535,
  );

  const shutdownTimeoutMs = parseInteger(
    input.shutdownTimeoutMs,
    DEFAULT_SHUTDOWN_TIMEOUT_MS,
    "OBSERVATORY_SHUTDOWN_TIMEOUT_MS",
    1,
    120_000,
  );

  const configuredDirectory =
    input.dataDirectory === undefined
      ? DEFAULT_DATA_DIRECTORY
      : input.dataDirectory.trim();

  if (
    configuredDirectory.length === 0 ||
    configuredDirectory.length > 4096 ||
    /[\u0000-\u001f\u007f]/.test(configuredDirectory)
  ) {
    throw new Error(
      "OBSERVATORY_DATA_DIR must be a valid directory path.",
    );
  }

  // `path.isAbsolute` only recognises paths for the current OS. CI runs on
  // Linux, but users may still provide a Windows drive path (for example,
  // `D:/ClaimGuardData`). Recognise both path syntaxes before resolving so an
  // absolute path is never accidentally appended to the working directory.
  const isAbsoluteDirectory =
    path.isAbsolute(configuredDirectory) ||
    path.win32.isAbsolute(configuredDirectory);

  const dataDirectory = isAbsoluteDirectory
    ? path.resolve(configuredDirectory)
    : path.resolve(cwd, configuredDirectory);

  return Object.freeze({
    port,
    dataDirectory,
    shutdownTimeoutMs,
  });
}
