
export type ClaimGuardNetwork = "mainnet" | "testnet";

export interface InspectorAnalyzeInput {
  network: ClaimGuardNetwork;
  xdr: string;
}

export interface BuilderClaimantInput {
  destination: string;
  predicate: unknown;
}

export interface BuilderInput {
  network: ClaimGuardNetwork;
  sourceAccount: string;
  sequenceNumber: string;
  asset: {
    code: string;
    issuer?: string;
  };
  amount: string;
  claimants: BuilderClaimantInput[];
  fee?: string;
  timeoutSeconds?: number;
}

export interface AnalysisReports {
  json: unknown;
  markdown: string;
}

export interface InspectorAnalyzeResponse {
  success?: boolean;
  transaction: unknown;
  parsed: unknown;
  analysis: unknown;
  reports: AnalysisReports;
  limitations?: string[];
}

export interface BuilderResponse {
  success?: boolean;
  network: ClaimGuardNetwork;
  transactionXdr: string;
  sourceAccount: string;
  sequenceNumber: string;
  operationCount: number;
  analysis: unknown;
  reviewRequired: boolean;
  blockingFindings: unknown[];
  warningFindings: unknown[];
  generatedAt: string;
  reports: AnalysisReports;
  signingNotice?: string;
}

export interface LiveCheckFinding {
  id: string;
  ruleId: string;
  severity: "critical" | "high" | "medium" | "low" | "info";
  title: string;
  explanation: string;
  whyItMatters: string;
  recommendation: string;
  evidence: {
    label: string;
    value: string;
  }[];
  source: "live";
  operationIndex?: number;
  claimant?: string;
}

export interface LiveChecksResponse {
  success: true;
  network: ClaimGuardNetwork;
  checkedAt: string;

  transaction: {
    sourceAccount: string;
    operationCount: number;
  };

  parsed: {
    totalOperations: number;
    claimableBalanceOperations: number;
    successfullyParsed: number;
    errors: unknown[];
  };

  liveChecks: {
    accountChecks: {
      accountId: string;
      exists: boolean;
      sequence?: string;
      balances: {
        assetCode: string;
        assetIssuer?: string;
        balance: string;
        limit?: string;
        isAuthorized?: boolean;
        isAuthorizedToMaintainLiabilities?: boolean;
      }[];
    }[];

    /**
     * Issuer-level controls only.
     * Recipient authorization is reported on account balances.
     */
    assetChecks: {
      assetCode: string;
      assetIssuer: string;
      authRequired: boolean;
      authRevocable: boolean;
      clawbackEnabled: boolean;
    }[];

    reserveChecks: {
      baseReserve: string;
      minimumBalance: string;
      availableBalance: string;
      requiredBalance: string;
      sufficient: boolean;
    }[];

    findings: LiveCheckFinding[];
  };

  limitations: string[];
}

export class AnalysisApiError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "AnalysisApiError";
  }
}

async function request<T>(
  endpoint: string,
  body: unknown,
): Promise<T> {
  let response: Response;

  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AnalysisApiError(
      "Cannot connect to the ClaimGuard API. Check that the API server is running on port 4330.",
      0,
    );
  }

  const payload: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    let message = `Request failed with HTTP ${response.status}.`;
    let code: string | undefined;

    if (
      typeof payload === "object" &&
      payload !== null &&
      "error" in payload
    ) {
      const error = payload.error;

      if (typeof error === "string") {
        message = error;
      } else if (typeof error === "object" && error !== null) {
        if (
          "message" in error &&
          typeof error.message === "string"
        ) {
          message = error.message;
        }

        if ("code" in error && typeof error.code === "string") {
          code = error.code;
        }
      }
    }

    throw new AnalysisApiError(message, response.status, code);
  }

  if (payload === null || typeof payload !== "object") {
    throw new AnalysisApiError(
      "The ClaimGuard API returned an invalid response.",
      response.status,
    );
  }

  return payload as T;
}

export const analysisApi = {
  analyzeTransaction(input: InspectorAnalyzeInput) {
    return request<InspectorAnalyzeResponse>(
      "/api/inspector/analyze",
      input,
    );
  },

  buildTransaction(input: BuilderInput) {
    return request<BuilderResponse>(
      "/api/builder/build",
      input,
    );
  },

  runLiveChecks(input: InspectorAnalyzeInput) {
    return request<LiveChecksResponse>(
      "/api/live-checks",
      input,
    );
  },
};
