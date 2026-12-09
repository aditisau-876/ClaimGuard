
export type ObservatoryLogLevel =
  | "debug"
  | "info"
  | "warn"
  | "error";

export type ObservatoryLogContext = Record<string, unknown>;

export interface ObservatoryLogRecord {
  timestamp: string;
  level: ObservatoryLogLevel;
  message: string;
  context?: ObservatoryLogContext;
}

export interface ObservatoryLoggerOptions {
  write?: (
    serializedRecord: string,
    level: ObservatoryLogLevel,
  ) => void;
  clock?: () => Date;
}

export interface ObservatoryLogger {
  debug(
    message: string,
    context?: ObservatoryLogContext,
  ): void;

  info(
    message: string,
    context?: ObservatoryLogContext,
  ): void;

  warn(
    message: string,
    context?: ObservatoryLogContext,
  ): void;

  error(
    message: string,
    context?: ObservatoryLogContext,
  ): void;
}

function defaultWriter(
  serializedRecord: string,
  level: ObservatoryLogLevel,
): void {
  const output =
    level === "error"
      ? process.stderr
      : process.stdout;

  output.write(`${serializedRecord}\n`);
}

function normalizeValue(
  value: unknown,
  seen: WeakSet<object>,
): unknown {
  if (typeof value === "bigint") {
    return value.toString();
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
    };
  }

  if (typeof value !== "object" || value === null) {
    return value;
  }

  if (seen.has(value)) {
    return "[Circular]";
  }

  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => normalizeValue(item, seen));
  }

  const normalized: Record<string, unknown> = {};

  for (const [key, entry] of Object.entries(value)) {
    normalized[key] = normalizeValue(entry, seen);
  }

  return normalized;
}

export function createObservatoryLogger(
  options: ObservatoryLoggerOptions = {},
): ObservatoryLogger {
  const write = options.write ?? defaultWriter;
  const clock = options.clock ?? (() => new Date());

  function log(
    level: ObservatoryLogLevel,
    message: string,
    context?: ObservatoryLogContext,
  ): void {
    if (typeof message !== "string" || message.trim() === "") {
      throw new Error("A non-empty log message is required.");
    }

    const timestamp = clock();

    if (
      !(timestamp instanceof Date) ||
      !Number.isFinite(timestamp.getTime())
    ) {
      throw new Error("The logger clock returned an invalid date.");
    }

    const record: ObservatoryLogRecord = {
      timestamp: timestamp.toISOString(),
      level,
      message,
      ...(context !== undefined
        ? {
            context: normalizeValue(
              context,
              new WeakSet<object>(),
            ) as ObservatoryLogContext,
          }
        : {}),
    };

    write(JSON.stringify(record), level);
  }

  return Object.freeze({
    debug: (
      message: string,
      context?: ObservatoryLogContext,
    ) => log("debug", message, context),

    info: (
      message: string,
      context?: ObservatoryLogContext,
    ) => log("info", message, context),

    warn: (
      message: string,
      context?: ObservatoryLogContext,
    ) => log("warn", message, context),

    error: (
      message: string,
      context?: ObservatoryLogContext,
    ) => log("error", message, context),
  });
}
