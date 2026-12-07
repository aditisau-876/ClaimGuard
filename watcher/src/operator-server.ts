
import "dotenv/config";

import type { AlertSink } from "./alert-dispatcher.js";
import { ClaimableBalanceWatcher } from "./watcher.js";
import { FileWatcherStore } from "./store.js";
import { HorizonWatchSource } from "./horizon-source.js";
import { WebhookAlertSink } from "./webhook-sink.js";
import { DiscordWebhookAlertSink } from "./discord-webhook-sink.js";
import { DurableAlertService } from "./durable-alert-service.js";
import { DurableScheduledWatcherService } from "./durable-scheduled-watcher.js";
import { FileWatchTargetStore } from "./target-store.js";
import { createWatcherOperatorHttpServer } from "./operator-http-server.js";
import { parseWatcherRuntimeConfig } from "./runtime-config.js";
import { acquireProcessLock } from "./process-lock.js";

let releaseProcessLock: (() => Promise<void>) | undefined;

async function releaseLockSafely(): Promise<void> {
  const release = releaseProcessLock;
  releaseProcessLock = undefined;

  if (release) {
    await release();
  }
}

async function main(): Promise<void> {
  const config = parseWatcherRuntimeConfig(process.env);

  const processLock = await acquireProcessLock(
    `${config.snapshotPath}.operator`,
  );

  releaseProcessLock = () => processLock.release();

  const watcher = new ClaimableBalanceWatcher(
    new FileWatcherStore(config.snapshotPath),
    new HorizonWatchSource(config.horizonUrl),
  );

  let alertSink: AlertSink;

  if (config.webhookProvider === "discord") {
    alertSink = new DiscordWebhookAlertSink({
      id: "claimguard-discord",
      url: config.webhookUrl,
    });
  } else {
    if (!config.webhookSecret) {
      throw new Error(
        "A webhook secret is required for the generic webhook provider.",
      );
    }

    alertSink = new WebhookAlertSink({
      id: "claimguard-primary-webhook",
      url: config.webhookUrl,
      secret: config.webhookSecret,
    });
  }

  const alertService = new DurableAlertService(
    alertSink,
    {
      queueFilePath: config.queueFilePath,
      maxDeliveryCycles: 5,
      baseDelayMs: 5_000,
      maxDelayMs: 300_000,
    },
  );

  const targetStore = new FileWatchTargetStore(
    config.targetStorePath,
  );

  await targetStore.initialize(config.targets);

  const persistedTargets = await targetStore.getAll();

  const scheduledWatcher = new DurableScheduledWatcherService(
    watcher,
    persistedTargets,
    alertService,
    {
      intervalMs: config.intervalMs,
      runImmediately: true,
      onSchedulerError: (error: unknown) => {
        const message = error instanceof Error
          ? error.stack ?? error.message
          : String(error);

        process.stderr.write(
          `\n[ClaimGuard Watcher] Monitoring cycle failed:\n${message}\n`,
        );
      },
    },
  );

  await scheduledWatcher.initialize();

  const operatorServer = createWatcherOperatorHttpServer(
    alertService,
    scheduledWatcher,
    {
      host: "127.0.0.1",
      port: config.apiPort,
      operatorToken: config.operatorToken,
    },
    {
      targetStore,
      onTargetsChanged: (targets) => {
        scheduledWatcher.replaceTargets(targets);
      },
    },
  );

  const address = await operatorServer.start();

  process.stdout.write(
    [
      "",
      "ClaimGuard Balance Watcher",
      "--------------------------",
      `Operator API: http://127.0.0.1:${address.port}`,
      `Horizon: ${config.horizonUrl}`,
      `Monitoring interval: ${config.intervalMs} ms`,
      `Configured targets: ${persistedTargets.length}`,
      `Snapshot file: ${config.snapshotPath}`,
      `Delivery queue: ${config.queueFilePath}`,
      `Target registry: ${config.targetStorePath}`,
      `Webhook provider: ${config.webhookProvider}`,
      "Durable delivery queue: enabled",
      "Persistent target registry: enabled",
      "Single-instance protection: enabled",
      "Status: running",
      "",
    ].join("\n"),
  );

  scheduledWatcher.start();

  let shuttingDown = false;

  async function shutdown(signal: string): Promise<void> {
    if (shuttingDown) return;

    shuttingDown = true;

    process.stdout.write(
      `\nReceived ${signal}. Stopping ClaimGuard Watcher...\n`,
    );

    try {
      await scheduledWatcher.stop();
      await operatorServer.stop();

      process.stdout.write(
        "ClaimGuard Watcher stopped successfully.\n",
      );
    } catch (error: unknown) {
      process.stderr.write(
        `Watcher shutdown failed: ${
          error instanceof Error ? error.message : String(error)
        }\n`,
      );

      process.exitCode = 1;
    } finally {
      try {
        await releaseLockSafely();
      } catch (error: unknown) {
        process.stderr.write(
          `Could not release Watcher process lock: ${
            error instanceof Error ? error.message : String(error)
          }\n`,
        );

        process.exitCode = 1;
      }
    }
  }

  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });

  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
}

main().catch(async (error: unknown) => {
  process.stderr.write(
    `Could not start ClaimGuard Watcher: ${
      error instanceof Error
        ? error.stack ?? error.message
        : String(error)
    }\n`,
  );

  try {
    await releaseLockSafely();
  } catch (releaseError: unknown) {
    process.stderr.write(
      `Could not release Watcher process lock: ${
        releaseError instanceof Error
          ? releaseError.message
          : String(releaseError)
      }\n`,
    );
  }

  process.exitCode = 1;
});
