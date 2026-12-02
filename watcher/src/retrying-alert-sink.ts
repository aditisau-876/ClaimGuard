
import type { AlertSink } from "./alert-dispatcher.js";
import type { WatchAlert } from "./types.js";

export interface RetryAttemptInfo {
  attempt: number;
  nextDelayMs: number;
  error: unknown;
}

export interface RetryingAlertSinkOptions {
  /** Total delivery attempts, including the first attempt. */
  maxAttempts: number;

  /** Initial retry delay in milliseconds. */
  baseDelayMs: number;

  /** Maximum retry delay in milliseconds. */
  maxDelayMs: number;

  /** Random delay variation, from 0 to 1. */
  jitterRatio?: number;

  /** Custom retry classification. */
  shouldRetry?: (error: unknown) => boolean;

  /** Called before each retry. */
  onRetry?: (info: RetryAttemptInfo) => void | Promise<void>;

  /** Injectable delay function, useful for tests. */
  sleep?: (milliseconds: number) => Promise<void>;

  /** Injectable random number generator, useful for tests. */
  random?: () => number;
}

function defaultSleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

/**
 * Retries network failures and temporary HTTP responses.
 * Permanent HTTP 4xx errors are not retried, except 408 and 429.
 */
export function isRetryableDeliveryError(error: unknown): boolean {
  const message = getErrorMessage(error);
  const match = message.match(/\bHTTP\s+(\d{3})\b/i);

  if (match === null) {
    return true;
  }

  const status = Number(match[1]);

  if (status === 408 || status === 429) {
    return true;
  }

  if (status >= 400 && status < 500) {
    return false;
  }

  return status >= 500 && status <= 599;
}

export class RetryingAlertSink implements AlertSink {
  readonly id: string;

  private readonly maxAttempts: number;
  private readonly baseDelayMs: number;
  private readonly maxDelayMs: number;
  private readonly jitterRatio: number;
  private readonly shouldRetry: (error: unknown) => boolean;
  private readonly onRetry: ((info: RetryAttemptInfo) => void | Promise<void>) | undefined;
  private readonly sleep: (milliseconds: number) => Promise<void>;
  private readonly random: () => number;

  constructor(
    private readonly sink: AlertSink,
    options: RetryingAlertSinkOptions,
  ) {
    if (!Number.isSafeInteger(options.maxAttempts) || options.maxAttempts < 1) {
      throw new Error("maxAttempts must be a positive safe integer.");
    }

    if (!Number.isSafeInteger(options.baseDelayMs) || options.baseDelayMs < 0) {
      throw new Error("baseDelayMs must be a non-negative safe integer.");
    }

    if (!Number.isSafeInteger(options.maxDelayMs) || options.maxDelayMs < 0) {
      throw new Error("maxDelayMs must be a non-negative safe integer.");
    }

    if (options.maxDelayMs < options.baseDelayMs) {
      throw new Error("maxDelayMs must be greater than or equal to baseDelayMs.");
    }

    const jitterRatio = options.jitterRatio ?? 0;

    if (
      !Number.isFinite(jitterRatio) ||
      jitterRatio < 0 ||
      jitterRatio > 1
    ) {
      throw new Error("jitterRatio must be between 0 and 1.");
    }

    this.id = sink.id;
    this.maxAttempts = options.maxAttempts;
    this.baseDelayMs = options.baseDelayMs;
    this.maxDelayMs = options.maxDelayMs;
    this.jitterRatio = jitterRatio;
    this.shouldRetry = options.shouldRetry ?? isRetryableDeliveryError;
    this.onRetry = options.onRetry;
    this.sleep = options.sleep ?? defaultSleep;
    this.random = options.random ?? Math.random;
  }

  async deliver(alert: WatchAlert): Promise<void> {
    let lastError: unknown;

    for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
      try {
        await this.sink.deliver(alert);
        return;
      } catch (error: unknown) {
        lastError = error;

        if (
          attempt >= this.maxAttempts ||
          !this.shouldRetry(error)
        ) {
          throw error;
        }

        const nextDelayMs = this.calculateDelay(attempt);

        if (this.onRetry !== undefined) {
          try {
            await this.onRetry({
              attempt,
              nextDelayMs,
              error,
            });
          } catch {
            // Logging failures must not prevent the delivery retry.
          }
        }

        await this.sleep(nextDelayMs);
      }
    }

    throw lastError;
  }

  private calculateDelay(attempt: number): number {
    const exponentialDelay = Math.min(
      this.maxDelayMs,
      this.baseDelayMs * 2 ** (attempt - 1),
    );

    if (this.jitterRatio === 0) {
      return exponentialDelay;
    }

    const randomValue = this.random();

    if (
      !Number.isFinite(randomValue) ||
      randomValue < 0 ||
      randomValue >= 1
    ) {
      throw new Error("random must return a number in the range [0, 1).");
    }

    const multiplier =
      1 - this.jitterRatio + randomValue * 2 * this.jitterRatio;

    return Math.min(
      this.maxDelayMs,
      Math.max(0, Math.round(exponentialDelay * multiplier)),
    );
  }
}
