import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";

import type { AddressInfo } from "node:net";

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
  createJsonReport,
  createMarkdownReport,
} from "@claimguard/report";

import type { Predicate } from "@claimguard/shared";

import { createRateLimiter } from "./rate-limiter.js";
import { handleLiveChecks } from "./live-checks.js";
import { handleOpenApiRequest } from "./openapi-http.js";
// -----------------------------------------------------------------------------
// Types and configuration
// -----------------------------------------------------------------------------

export interface ClaimGuardApiOptions {
  host?: string;
  port?: number;
}

export interface ClaimGuardApiServer {
  server: Server;
  start(): Promise<AddressInfo>;
  stop(): Promise<void>;
}

const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 4330;

const MAX_BODY_BYTES = 1024 * 1024;
const MAX_PREDICATE_DEPTH = 32;

type UnknownRecord = Record<string, unknown>;

class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly statusCode = 400,
    readonly code = "INVALID_REQUEST",
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

// -----------------------------------------------------------------------------
// General helpers
// -----------------------------------------------------------------------------

function isRecord(value: unknown): value is UnknownRecord {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function sendJson(
  response: ServerResponse,
  statusCode: number,
  payload: unknown,
): void {
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  });

  response.end(
    JSON.stringify(
      payload,
      (_key, value: unknown) =>
        typeof value === "bigint" ? value.toString() : value,
    ),
  );
}

function sendError(
  response: ServerResponse,
  statusCode: number,
  message: string,
  code: string,
): void {
  sendJson(response, statusCode, {
    success: false,
    error: {
      code,
      message,
    },
  });
}

function readString(
  value: unknown,
  field: string,
): string {
  if (
    typeof value !== "string" ||
    value.trim().length === 0
  ) {
    throw new ApiRequestError(
      `A valid "${field}" value is required.`,
    );
  }

  return value.trim();
}

function parseNetwork(
  value: unknown,
): "mainnet" | "testnet" {
  if (value !== "mainnet" && value !== "testnet") {
    throw new ApiRequestError(
      'Network must be either "mainnet" or "testnet".',
    );
  }

  return value;
}

// -----------------------------------------------------------------------------
// JSON request body
// -----------------------------------------------------------------------------

async function readJsonBody(
  request: IncomingMessage,
): Promise<unknown> {
  const contentType = request.headers["content-type"] ?? "";

  if (
    !/^application\/json(?:\s*;|$)/i.test(contentType)
  ) {
    throw new ApiRequestError(
      "Content-Type must be application/json.",
      415,
      "UNSUPPORTED_MEDIA_TYPE",
    );
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk)
      ? chunk
      : Buffer.from(chunk);

    totalBytes += buffer.length;

    if (totalBytes > MAX_BODY_BYTES) {
      throw new ApiRequestError(
        "Request body exceeds the 1 MB limit.",
        413,
        "PAYLOAD_TOO_LARGE",
      );
    }

    chunks.push(buffer);
  }

  if (chunks.length === 0) {
    throw new ApiRequestError(
      "A JSON request body is required.",
    );
  }

  const rawBody = Buffer.concat(chunks).toString("utf8");

  try {
    return JSON.parse(rawBody) as unknown;
  } catch {
    throw new ApiRequestError(
      "Request body must contain valid JSON.",
    );
  }
}

// -----------------------------------------------------------------------------
// Predicate parsing
// -----------------------------------------------------------------------------

function parseBigIntValue(
  value: unknown,
  field: string,
): bigint {
  if (
    typeof value === "number" &&
    !Number.isSafeInteger(value)
  ) {
    throw new ApiRequestError(
      `${field} must be a safe integer or integer string.`,
    );
  }

  if (
    typeof value !== "string" &&
    typeof value !== "number"
  ) {
    throw new ApiRequestError(
      `${field} must be an integer or integer string.`,
    );
  }

  if (!/^\d+$/.test(String(value))) {
    throw new ApiRequestError(
      `${field} must be a non-negative integer.`,
    );
  }

  return BigInt(value);
}

