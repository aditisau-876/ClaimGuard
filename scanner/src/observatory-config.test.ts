
import { describe, expect, it } from "vitest";

import {
  DEFAULT_OBSERVATORY_PORT,
  parseObservatoryPort,
} from "./observatory-config.js";

describe("parseObservatoryPort", () => {
  it("uses the default Observatory port", () => {
    expect(parseObservatoryPort({})).toBe(
      DEFAULT_OBSERVATORY_PORT,
    );
  });

  it("accepts a custom port", () => {
    expect(
      parseObservatoryPort({
        CLAIMGUARD_OBSERVATORY_PORT: "4400",
      }),
    ).toBe(4400);
  });

  it("trims whitespace", () => {
    expect(
      parseObservatoryPort({
        CLAIMGUARD_OBSERVATORY_PORT: " 4401 ",
      }),
    ).toBe(4401);
  });

  it("rejects non-numeric values", () => {
    expect(() =>
      parseObservatoryPort({
        CLAIMGUARD_OBSERVATORY_PORT: "abc",
      }),
    ).toThrow(/valid port number/i);
  });

  it("rejects zero", () => {
    expect(() =>
      parseObservatoryPort({
        CLAIMGUARD_OBSERVATORY_PORT: "0",
      }),
    ).toThrow(/between 1 and 65535/i);
  });

  it("rejects ports above 65535", () => {
    expect(() =>
      parseObservatoryPort({
        CLAIMGUARD_OBSERVATORY_PORT: "65536",
      }),
    ).toThrow(/between 1 and 65535/i);
  });

  it("rejects decimal values", () => {
    expect(() =>
      parseObservatoryPort({
        CLAIMGUARD_OBSERVATORY_PORT: "4318.5",
      }),
    ).toThrow(/valid port number/i);
  });

  it("rejects negative values", () => {
    expect(() =>
      parseObservatoryPort({
        CLAIMGUARD_OBSERVATORY_PORT: "-4318",
      }),
    ).toThrow(/valid port number/i);
  });
});
