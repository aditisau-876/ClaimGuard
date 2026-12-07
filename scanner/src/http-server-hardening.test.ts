
import {
  describe,
  expect,
  it,
} from "vitest";

import {
  createServer,
} from "node:http";

import {
  configureObservatoryHttpServer,
} from "./http-server-hardening.js";

describe("Observatory HTTP server hardening", () => {
  it("applies safe default timeout values", () => {
    const server = createServer();

    configureObservatoryHttpServer(server);

    expect(server.requestTimeout).toBe(30_000);
    expect(server.headersTimeout).toBe(10_000);
    expect(server.keepAliveTimeout).toBe(5_000);
    expect(server.maxHeadersCount).toBe(50);
  });

  it("accepts custom timeout values", () => {
    const server = createServer();

    configureObservatoryHttpServer(server, {
      requestTimeoutMs: 60_000,
      headersTimeoutMs: 15_000,
      keepAliveTimeoutMs: 8_000,
    });

    expect(server.requestTimeout).toBe(60_000);
    expect(server.headersTimeout).toBe(15_000);
    expect(server.keepAliveTimeout).toBe(8_000);
  });

  it("rejects a zero request timeout", () => {
    const server = createServer();

    expect(() =>
      configureObservatoryHttpServer(server, {
        requestTimeoutMs: 0,
      }),
    ).toThrow(
      "requestTimeoutMs must be a positive safe integer.",
    );
  });

  it("rejects a negative headers timeout", () => {
    const server = createServer();

    expect(() =>
      configureObservatoryHttpServer(server, {
        headersTimeoutMs: -1,
      }),
    ).toThrow(
      "headersTimeoutMs must be a positive safe integer.",
    );
  });

  it("rejects a fractional keep-alive timeout", () => {
    const server = createServer();

    expect(() =>
      configureObservatoryHttpServer(server, {
        keepAliveTimeoutMs: 1.5,
      }),
    ).toThrow(
      "keepAliveTimeoutMs must be a positive safe integer.",
    );
  });

  it("rejects headers timeout greater than request timeout", () => {
    const server = createServer();

    expect(() =>
      configureObservatoryHttpServer(server, {
        requestTimeoutMs: 5_000,
        headersTimeoutMs: 10_000,
      }),
    ).toThrow(
      "headersTimeoutMs cannot exceed requestTimeoutMs.",
    );
  });

  it("accepts equal header and request timeouts", () => {
    const server = createServer();

    configureObservatoryHttpServer(server, {
      requestTimeoutMs: 10_000,
      headersTimeoutMs: 10_000,
    });

    expect(server.requestTimeout).toBe(10_000);
    expect(server.headersTimeout).toBe(10_000);
  });
});
