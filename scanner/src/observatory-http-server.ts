
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";

import type { AddressInfo } from "node:net";

import {
  createObservatoryRequestContext,
} from "./observatory-request-context.js";

import {
  createObservatoryLogger,
  type ObservatoryLogger,
} from "./observatory-logger.js";

import {
  getAllowedObservatoryMethods,
} from "./http-method-policy.js";

import type {
  ObservatoryApi,
} from "./observatory-api.js";

import {
  closeHttpServerGracefully,
} from "./http-server-lifecycle.js";

import {
  OBSERVATORY_HTTP_SECURITY_HEADERS,
} from "./http-security-headers.js";

import {
  parseObservatoryScanRequest,
} from "./observatory-request-validation.js";

import {
  ObservatoryRateLimiter,
} from "./observatory-rate-limiter.js";

import type {
  StartObservatoryScanOptions,
} from "./observatory-types.js";

import {
  configureObservatoryHttpServer,
  type ObservatoryHttpTimeoutOptions,
} from "./http-server-hardening.js";

import {
  parseObservatoryResultsQuery,
} from "./observatory-results-query.js";

import {
  resolveObservatoryRateLimitConfig,
  type ObservatoryRateLimitConfigInput,
} from "./observatory-rate-limit-config.js";

import {
  createObservatoryMetrics,
} from "./observatory-metrics.js";

import {
  formatObservatoryPrometheusMetrics,
} from "./observatory-prometheus.js";

const MAX_BODY_BYTES = 64 * 1024;
const DEFAULT_SHUTDOWN_TIMEOUT_MS = 10_000;

export interface ObservatoryHttpServerOptions
  extends ObservatoryHttpTimeoutOptions {
  host?: string;
  port?: number;
  rateLimit?: ObservatoryRateLimitConfigInput;
  shutdownTimeoutMs?: number;
  logger?: ObservatoryLogger;
}

export interface ObservatoryHttpServer {
  server: Server;
  start(): Promise<AddressInfo>;
  stop(): Promise<void>;
}

function sendJson(
  response: ServerResponse,
  statusCode: number,
  payload: unknown,
): void {
  const body = JSON.stringify(payload);

  response.writeHead(statusCode, {
    ...OBSERVATORY_HTTP_SECURITY_HEADERS,
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });

  response.end(body);
}

function sendError(
  response: ServerResponse,
  statusCode: number,
  message: string,
): void {
  sendJson(response, statusCode, {
    error: { message },
  });
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "An unexpected server error occurred.";
}

function isClientValidationError(message: string): boolean {
  return (
    message.includes("required") ||
    message.includes("must") ||
    message.includes("cannot") ||
    message.includes("Invalid") ||
    message.includes("invalid") ||
    message.includes("between") ||
    message.includes("integer") ||
    message.includes("outside") ||
    message.includes("Unsupported scan option") ||
    message.includes("Unsupported results query parameter")
  );
}

function hasJsonContentType(
  request: IncomingMessage,
): boolean {
  const contentType = request.headers["content-type"];

  if (typeof contentType !== "string") {
    return false;
  }

  const mediaType = contentType
    .split(";", 1)[0]
    ?.trim()
    .toLowerCase();

  if (!mediaType) {
    return false;
  }

  return /^application\/(?:[a-z0-9!#$&^_.+-]+\+)?json$/.test(
    mediaType,
  );
}

function hasOversizedDeclaredBody(
  request: IncomingMessage,
): boolean {
  const contentLength = request.headers["content-length"];

  if (typeof contentLength !== "string") {
    return false;
  }

  if (!/^\d+$/.test(contentLength)) {
    return false;
  }

  const declaredBytes = Number(contentLength);

  return (
    Number.isSafeInteger(declaredBytes) &&
    declaredBytes > MAX_BODY_BYTES
  );
}

async function readJsonBody(
  request: IncomingMessage,
): Promise<unknown> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk)
      ? chunk
      : Buffer.from(chunk);

    totalBytes += buffer.length;

    if (totalBytes > MAX_BODY_BYTES) {
      throw new Error("Request body is too large.");
    }

    chunks.push(buffer);
  }

  if (chunks.length === 0) {
    throw new Error("Request body is required.");
  }

  const rawBody = Buffer.concat(chunks).toString("utf8");

  try {
    return JSON.parse(rawBody) as unknown;
  } catch {
    throw new Error("Request body must contain valid JSON.");
  }
}

function parseStartScanOptions(
  value: unknown,
): StartObservatoryScanOptions {
  return parseObservatoryScanRequest(value);
}

