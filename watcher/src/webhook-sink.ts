
import { createHmac } from "node:crypto";
import { isIP } from "node:net";

import type { AlertSink } from "./alert-dispatcher.js";
import type { WatchAlert } from "./types.js";

export interface WebhookSinkOptions {
  id: string;
  url: string;
  secret: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
}

function validateWebhookUrl(value: string): URL {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new Error("Webhook URL must be a valid absolute URL.");
  }

  if (url.protocol !== "https:") {
    throw new Error("Webhook URL must use HTTPS.");
  }

  if (url.username.length > 0 || url.password.length > 0) {
    throw new Error("Webhook URL must not contain embedded credentials.");
  }

  if (url.hash.length > 0) {
    throw new Error("Webhook URL must not contain a fragment.");
  }

  const hostname = url.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "");

  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    isIP(hostname) !== 0
  ) {
    throw new Error(
      "Webhook URL must use a public DNS hostname, not a local or IP address.",
    );
  }

  return url;
}

function createSignature(
  secret: string,
  timestamp: string,
  body: string,
): string {
  const digest = createHmac("sha256", secret)
    .update(`${timestamp}.${body}`, "utf8")
    .digest("hex");

  return `sha256=${digest}`;
}

export class WebhookAlertSink implements AlertSink {
  readonly id: string;

  private readonly url: URL;
  private readonly secret: string;
  private readonly timeoutMs: number;
  private readonly fetcher: typeof fetch;

  constructor(options: WebhookSinkOptions) {
    if (options.id.trim().length === 0) {
      throw new Error("Webhook sink id must not be empty.");
    }

    if (options.secret.length < 32) {
      throw new Error(
        "Webhook secret must contain at least 32 characters.",
      );
    }

    const timeoutMs = options.timeoutMs ?? 10_000;

    if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
      throw new Error(
        "Webhook timeoutMs must be a positive safe integer.",
      );
    }

    this.id = options.id;
    this.url = validateWebhookUrl(options.url);
    this.secret = options.secret;
    this.timeoutMs = timeoutMs;
    this.fetcher = options.fetcher ?? fetch;
  }

  async deliver(alert: WatchAlert): Promise<void> {
    const payload = {
      schemaVersion: 1,
      source: "ClaimGuard",
      event: "claimable_balance.alert",
      alert,
    };

    const body = JSON.stringify(payload);
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = createSignature(
      this.secret,
      timestamp,
      body,
    );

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
          "user-agent": "ClaimGuard-Webhook/1.0",
          "x-claimguard-timestamp": timestamp,
          "x-claimguard-signature": signature,
        },
        body,
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(
          `Webhook delivery failed with HTTP ${response.status}.`,
        );
      }
    } finally {
      clearTimeout(timeout);
    }
  }
}
