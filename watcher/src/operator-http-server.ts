
import { timingSafeEqual } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";

import type { WatchTarget } from "./types.js";
import type { DurableAlertService } from "./durable-alert-service.js";
import type { DurableScheduledWatcherService } from "./durable-scheduled-watcher.js";

export interface WatcherOperatorHttpServerOptions {
  port?: number;
  host?: string;
  operatorToken: string;
}

export interface WatcherOperatorHttpServer {
  server: Server;
  start(): Promise<AddressInfo>;
  stop(): Promise<void>;
}

type AlertServicePort = Pick<
  DurableAlertService,
  "getQueueItems" | "getQueueStats" | "retryDeadDelivery"
>;

type ScheduledWatcherPort = Pick<
  DurableScheduledWatcherService,
  "status" | "runNow"
>;

interface WatchTargetStorePort {
  getAll(): Promise<WatchTarget[]>;
  add(target: unknown): Promise<WatchTarget[]>;
  remove(balanceId: string): Promise<WatchTarget[]>;
}

interface TargetManagementOptions {
  targetStore: WatchTargetStorePort;
  onTargetsChanged: (targets: WatchTarget[]) => void;
}

const DEFAULT_PORT = 4320;
const MAX_PAGE_SIZE = 200;
const MAX_REQUEST_BODY_BYTES = 16 * 1024;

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

  response.end(JSON.stringify(payload));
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

function isAuthorized(
  request: IncomingMessage,
  expectedToken: string,
): boolean {
  const authorization = request.headers.authorization;

  if (
    typeof authorization !== "string" ||
    !authorization.startsWith("Bearer ")
  ) {
    return false;
  }

  const suppliedToken = authorization.slice(7);

  if (suppliedToken.length === 0) return false;

  const supplied = Buffer.from(suppliedToken, "utf8");
  const expected = Buffer.from(expectedToken, "utf8");

  if (supplied.length !== expected.length) return false;

  return timingSafeEqual(supplied, expected);
}

function parsePositiveInteger(
  value: string | null,
  fallback: number,
  maximum: number,
): number {
  if (value === null) return fallback;

  if (!/^\d+$/.test(value)) {
    throw new Error("Pagination values must be positive integers.");
  }

  const parsed = Number(value);

  if (
    !Number.isSafeInteger(parsed) ||
    parsed < 1 ||
    parsed > maximum
  ) {
    throw new Error(
      `Pagination value must be between 1 and ${maximum}.`,
    );
  }

  return parsed;
}

function parseOffset(value: string | null): number {
  if (value === null) return 0;

  if (!/^\d+$/.test(value)) {
    throw new Error("Offset must be a non-negative integer.");
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed)) {
    throw new Error("Offset is outside the supported range.");
  }

  return parsed;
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

    if (totalBytes > MAX_REQUEST_BODY_BYTES) {
      throw new Error("Request body exceeds the 16 KB limit.");
    }

    chunks.push(buffer);
  }

  if (chunks.length === 0) {
    throw new Error("A JSON request body is required.");
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    throw new Error("Request body must contain valid JSON.");
  }
}

