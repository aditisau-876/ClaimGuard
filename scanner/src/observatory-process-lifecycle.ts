
export type ObservatoryShutdownSignal = "SIGINT" | "SIGTERM";

export interface ObservatoryShutdownControllerOptions {
  stop: () => Promise<void>;
  onMessage?: (message: string) => void;
  onError?: (error: Error) => void;
  setExitCode?: (code: number) => void;
}

export interface ObservatorySignalSource {
  once(
    signal: ObservatoryShutdownSignal,
    listener: () => void,
  ): unknown;

  off(
    signal: ObservatoryShutdownSignal,
    listener: () => void,
  ): unknown;
}

export interface ObservatoryShutdownController {
  shutdown(signal: ObservatoryShutdownSignal): Promise<void>;
  isShuttingDown(): boolean;
}

function toError(error: unknown): Error {
  return error instanceof Error
    ? error
    : new Error(String(error));
}

export function createObservatoryShutdownController(
  options: ObservatoryShutdownControllerOptions,
): ObservatoryShutdownController {
  let shutdownPromise: Promise<void> | null = null;

  return {
    shutdown(signal) {
      if (shutdownPromise !== null) {
        return shutdownPromise;
      }

      options.onMessage?.(
        `Received ${signal}. Stopping Observatory API...`,
      );

      shutdownPromise = (async () => {
        try {
          await options.stop();

          options.onMessage?.(
            "Observatory API stopped successfully.",
          );
        } catch (error: unknown) {
          const normalizedError = toError(error);

          options.onError?.(normalizedError);
          options.setExitCode?.(1);
        }
      })();

      return shutdownPromise;
    },

    isShuttingDown() {
      return shutdownPromise !== null;
    },
  };
}

export function registerObservatoryShutdownSignals(
  controller: ObservatoryShutdownController,
  source: ObservatorySignalSource,
): () => void {
  const onSigint = () => {
    void controller.shutdown("SIGINT");
  };

  const onSigterm = () => {
    void controller.shutdown("SIGTERM");
  };

  source.once("SIGINT", onSigint);
  source.once("SIGTERM", onSigterm);

  return () => {
    source.off("SIGINT", onSigint);
    source.off("SIGTERM", onSigterm);
  };
}
