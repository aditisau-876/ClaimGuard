
import "dotenv/config";

import * as path from "node:path";
import { mkdir } from "node:fs/promises";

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
  resolveObservatoryRuntimeConfigFromEnvironment,
} from "./observatory-environment.js";

import {
  createObservatoryShutdownController,
  registerObservatoryShutdownSignals,
  type ObservatorySignalSource,
} from "./observatory-process-lifecycle.js";

import {
  createObservatoryLogger,
} from "./observatory-logger.js";

const logger = createObservatoryLogger();

async function main(): Promise<void> {
  const runtimeConfig =
    resolveObservatoryRuntimeConfigFromEnvironment();

  await mkdir(runtimeConfig.dataDirectory, {
    recursive: true,
  });

  const snapshotPath = path.join(
    runtimeConfig.dataDirectory,
    "observatory.json",
  );

  const store = new FileObservatoryStore(snapshotPath);

  const service = new ObservatoryService(store);

  const api = createObservatoryApi(service);

  const httpServer = createObservatoryHttpServer(api, {
    host: "127.0.0.1",
    port: runtimeConfig.port,
    shutdownTimeoutMs: runtimeConfig.shutdownTimeoutMs,
  });

  const address = await httpServer.start();

  logger.info("ClaimGuard Risk Observatory started", {
    host: address.address,
    port: address.port,
    snapshotPath,
    shutdownTimeoutMs: runtimeConfig.shutdownTimeoutMs,
  });

  const shutdownController =
    createObservatoryShutdownController({
      stop: () => httpServer.stop(),

      onMessage(message) {
        logger.info(message);
      },

      onError(error) {
        logger.error("Could not stop the Observatory API cleanly", {
          error,
        });
      },

      setExitCode(code) {
        process.exitCode = code;
      },
    });

  registerObservatoryShutdownSignals(
    shutdownController,
    process as unknown as ObservatorySignalSource,
  );
}

void main().catch((error: unknown) => {
  logger.error("Could not start the Observatory API", {
    error:
      error instanceof Error
        ? error
        : String(error),
  });

  process.exitCode = 1;
});
