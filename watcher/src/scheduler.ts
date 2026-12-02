export interface WatcherSchedulerOptions {
  intervalMs: number;
  runImmediately?: boolean;
  onError?: (error: unknown) => void | Promise<void>;
}

export interface WatcherSchedulerStatus {
  started: boolean;
  running: boolean;
  intervalMs: number;
  lastRunAt: Date | null;
  lastError: unknown | null;
}

export class WatcherScheduler {
  private readonly intervalMs: number;
  private readonly runImmediately: boolean;
  private readonly onError: ((error: unknown) => void | Promise<void>) | undefined;

  private timer: ReturnType<typeof setInterval> | null = null;
  private activeRun: Promise<void> | null = null;
  private lastRunAt: Date | null = null;
  private lastError: unknown | null = null;

  constructor(
    private readonly runCycle: () => Promise<unknown>,
    options: WatcherSchedulerOptions,
  ) {
    if (!Number.isSafeInteger(options.intervalMs) || options.intervalMs <= 0) {
      throw new Error("intervalMs must be a positive safe integer.");
    }

    this.intervalMs = options.intervalMs;
    this.runImmediately = options.runImmediately ?? false;
    this.onError = options.onError;
  }

  get status(): WatcherSchedulerStatus {
    return {
      started: this.timer !== null,
      running: this.activeRun !== null,
      intervalMs: this.intervalMs,
      lastRunAt: this.lastRunAt,
      lastError: this.lastError,
    };
  }

  start(): void {
    if (this.timer !== null) {
      return;
    }

    this.timer = setInterval(() => {
      void this.executeCycle();
    }, this.intervalMs);

    if (this.runImmediately) {
      void this.executeCycle();
    }
  }

  async runNow(): Promise<void> {
    await this.executeCycle();
  }

  async stop(): Promise<void> {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }

    // Wait for an already-running cycle to finish.
    if (this.activeRun !== null) {
      await this.activeRun;
    }
  }

  private executeCycle(): Promise<void> {
    // Never allow two watcher cycles to overlap.
    if (this.activeRun !== null) {
      return this.activeRun;
    }

    const execution = Promise.resolve()
      .then(() => this.runCycle())
      .then(() => {
        this.lastRunAt = new Date();
        this.lastError = null;
      })
      .catch(async (error: unknown) => {
        this.lastError = error;

        if (this.onError !== undefined) {
          try {
            await this.onError(error);
          } catch {
            // An error in the error handler must not break the scheduler.
          }
        }
      })
      .finally(() => {
        if (this.activeRun === execution) {
          this.activeRun = null;
        }
      });

    this.activeRun = execution;
    return execution;
  }
}