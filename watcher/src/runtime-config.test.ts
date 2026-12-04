
import { describe, expect, it } from "vitest";
import { parseWatcherRuntimeConfig } from "./runtime-config.js";

const validEnvironment: NodeJS.ProcessEnv = {
  CLAIMGUARD_WATCHER_OPERATOR_TOKEN:
    "test-operator-token-with-at-least-32-characters",
  CLAIMGUARD_WATCHER_WEBHOOK_URL:
    "https://alerts.example.com/claimguard",
  CLAIMGUARD_WATCHER_WEBHOOK_SECRET:
    "test-webhook-secret-with-at-least-32-characters",
  CLAIMGUARD_WATCHER_TARGETS: JSON.stringify([
    {
      balanceId:
        "0000000000000000000000000000000000000000000000000000000000000001",
      label: "Production treasury",
      createdAt: "2026-01-01T00:00:00.000Z",
      alertBeforeSeconds: 86_400,
    },
  ]),
};

describe("parseWatcherRuntimeConfig", () => {
  it("parses a valid generic webhook configuration", () => {
    const config = parseWatcherRuntimeConfig(validEnvironment);

    expect(config.webhookProvider).toBe("generic");
    expect(config.webhookSecret).toBe(
      validEnvironment.CLAIMGUARD_WATCHER_WEBHOOK_SECRET,
    );
    expect(config.apiPort).toBe(4320);
    expect(config.intervalMs).toBe(60_000);
    expect(config.horizonUrl).toBe("https://horizon.stellar.org");
    expect(config.targets).toHaveLength(1);
    expect(config.targets[0]?.label).toBe("Production treasury");
    expect(config.targets[0]?.alertBeforeSeconds).toBe(86_400);
  });

  it("parses Discord configuration without requiring an HMAC secret", () => {
    const env: NodeJS.ProcessEnv = {
      ...validEnvironment,
      CLAIMGUARD_WATCHER_WEBHOOK_PROVIDER: "discord",
      CLAIMGUARD_WATCHER_WEBHOOK_URL:
        "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ",
    };

    delete env.CLAIMGUARD_WATCHER_WEBHOOK_SECRET;

    const config = parseWatcherRuntimeConfig(env);

    expect(config.webhookProvider).toBe("discord");
    expect(config.webhookSecret).toBeUndefined();
    expect(config.webhookUrl).toContain("discord.com/api/webhooks/");
  });

  it("rejects unsupported webhook providers", () => {
    expect(() =>
      parseWatcherRuntimeConfig({
        ...validEnvironment,
        CLAIMGUARD_WATCHER_WEBHOOK_PROVIDER: "slack",
      }),
    ).toThrow(
      "CLAIMGUARD_WATCHER_WEBHOOK_PROVIDER must be discord or generic.",
    );
  });

  it("requires a secret for the generic provider", () => {
    const env: NodeJS.ProcessEnv = { ...validEnvironment };
    delete env.CLAIMGUARD_WATCHER_WEBHOOK_SECRET;

    expect(() => parseWatcherRuntimeConfig(env)).toThrow(
      "Missing required environment variable: CLAIMGUARD_WATCHER_WEBHOOK_SECRET",
    );
  });

  it("rejects a short generic webhook secret", () => {
    expect(() =>
      parseWatcherRuntimeConfig({
        ...validEnvironment,
        CLAIMGUARD_WATCHER_WEBHOOK_SECRET: "short",
      }),
    ).toThrow(
      "CLAIMGUARD_WATCHER_WEBHOOK_SECRET must contain at least 32 characters.",
    );
  });

  it("rejects a missing operator token", () => {
    const env: NodeJS.ProcessEnv = { ...validEnvironment };
    delete env.CLAIMGUARD_WATCHER_OPERATOR_TOKEN;

    expect(() => parseWatcherRuntimeConfig(env)).toThrow(
      "Missing required environment variable: CLAIMGUARD_WATCHER_OPERATOR_TOKEN",
    );
  });

  it("rejects a short operator token", () => {
    expect(() =>
      parseWatcherRuntimeConfig({
        ...validEnvironment,
        CLAIMGUARD_WATCHER_OPERATOR_TOKEN: "short",
      }),
    ).toThrow(
      "CLAIMGUARD_WATCHER_OPERATOR_TOKEN must contain at least 32 characters.",
    );
  });

  it("uses configured Horizon URL and polling interval", () => {
    const config = parseWatcherRuntimeConfig({
      ...validEnvironment,
      CLAIMGUARD_HORIZON_URL:
        "https://horizon-testnet.stellar.org",
      CLAIMGUARD_WATCHER_INTERVAL_MS: "120000",
      CLAIMGUARD_WATCHER_API_PORT: "4325",
    });

    expect(config.horizonUrl).toBe(
      "https://horizon-testnet.stellar.org",
    );
    expect(config.intervalMs).toBe(120_000);
    expect(config.apiPort).toBe(4325);
  });

  it("rejects invalid target JSON", () => {
    expect(() =>
      parseWatcherRuntimeConfig({
        ...validEnvironment,
        CLAIMGUARD_WATCHER_TARGETS: "{invalid",
      }),
    ).toThrow(
      "CLAIMGUARD_WATCHER_TARGETS must contain valid JSON.",
    );
  });

  it("rejects an empty target list", () => {
    expect(() =>
      parseWatcherRuntimeConfig({
        ...validEnvironment,
        CLAIMGUARD_WATCHER_TARGETS: "[]",
      }),
    ).toThrow(
      "CLAIMGUARD_WATCHER_TARGETS must be a non-empty JSON array.",
    );
  });

  it("rejects duplicate balance IDs", () => {
    const target = {
      balanceId: "duplicate-balance",
    };

    expect(() =>
      parseWatcherRuntimeConfig({
        ...validEnvironment,
        CLAIMGUARD_WATCHER_TARGETS: JSON.stringify([
          target,
          target,
        ]),
      }),
    ).toThrow("Duplicate watcher target: duplicate-balance");
  });

  it("rejects an invalid polling interval", () => {
    expect(() =>
      parseWatcherRuntimeConfig({
        ...validEnvironment,
        CLAIMGUARD_WATCHER_INTERVAL_MS: "100",
      }),
    ).toThrow(
      "CLAIMGUARD_WATCHER_INTERVAL_MS must be an integer between 1000 and 9007199254740991.",
    );
  });

  it("rejects an invalid API port", () => {
    expect(() =>
      parseWatcherRuntimeConfig({
        ...validEnvironment,
        CLAIMGUARD_WATCHER_API_PORT: "70000",
      }),
    ).toThrow(
      "CLAIMGUARD_WATCHER_API_PORT must be an integer between 1 and 65535.",
    );
  });

  it("rejects insecure remote Horizon URLs", () => {
    expect(() =>
      parseWatcherRuntimeConfig({
        ...validEnvironment,
        CLAIMGUARD_HORIZON_URL:
          "http://horizon.example.com",
      }),
    ).toThrow(
      "CLAIMGUARD_HORIZON_URL must use HTTPS, except for localhost development.",
    );
  });

  it("rejects malformed watch targets", () => {
    expect(() =>
      parseWatcherRuntimeConfig({
        ...validEnvironment,
        CLAIMGUARD_WATCHER_TARGETS: JSON.stringify([
          { balanceId: "" },
        ]),
      }),
    ).toThrow(
      "Watcher target at index 0 requires a non-empty balanceId.",
    );
  });

  it("rejects invalid relative-time metadata", () => {
    expect(() =>
      parseWatcherRuntimeConfig({
        ...validEnvironment,
        CLAIMGUARD_WATCHER_TARGETS: JSON.stringify([
          {
            balanceId: "balance-with-invalid-time",
            createdAt: "not-a-date",
          },
        ]),
      }),
    ).toThrow(
      "Watcher target balance-with-invalid-time has an invalid createdAt timestamp.",
    );
  });

  it("rejects an invalid Horizon URL", () => {
    expect(() =>
      parseWatcherRuntimeConfig({
        ...validEnvironment,
        CLAIMGUARD_HORIZON_URL: "not-a-url",
      }),
    ).toThrow(
      "CLAIMGUARD_HORIZON_URL must be a valid URL.",
    );
  });
});
