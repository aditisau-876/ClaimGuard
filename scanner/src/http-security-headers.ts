
export const OBSERVATORY_HTTP_SECURITY_HEADERS:
  Readonly<Record<string, string>> = Object.freeze({
    "cache-control": "no-store",

    "content-security-policy":
      "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",

    "cross-origin-resource-policy": "same-origin",

    "permissions-policy":
      "camera=(), microphone=(), geolocation=()",

    "referrer-policy": "no-referrer",

    "x-content-type-options": "nosniff",

    "x-frame-options": "DENY",

    "x-permitted-cross-domain-policies": "none",
  });