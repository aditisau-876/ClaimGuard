
import type {
  IncomingMessage,
  ServerResponse,
} from "node:http";

import {
  decodeTransactionXdr,
  parseClaimableBalanceOperations,
} from "@claimguard/core";

import {
  HorizonClient,
  runLiveChecks,
} from "@claimguard/horizon";

interface RequestBody {
  network?: unknown;
  xdr?: unknown;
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
  });

  response.end(
    JSON.stringify(payload, (_key, value: unknown) =>
      typeof value === "bigint" ? value.toString() : value,
    ),
  );
}

function sendError(
  response: ServerResponse,
  statusCode: number,
  code: string,
  message: string,
): void {
  sendJson(response, statusCode, {
    success: false,
    error: { code, message },
  });
}

async function readBody(
  request: IncomingMessage,
): Promise<RequestBody> {
  const chunks: Buffer[] = [];
  let size = 0;

  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk)
      ? chunk
      : Buffer.from(chunk);

    size += buffer.length;

    if (size > 1024 * 1024) {
      throw new Error("Request body exceeds the 1 MB limit.");
    }

    chunks.push(buffer);
  }

  if (chunks.length === 0) {
    throw new Error("A JSON request body is required.");
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(
      Buffer.concat(chunks).toString("utf8"),
    ) as unknown;
  } catch {
    throw new Error("Request body must contain valid JSON.");
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    Array.isArray(parsed)
  ) {
    throw new Error("Request body must be a JSON object.");
  }

  return parsed as RequestBody;
}

export async function handleLiveChecks(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  let body: RequestBody;

  try {
    body = await readBody(request);
  } catch (error) {
    sendError(
      response,
      400,
      "INVALID_REQUEST",
      error instanceof Error ? error.message : "Invalid request.",
    );
    return;
  }

  if (body.network !== "mainnet" && body.network !== "testnet") {
    sendError(
      response,
      400,
      "INVALID_NETWORK",
      'Network must be either "mainnet" or "testnet".',
    );
    return;
  }

  if (
    typeof body.xdr !== "string" ||
    body.xdr.trim().length === 0
  ) {
    sendError(
      response,
      400,
      "INVALID_XDR",
      "A transaction XDR is required.",
    );
    return;
  }

  const network = body.network;
  const xdr = body.xdr.trim();

  const decoded = decodeTransactionXdr(xdr, network);

  if (!decoded.success) {
    sendError(
      response,
      422,
      decoded.code,
      decoded.error,
    );
    return;
  }

  const transaction = decoded.transaction;

  const parsed = parseClaimableBalanceOperations(
    transaction.operations.map((operation) => operation.raw),
    transaction.sourceAccount,
  );

  if (parsed.operations.length === 0) {
    sendError(
      response,
      422,
      "NO_CLAIMABLE_BALANCE_OPERATIONS",
      "No supported claimable-balance operations were found in this transaction.",
    );
    return;
  }

  try {
    const client = new HorizonClient({ network });

    const liveChecks = await runLiveChecks({
      client,
      operations: parsed.operations,
    });

    sendJson(response, 200, {
      success: true,
      network,
      checkedAt: liveChecks.checkedAt,

      transaction: {
        sourceAccount: transaction.sourceAccount,
        operationCount: transaction.operationCount,
      },

      parsed: {
        totalOperations: parsed.totalOperations,
        claimableBalanceOperations:
          parsed.claimableBalanceOperations,
        successfullyParsed: parsed.operations.length,
        errors: parsed.errors,
      },

      liveChecks,

      limitations: [
        "Live checks are a snapshot of Horizon data at the time shown.",
        "A successful preflight does not guarantee that a future transaction will succeed.",
        "Issuer controls and trustline authorization may change after this check.",
        "ClaimGuard does not sign or submit transactions.",
      ],
    });
  } catch (error) {
    sendError(
      response,
      502,
      "LIVE_CHECK_FAILED",
      error instanceof Error
        ? error.message
        : "The live Horizon check failed.",
    );
  }
}
