
import {
  describe,
  expect,
  it,
} from "vitest";

import {
  parseObservatoryResultsQuery,
} from "./observatory-results-query.js";

function createUrl(query = ""): URL {
  return new URL(
    `http://127.0.0.1:4318/api/observatory/results${query}`,
  );
}

describe("parseObservatoryResultsQuery", () => {
  it("uses default pagination values", () => {
    expect(
      parseObservatoryResultsQuery(createUrl()),
    ).toEqual({
      limit: 100,
      offset: 0,
    });
  });

  it("parses all supported filters", () => {
    expect(
      parseObservatoryResultsQuery(
        createUrl(
          "?scanId=scan-001&severity=critical&ruleId=CB001&limit=25&offset=5",
        ),
      ),
    ).toEqual({
      scanId: "scan-001",
      severity: "critical",
      ruleId: "CB001",
      limit: 25,
      offset: 5,
    });
  });

  it("accepts every supported severity", () => {
    for (const severity of [
      "critical",
      "high",
      "medium",
      "low",
      "info",
    ]) {
      expect(
        parseObservatoryResultsQuery(
          createUrl(`?severity=${severity}`),
        ).severity,
      ).toBe(severity);
    }
  });

  it("rejects an unsupported severity", () => {
    expect(() =>
      parseObservatoryResultsQuery(
        createUrl("?severity=urgent"),
      ),
    ).toThrow("Invalid severity filter.");
  });

  it("rejects unknown query parameters", () => {
    expect(() =>
      parseObservatoryResultsQuery(
        createUrl("?admin=true"),
      ),
    ).toThrow(
      'Unsupported results query parameter: admin.',
    );
  });

  it("rejects repeated scan ID parameters", () => {
    expect(() =>
      parseObservatoryResultsQuery(
        createUrl("?scanId=one&scanId=two"),
      ),
    ).toThrow(
      'Query parameter "scanId" must not be repeated.',
    );
  });

  it("rejects repeated severity parameters", () => {
    expect(() =>
      parseObservatoryResultsQuery(
        createUrl("?severity=high&severity=low"),
      ),
    ).toThrow(
      'Query parameter "severity" must not be repeated.',
    );
  });

  it("rejects empty scan IDs", () => {
    expect(() =>
      parseObservatoryResultsQuery(
        createUrl("?scanId=%20%20"),
      ),
    ).toThrow("scanId cannot be empty.");
  });

  it("rejects empty rule IDs", () => {
    expect(() =>
      parseObservatoryResultsQuery(
        createUrl("?ruleId="),
      ),
    ).toThrow("ruleId cannot be empty.");
  });

  it("rejects surrounding whitespace in identifiers", () => {
    expect(() =>
      parseObservatoryResultsQuery(
        createUrl("?scanId=%20scan-001"),
      ),
    ).toThrow(
      "scanId cannot contain surrounding whitespace.",
    );
  });

  it("rejects identifiers exceeding their maximum lengths", () => {
    expect(() =>
      parseObservatoryResultsQuery(
        createUrl(`?scanId=${"a".repeat(129)}`),
      ),
    ).toThrow(
      "scanId cannot exceed 128 characters.",
    );

    expect(() =>
      parseObservatoryResultsQuery(
        createUrl(`?ruleId=${"a".repeat(65)}`),
      ),
    ).toThrow(
      "ruleId cannot exceed 64 characters.",
    );
  });

  it("rejects control characters in identifiers", () => {
    expect(() =>
      parseObservatoryResultsQuery(
        createUrl("?scanId=scan%00one"),
      ),
    ).toThrow(
      "scanId contains invalid control characters.",
    );
  });

  it("rejects non-integer limits", () => {
    expect(() =>
      parseObservatoryResultsQuery(
        createUrl("?limit=1.5"),
      ),
    ).toThrow("Result limit must be an integer.");
  });

  it("rejects limits outside the allowed range", () => {
    for (const limit of ["0", "1001"]) {
      expect(() =>
        parseObservatoryResultsQuery(
          createUrl(`?limit=${limit}`),
        ),
      ).toThrow(
        "Result limit must be between 1 and 1000.",
      );
    }
  });

  it("rejects unsafe integer limits", () => {
    expect(() =>
      parseObservatoryResultsQuery(
        createUrl("?limit=9007199254740992"),
      ),
    ).toThrow(
      "Result limit must be between 1 and 1000.",
    );
  });

  it("rejects negative offsets", () => {
    expect(() =>
      parseObservatoryResultsQuery(
        createUrl("?offset=-1"),
      ),
    ).toThrow(
      "Result offset must be a non-negative integer.",
    );
  });

  it("rejects non-integer offsets", () => {
    expect(() =>
      parseObservatoryResultsQuery(
        createUrl("?offset=2.5"),
      ),
    ).toThrow(
      "Result offset must be a non-negative integer.",
    );
  });

  it("rejects unsafe offsets", () => {
    expect(() =>
      parseObservatoryResultsQuery(
        createUrl("?offset=9007199254740992"),
      ),
    ).toThrow(
      "Result offset is outside the supported range.",
    );
  });

  it("does not mutate the supplied URL", () => {
    const url = createUrl(
      "?scanId=scan-001&severity=high&limit=20",
    );

    const original = url.toString();

    parseObservatoryResultsQuery(url);

    expect(url.toString()).toBe(original);
  });
});
