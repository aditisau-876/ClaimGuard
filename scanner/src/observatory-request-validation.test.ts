
import {
  describe,
  expect,
  it,
} from "vitest";

import {
  parseObservatoryScanRequest,
} from "./observatory-request-validation.js";

const validRequest = {
  checkpointPath: "./data/observatory-checkpoint.json",
  pageLimit: 100,
  maxRecords: 500,
  requestDelayMs: 250,
  checkpointEveryPages: 2,
  resume: true,
  historyLimit: 25,
};

describe("Observatory scan request validation", () => {
  it("accepts a valid scan request", () => {
    expect(
      parseObservatoryScanRequest(validRequest),
    ).toEqual(validRequest);
  });

  it("accepts a request with only checkpointPath", () => {
    expect(
      parseObservatoryScanRequest({
        checkpointPath: "./data/checkpoint.json",
      }),
    ).toEqual({
      checkpointPath: "./data/checkpoint.json",
    });
  });

  it("rejects non-object input", () => {
    expect(() =>
      parseObservatoryScanRequest([]),
    ).toThrow("Scan options must be a JSON object.");
  });

  it("rejects missing checkpointPath", () => {
    expect(() =>
      parseObservatoryScanRequest({
        pageLimit: 100,
      }),
    ).toThrow("checkpointPath is required.");
  });

  it("rejects blank checkpointPath", () => {
    expect(() =>
      parseObservatoryScanRequest({
        checkpointPath: "  ",
      }),
    ).toThrow("checkpointPath is required.");
  });

  it("rejects excessively long checkpointPath", () => {
    expect(() =>
      parseObservatoryScanRequest({
        checkpointPath: "a".repeat(4097),
      }),
    ).toThrow("checkpointPath is too long.");
  });

  it("rejects unknown fields", () => {
    expect(() =>
      parseObservatoryScanRequest({
        ...validRequest,
        privateKey: "not-allowed",
      }),
    ).toThrow("Unsupported scan option: privateKey.");
  });

  it("accepts a secure public Horizon URL", () => {
    expect(
      parseObservatoryScanRequest({
        checkpointPath: "./checkpoint.json",
        horizonUrl: "https://horizon.stellar.org",
      }).horizonUrl,
    ).toBe("https://horizon.stellar.org");
  });

  it("accepts HTTP localhost for development", () => {
    expect(
      parseObservatoryScanRequest({
        checkpointPath: "./checkpoint.json",
        horizonUrl: "http://localhost:8000",
      }).horizonUrl,
    ).toBe("http://localhost:8000");
  });

  it("rejects public HTTP Horizon URLs", () => {
    expect(() =>
      parseObservatoryScanRequest({
        checkpointPath: "./checkpoint.json",
        horizonUrl: "http://example.com",
      }),
    ).toThrow("horizonUrl must use HTTPS, except for localhost.");
  });

  it("rejects invalid Horizon URLs", () => {
    expect(() =>
      parseObservatoryScanRequest({
        checkpointPath: "./checkpoint.json",
        horizonUrl: "not-a-url",
      }),
    ).toThrow("horizonUrl must be a valid URL.");
  });

  it("rejects Horizon URLs with credentials", () => {
    expect(() =>
      parseObservatoryScanRequest({
        checkpointPath: "./checkpoint.json",
        horizonUrl: "https://user:password@example.com",
      }),
    ).toThrow(
      "horizonUrl cannot contain credentials, query parameters, or a fragment.",
    );
  });

  it("rejects Horizon URLs with query parameters", () => {
    expect(() =>
      parseObservatoryScanRequest({
        checkpointPath: "./checkpoint.json",
        horizonUrl: "https://horizon.stellar.org?token=test",
      }),
    ).toThrow(
      "horizonUrl cannot contain credentials, query parameters, or a fragment.",
    );
  });

  it("rejects pageLimit outside the supported range", () => {
    for (const pageLimit of [0, 201, 1.5, -1]) {
      expect(() =>
        parseObservatoryScanRequest({
          checkpointPath: "./checkpoint.json",
          pageLimit,
        }),
      ).toThrow("pageLimit must be an integer between 1 and 200.");
    }
  });

  it("rejects invalid maxRecords", () => {
    for (const maxRecords of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() =>
        parseObservatoryScanRequest({
          checkpointPath: "./checkpoint.json",
          maxRecords,
        }),
      ).toThrow("maxRecords must be an integer at least 1.");
    }
  });

  it("rejects invalid checkpointEveryPages", () => {
    expect(() =>
      parseObservatoryScanRequest({
        checkpointPath: "./checkpoint.json",
        checkpointEveryPages: 0,
      }),
    ).toThrow(
      "checkpointEveryPages must be an integer at least 1.",
    );
  });

  it("rejects invalid requestDelayMs", () => {
    for (const requestDelayMs of [-1, 60_001, Infinity, NaN]) {
      expect(() =>
        parseObservatoryScanRequest({
          checkpointPath: "./checkpoint.json",
          requestDelayMs,
        }),
      ).toThrow(
        "requestDelayMs must be between 0 and 60000.",
      );
    }
  });

  it("accepts zero request delay", () => {
    expect(
      parseObservatoryScanRequest({
        checkpointPath: "./checkpoint.json",
        requestDelayMs: 0,
      }).requestDelayMs,
    ).toBe(0);
  });

  it("rejects non-boolean resume", () => {
    expect(() =>
      parseObservatoryScanRequest({
        checkpointPath: "./checkpoint.json",
        resume: "yes",
      }),
    ).toThrow("resume must be a boolean.");
  });

  it("rejects blank scanId", () => {
    expect(() =>
      parseObservatoryScanRequest({
        checkpointPath: "./checkpoint.json",
        scanId: " ",
      }),
    ).toThrow(
      "scanId must be a non-empty string of at most 128 characters.",
    );
  });

  it("rejects excessively long scanId", () => {
    expect(() =>
      parseObservatoryScanRequest({
        checkpointPath: "./checkpoint.json",
        scanId: "x".repeat(129),
      }),
    ).toThrow(
      "scanId must be a non-empty string of at most 128 characters.",
    );
  });

  it("rejects invalid historyLimit", () => {
    for (const historyLimit of [0, -1, 1001, 1.5]) {
      expect(() =>
        parseObservatoryScanRequest({
          checkpointPath: "./checkpoint.json",
          historyLimit,
        }),
      ).toThrow(
        "historyLimit must be an integer between 1 and 1000.",
      );
    }
  });

  it("does not mutate the supplied request", () => {
    const request = { ...validRequest };

    parseObservatoryScanRequest(request);

    expect(request).toEqual(validRequest);
  });
});