function parsePredicate(
  value: unknown,
  depth = 0,
): Predicate {
  if (depth > MAX_PREDICATE_DEPTH) {
    throw new ApiRequestError(
      `Predicate nesting cannot exceed ${MAX_PREDICATE_DEPTH} levels.`,
    );
  }

  if (
    !isRecord(value) ||
    typeof value.kind !== "string"
  ) {
    throw new ApiRequestError(
      "Each claimant requires a valid predicate.",
    );
  }

  switch (value.kind) {
    case "unconditional": {
      return {
        kind: "unconditional",
      };
    }

    case "beforeAbsolute": {
      return {
        kind: "beforeAbsolute",
        timestamp: parseBigIntValue(
          value.timestamp,
          "Predicate timestamp",
        ),
      };
    }

    case "beforeRelative": {
      return {
        kind: "beforeRelative",
        seconds: parseBigIntValue(
          value.seconds,
          "Predicate duration",
        ),
      };
    }

    case "not": {
      return {
        kind: "not",
        predicate: parsePredicate(
          value.predicate,
          depth + 1,
        ),
      };
    }

    case "and":
    case "or": {
      if (
        !Array.isArray(value.predicates) ||
        value.predicates.length < 2
      ) {
        throw new ApiRequestError(
          `Predicate "${value.kind}" requires at least two child predicates.`,
        );
      }

      return {
        kind: value.kind,
        predicates: value.predicates.map((item) =>
          parsePredicate(item, depth + 1),
        ),
      };
    }

    default: {
      throw new ApiRequestError(
        `Unsupported predicate kind: ${value.kind}`,
      );
    }
  }
}

// -----------------------------------------------------------------------------
// Safe Balance Builder input validation
// -----------------------------------------------------------------------------

function parseBuilderInput(
  value: unknown,
): SafeBalanceBuilderInput {
  if (!isRecord(value)) {
    throw new ApiRequestError(
      "Builder input must be a JSON object.",
    );
  }

  const network = parseNetwork(value.network);

  const sourceAccount = readString(
    value.sourceAccount,
    "sourceAccount",
  );

  const sequenceNumber = readString(
    String(value.sequenceNumber ?? ""),
    "sequenceNumber",
  );

  const amount = readString(
    value.amount,
    "amount",
  );

  if (!isRecord(value.asset)) {
    throw new ApiRequestError(
      "The asset field must be an object.",
    );
  }

  const assetCode = readString(
    value.asset.code,
    "asset.code",
  );

  const issuer =
    value.asset.issuer === undefined
      ? undefined
      : readString(
          value.asset.issuer,
          "asset.issuer",
        );

  if (
    !Array.isArray(value.claimants) ||
    value.claimants.length === 0
  ) {
    throw new ApiRequestError(
      "At least one claimant is required.",
    );
  }

  const claimants = value.claimants.map(
    (item, index) => {
      if (!isRecord(item)) {
        throw new ApiRequestError(
          `Invalid claimant at position ${index}.`,
        );
      }

      return {
        destination: readString(
          item.destination,
          `claimants[${index}].destination`,
        ),
        predicate: parsePredicate(item.predicate),
      };
    },
  );

  if (
    value.fee !== undefined &&
    typeof value.fee !== "string"
  ) {
    throw new ApiRequestError(
      "Transaction fee must be a string.",
    );
  }

  if (
    value.timeoutSeconds !== undefined &&
    (
      typeof value.timeoutSeconds !== "number" ||
      !Number.isSafeInteger(value.timeoutSeconds) ||
      value.timeoutSeconds < 0
    )
  ) {
    throw new ApiRequestError(
      "timeoutSeconds must be a non-negative safe integer.",
    );
  }

  return {
    network,
    sourceAccount,
    sequenceNumber,
    amount,

    asset: {
      code: assetCode,
      ...(issuer !== undefined ? { issuer } : {}),
    },

    claimants,

    ...(typeof value.fee === "string"
      ? { fee: value.fee }
      : {}),

    ...(typeof value.timeoutSeconds === "number"
      ? { timeoutSeconds: value.timeoutSeconds }
      : {}),
  };
}

// -----------------------------------------------------------------------------
// Transaction Inspector
// -----------------------------------------------------------------------------

