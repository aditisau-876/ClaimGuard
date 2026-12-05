
import { describe, expect, it } from "vitest";

import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";

import os from "node:os";
import path from "node:path";

import {
  atomicWriteTextFile,
} from "./atomic-output.js";

describe("atomicWriteTextFile", () => {
  it("writes a new output file", async () => {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), "claimguard-output-"),
    );

    try {
      const destination = path.join(directory, "report.md");

      await atomicWriteTextFile(
        destination,
        "# ClaimGuard report",
      );

      await expect(
        readFile(destination, "utf8"),
      ).resolves.toBe("# ClaimGuard report");
    } finally {
      await rm(directory, {
        recursive: true,
        force: true,
      });
    }
  });

  it("replaces an existing output file", async () => {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), "claimguard-output-"),
    );

    try {
      const destination = path.join(directory, "report.json");

      await writeFile(destination, '{"old":true}', "utf8");

      await atomicWriteTextFile(
        destination,
        '{"new":true}',
      );

      await expect(
        readFile(destination, "utf8"),
      ).resolves.toBe('{"new":true}');
    } finally {
      await rm(directory, {
        recursive: true,
        force: true,
      });
    }
  });

  it("does not leave temporary files after a successful write", async () => {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), "claimguard-output-"),
    );

    try {
      const destination = path.join(directory, "report.md");

      await atomicWriteTextFile(destination, "report");

      const files = await readdir(directory);

      expect(files).toEqual(["report.md"]);
    } finally {
      await rm(directory, {
        recursive: true,
        force: true,
      });
    }
  });

  it("rejects an empty destination path", async () => {
    await expect(
      atomicWriteTextFile(" ", "report"),
    ).rejects.toThrow(
      "Output destination path cannot be empty.",
    );
  });

  it("does not create missing destination directories", async () => {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), "claimguard-output-"),
    );

    try {
      const destination = path.join(
        directory,
        "missing",
        "report.md",
      );

      await expect(
        atomicWriteTextFile(destination, "report"),
      ).rejects.toThrow();
    } finally {
      await rm(directory, {
        recursive: true,
        force: true,
      });
    }
  });
});
