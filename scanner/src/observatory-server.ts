import "dotenv/config";

import * as path from "node:path";

import {
  FileObservatoryStore,
} from "./observatory-store.js";

import {
  ObservatoryService,
} from "./observatory-service.js";

import {
  createObservatoryApi,
} from "./observatory-api.js";

import {
  createObservatoryHttpServer,
} from "./observatory-http-server.js";

import {
  parseObservatoryPort,
} from "./observatory-config.js";

const port = parseObservatoryPort(process.env);

const dataDirectory = path.resolve(
  process.env.CLAIMGUARD_DATA_DIR ?? "data",
);

const snapshotPath = path.join(
  dataDirectory,
  "observatory.json",
);

const store = new FileObservatoryStore(snapshotPath);
const service = new ObservatoryService(store);
const api = createObservatoryApi(service);

const httpServer = createObservatoryHttpServer(api, {
  host: "127.0.0.1",
  port,
});

const address = await httpServer.start();

process.stdout.write(
  [
    "",
    "ClaimGuard Risk Observatory API",
    "--------------------------------",
    `Address: http://127.0.0.1:${address.port}`,
    `Snapshot: ${snapshotPath}`,
    "Status: running",
    "",
  ].join("\n"),
);

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;

  process.stdout.write(
    `\nReceived ${signal}. Stopping Observatory API...\n`,
  );

  try {
    await httpServer.stop();

    process.stdout.write(
      "Observatory API stopped successfully.\n",
    );
  } catch (error: unknown) {
    process.stderr.write(
      `Could not stop the API cleanly: ${
        error instanceof Error
          ? error.message
          : String(error)
      }\n`,
    );

    process.exitCode = 1;
  }
}

process.once("SIGINT", () => {
  void shutdown("SIGINT");
});

process.once("SIGTERM", () => {
  void shutdown("SIGTERM");
});
