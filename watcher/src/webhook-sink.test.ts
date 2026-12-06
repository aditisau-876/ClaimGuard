import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { WebhookAlertSink } from "./webhook-sink.js";
import type { WatchAlert } from "./types.js";

const SECRET = "test-webhook-secret-that-is-at-least-32-characters";
const WEBHOOK_URL = "https://hooks.example.com/claimguard";

function createAlert(): WatchAlert {
  return {
    type: "check-failed",
    balanceId: "balance-123",
  } as unknown as WatchAlert;
}

function createSuccessfulFetcher(): typeof fetch {
  return vi.fn().mockResolvedValue(
    new Response(null, { status: 200 }),
  ) as unknown as typeof fetch;
}

describe("WebhookAlertSink", () => {
  it("sends a POST request with the alert payload", async () => {
    const fetcher = createSuccessfulFetcher();

    const sink = new WebhookAlertSink({
      id: "test-webhook",
      url: WEBHOOK_URL,
      secret: SECRET,
      fetcher,
    });

    const alert = createAlert();

    await sink.deliver(alert);

    expect(fetcher).toHaveBeenCalledTimes(1);

    const [requestUrl, requestOptions] = vi.mocked(fetcher).mock.calls[0]!;

    expect(requestUrl).toBeInstanceOf(URL);
    expect(requestOptions?.method).toBe("POST");
    expect(requestOptions?.redirect).toBe("error");
    expect(requestOptions?.headers).toMatchObject({
      "content-type": "application/json",
      "user-agent": "ClaimGuard-Webhook/1.0",
    });

    const payload = JSON.parse(String(requestOptions?.body)) as {
      schemaVersion: number;
      source: string;
      event: string;
      alert: WatchAlert;
    };

    expect(payload).toEqual({
      schemaVersion: 1,
      source: "ClaimGuard",
      event: "claimable_balance.alert",
      alert,
    });
  });

  it("generates a verifiable HMAC-SHA256 signature", async () => {
    const fetcher = createSuccessfulFetcher();

    const sink = new WebhookAlertSink({
      id: "signature-test",
      url: WEBHOOK_URL,
      secret: SECRET,
      fetcher,
    });

    await sink.deliver(createAlert());

    const [, requestOptions] = vi.mocked(fetcher).mock.calls[0]!;

    const headers = new Headers(requestOptions?.headers);
    const timestamp = headers.get("x-claimguard-timestamp");
    const signature = headers.get("x-claimguard-signature");
    const body = String(requestOptions?.body);

    expect(timestamp).not.toBeNull();

    const expected = `sha256=${createHmac("sha256", SECRET)
      .update(`${timestamp}.${body}`, "utf8")
      .digest("hex")}`;

    expect(signature).toBe(expected);
  });

  it("rejects non-HTTPS webhook URLs", () => {
    expect(
      () =>
        new WebhookAlertSink({
          id: "insecure",
          url: "http://hooks.example.com/endpoint",
          secret: SECRET,
        }),
    ).toThrow("Webhook URL must use HTTPS.");
  });

  it("rejects local and IP-address destinations", () => {
    const invalidUrls = [
      "https://localhost/webhook",
      "https://service.local/webhook",
      "https://service.internal/webhook",
      "https://127.0.0.1/webhook",
      "https://192.168.1.10/webhook",
      "https://[::1]/webhook",
    ];

    for (const url of invalidUrls) {
      expect(
        () =>
          new WebhookAlertSink({
            id: "blocked",
            url,
            secret: SECRET,
          }),
      ).toThrow(
        "Webhook URL must use a public DNS hostname, not a local or IP address.",
      );
    }
  });

  it("rejects embedded URL credentials and fragments", () => {
    expect(
      () =>
        new WebhookAlertSink({
          id: "credentials",
          url: "https://user:password@hooks.example.com/webhook",
          secret: SECRET,
        }),
    ).toThrow("Webhook URL must not contain embedded credentials.");

    expect(
      () =>
        new WebhookAlertSink({
          id: "fragment",
          url: "https://hooks.example.com/webhook#section",
          secret: SECRET,
        }),
    ).toThrow("Webhook URL must not contain a fragment.");
  });

  it("rejects short secrets and invalid timeouts", () => {
    expect(
      () =>
        new WebhookAlertSink({
          id: "short-secret",
          url: WEBHOOK_URL,
          secret: "too-short",
        }),
    ).toThrow("Webhook secret must contain at least 32 characters.");

    expect(
      () =>
        new WebhookAlertSink({
          id: "bad-timeout",
          url: WEBHOOK_URL,
          secret: SECRET,
          timeoutMs: 0,
        }),
    ).toThrow("Webhook timeoutMs must be a positive safe integer.");
  });

  it("reports non-success HTTP responses", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(null, { status: 503 }),
    ) as unknown as typeof fetch;

    const sink = new WebhookAlertSink({
      id: "unavailable",
      url: WEBHOOK_URL,
      secret: SECRET,
      fetcher,
    });

    await expect(sink.deliver(createAlert())).rejects.toThrow(
      "Webhook delivery failed with HTTP 503.",
    );
  });

  it("propagates network failures", async () => {
    const fetcher = vi
      .fn()
      .mockRejectedValue(new Error("Network unavailable")) as unknown as typeof fetch;

    const sink = new WebhookAlertSink({
      id: "network-error",
      url: WEBHOOK_URL,
      secret: SECRET,
      fetcher,
    });

    await expect(sink.deliver(createAlert())).rejects.toThrow(
      "Network unavailable",
    );
  });
});