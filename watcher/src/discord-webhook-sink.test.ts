import { describe, expect, it, vi } from "vitest";

import {
  DiscordWebhookAlertSink,
} from "./discord-webhook-sink.js";

import type { WatchAlert } from "./types.js";

const DISCORD_URL =
  "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

function createAlert(): WatchAlert {
  return {
    id: "alert-123",
    type: "deadline-approaching",
    balanceId: "balance-123",
    claimant: "GABC123",
    deadlineAt: "2026-12-04T16:17:02.000Z",
    createdAt: "2026-12-04T15:47:22.414Z",
    message: "A claim window is approaching its deadline.",
  };
}

function successfulFetcher(): typeof fetch {
  return vi.fn().mockResolvedValue(
    new Response(null, { status: 204 }),
  ) as unknown as typeof fetch;
}

describe("DiscordWebhookAlertSink", () => {
  it("sends a Discord-compatible webhook message", async () => {
    const fetcher = successfulFetcher();

    const sink = new DiscordWebhookAlertSink({
      id: "discord-test",
      url: DISCORD_URL,
      fetcher,
    });

    const alert = createAlert();

    await sink.deliver(alert);

    expect(fetcher).toHaveBeenCalledTimes(1);

    const [url, options] = vi.mocked(fetcher).mock.calls[0]!;

    expect(url).toBeInstanceOf(URL);
    expect(options?.method).toBe("POST");
    expect(options?.redirect).toBe("error");

    expect(options?.headers).toMatchObject({
      "content-type": "application/json",
      "user-agent": "ClaimGuard-Discord-Webhook/1.0",
    });

    const payload = JSON.parse(String(options?.body)) as {
      content: string;
      allowed_mentions: {
        parse: string[];
      };
    };

    expect(payload.content).toContain("ClaimGuard");
    expect(payload.content).toContain("Claim deadline approaching");
    expect(payload.content).toContain(alert.balanceId);
    expect(payload.content).toContain(alert.message);
    expect(payload.allowed_mentions.parse).toEqual([]);
  });

  it("supports the discordapp.com hostname", () => {
    expect(
      () =>
        new DiscordWebhookAlertSink({
          id: "legacy-discord",
          url: DISCORD_URL.replace(
            "discord.com",
            "discordapp.com",
          ),
        }),
    ).not.toThrow();
  });

  it("rejects non-HTTPS URLs", () => {
    expect(
      () =>
        new DiscordWebhookAlertSink({
          id: "insecure",
          url: DISCORD_URL.replace("https:", "http:"),
        }),
    ).toThrow("must use HTTPS");
  });

  it("rejects non-Discord hosts", () => {
    expect(
      () =>
        new DiscordWebhookAlertSink({
          id: "wrong-host",
          url: DISCORD_URL.replace(
            "discord.com",
            "example.com",
          ),
        }),
    ).toThrow("discord.com or discordapp.com");
  });

  it("rejects malformed webhook paths", () => {
    expect(
      () =>
        new DiscordWebhookAlertSink({
          id: "bad-path",
          url: "https://discord.com/api/webhooks/not-valid",
        }),
    ).toThrow("format /api/webhooks");
  });

  it("rejects URL query parameters and fragments", () => {
    expect(
      () =>
        new DiscordWebhookAlertSink({
          id: "query",
          url: `${DISCORD_URL}?wait=true`,
        }),
    ).toThrow("query parameters");

    expect(
      () =>
        new DiscordWebhookAlertSink({
          id: "fragment",
          url: `${DISCORD_URL}#fragment`,
        }),
    ).toThrow("fragment");
  });

  it("rejects invalid timeout values", () => {
    expect(
      () =>
        new DiscordWebhookAlertSink({
          id: "bad-timeout",
          url: DISCORD_URL,
          timeoutMs: 0,
        }),
    ).toThrow("positive safe integer");
  });

  it("reports Discord HTTP failures", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(null, { status: 400 }),
    ) as unknown as typeof fetch;

    const sink = new DiscordWebhookAlertSink({
      id: "discord-failure",
      url: DISCORD_URL,
      fetcher,
    });

    await expect(
      sink.deliver(createAlert()),
    ).rejects.toThrow(
      "Discord webhook delivery failed with HTTP 400.",
    );
  });

  it("propagates network failures", async () => {
    const fetcher = vi.fn().mockRejectedValue(
      new Error("Network unavailable"),
    ) as unknown as typeof fetch;

    const sink = new DiscordWebhookAlertSink({
      id: "discord-network",
      url: DISCORD_URL,
      fetcher,
    });

    await expect(
      sink.deliver(createAlert()),
    ).rejects.toThrow("Network unavailable");
  });

  it("does not allow mention parsing in Discord messages", async () => {
    const fetcher = successfulFetcher();

    const sink = new DiscordWebhookAlertSink({
      id: "mention-test",
      url: DISCORD_URL,
      fetcher,
    });

    await sink.deliver({
      ...createAlert(),
      message: "@everyone please inspect this balance.",
    });

    const [, options] = vi.mocked(fetcher).mock.calls[0]!;

    const payload = JSON.parse(String(options?.body)) as {
      allowed_mentions: {
        parse: string[];
      };
    };

    expect(payload.allowed_mentions.parse).toEqual([]);
  });
});