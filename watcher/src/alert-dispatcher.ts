import type { WatchAlert } from "./types.js";

export interface AlertSink {
  id: string;
  deliver(alert: WatchAlert): Promise<void>;
}

export interface AlertDeliveryFailure {
  alertIndex: number;
  sinkId: string;
  error: string;
}

export interface AlertDeliveryReport {
  alertCount: number;
  attempted: number;
  delivered: number;
  failed: number;
  failures: AlertDeliveryFailure[];
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

export class AlertDispatcher {
  constructor(private readonly sinks: readonly AlertSink[]) {
    const ids = new Set<string>();

    for (const sink of sinks) {
      if (sink.id.trim().length === 0) {
        throw new Error("Every alert sink must have a non-empty id.");
      }

      if (ids.has(sink.id)) {
        throw new Error(`Duplicate alert sink id: ${sink.id}`);
      }

      ids.add(sink.id);
    }
  }

  async dispatch(
    alerts: readonly WatchAlert[],
  ): Promise<AlertDeliveryReport> {
    const jobs: Array<{
      alertIndex: number;
      sinkId: string;
      promise: Promise<void>;
    }> = [];

    alerts.forEach((alert, alertIndex) => {
      for (const sink of this.sinks) {
        jobs.push({
          alertIndex,
          sinkId: sink.id,
          promise: Promise.resolve().then(() => sink.deliver(alert)),
        });
      }
    });

    const results = await Promise.allSettled(
      jobs.map((job) => job.promise),
    );

    const failures: AlertDeliveryFailure[] = [];
    let delivered = 0;

    results.forEach((result, index) => {
      const job = jobs[index];

      if (job === undefined) {
        return;
      }

      if (result.status === "fulfilled") {
        delivered += 1;
      } else {
        failures.push({
          alertIndex: job.alertIndex,
          sinkId: job.sinkId,
          error: getErrorMessage(result.reason),
        });
      }
    });

    return {
      alertCount: alerts.length,
      attempted: jobs.length,
      delivered,
      failed: failures.length,
      failures,
    };
  }
}