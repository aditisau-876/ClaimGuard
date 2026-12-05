
export type ApiHealthStatus = "connected" | "disconnected";

export interface ApiHealthResult {
  status: ApiHealthStatus;
  checkedAt: string;
  error?: string;
}

export const API_HEALTH_ENDPOINT = "/claimguard-api/health";

export async function checkApiHealth(
  fetcher: typeof fetch = fetch,
): Promise<ApiHealthResult> {
  const checkedAt = new Date().toISOString();

  try {
    const response = await fetcher(API_HEALTH_ENDPOINT, {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      return {
        status: "disconnected",
        checkedAt,
        error: `API returned HTTP ${response.status}.`,
      };
    }

    return {
      status: "connected",
      checkedAt,
    };
  } catch (error) {
    return {
      status: "disconnected",
      checkedAt,
      error:
        error instanceof Error
          ? error.message
          : "Unable to connect to ClaimGuard API.",
    };
  }
}
