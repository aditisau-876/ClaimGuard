
import * as path from "node:path";
import type { WatchTarget } from "./types.js";

export interface WatcherRuntimeConfig {
  horizonUrl: string;
  snapshotPath: string;
  queueFilePath: string;
  apiPort: number;
  operatorToken: string;
  intervalMs: number;
  targets: WatchTarget[];
  webhookUrl: string;
  webhookSecret: string;
}

function required(
  env: NodeJS.ProcessEnv,
  name: string,
): string {
  const value = env[name]?.trim();

  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

function positiveInteger(
  value: string | undefined,
  fallback: number,
  name: string,
  minimum = 1,
  maximum = Number.MAX_SAFE_INTEGER,
): number {
  if (value === undefined || value.trim() === "") {
    return fallback;
  }

  const parsed = Number(value);

  if (
    !Number.isSafeInteger(parsed) ||
    parsed < minimum ||
    parsed > maximum
  ) {
    throw new Error(
      `${name} must be an integer between ${minimum} and ${maximum}.`,
    );
  }

  return parsed;
}

function parseTargets(value: string): WatchTarget[] {
  let parsed: unknown;

  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error(
      "CLAIMGUARD_WATCHER_TARGETS must contain valid JSON.",
    );
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error(
      "CLAIMGUARD_WATCHER_TARGETS must be a non-empty JSON array.",
    );
  }

  const targets: WatchTarget[] = [];
  const seen = new Set<string>();

  for (const [index, item] of parsed.entries()) {
    if (
      typeof item !== "object" ||
      item === null ||
      Array.isArray(item)
    ) {
      throw new Error(
        `Watcher target at index ${index} must be an object.`,
      );
    }

    const record = item as Record<string, unknown>;

    if (
      typeof record.balanceId !== "string" ||
      record.balanceId.trim().length === 0
    ) {
      throw new Error(
        `Watcher target at index ${index} requires a non-empty balanceId.`,
      );
    }

    const balanceId = record.balanceId.trim();

    if (seen.has(balanceId)) {
      throw new Error(`Duplicate watcher target: ${balanceId}`);
    }

    seen.add(balanceId);

    if (
      record.label !== undefined &&
      typeof record.label !== "string"
    ) {
      throw new Error(
        `Watcher target ${balanceId} has an invalid label.`,
      );
    }

    if (
      record.createdAt !== undefined &&
      (
        typeof record.createdAt !== "string" ||
        !Number.isFinite(Date.parse(record.createdAt))
      )
    ) {
      throw new Error(
        `Watcher target ${balanceId} has an invalid createdAt timestamp.`,
      );
    }

    if (
      record.alertBeforeSeconds !== undefined &&
      (
        typeof record.alertBeforeSeconds !== "number" ||
        !Number.isSafeInteger(record.alertBeforeSeconds) ||
        record.alertBeforeSeconds < 0
      )
    ) {
      throw new Error(
        `Watcher target ${balanceId} has an invalid alertBeforeSeconds value.`,
      );
    }

    targets.push({
      balanceId,
      ...(typeof record.label === "string"
        ? { label: record.label }
        : {}),
      ...(typeof record.createdAt === "string"
        ? { createdAt: record.createdAt }
        : {}),
      ...(typeof record.alertBeforeSeconds === "number"
        ? { alertBeforeSeconds: record.alertBeforeSeconds }
        : {}),
    });
  }

  return targets;
}

export function parseWatcherRuntimeConfig(
  env: NodeJS.ProcessEnv,
): WatcherRuntimeConfig {
  const operatorToken = required(
    env,
    "CLAIMGUARD_WATCHER_OPERATOR_TOKEN",
  );

  if (operatorToken.length < 32) {
    throw new Error(
      "CLAIMGUARD_WATCHER_OPERATOR_TOKEN must contain at least 32 characters.",
    );
  }

  const webhookUrl = required(
    env,
    "CLAIMGUARD_WATCHER_WEBHOOK_URL",
  );

  const webhookSecret = required(
    env,
    "CLAIMGUARD_WATCHER_WEBHOOK_SECRET",
  );

  if (webhookSecret.length < 32) {
    throw new Error(
      "CLAIMGUARD_WATCHER_WEBHOOK_SECRET must contain at least 32 characters.",
    );
  }

  const horizonUrl =
    env.CLAIMGUARD_HORIZON_URL?.trim() ||
    "https://horizon.stellar.org";

  const parsedHorizonUrl = new URL(horizonUrl);

  if (
    parsedHorizonUrl.protocol !== "https:" &&
    parsedHorizonUrl.hostname !== "localhost" &&
    parsedHorizonUrl.hostname !== "127.0.0.1"
  ) {
    throw new Error(
      "CLAIMGUARD_HORIZON_URL must use HTTPS, except for localhost development.",
    );
  }

  const apiPort = positiveInteger(
    env.CLAIMGUARD_WATCHER_API_PORT,
    4320,
    "CLAIMGUARD_WATCHER_API_PORT",
    1,
    65535,
  );

  const intervalMs = positiveInteger(
    env.CLAIMGUARD_WATCHER_INTERVAL_MS,
    60_000,
    "CLAIMGUARD_WATCHER_INTERVAL_MS",
    1_000,
  );

  const targets = parseTargets(
    required(env, "CLAIMGUARD_WATCHER_TARGETS"),
  );

  const snapshotPath = path.resolve(
    env.CLAIMGUARD_WATCHER_SNAPSHOT_PATH?.trim() ||
      "data/watcher-snapshot.json",
  );

  const queueFilePath = path.resolve(
    env.CLAIMGUARD_WATCHER_QUEUE_PATH?.trim() ||
      "data/watcher-delivery-queue.json",
  );

  return {
    horizonUrl,
    snapshotPath,
    queueFilePath,
    apiPort,
    operatorToken,
    intervalMs,
    targets,
    webhookUrl,
    webhookSecret,
  };
}
