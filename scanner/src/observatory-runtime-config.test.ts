
import { describe, expect, it } from "vitest";
import path from "node:path";
import {
  resolveObservatoryRuntimeConfig,
} from "./observatory-runtime-config.js";

describe("Observatory runtime configuration", () => {
  const cwd = "D:/Projects/ClaimGuard";

  it("uses secure default runtime configuration", () => {
  const config = resolveObservatoryRuntimeConfig({}, cwd);

  expect(config).toEqual({
    port: 4318,
    dataDirectory: path.resolve(cwd, "data"),
    shutdownTimeoutMs: 10_000,
  });
});

  it("accepts a custom port", () => {
    const config = resolveObservatoryRuntimeConfig(
      { port: "5000" },
      cwd,
    );

    expect(config.port).toBe(5000);
  });

  it("accepts a custom data directory", () => {
    const config = resolveObservatoryRuntimeConfig(
      { dataDirectory: "storage/observatory" },
      cwd,
    );

    expect(config.dataDirectory).toBe(
      path.resolve(cwd, "storage/observatory"),
    );
  });

  it("accepts an absolute data directory", () => {
    const config = resolveObservatoryRuntimeConfig(
      { dataDirectory: "D:/ClaimGuardData" },
      cwd,
    );

    expect(config.dataDirectory).toBe(
      path.resolve("D:/ClaimGuardData"),
    );
  });

  it("accepts a POSIX absolute data directory", () => {
    const config = resolveObservatoryRuntimeConfig(
      { dataDirectory: "/var/lib/claimguard" },
      cwd,
    );

    expect(config.dataDirectory).toBe(
      path.resolve("/var/lib/claimguard"),
    );
  });

  it("does not prepend the working directory to a Windows drive path", () => {
    const config = resolveObservatoryRuntimeConfig(
      { dataDirectory: "D:/ClaimGuardData" },
      cwd,
    );

    expect(config.dataDirectory).not.toContain(
      "D:/Projects/ClaimGuard/D:/ClaimGuardData",
    );
  });

  it("accepts a custom shutdown timeout", () => {
    const config = resolveObservatoryRuntimeConfig(
      { shutdownTimeoutMs: "15000" },
      cwd,
    );

    expect(config.shutdownTimeoutMs).toBe(15_000);
  });

  it("allows the minimum valid port", () => {
    expect(
      resolveObservatoryRuntimeConfig({ port: "1" }, cwd).port,
    ).toBe(1);
  });

  it("allows the maximum valid port", () => {
    expect(
      resolveObservatoryRuntimeConfig(
        { port: "65535" },
        cwd,
      ).port,
    ).toBe(65_535);
  });

  it.each([
    "0",
    "65536",
    "-1",
    "1.5",
    "abc",
    "1e3",
    "Infinity",
  ])("rejects invalid port %s", (port) => {
    expect(() =>
      resolveObservatoryRuntimeConfig({ port }, cwd),
    ).toThrow();
  });

  it.each([
    "0",
    "-1",
    "120001",
    "1.5",
    "abc",
    "Infinity",
  ])("rejects invalid shutdown timeout %s", (shutdownTimeoutMs) => {
    expect(() =>
      resolveObservatoryRuntimeConfig(
        { shutdownTimeoutMs },
        cwd,
      ),
    ).toThrow();
  });

  it("rejects an empty data directory", () => {
    expect(() =>
      resolveObservatoryRuntimeConfig(
        { dataDirectory: "   " },
        cwd,
      ),
    ).toThrow("OBSERVATORY_DATA_DIR must be a valid directory path.");
  });

  it("rejects a data directory containing control characters", () => {
    expect(() =>
      resolveObservatoryRuntimeConfig(
        { dataDirectory: "data\ninvalid" },
        cwd,
      ),
    ).toThrow();
  });

  it("rejects an excessively long data directory", () => {
    expect(() =>
      resolveObservatoryRuntimeConfig(
        { dataDirectory: "a".repeat(4097) },
        cwd,
      ),
    ).toThrow();
  });

  it("rejects an invalid working directory", () => {
    expect(() =>
      resolveObservatoryRuntimeConfig({}, " "),
    ).toThrow("A valid working directory is required.");
  });

  it("does not mutate the supplied configuration", () => {
    const input = {
      port: "5000",
      dataDirectory: "custom-data",
      shutdownTimeoutMs: "20000",
    };

    const original = { ...input };

    resolveObservatoryRuntimeConfig(input, cwd);

    expect(input).toEqual(original);
  });

  it("returns an immutable configuration object", () => {
    const config = resolveObservatoryRuntimeConfig({}, cwd);

    expect(Object.isFrozen(config)).toBe(true);
  });
});
