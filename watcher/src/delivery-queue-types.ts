
import type { WatchAlert } from "./types.js";

export type DeliveryQueueStatus = "pending" | "delivered" | "dead";

export interface DeliveryQueueItem {
  id: string;
  alert: WatchAlert;
  status: DeliveryQueueStatus;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  nextAttemptAt: string;
  lastError: string | null;
}

export interface DeliveryQueueSnapshot {
  version: 1;
  items: DeliveryQueueItem[];
}

export interface EnqueueDeliveryInput {
  alert: WatchAlert;
  nextAttemptAt?: Date;
}

/**
 * Writes a serialized queue snapshot to its persistent destination.
 *
 * This is injectable so persistence failures can be tested without
 * corrupting or replacing the actual queue file.
 */
export type DeliveryQueueSnapshotWriter = (
  filePath: string,
  contents: string,
) => Promise<void>;

export interface DeliveryQueueOptions {
  filePath: string;
  writeSnapshot?: DeliveryQueueSnapshotWriter;
}

export interface DeliveryQueueStats {
  total: number;
  pending: number;
  ready: number;
  scheduled: number;
  delivered: number;
  dead: number;
}
