
export const DEFAULT_OBSERVATORY_PORT = 4318;

export function parseObservatoryPort(
  env: NodeJS.ProcessEnv,
): number {
  const rawValue =
    env.CLAIMGUARD_OBSERVATORY_PORT?.trim() ?? "";

  if (rawValue === "") {
    return DEFAULT_OBSERVATORY_PORT;
  }

  if (!/^\d+$/.test(rawValue)) {
    throw new Error(
      "CLAIMGUARD_OBSERVATORY_PORT must be a valid port number.",
    );
  }

  const port = Number(rawValue);

  if (
    !Number.isSafeInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    throw new Error(
      "CLAIMGUARD_OBSERVATORY_PORT must be between 1 and 65535.",
    );
  }

  return port;
}