async function handleInspector(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const body = await readJsonBody(request);

  if (!isRecord(body)) {
    throw new ApiRequestError(
      "Inspector input must be a JSON object.",
    );
  }

  const network = parseNetwork(body.network);

  const xdr = readString(
    body.xdr,
    "xdr",
  );

  const decoded = decodeTransactionXdr(
    xdr,
    network,
  );

  if (!decoded.success) {
    sendError(
      response,
      422,
      decoded.error,
      decoded.code,
    );

    return;
  }

  const transaction = decoded.transaction;

  const parsed = parseClaimableBalanceOperations(
    transaction.operations.map(
      (operation) => operation.raw,
    ),
    transaction.sourceAccount,
  );

  const analysis = analyzeClaimGuard(
    parsed.operations,
    {
      network,
    },
  );

  const jsonReport = createJsonReport(analysis);
  const markdownReport = createMarkdownReport(analysis);

  sendJson(response, 200, {
    success: true,

    transaction: {
      network: transaction.network,
      envelopeType: transaction.envelopeType,
      sourceAccount: transaction.sourceAccount,
      operationCount: transaction.operationCount,

      operations: transaction.operations.map(
        (operation) => ({
          index: operation.index,
          type: operation.type,
        }),
      ),
    },

    parsed: {
      totalOperations: parsed.totalOperations,
      claimableBalanceOperations:
        parsed.claimableBalanceOperations,
      successfullyParsed: parsed.operations.length,
      operations: parsed.operations,
      errors: parsed.errors,
    },

    analysis,

    reports: {
      json: jsonReport,
      markdown: markdownReport,
    },

    limitations: [
      "Static analysis cannot predict whether a recipient will actually claim a balance.",
      "Live account, trustline, issuer, and reserve checks are separate from this static analysis.",
      "ClaimGuard does not sign or submit transactions.",
    ],
  });
}

// -----------------------------------------------------------------------------
// Safe Balance Builder
// -----------------------------------------------------------------------------

async function handleBuilder(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const body = await readJsonBody(request);

  const input = parseBuilderInput(body);

  let result: ReturnType<typeof buildSafeClaimableBalance>;

  try {
    result = buildSafeClaimableBalance(input);
  } catch (error: unknown) {
    sendError(
      response,
      422,
      error instanceof Error
        ? error.message
        : "The builder could not create this transaction.",
      "BUILDER_VALIDATION_FAILED",
    );

    return;
  }

  const jsonReport = createJsonReport(result.analysis);

  const markdownReport = createMarkdownReport(result.analysis);

  sendJson(response, 200, {
    success: true,

    network: result.network,
    sourceAccount: result.sourceAccount,
    sequenceNumber: result.sequenceNumber,
    operationCount: result.operationCount,

    transactionXdr: result.transactionXdr,

    reviewRequired: result.reviewRequired,
    blockingFindings: result.blockingFindings,
    warningFindings: result.warningFindings,

    generatedAt: result.generatedAt,

    analysis: result.analysis,

    reports: {
      json: jsonReport,
      markdown: markdownReport,
    },

    signingNotice:
      "This transaction is unsigned. Review it and sign it using your own trusted wallet. ClaimGuard never receives your secret key.",
  });
}

// -----------------------------------------------------------------------------
// API server
// -----------------------------------------------------------------------------

