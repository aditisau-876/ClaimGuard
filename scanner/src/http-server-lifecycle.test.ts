
import {
  createServer,
  type RequestListener,
  type Server,
} from "node:http";

import { once } from "node:events";

import {
  afterEach,
  describe,
  expect,
  it,
} from "vitest";

import {
  closeHttpServerGracefully,
  validateShutdownTimeout,
} from "./http-server-lifecycle.js";

describe("HTTP server lifecycle", () => {
  const servers: Server[] = [];

  async function createTestServer(
    handler?: RequestListener,
  ): Promise<Server> {
    const server = createServer(handler);

    servers.push(server);

    server.listen(0, "127.0.0.1");

    await once(server, "listening");

    return server;
  }

  afterEach(async () => {
    await Promise.all(
      servers.map(async (server) => {
        if (!server.listening) {
          return;
        }

        await new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections();
        });
      }),
    );

    servers.length = 0;
  });

  it("validates shutdown timeout", () => {
    expect(() => validateShutdownTimeout(1)).not.toThrow();
    expect(() => validateShutdownTimeout(10_000)).not.toThrow();
    expect(() => validateShutdownTimeout(120_000)).not.toThrow();
  });

  it.each([
    0,
    -1,
    1.5,
    120_001,
    Number.NaN,
    Number.POSITIVE_INFINITY,
  ])(
    "rejects invalid shutdown timeout %s",
    (value) => {
      expect(
        () => validateShutdownTimeout(value),
      ).toThrow(/Shutdown timeout/);
    },
  );

  it("resolves immediately for an already stopped server", async () => {
    const server = createServer();

    await expect(
      closeHttpServerGracefully(server),
    ).resolves.toBeUndefined();
  });

  it("closes a listening server", async () => {
    const server = await createTestServer();

    expect(server.listening).toBe(true);

    await closeHttpServerGracefully(server);

    expect(server.listening).toBe(false);
  });

  it("uses the configured shutdown timeout", async () => {
    const server = await createTestServer();

    await expect(
      closeHttpServerGracefully(server, {
        timeoutMs: 100,
      }),
    ).resolves.toBeUndefined();

    expect(server.listening).toBe(false);
  });

  it("rejects invalid timeout before closing the server", async () => {
    const server = await createTestServer();

    expect(() =>
      closeHttpServerGracefully(server, {
        timeoutMs: 0,
      }),
    ).toThrow(/Shutdown timeout/);

    expect(server.listening).toBe(true);
  });
});
