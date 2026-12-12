import {
  resolveObservatoryRuntimeConfig,
  type ObservatoryRuntimeConfig,
} from "./observatory-runtime-config.js";

export function resolveObservatoryRuntimeConfigFromEnvironment(
  environment: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd(),
): ObservatoryRuntimeConfig {
  // Assign to a local first so TypeScript can narrow the optional ProcessEnv value.
  const configuredPort =
    environment.OBSERVATORY_PORT ??
    environment.CLAIMGUARD_OBSERVATORY_PORT;

  return resolveObservatoryRuntimeConfig(
    {
      ...(configuredPort !== undefined
        ? { port: configuredPort }
        : {}),

      ...(environment.OBSERVATORY_DATA_DIR !== undefined
        ? { dataDirectory: environment.OBSERVATORY_DATA_DIR }
        : {}),

      ...(environment.OBSERVATORY_SHUTDOWN_TIMEOUT_MS !== undefined
        ? {
            shutdownTimeoutMs:
              environment.OBSERVATORY_SHUTDOWN_TIMEOUT_MS,
          }
        : {}),
    },
    cwd,
  );
}
