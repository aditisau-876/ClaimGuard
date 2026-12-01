import { describe, expect, it } from "vitest";
import { validateXdrInput } from "./input.js";
import { decodeTransactionXdr } from "./decoder.js";

describe("validateXdrInput", () => {
  it("rejects empty input", () => {
    const result = validateXdrInput("");

    expect(result.valid).toBe(false);
    expect(result.error).toContain("empty");
  });

  it("rejects invalid Base64 characters", () => {
    const result = validateXdrInput("abc@123!");

    expect(result.valid).toBe(false);
    expect(result.error).toContain("Base64");
  });

  it("rejects invalid Base64 length", () => {
    const result = validateXdrInput("abc");

    expect(result.valid).toBe(false);
    expect(result.error).toContain("length");
  });

  it("accepts syntactically valid Base64", () => {
    const result = validateXdrInput("QUJD");

    expect(result.valid).toBe(true);
    expect(result.normalizedXdr).toBe("QUJD");
  });

  it("normalizes multiline XDR input", () => {
    const result = validateXdrInput("QU\nJD");

    expect(result.valid).toBe(true);
    expect(result.normalizedXdr).toBe("QUJD");
  });

  it("rejects excessively long input", () => {
    const result = validateXdrInput("A".repeat(100_001));

    expect(result.valid).toBe(false);
    expect(result.error).toContain("maximum");
  });
});

describe("decodeTransactionXdr", () => {
  it("returns an input error for empty XDR", () => {
    const result = decodeTransactionXdr("", "testnet");

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.code).toBe("INVALID_INPUT");
    }
  });

  it("returns an input error for invalid Base64", () => {
    const result = decodeTransactionXdr("%%%invalid%%%", "testnet");

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.code).toBe("INVALID_INPUT");
    }
  });

  it("rejects Base64 that is not a valid transaction envelope", () => {
    const result = decodeTransactionXdr("QUJD", "testnet");

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.code).toBe("INVALID_XDR");
    }
  });
});