export function createClaimGuardApiServer(
  options: ClaimGuardApiOptions = {},
): ClaimGuardApiServer {
  const host = options.host ?? DEFAULT_HOST;
  const port = options.port ?? DEFAULT_PORT;

  if (
    host !== "127.0.0.1" &&
    host !== "::1" &&
    host !== "localhost"
  ) {
    throw new Error(
      "ClaimGuard API must bind to localhost.",
    );
  }

  if (
    !Number.isInteger(port) ||
    port < 0 ||
    port > 65535
  ) {
    throw new Error(
      "API port must be between 0 and 65535.",
    );
  }

  // Separate read and write limits.
  const readRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 120,
    maxEntries: 5_000,
  });

  const writeRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 60,
    maxEntries: 5_000,
  });

  const server = createServer(
    async (
      request: IncomingMessage,
      response: ServerResponse,
    ): Promise<void> => {
      try {
        const url = new URL(
          request.url ?? "/",
          "http://127.0.0.1",
        );
        if (handleOpenApiRequest(request, response)) {
  return;
}

        // Health endpoint is deliberately excluded from rate limiting.
        if (
          request.method === "GET" &&
          url.pathname === "/health"
        ) {
          sendJson(response, 200, {
            status: "ok",
            service: "claimguard-api",
            version: "0.1.0",
          });

          return;
        }

        // ---------------------------------------------------------------------
        // API rate limiting
        // ---------------------------------------------------------------------

        if (url.pathname.startsWith("/api/")) {
          // Do not trust X-Forwarded-For. This API binds to localhost.
          const remoteAddress =
            request.socket.remoteAddress ?? "unknown";

          const clientAddress = remoteAddress.replace(
            /^::ffff:/,
            "",
          );

          const isWriteRequest = request.method !== "GET";

          const limiter = isWriteRequest
            ? writeRateLimiter
            : readRateLimiter;

          const rateLimit = limiter.check(
            `${isWriteRequest ? "write" : "read"}:${clientAddress}`,
          );

          response.setHeader(
            "X-RateLimit-Limit",
            String(rateLimit.limit),
          );

          response.setHeader(
            "X-RateLimit-Remaining",
            String(rateLimit.remaining),
          );

          response.setHeader(
            "X-RateLimit-Reset",
            String(Math.ceil(rateLimit.resetAt / 1000)),
          );

          if (!rateLimit.allowed) {
            response.setHeader(
              "Retry-After",
              String(rateLimit.retryAfterSeconds),
            );

            sendError(
              response,
              429,
              "Too many requests. Please wait before trying again.",
              "RATE_LIMIT_EXCEEDED",
            );

            return;
          }
        }

        // All POST endpoints require JSON.
        if (request.method === "POST") {
          const contentType =
            request.headers["content-type"] ?? "";

          if (
            !/^application\/json(?:\s*;|$)/i.test(contentType)
          ) {
            sendError(
              response,
              415,
              "Requests must use Content-Type: application/json.",
              "UNSUPPORTED_MEDIA_TYPE",
            );

            return;
          }
        }

        // ---------------------------------------------------------------------
        // Transaction Inspector endpoint
        // ---------------------------------------------------------------------

        if (
          request.method === "POST" &&
          url.pathname === "/api/inspector/analyze"
        ) {
          await handleInspector(
            request,
            response,
          );

          return;
        }

        // ---------------------------------------------------------------------
        // Safe Balance Builder endpoint
        // ---------------------------------------------------------------------

        if (
          request.method === "POST" &&
          url.pathname === "/api/builder/build"
        ) {
          await handleBuilder(
            request,
            response,
          );

          return;
        }

        // ---------------------------------------------------------------------
        // Live Stellar Horizon Preflight Checks
        // ---------------------------------------------------------------------

        if (
          request.method === "POST" &&
          url.pathname === "/api/live-checks"
        ) {
          await handleLiveChecks(
            request,
            response,
          );

          return;
        }

        // Unknown route
        sendError(
          response,
          404,
          "API route not found.",
          "NOT_FOUND",
        );
      } catch (error: unknown) {
        if (response.headersSent || response.destroyed) {
          response.destroy();
          return;
        }

        if (error instanceof ApiRequestError) {
          sendError(
            response,
            error.statusCode,
            error.message,
            error.code,
          );

          return;
        }

        // Unexpected exceptions are server failures, not client mistakes.
        sendError(
          response,
          500,
          "An internal API error occurred.",
          "INTERNAL_SERVER_ERROR",
        );
      }
    },
  );

  return {
    server,

    start(): Promise<AddressInfo> {
      return new Promise<AddressInfo>(
        (resolve, reject) => {
          const onError = (error: Error): void => {
            server.off("listening", onListening);
            reject(error);
          };

          const onListening = (): void => {
            server.off("error", onError);

            const address = server.address();

            if (
              !address ||
              typeof address === "string"
            ) {
              reject(
                new Error(
                  "Could not determine API server address.",
                ),
              );

              return;
            }

            resolve(address);
          };

          server.once("error", onError);
          server.once("listening", onListening);

          server.listen(port, host);
        },
      );
    },

    stop(): Promise<void> {
      return new Promise<void>(
        (resolve, reject) => {
          if (!server.listening) {
            resolve();
            return;
          }

          server.close((error?: Error) => {
            if (error) {
              reject(error);
              return;
            }

            resolve();
          });
        },
      );
    },
  };
}