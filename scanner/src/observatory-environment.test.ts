
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  resolveObservatoryRuntimeConfigFromEnvironment,
} from "./observatory-environment.js";

describe("Observatory environment configuration", () => {
  const cwd = "D:/Projects/ClaimGuard";

  it("uses defaults when no environment variables are provided", () => {
    const config = resolveObservatoryRuntimeConfigFromEnvironment(
      {},
      cwd,
    );

    expect(config).toEqual({
      port: 4318,
      dataDirectory: path.resolve(cwd, "data"),
      shutdownTimeoutMs: 10_000,
    });
  });

  it("reads the configured Observatory port", () => {
    const config = resolveObservatoryRuntimeConfigFromEnvironment(
      { OBSERVATORY_PORT: "5000" },
      cwd,
    );

    expect(config.port).toBe(5000);
  });

  it("supports the legacy Observatory port variable", () => {
    const config = resolveObservatoryRuntimeConfigFromEnvironment(
      { CLAIMGUARD_OBSERVATORY_PORT: "4402" },
      cwd,
    );

    expect(config.port).toBe(4402);
  });

  it("prefers OBSERVATORY_PORT when both port variables are present", () => {
    const config = resolveObservatoryRuntimeConfigFromEnvironment(
      {
        OBSERVATORY_PORT: "4403",
        CLAIMGUARD_OBSERVATORY_PORT: "4404",
      },
      cwd,
    );

    expect(config.port).toBe(4403);
  });

  it("reads the configured data directory", () => {
    const config = resolveObservatoryRuntimeConfigFromEnvironment(
      { OBSERVATORY_DATA_DIR: "./storage/observatory" },
      cwd,
    );

    expect(config.dataDirectory).toBe(
      path.resolve(cwd, "storage/observatory"),
    );
  });

  it("reads the configured shutdown timeout", () => {
    const config = resolveObservatoryRuntimeConfigFromEnvironment(
      { OBSERVATORY_SHUTDOWN_TIMEOUT_MS: "20000" },
      cwd,
    );

    expect(config.shutdownTimeoutMs).toBe(20_000);
  });

  it("reads all environment variables together", () => {
    const config = resolveObservatoryRuntimeConfigFromEnvironment(
      {
        OBSERVATORY_PORT: "5001",
        OBSERVATORY_DATA_DIR: "./production-data",
        OBSERVATORY_SHUTDOWN_TIMEOUT_MS: "15000",
      },
      cwd,
    );

    expect(config).toEqual({
      port: 5001,
      dataDirectory: path.resolve(cwd, "production-data"),
      shutdownTimeoutMs: 15_000,
    });
  });

  it("rejects an invalid environment port", () => {
    expect(() =>
      resolveObservatoryRuntimeConfigFromEnvironment(
        { OBSERVATORY_PORT: "70000" },
        cwd,
      ),
    ).toThrow("OBSERVATORY_PORT");
  });

  it("rejects an invalid environment data directory", () => {
    expect(() =>
      resolveObservatoryRuntimeConfigFromEnvironment(
        { OBSERVATORY_DATA_DIR: "   " },
        cwd,
      ),
    ).toThrow("OBSERVATORY_DATA_DIR");
  });

  it("rejects an invalid environment shutdown timeout", () => {
    expect(() =>
      resolveObservatoryRuntimeConfigFromEnvironment(
        { OBSERVATORY_SHUTDOWN_TIMEOUT_MS: "-100" },
        cwd,
      ),
    ).toThrow("OBSERVATORY_SHUTDOWN_TIMEOUT_MS");
  });

  it("does not mutate the supplied environment", () => {
    const environment: NodeJS.ProcessEnv = {
      OBSERVATORY_PORT: "5002",
      OBSERVATORY_DATA_DIR: "./custom-data",
      OBSERVATORY_SHUTDOWN_TIMEOUT_MS: "12000",
    };

    const original = { ...environment };

    resolveObservatoryRuntimeConfigFromEnvironment(
      environment,
      cwd,
    );

    expect(environment).toEqual(original);
  });

  it("returns an immutable configuration", () => {
    const config = resolveObservatoryRuntimeConfigFromEnvironment(
      {},
      cwd,
    );

    expect(Object.isFrozen(config)).toBe(true);
  });
});