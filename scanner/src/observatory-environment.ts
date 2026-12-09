
import {
  resolveObservatoryRuntimeConfig,
  type ObservatoryRuntimeConfig,
} from "./observatory-runtime-config.js";

export function resolveObservatoryRuntimeConfigFromEnvironment(
  environment: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd(),
): ObservatoryRuntimeConfig {
  return resolveObservatoryRuntimeConfig(
    {
      ...(environment.OBSERVATORY_PORT !== undefined
        ? { port: environment.OBSERVATORY_PORT }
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
