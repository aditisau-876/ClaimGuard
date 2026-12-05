
import {
  open,
  rename,
  unlink,
} from "node:fs/promises";

import path from "node:path";
import { randomUUID } from "node:crypto";

/**
 * Writes text to a temporary file in the destination directory,
 * then renames it into place.
 *
 * The temporary file is kept in the same directory so the rename
 * stays on the same filesystem.
 */
export async function atomicWriteTextFile(
  destinationPath: string,
  content: string,
): Promise<void> {
  if (destinationPath.trim() === "") {
    throw new Error("Output destination path cannot be empty.");
  }

  const resolvedPath = path.resolve(destinationPath);
  const directory = path.dirname(resolvedPath);
  const filename = path.basename(resolvedPath);

  const temporaryPath = path.join(
    directory,
    `.${filename}.${randomUUID()}.tmp`,
  );

  let handle: Awaited<ReturnType<typeof open>> | undefined;

  try {
    handle = await open(temporaryPath, "wx");

    await handle.writeFile(content, "utf8");
    await handle.sync();
    await handle.close();
    handle = undefined;

    await rename(temporaryPath, resolvedPath);
  } catch (error: unknown) {
    if (handle !== undefined) {
      await handle.close().catch(() => undefined);
    }

    await unlink(temporaryPath).catch(() => undefined);

    throw error;
  }
}