export function createWatcherOperatorHttpServer(
  alertService: AlertServicePort,
  scheduledWatcher: ScheduledWatcherPort,
  options: WatcherOperatorHttpServerOptions,
  targetManagement?: TargetManagementOptions,
): WatcherOperatorHttpServer {
  const host = options.host ?? "127.0.0.1";
  const port = options.port ?? DEFAULT_PORT;
  const operatorToken = options.operatorToken;

  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error("HTTP port must be between 0 and 65535.");
  }

  if (
    host !== "127.0.0.1" &&
    host !== "::1" &&
    host !== "localhost"
  ) {
    throw new Error(
      "The Watcher Operator API must bind to localhost.",
    );
  }

  if (
    typeof operatorToken !== "string" ||
    operatorToken.length < 32
  ) {
    throw new Error(
      "operatorToken must contain at least 32 characters.",
    );
  }

  const server = createServer(async (request, response) => {
    try {
      const requestUrl = new URL(
        request.url ?? "/",
        "http://127.0.0.1",
      );

      const pathname = requestUrl.pathname;

      if (!pathname.startsWith("/api/watcher/")) {
        sendError(response, 404, "Route not found.");
        return;
      }

      if (!isAuthorized(request, operatorToken)) {
        response.setHeader("www-authenticate", "Bearer");
        sendError(response, 401, "Unauthorized.");
        return;
      }

      if (
        request.method === "GET" &&
        pathname === "/api/watcher/status"
      ) {
        sendJson(response, 200, {
          status: scheduledWatcher.status,
        });
        return;
      }

      if (
        request.method === "GET" &&
        pathname === "/api/watcher/targets"
      ) {
        if (!targetManagement) {
          sendError(response, 503, "Target management is not configured.");
          return;
        }

        const targets = await targetManagement.targetStore.getAll();

        sendJson(response, 200, {
          total: targets.length,
          targets,
        });
        return;
      }

      if (
        request.method === "POST" &&
        pathname === "/api/watcher/targets"
      ) {
        if (!targetManagement) {
          sendError(response, 503, "Target management is not configured.");
          return;
        }

        const body = await readJsonBody(request);
        const targets = await targetManagement.targetStore.add(body);

        targetManagement.onTargetsChanged(targets);

        sendJson(response, 201, {
          message: "Watch target added successfully.",
          total: targets.length,
          targets,
        });
        return;
      }

      const targetMatch = pathname.match(
        /^\/api\/watcher\/targets\/([^/]+)$/,
      );

      if (
        request.method === "DELETE" &&
        targetMatch !== null
      ) {
        if (!targetManagement) {
          sendError(response, 503, "Target management is not configured.");
          return;
        }

        const encodedBalanceId = targetMatch[1];

        if (encodedBalanceId === undefined) {
          sendError(response, 400, "Balance ID is required.");
          return;
        }

        let balanceId: string;

        try {
          balanceId = decodeURIComponent(encodedBalanceId);
        } catch {
          sendError(response, 400, "Invalid balance ID.");
          return;
        }

        const targets = await targetManagement.targetStore.remove(
          balanceId,
        );

        targetManagement.onTargetsChanged(targets);

        sendJson(response, 200, {
          message: "Watch target removed successfully.",
          total: targets.length,
          targets,
        });
        return;
      }

      if (
        request.method === "GET" &&
        pathname === "/api/watcher/queue/stats"
      ) {
        const stats = await alertService.getQueueStats();

        sendJson(response, 200, { stats });
        return;
      }

      if (
        request.method === "GET" &&
        pathname === "/api/watcher/queue"
      ) {
        const limit = parsePositiveInteger(
          requestUrl.searchParams.get("limit"),
          50,
          MAX_PAGE_SIZE,
        );

        const offset = parseOffset(
          requestUrl.searchParams.get("offset"),
        );

        const status = requestUrl.searchParams.get("status");

        if (
          status !== null &&
          status !== "pending" &&
          status !== "delivered" &&
          status !== "dead"
        ) {
          sendError(response, 400, "Invalid queue status filter.");
          return;
        }

        const allItems = await alertService.getQueueItems();

        const filteredItems = status === null
          ? allItems
          : allItems.filter((item) => item.status === status);

        sendJson(response, 200, {
          total: filteredItems.length,
          limit,
          offset,
          items: filteredItems.slice(offset, offset + limit),
        });
        return;
      }

      if (
        request.method === "POST" &&
        pathname === "/api/watcher/run"
      ) {
        const result = await scheduledWatcher.runNow();

        if (result === null) {
          sendError(
            response,
            409,
            "The watcher cycle did not complete successfully.",
          );
          return;
        }

        sendJson(response, 200, { result });
        return;
      }

      const retryMatch = pathname.match(
        /^\/api\/watcher\/queue\/([^/]+)\/retry$/,
      );

      if (
        request.method === "POST" &&
        retryMatch !== null
      ) {
        const encodedId = retryMatch[1];

        if (encodedId === undefined) {
          sendError(response, 400, "Delivery ID is required.");
          return;
        }

        let deliveryId: string;

        try {
          deliveryId = decodeURIComponent(encodedId);
        } catch {
          sendError(response, 400, "Invalid delivery ID.");
          return;
        }

        if (
          deliveryId.length === 0 ||
          deliveryId.length > 128
        ) {
          sendError(response, 400, "Invalid delivery ID.");
          return;
        }

        const item = await alertService.retryDeadDelivery(deliveryId);

        sendJson(response, 200, { item });
        return;
      }

      sendError(response, 404, "Route not found.");
    } catch (error: unknown) {
      const message = getErrorMessage(error);

      if (
        message.includes("Pagination") ||
        message.includes("Offset") ||
        message.includes("Invalid queue status") ||
        message.includes("must be") ||
        message.includes("requires") ||
        message.includes("invalid") ||
        message.includes("already exists") ||
        message.includes("Duplicate") ||
        message.includes("exceeds the 16 KB") ||
        message.includes("JSON request body")
      ) {
        sendError(response, 400, message);
        return;
      }

      if (message.includes("not found")) {
        sendError(response, 404, message);
        return;
      }

      if (message.includes("not dead")) {
        sendError(response, 409, message);
        return;
      }

      sendError(response, 500, message);
    }
  });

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
              new Error(
                "Could not determine Watcher Operator API address.",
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
