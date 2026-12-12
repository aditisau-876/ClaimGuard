
const GET_ONLY_PATHS = new Set<string>([
  "/health/live",
  "/health/ready",
  "/health/metrics",
  "/metrics",

  "/api/observatory/overview",
  "/api/observatory/snapshot",
  "/api/observatory/history",
  "/api/observatory/results",
]);

const POST_ONLY_PATHS = new Set<string>([
  "/api/observatory/scans",
]);

export function getAllowedObservatoryMethods(
  pathname: string,
): readonly string[] | null {
  if (GET_ONLY_PATHS.has(pathname)) {
    return ["GET"];
  }

  if (POST_ONLY_PATHS.has(pathname)) {
    return ["POST"];
  }

  return null;
}

export function isAllowedObservatoryMethod(
  pathname: string,
  method: string | undefined,
): boolean {
  const allowedMethods =
    getAllowedObservatoryMethods(pathname);

  if (allowedMethods === null) {
    return true;
  }

  return allowedMethods.includes(
    (method ?? "").toUpperCase(),
  );
}
