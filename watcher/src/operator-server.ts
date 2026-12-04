
import { ClaimableBalanceWatcher } from "./watcher.js";
import { FileWatcherStore } from "./store.js";
import { HorizonWatchSource } from "./horizon-source.js";
import { WebhookAlertSink } from "./webhook-sink.js";
import { DurableAlertService } from "./durable-alert-service.js";
import { DurableScheduledWatcherService } from "./durable-scheduled-watcher.js";
import { createWatcherOperatorHttpServer } from "./operator-http-server.js";
import { parseWatcherRuntimeConfig } from "./runtime-config.js";

async function main(): Promise<void> {
  const config = parseWatcherRuntimeConfig(process.env);

  const watcher = new ClaimableBalanceWatcher(
    new FileWatcherStore(config.snapshotPath),
    new HorizonWatchSource(config.horizonUrl),
  );

  const webhookSink = new WebhookAlertSink({
    id: "claimguard-primary-webhook",
    url: config.webhookUrl,
    secret: config.webhookSecret,
  });

  const alertService = new DurableAlertService(
    webhookSink,
    {
      queueFilePath: config.queueFilePath,
      maxDeliveryCycles: 5,
      baseDelayMs: 5_000,
      maxDelayMs: 300_000,
    },
  );

  const scheduledWatcher = new DurableScheduledWatcherService(
    watcher,
    config.targets,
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
      `Configured targets: ${config.targets.length}`,
      `Snapshot file: ${config.snapshotPath}`,
      `Delivery queue: ${config.queueFilePath}`,
      "Webhook delivery: configured",
      "Status: running",
      "",
    ].join("\n"),
  );

  scheduledWatcher.start();

  let shuttingDown = false;

  async function shutdown(signal: string): Promise<void> {
    if (shuttingDown) {
      return;
    }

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
}

main().catch((error: unknown) => {
  process.stderr.write(
    `Could not start ClaimGuard Watcher: ${
      error instanceof Error
        ? error.stack ?? error.message
        : String(error)
    }\n`,
  );

  process.exitCode = 1;
});
