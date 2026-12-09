
import {
  describe,
  expect,
  it,
} from "vitest";

import {
  OBSERVATORY_HTTP_SECURITY_HEADERS,
} from "./http-security-headers.js";

describe("Observatory HTTP security headers", () => {
  it("disables caching", () => {
    expect(
      OBSERVATORY_HTTP_SECURITY_HEADERS["cache-control"],
    ).toBe("no-store");
  });

  it("prevents MIME type sniffing", () => {
    expect(
      OBSERVATORY_HTTP_SECURITY_HEADERS[
        "x-content-type-options"
      ],
    ).toBe("nosniff");
  });

  it("prevents framing", () => {
    expect(
      OBSERVATORY_HTTP_SECURITY_HEADERS["x-frame-options"],
    ).toBe("DENY");
  });

  it("restricts browser resource loading", () => {
    expect(
      OBSERVATORY_HTTP_SECURITY_HEADERS[
        "content-security-policy"
      ],
    ).toContain("default-src 'none'");
  });

  it("prevents cross-origin resource sharing by default", () => {
    expect(
      OBSERVATORY_HTTP_SECURITY_HEADERS[
        "cross-origin-resource-policy"
      ],
    ).toBe("same-origin");
  });

  it("disables sensitive browser permissions", () => {
    expect(
      OBSERVATORY_HTTP_SECURITY_HEADERS[
        "permissions-policy"
      ],
    ).toContain("camera=()");
  });

  it("prevents referrer information from being sent", () => {
    expect(
      OBSERVATORY_HTTP_SECURITY_HEADERS["referrer-policy"],
    ).toBe("no-referrer");
  });

  it("disables legacy cross-domain policies", () => {
    expect(
      OBSERVATORY_HTTP_SECURITY_HEADERS[
        "x-permitted-cross-domain-policies"
      ],
    ).toBe("none");
  });

  it("does not enable permissive CORS", () => {
    expect(
      OBSERVATORY_HTTP_SECURITY_HEADERS[
        "access-control-allow-origin"
      ],
    ).toBeUndefined();
  });
});
