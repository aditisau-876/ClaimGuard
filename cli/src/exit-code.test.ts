
import { describe, expect, it } from "vitest";

import { getCliExitCode } from "./exit-code.js";

describe("CLI exit codes", () => {
  it("returns zero for a successful result", () => {
    expect(getCliExitCode("success")).toBe(0);
  });

  it("returns one when risks require attention", () => {
    expect(getCliExitCode("risk")).toBe(1);
  });

  it("returns two for invalid input or execution errors", () => {
    expect(getCliExitCode("error")).toBe(2);
  });
});
