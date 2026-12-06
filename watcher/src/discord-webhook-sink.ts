
import { isIP } from "node:net";

import type { AlertSink } from "./alert-dispatcher.js";
import type { WatchAlert } from "./types.js";

export interface DiscordWebhookSinkOptions {
  id: string;
  url: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
}

function validateDiscordWebhookUrl(value: string): URL {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new Error(
      "Discord webhook URL must be a valid absolute URL.",
    );
  }

  if (url.protocol !== "https:") {
    throw new Error("Discord webhook URL must use HTTPS.");
  }

  if (url.username || url.password) {
    throw new Error(
      "Discord webhook URL must not contain credentials.",
    );
  }

  if (url.hash) {
    throw new Error(
      "Discord webhook URL must not contain a fragment.",
    );
  }

  if (url.search) {
    throw new Error(
      "Discord webhook URL must not contain query parameters.",
    );
  }

  const hostname = url.hostname.toLowerCase();

  if (
    hostname !== "discord.com" &&
    hostname !== "discordapp.com"
  ) {
    throw new Error(
      "Discord webhook URL must use discord.com or discordapp.com.",
    );
  }

  if (
    url.pathname.split("/").length !== 5 ||
    !/^\/api\/webhooks\/\d+\/[A-Za-z0-9._-]+$/.test(
      url.pathname,
    )
  ) {
    throw new Error(
      "Discord webhook URL must have the format /api/webhooks/{id}/{token}.",
    );
  }

  if (isIP(hostname) !== 0) {
    throw new Error(
      "Discord webhook URL must use a Discord hostname.",
    );
  }

  return url;
}

function formatAlert(alert: WatchAlert): string {
  const titles: Record<WatchAlert["type"], string> = {
    "deadline-approaching": "Claim deadline approaching",
    "all-claim-windows-expired": "All claim windows expired",
    "balance-not-found": "Claimable balance not found",
    "relative-time-unknown": "Relative claim time unknown",
    "check-failed": "Claimable balance check failed",
  };

  const title = titles[alert.type] ?? "ClaimGuard alert";
  const message = alert.message.trim();

  const content = [
    `**ClaimGuard — ${title}**`,
    "",
    message,
    "",
    `Balance ID: \`${alert.balanceId}\``,
    `Alert type: \`${alert.type}\``,
    `Alert ID: \`${alert.id}\``,
  ].join("\n");

  // Discord's message content limit is 2,000 characters.
  return content.length > 1_900
    ? `${content.slice(0, 1_897)}...`
    : content;
}

export class DiscordWebhookAlertSink implements AlertSink {
  readonly id: string;

  private readonly url: URL;
  private readonly timeoutMs: number;
  private readonly fetcher: typeof fetch;

  constructor(options: DiscordWebhookSinkOptions) {
    if (options.id.trim().length === 0) {
      throw new Error(
        "Discord webhook sink id must not be empty.",
      );
    }

    const timeoutMs = options.timeoutMs ?? 10_000;

    if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
      throw new Error(
        "Discord webhook timeoutMs must be a positive safe integer.",
      );
    }

    this.id = options.id;
    this.url = validateDiscordWebhookUrl(options.url);
    this.timeoutMs = timeoutMs;
    this.fetcher = options.fetcher ?? fetch;
  }

  async deliver(alert: WatchAlert): Promise<void> {
    const body = JSON.stringify({
      content: formatAlert(alert),
      allowed_mentions: {
        parse: [],
      },
    });

    const controller = new AbortController();

    const timeout = setTimeout(() => {
      controller.abort();
    }, this.timeoutMs);

    try {
      const response = await this.fetcher(this.url, {
        method: "POST",
        redirect: "error",
        headers: {
          "content-type": "application/json",
          "user-agent": "ClaimGuard-Discord-Webhook/1.0",
        },
        body,
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(
          `Discord webhook delivery failed with HTTP ${response.status}.`,
        );
      }
    } finally {
      clearTimeout(timeout);
    }
  }
}
