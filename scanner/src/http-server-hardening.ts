
import type { Server } from "node:http";

export interface ObservatoryHttpTimeoutOptions {
  requestTimeoutMs?: number;
  headersTimeoutMs?: number;
  keepAliveTimeoutMs?: number;
}

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_HEADERS_TIMEOUT_MS = 10_000;
const DEFAULT_KEEP_ALIVE_TIMEOUT_MS = 5_000;

function validateTimeout(
  name: string,
  value: number,
): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(
      `${name} must be a positive safe integer.`,
    );
  }
}

export function configureObservatoryHttpServer(
  server: Server,
  options: ObservatoryHttpTimeoutOptions = {},
): void {
  const requestTimeoutMs =
    options.requestTimeoutMs ??
    DEFAULT_REQUEST_TIMEOUT_MS;

  const headersTimeoutMs =
    options.headersTimeoutMs ??
    DEFAULT_HEADERS_TIMEOUT_MS;

  const keepAliveTimeoutMs =
    options.keepAliveTimeoutMs ??
    DEFAULT_KEEP_ALIVE_TIMEOUT_MS;

  validateTimeout(
    "requestTimeoutMs",
    requestTimeoutMs,
  );

  validateTimeout(
    "headersTimeoutMs",
    headersTimeoutMs,
  );

  validateTimeout(
    "keepAliveTimeoutMs",
    keepAliveTimeoutMs,
  );

  if (headersTimeoutMs > requestTimeoutMs) {
    throw new Error(
      "headersTimeoutMs cannot exceed requestTimeoutMs.",
    );
  }

  server.requestTimeout = requestTimeoutMs;
  server.headersTimeout = headersTimeoutMs;
  server.keepAliveTimeout = keepAliveTimeoutMs;

  // Limit the number of HTTP headers accepted per request.
  server.maxHeadersCount = 50;
}
