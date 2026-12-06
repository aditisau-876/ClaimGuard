
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { atomicWriteTextFile } from "./atomic-file.js";

describe("atomicWriteTextFile", () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(
      join(tmpdir(), "claimguard-atomic-file-"),
    );
  });

  afterEach(async () => {
    await rm(directory, {
      recursive: true,
      force: true,
    });
  });

  it("writes a new file", async () => {
    const destination = join(directory, "snapshot.json");

    await atomicWriteTextFile(destination, '{"version":1}');

    await expect(readFile(destination, "utf8")).resolves.toBe(
      '{"version":1}',
    );
  });

  it("replaces an existing file", async () => {
    const destination = join(directory, "snapshot.json");

    await writeFile(destination, "old-content", "utf8");

    await atomicWriteTextFile(destination, "new-content");

    await expect(readFile(destination, "utf8")).resolves.toBe(
      "new-content",
    );
  });

  it("does not leave temporary files after success", async () => {
    const destination = join(directory, "snapshot.json");

    await atomicWriteTextFile(destination, "content");

    const entries = await readdir(directory);

    expect(entries).toEqual(["snapshot.json"]);
  });

  it("creates missing parent directories when requested", async () => {
    const destination = join(
      directory,
      "nested",
      "data",
      "snapshot.json",
    );

    await atomicWriteTextFile(destination, "content", {
      createDirectory: true,
    });

    await expect(readFile(destination, "utf8")).resolves.toBe(
      "content",
    );
  });

  it("rejects an empty destination path", async () => {
    await expect(
      atomicWriteTextFile(" ", "content"),
    ).rejects.toThrow("Destination path must not be empty.");
  });

  it("does not create missing directories by default", async () => {
    const destination = join(
      directory,
      "missing",
      "snapshot.json",
    );

    await expect(
      atomicWriteTextFile(destination, "content"),
    ).rejects.toThrow();

    expect(await readdir(directory)).toEqual([]);
  });

  it("cleans up the temporary file when replacement fails", async () => {
    const destination = join(directory, "existing-directory");

    await mkdir(destination);

    await expect(
      atomicWriteTextFile(destination, "content"),
    ).rejects.toThrow();

    const entries = await readdir(directory);

    expect(entries.filter((entry) => entry.endsWith(".tmp"))).toEqual([]);
    expect(entries).toContain("existing-directory");
  });
});
