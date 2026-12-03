
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";

import type { AddressInfo } from "node:net";

import type {
  ObservatoryApi,
} from "./observatory-api.js";

import type {
  ScanResultQuery,
} from "./result-store.js";

import type {
  StartObservatoryScanOptions,
} from "./observatory-types.js";

const MAX_BODY_BYTES = 64 * 1024;

const VALID_SEVERITIES = new Set([
  "critical",
  "high",
  "medium",
  "low",
  "info",
]);

export interface ObservatoryHttpServerOptions {
  host?: string;
  port?: number;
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
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });

  response.end(body);
}

function sendError(
  response: ServerResponse,
  statusCode: number,
  message: string,
): void {
  sendJson(response, statusCode, {
    error: {
      message,
    },
  });
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "An unexpected server error occurred.";
}

function parsePositiveInteger(
  value: string | null,
  fallback: number,
  maximum: number,
): number {
  if (value === null) {
    return fallback;
  }

  if (!/^\d+$/.test(value)) {
    throw new Error("Query pagination values must be integers.");
  }

  const parsed = Number(value);

  if (
    !Number.isSafeInteger(parsed) ||
    parsed < 1 ||
    parsed > maximum
  ) {
    throw new Error(
      `Query value must be between 1 and ${maximum}.`,
    );
  }

  return parsed;
}

function parseOffset(value: string | null): number {
  if (value === null) {
    return 0;
  }

  if (!/^\d+$/.test(value)) {
    throw new Error("Offset must be a non-negative integer.");
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed)) {
    throw new Error("Offset is outside the supported range.");
  }

  return parsed;
}

function parseResultsQuery(url: URL): ScanResultQuery {
  const severity = url.searchParams.get("severity");

  if (
    severity !== null &&
    !VALID_SEVERITIES.has(severity)
  ) {
    throw new Error("Invalid severity filter.");
  }

  const scanId = url.searchParams.get("scanId");
  const ruleId = url.searchParams.get("ruleId");

  if (scanId !== null && scanId.trim().length === 0) {
    throw new Error("scanId cannot be empty.");
  }

  if (ruleId !== null && ruleId.trim().length === 0) {
    throw new Error("ruleId cannot be empty.");
  }

  const query: ScanResultQuery = {
    limit: parsePositiveInteger(
      url.searchParams.get("limit"),
      100,
      1000,
    ),
    offset: parseOffset(
      url.searchParams.get("offset"),
    ),
  };

  if (scanId !== null) {
    query.scanId = scanId;
  }

  if (ruleId !== null) {
    query.ruleId = ruleId;
  }

  if (severity !== null) {
    query.severity = severity as NonNullable<
      ScanResultQuery["severity"]
    >;
  }

  return query;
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

function isObject(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function parseStartScanOptions(
  value: unknown,
): StartObservatoryScanOptions {
  if (!isObject(value)) {
    throw new Error("Scan options must be a JSON object.");
  }

  if (
    typeof value.checkpointPath !== "string" ||
    value.checkpointPath.trim().length === 0
  ) {
    throw new Error("checkpointPath is required.");
  }

  if (
    value.maxRecords !== undefined &&
    (
      typeof value.maxRecords !== "number" ||
      !Number.isSafeInteger(value.maxRecords) ||
      value.maxRecords < 1
    )
  ) {
    throw new Error("maxRecords must be a positive integer.");
  }

  if (
    value.pageLimit !== undefined &&
    (
      typeof value.pageLimit !== "number" ||
      !Number.isInteger(value.pageLimit) ||
      value.pageLimit < 1 ||
      value.pageLimit > 200
    )
  ) {
    throw new Error("pageLimit must be between 1 and 200.");
  }

  return value as unknown as StartObservatoryScanOptions;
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
    throw new Error("HTTP port must be between 0 and 65535.");
  }

  if (host !== "127.0.0.1" && host !== "::1" && host !== "localhost") {
    throw new Error(
      "The unauthenticated Observatory server must bind to localhost.",
    );
  }

  const server = createServer(
    async (request, response) => {
      try {
        const requestUrl = new URL(
          request.url ?? "/",
          `http://${request.headers.host ?? "localhost"}`,
        );

        const pathname = requestUrl.pathname;

        if (!pathname.startsWith("/api/observatory/")) {
          sendError(response, 404, "Route not found.");
          return;
        }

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
            const query = parseResultsQuery(requestUrl);

            sendJson(
              response,
              200,
              await api.getResults(query),
            );
            return;
          }

          sendError(response, 404, "Route not found.");
          return;
        }

        if (
          request.method === "POST" &&
          pathname === "/api/observatory/scans"
        ) {
          const body = await readJsonBody(request);
          const scanOptions = parseStartScanOptions(body);

          const result = await api.startScan(scanOptions);

          sendJson(response, 200, result);
          return;
        }

        sendError(response, 405, "Method not allowed.");
      } catch (error: unknown) {
        const message = getErrorMessage(error);

        if (message === "Request body is too large.") {
          sendError(response, 413, message);
          return;
        }

        if (
          message.includes("required") ||
          message.includes("must") ||
          message.includes("cannot") ||
          message.includes("Invalid") ||
          message.includes("between") ||
          message.includes("integer") ||
          message.includes("outside")
        ) {
          sendError(response, 400, message);
          return;
        }

        sendError(response, 500, message);
      }
    },
  );

  return {
    server,

    start() {
      return new Promise<AddressInfo>((resolve, reject) => {
        const onError = (error: Error) => {
          server.off("listening", onListening);
          reject(error);
        };

        const onListening = () => {
          server.off("error", onError);

          const address = server.address();

          if (!address || typeof address === "string") {
            reject(
              new Error("Could not determine HTTP server address."),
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

    stop() {
      return new Promise<void>((resolve, reject) => {
        if (!server.listening) {
          resolve();
          return;
        }

        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }

          resolve();
        });
      });
    },
  };
}
