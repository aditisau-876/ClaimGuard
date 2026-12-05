
import "dotenv/config";

export { createClaimGuardApiServer } from "./server.js";

import { createClaimGuardApiServer } from "./server.js";
export { claimGuardOpenApi } from "./openapi.js";
export { handleOpenApiRequest } from "./openapi-http.js";
export {
  ClaimGuardApiClient,
  ClaimGuardApiError,
} from "./client.js";

export type {
  ClaimGuardApiClientOptions,
  ClaimGuardNetwork,
  AnalyzeTransactionRequest,
  LiveChecksRequest,
  ClaimGuardApiErrorDetails,
} from "./client.js";

async function main(): Promise<void> {
  const rawPort = process.env.CLAIMGUARD_API_PORT ?? "4330";
  const port = Number(rawPort);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(
      "CLAIMGUARD_API_PORT must be between 1 and 65535.",
    );
  }

  const api = createClaimGuardApiServer({
    host: "127.0.0.1",
    port,
  });

  const address = await api.start();

  process.stdout.write(
    [
      "",
      "ClaimGuard API",
      "--------------",
      `Local API: http://127.0.0.1:${address.port}`,
      "Transaction Inspector: enabled",
      "Safe Balance Builder: enabled",
      "JSON and Markdown reports: enabled",
      "Signing and submission: disabled",
      "Status: running",
      "",
    ].join("\n"),
  );

  let stopping = false;

  async function shutdown(signal: string): Promise<void> {
    if (stopping) return;
    stopping = true;

    process.stdout.write(
      `\nReceived ${signal}. Stopping ClaimGuard API...\n`,
    );

    await api.stop();
    process.stdout.write("ClaimGuard API stopped.\n");
  }

  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });

  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
}

main().catch((error: unknown) => {
  process.stderr.write(
    `Could not start ClaimGuard API: ${
      error instanceof Error
        ? error.stack ?? error.message
        : String(error)
    }\n`,
  );

  process.exitCode = 1;
});
