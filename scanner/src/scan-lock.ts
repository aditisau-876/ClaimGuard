
import path from "node:path";
import { mkdir } from "node:fs/promises";

import {
  withScannerFileLock,
  type ScannerFileLockOptions,
} from "./file-lock.js";

/**
 * Protects a complete scan run, rather than only an individual
 * checkpoint read or write.
 *
 * The lock is separate from the checkpoint store's own lock:
 *   checkpoint.json.lock       -> individual checkpoint operations
 *   checkpoint.json.scan.lock  -> the complete scan run
 */
export async function withScannerRunLock<T>(
  checkpointPath: string,
  work: () => Promise<T>,
  options: ScannerFileLockOptions = {},
): Promise<T> {
  if (!checkpointPath.trim()) {
    throw new Error("A checkpoint path is required for the scan lock.");
  }

  const resolvedPath = path.resolve(checkpointPath);
  await mkdir(path.dirname(resolvedPath), { recursive: true });

  return withScannerFileLock(
    `${resolvedPath}.scan`,
    work,
    options,
  );
}
