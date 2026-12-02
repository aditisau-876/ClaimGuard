
import { beforeEach, describe, expect, it, vi } from "vitest";

import type {
  ClaimGuardAnalysis,
} from "@claimguard/shared";

import {
  decodeTransactionXdr,
} from "../xdr/index.js";

import {
  parseClaimableBalanceOperations,
} from "../parser/index.js";

import {
  analyzeClaimGuard,
} from "../analyzer/index.js";

import {
  analyzeXdr,
} from "./analyze-xdr.js";

vi.mock("../xdr/index.js", () => ({
  decodeTransactionXdr: vi.fn(),
}));

vi.mock("../parser/index.js", () => ({
  parseClaimableBalanceOperations: vi.fn(),
}));

vi.mock("../analyzer/index.js", () => ({
  analyzeClaimGuard: vi.fn(),
}));

const mockedDecode = vi.mocked(decodeTransactionXdr);
const mockedParse = vi.mocked(parseClaimableBalanceOperations);
const mockedAnalyze = vi.mocked(analyzeClaimGuard);

describe("analyzeXdr pipeline", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("returns a decoding failure without running later stages", () => {
    mockedDecode.mockReturnValue({
      success: false,
      code: "INVALID_XDR",
      error: "Invalid transaction XDR.",
    });

    const result = analyzeXdr(
      "invalid-xdr",
      {
        network: "testnet",
      },
    );

    expect(result).toEqual({
      success: false,
      stage: "decode",
      code: "INVALID_XDR",
      error: "Invalid transaction XDR.",
    });

    expect(mockedParse).not.toHaveBeenCalled();
    expect(mockedAnalyze).not.toHaveBeenCalled();
  });

  it("decodes, parses and analyzes in the correct order", () => {
    const rawOperation1 = {
      type: "createClaimableBalance",
      marker: "operation-1",
    };

    const rawOperation2 = {
      type: "payment",
      marker: "operation-2",
    };

    mockedDecode.mockReturnValue({
      success: true,
      transaction: {
        network: "testnet",
        envelopeType: "transaction",
        sourceAccount: "GTESTSOURCEACCOUNT",
        operations: [
          {
            index: 0,
            type: "createClaimableBalance",
            raw: rawOperation1,
          },
          {
            index: 1,
            type: "payment",
            raw: rawOperation2,
          },
        ],
        operationCount: 2,
        rawTransaction: {},
      },
    });

    mockedParse.mockReturnValue({
      operations: [],
      errors: [
        {
          operationIndex: 1,
          message: "Test parser warning.",
        },
      ],
      totalOperations: 2,
      claimableBalanceOperations: 0,
    });

    const fakeAnalysis = {
      version: "1.0.0",
      analyzedAt: "2026-01-01T00:00:00.000Z",
      network: "testnet",
      operations: [],
      findings: [],
      summary: {
        total: 0,
        critical: 0,
        high: 0,
        medium: 0,
        low: 0,
        info: 0,
      },
    } as unknown as ClaimGuardAnalysis;

    mockedAnalyze.mockReturnValue(fakeAnalysis);

    const analyzedAt = new Date(
      "2026-01-01T00:00:00.000Z",
    );

    const result = analyzeXdr(
      "valid-test-xdr",
      {
        network: "testnet",
        analyzedAt,
        balanceCreatedAt: 1767225600,
      },
    );

    // TEMPORARY DIAGNOSTIC: inspect real parser errors.
    console.log(
      "REAL XDR PARSER ERRORS:",
      result.success ? result.parsed.errors : result.error,
    );

    expect(result.success).toBe(true);

    if (!result.success) {
      throw new Error("Expected successful pipeline result.");
    }

    expect(result.network).toBe("testnet");

    expect(result.decodedTransaction).toEqual({
      envelopeType: "transaction",
      sourceAccount: "GTESTSOURCEACCOUNT",
      operationCount: 2,
    });

    expect(mockedDecode).toHaveBeenCalledWith(
      "valid-test-xdr",
      "testnet",
    );

    expect(mockedParse).toHaveBeenCalledWith(
      [rawOperation1, rawOperation2],
      "GTESTSOURCEACCOUNT",
    );

    expect(mockedAnalyze).toHaveBeenCalledWith(
      [],
      {
        network: "testnet",
        analyzedAt,
        balanceCreatedAt: 1767225600,
      },
    );

    expect(result.analysis).toBe(fakeAnalysis);

    expect(result.warnings).toEqual([
      "Operation 1: Test parser warning.",
    ]);
  });

  it("returns a successful result with no warnings when parsing succeeds", () => {
    mockedDecode.mockReturnValue({
      success: true,
      transaction: {
        network: "mainnet",
        envelopeType: "transaction",
        sourceAccount: "GTESTSOURCEACCOUNT",
        operations: [],
        operationCount: 0,
        rawTransaction: {},
      },
    });

    mockedParse.mockReturnValue({
      operations: [],
      errors: [],
      totalOperations: 0,
      claimableBalanceOperations: 0,
    });

    const fakeAnalysis = {
      version: "1.0.0",
      analyzedAt: "2026-01-01T00:00:00.000Z",
      network: "mainnet",
      operations: [],
      findings: [],
      summary: {
        total: 0,
        critical: 0,
        high: 0,
        medium: 0,
        low: 0,
        info: 0,
      },
    } as unknown as ClaimGuardAnalysis;

    mockedAnalyze.mockReturnValue(fakeAnalysis);

    const result = analyzeXdr(
      "valid-xdr",
      {
        network: "mainnet",
      },
    );

    expect(result.success).toBe(true);

    if (!result.success) {
      throw new Error("Expected successful pipeline result.");
    }

    expect(result.parsed.claimableBalanceOperations).toBe(0);
    expect(result.warnings).toEqual([]);
    expect(result.analysis).toBe(fakeAnalysis);
  });
});
