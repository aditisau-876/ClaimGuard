
import {
  AlertDispatcher,
  type AlertSink,
} from "./alert-dispatcher.js";
import {
  RetryingAlertSink,
  type RetryingAlertSinkOptions,
} from "./retrying-alert-sink.js";

export interface ReliableDispatcherOptions {
  retry: RetryingAlertSinkOptions;
}

export function createReliableAlertDispatcher(
  sinks: readonly AlertSink[],
  options: ReliableDispatcherOptions,
): AlertDispatcher {
  const reliableSinks = sinks.map(
    (sink) => new RetryingAlertSink(sink, options.retry),
  );

  return new AlertDispatcher(reliableSinks);
}
