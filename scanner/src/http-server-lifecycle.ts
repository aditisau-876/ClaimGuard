
import type { Server } from "node:http";

export interface HttpServerShutdownOptions {
  timeoutMs?: number;
}

const DEFAULT_SHUTDOWN_TIMEOUT_MS = 10_000;

export function validateShutdownTimeout(
  timeoutMs: number,
): void {
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 120_000
  ) {
    throw new Error(
      "Shutdown timeout must be between 1 and 120000 milliseconds.",
    );
  }
}

export function closeHttpServerGracefully(
  server: Server,
  options: HttpServerShutdownOptions = {},
): Promise<void> {
  const timeoutMs =
    options.timeoutMs ?? DEFAULT_SHUTDOWN_TIMEOUT_MS;

  validateShutdownTimeout(timeoutMs);

  if (!server.listening) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve, reject) => {
    let settled = false;

    const timeout = setTimeout(() => {
      server.closeAllConnections();
    }, timeoutMs);

    timeout.unref();

    const finish = (error?: Error) => {
      if (settled) {
        return;
      }

      settled = true;
      clearTimeout(timeout);

      if (error) {
        reject(error);
      } else {
        resolve();
      }
    };

    try {
      server.close((error) => {
        finish(error);
      });

      server.closeIdleConnections();
    } catch (error: unknown) {
      finish(
        error instanceof Error
          ? error
          : new Error("Could not close HTTP server."),
      );
    }
  });
}
