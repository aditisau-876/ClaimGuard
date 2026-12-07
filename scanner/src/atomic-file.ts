
import { randomUUID } from "node:crypto";
import {
  mkdir,
  open,
  rename,
  unlink,
} from "node:fs/promises";
import {
  basename,
  dirname,
  join,
  resolve,
} from "node:path";

export interface AtomicWriteOptions {
  createDirectory?: boolean;
}

export async function atomicWriteTextFile(
  destinationPath: string,
  content: string,
  options: AtomicWriteOptions = {},
): Promise<void> {
  if (destinationPath.trim().length === 0) {
    throw new Error("Destination path must not be empty.");
  }

  const resolvedPath = resolve(destinationPath);
  const directory = dirname(resolvedPath);
  const filename = basename(resolvedPath);

  if (
    filename.length === 0 ||
    filename === "." ||
    filename === ".."
  ) {
    throw new Error("Destination path must identify a file.");
  }

  if (options.createDirectory === true) {
    await mkdir(directory, { recursive: true });
  }

  const temporaryPath = join(
    directory,
    `.${filename}.${randomUUID()}.tmp`,
  );

  let handle: Awaited<ReturnType<typeof open>> | undefined;

  try {
    handle = await open(temporaryPath, "wx", 0o600);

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
