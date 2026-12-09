
import { randomUUID } from "node:crypto";

export interface ObservatoryRequestContext {
  requestId: string;
  startedAt: number;
}

export type RequestIdFactory = () => string;

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

export function resolveObservatoryRequestId(
  value: string | string[] | undefined,
  idFactory: RequestIdFactory = randomUUID,
): string {
  if (
    typeof value === "string" &&
    REQUEST_ID_PATTERN.test(value)
  ) {
    return value;
  }

  const generatedId = idFactory();

  if (
    typeof generatedId !== "string" ||
    !REQUEST_ID_PATTERN.test(generatedId)
  ) {
    throw new Error("The request ID factory returned an invalid ID.");
  }

  return generatedId;
}

export function createObservatoryRequestContext(
  requestIdHeader: string | string[] | undefined,
  now: () => number = Date.now,
  idFactory: RequestIdFactory = randomUUID,
): ObservatoryRequestContext {
  const startedAt = now();

  if (!Number.isFinite(startedAt) || startedAt < 0) {
    throw new Error("The request clock returned an invalid timestamp.");
  }

  return Object.freeze({
    requestId: resolveObservatoryRequestId(
      requestIdHeader,
      idFactory,
    ),
    startedAt,
  });
}