export function createObservatoryHttpServer(
  api: ObservatoryApi,
  options: ObservatoryHttpServerOptions = {},
): ObservatoryHttpServer {
  const host = options.host ?? "127.0.0.1";
  const port = options.port ?? 4318;

  if (
    !Number.isInteger(port) ||
    port < 0 ||
    port > 65535
  ) {
    throw new Error(
      "HTTP port must be between 0 and 65535.",
    );
  }

  if (
    host !== "127.0.0.1" &&
    host !== "::1" &&
    host !== "localhost"
  ) {
    throw new Error(
      "The unauthenticated Observatory server must bind to localhost.",
    );
  }

  const logger = options.logger ?? createObservatoryLogger();

  const rateLimitConfig =
    resolveObservatoryRateLimitConfig(options.rateLimit);

  const rateLimiter = new ObservatoryRateLimiter({
    maxEntries: rateLimitConfig.maxEntries,
  });

  // Each HTTP server owns its own metrics.
  // Do not move this outside createObservatoryHttpServer().
  const metrics = createObservatoryMetrics();

  let isShuttingDown = false;

  const shutdownTimeoutMs =
    options.shutdownTimeoutMs ??
    DEFAULT_SHUTDOWN_TIMEOUT_MS;

  if (
    !Number.isSafeInteger(shutdownTimeoutMs) ||
    shutdownTimeoutMs < 1 ||
    shutdownTimeoutMs > 120_000
  ) {
    throw new Error(
      "Shutdown timeout must be between 1 and 120000 milliseconds.",
    );
  }

  const server = createServer(
    async (request, response) => {
      // Start metrics tracking before processing the request.
      const completeMetricsRequest = metrics.beginRequest(
        request.method,
      );

      // --------------------------------------------------
      // Request correlation and access logging
      // --------------------------------------------------

      const requestContext = createObservatoryRequestContext(
        request.headers["x-request-id"],
      );

      const requestStartedAt = requestContext.startedAt;

      response.setHeader(
        "x-request-id",
        requestContext.requestId,
      );

      // Record the request only after its response finishes.
      // Consequently, the metrics endpoint does not count
      // its own request in the snapshot it returns.
      response.once("finish", () => {
        completeMetricsRequest(response.statusCode);

        logger.info("Observatory HTTP request completed", {
          requestId: requestContext.requestId,
          method: request.method ?? "UNKNOWN",
          path: request.url ?? "/",
          statusCode: response.statusCode,
          durationMs: Math.max(
            0,
            Date.now() - requestStartedAt,
          ),
        });
      });

      try {
        const requestUrl = new URL(
          request.url ?? "/",
          `http://${request.headers.host ?? "localhost"}`,
        );

        const pathname = requestUrl.pathname;

        // --------------------------------------------------
        // HTTP method policy
        // --------------------------------------------------

        const allowedMethods =
          getAllowedObservatoryMethods(pathname);

        if (
          allowedMethods !== null &&
          !allowedMethods.includes(
            (request.method ?? "").toUpperCase(),
          )
        ) {
          response.setHeader(
            "Allow",
            allowedMethods.join(", "),
          );

          sendError(
            response,
            405,
            "Method not allowed.",
          );

          return;
        }

        // --------------------------------------------------
        // Health: liveness
        // --------------------------------------------------

        if (pathname === "/health/live") {
          sendJson(response, 200, {
            status: "alive",
          });

          return;
        }

        // --------------------------------------------------
        // Health: readiness
        // --------------------------------------------------

        if (pathname === "/health/ready") {
          if (isShuttingDown) {
            sendJson(response, 503, {
              status: "not_ready",
              message: "Observatory is shutting down.",
            });

            return;
          }

          try {
            await api.getOverview();

            sendJson(response, 200, {
              status: "ready",
            });
          } catch {
            sendJson(response, 503, {
              status: "not_ready",
              message: "Observatory dependencies are not ready.",
            });
          }

          return;
        }

        // --------------------------------------------------
        // Health: operational metrics
        // --------------------------------------------------

        if (pathname === "/health/metrics") {
          // The current request is active, not completed.
          // Only requests whose finish handlers have already
          // run are included in totalRequests.
          sendJson(response, 200, metrics.snapshot());

          return;
        }
        // --------------------------------------------------
// Prometheus metrics export
// --------------------------------------------------

if (pathname === "/metrics") {
  const body = formatObservatoryPrometheusMetrics(
    metrics.snapshot(),
  );

  response.writeHead(200, {
    ...OBSERVATORY_HTTP_SECURITY_HEADERS,
    "content-type": "text/plain; version=0.0.4; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });

  response.end(body);
  return;
}

        // --------------------------------------------------
        // Reject application requests during shutdown
        // --------------------------------------------------

        if (isShuttingDown) {
          sendError(
            response,
            503,
            "Observatory is shutting down.",
          );

          return;
        }

        // --------------------------------------------------
        // API rate limiting
        // --------------------------------------------------

        if (pathname.startsWith("/api/observatory/")) {
          const method = (
            request.method ?? "GET"
          ).toUpperCase();

          const isWriteRequest = method === "POST";

          // Use the actual socket address.
          // Never trust X-Forwarded-For.
          let clientAddress =
            request.socket.remoteAddress ?? "unknown";

          if (clientAddress.startsWith("::ffff:")) {
            clientAddress = clientAddress.slice(7);
          }

          const limit = isWriteRequest
            ? rateLimitConfig.writeRequestsPerMinute
            : rateLimitConfig.readRequestsPerMinute;

          const decision = rateLimiter.consume(
            `${clientAddress}:${isWriteRequest ? "write" : "read"}`,
            limit,
            60_000,
          );

          response.setHeader(
            "RateLimit-Limit",
            String(limit),
          );

          response.setHeader(
            "RateLimit-Remaining",
            String(decision.remaining),
          );

          response.setHeader(
            "RateLimit-Reset",
            String(decision.retryAfterSeconds),
          );

          if (!decision.allowed) {
            response.setHeader(
              "Retry-After",
              String(decision.retryAfterSeconds),
            );

            sendError(
              response,
              429,
              "Too many requests. Please retry after the indicated delay.",
            );

            return;
          }
        }

        // --------------------------------------------------
        // Reject paths outside the Observatory API
        // --------------------------------------------------

        if (!pathname.startsWith("/api/observatory/")) {
          sendError(
            response,
            404,
            "Route not found.",
          );

          return;
        }

        // --------------------------------------------------
        // GET endpoints
        // --------------------------------------------------

        if (request.method === "GET") {
          if (pathname === "/api/observatory/overview") {
            sendJson(
              response,
              200,
              await api.getOverview(),
            );

            return;
          }

          if (pathname === "/api/observatory/snapshot") {
            sendJson(
              response,
              200,
              await api.getSnapshot(),
            );

            return;
          }

          if (pathname === "/api/observatory/history") {
            sendJson(
              response,
              200,
              await api.getHistory(),
            );

            return;
          }

          if (pathname === "/api/observatory/results") {
            const query =
              parseObservatoryResultsQuery(requestUrl);

            sendJson(
              response,
              200,
              await api.getResults(query),
            );

            return;
          }

          sendError(
            response,
            404,
            "Route not found.",
          );

          return;
        }

        // --------------------------------------------------
        // POST: start a scan
        // --------------------------------------------------

        if (
          request.method === "POST" &&
          pathname === "/api/observatory/scans"
        ) {
          if (!hasJsonContentType(request)) {
            sendError(
              response,
              415,
              "Content-Type must be application/json.",
            );

            return;
          }

          if (hasOversizedDeclaredBody(request)) {
            sendError(
              response,
              413,
              "Request body is too large.",
            );

            return;
          }

          const body = await readJsonBody(request);

          const scanOptions =
            parseStartScanOptions(body);

          const result = await api.startScan(scanOptions);

          sendJson(response, 200, result);

          return;
        }

        sendError(
          response,
          405,
          "Method not allowed.",
        );
      } catch (error: unknown) {
        const message = getErrorMessage(error);

        if (message === "Request body is too large.") {
          sendError(response, 413, message);
          return;
        }

        if (isClientValidationError(message)) {
          sendError(response, 400, message);
          return;
        }

        // Never expose internal exception details.
        sendError(
          response,
          500,
          "An unexpected server error occurred.",
        );
      }
    },
  );

  configureObservatoryHttpServer(server, options);

  return {
    server,

    // --------------------------------------------------
    // Start HTTP server
    // --------------------------------------------------

    start(): Promise<AddressInfo> {
      isShuttingDown = false;

      return new Promise<AddressInfo>((resolve, reject) => {
        const onError = (error: Error): void => {
          server.off("listening", onListening);
          reject(error);
        };

        const onListening = (): void => {
          server.off("error", onError);

          const address = server.address();

          if (!address || typeof address === "string") {
            reject(
              new Error(
                "Could not determine HTTP server address.",
              ),
            );

            return;
          }

          resolve(address);
        };

        server.once("error", onError);
        server.once("listening", onListening);

        server.listen(port, host);
      });
    },

    // --------------------------------------------------
    // Graceful shutdown
    // --------------------------------------------------

    async stop(): Promise<void> {
      if (!server.listening) {
        return;
      }

      isShuttingDown = true;

      await closeHttpServerGracefully(
        server,
        {
          timeoutMs: shutdownTimeoutMs,
        },
      );
    },
  };
}
