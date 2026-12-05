
import type {
  AccountBalance,
  AccountInfo,
  AssetInfo,
  ClaimableBalanceOperation,
  LiveCheckResult,
  ReserveInfo,
  RiskFinding,
} from "@claimguard/shared";

import {
  HorizonClient,
  type HorizonAccountResponse,
} from "./client.js";

export interface LiveCheckOptions {
  client: HorizonClient;
  operations: ClaimableBalanceOperation[];
}

const STROOPS_PER_XLM = 10_000_000n;

function toUnits(value: string): bigint {
  if (!/^\d+(\.\d{1,7})?$/.test(value)) {
    throw new Error(`Invalid Stellar amount: ${value}`);
  }

  const [whole = "0", fraction = ""] = value.split(".");
  const paddedFraction = fraction.padEnd(7, "0");

  return (
    BigInt(whole) * STROOPS_PER_XLM +
    BigInt(paddedFraction || "0")
  );
}

function fromUnits(value: bigint): string {
  const whole = value / STROOPS_PER_XLM;
  const fraction = (value % STROOPS_PER_XLM)
    .toString()
    .padStart(7, "0");

  return `${whole}.${fraction}`;
}

function mapAccountBalance(
  balance: HorizonAccountResponse["balances"][number],
): AccountBalance {
  const assetCode =
    balance.asset_type === "native"
      ? "XLM"
      : balance.asset_code ?? "UNKNOWN";

  return {
    assetCode,
    balance: balance.balance,
    ...(balance.asset_issuer
      ? { assetIssuer: balance.asset_issuer }
      : {}),
    ...(balance.limit !== undefined
      ? { limit: balance.limit }
      : {}),
    ...(balance.is_authorized !== undefined
      ? { isAuthorized: balance.is_authorized }
      : {}),
    ...(balance.is_authorized_to_maintain_liabilities !== undefined
      ? {
          isAuthorizedToMaintainLiabilities:
            balance.is_authorized_to_maintain_liabilities,
        }
      : {}),
  };
}

function mapAccount(
  account: HorizonAccountResponse,
): AccountInfo {
  return {
    accountId: account.account_id,
    exists: true,
    sequence: account.sequence,
    balances: account.balances.map(mapAccountBalance),
  };
}

function findBalance(
  account: HorizonAccountResponse,
  assetCode: string,
  assetIssuer?: string,
): HorizonAccountResponse["balances"][number] | undefined {
  return account.balances.find((balance) => {
    if (assetCode === "XLM") {
      return balance.asset_type === "native";
    }

    return (
      balance.asset_code === assetCode &&
      balance.asset_issuer === assetIssuer
    );
  });
}

function createFinding(
  input: Omit<RiskFinding, "id" | "source"> & {
    id: string;
  },
): RiskFinding {
  return {
    ...input,
    source: "live",
  };
}

function unknownFinding(
  subject: string,
  error: unknown,
  operationIndex?: number,
): RiskFinding {
  const message =
    error instanceof Error
      ? error.message
      : "Unknown Horizon lookup error";

  return createFinding({
    id: `LIVE_UNKNOWN_${subject}`,
    ruleId: "LIVE_UNKNOWN",
    severity: "info",
    title: "Live check could not be completed",
    explanation:
      `ClaimGuard could not verify ${subject} using Horizon.`,
    whyItMatters:
      "A failed network lookup is not proof that an account, trustline, or asset is invalid.",
    recommendation:
      "Retry the live check when Horizon is reachable. Do not treat this result as a successful verification.",
    evidence: [
      {
        label: "Lookup error",
        value: message,
      },
    ],
    ...(operationIndex !== undefined
      ? { operationIndex }
      : {}),
  });
}

function checkRecipientTrustline(
  account: HorizonAccountResponse,
  operation: ClaimableBalanceOperation,
  recipient: string,
): RiskFinding | undefined {
  if (operation.assetCode === "XLM") {
    return undefined;
  }

  const trustline = findBalance(
    account,
    operation.assetCode,
    operation.assetIssuer,
  );

  if (!trustline) {
    return createFinding({
      id: `CB004_${operation.operationIndex}_${recipient}`,
      ruleId: "CB004",
      severity: "high",
      title: "Recipient trustline is missing",
      explanation:
        `${recipient} does not have a trustline for ${operation.assetCode}.`,
      whyItMatters:
        "The recipient cannot receive this issued asset without the required trustline.",
      recommendation:
        "Have the recipient establish the trustline before creating the claimable balance.",
      evidence: [
        {
          label: "Recipient",
          value: recipient,
        },
        {
          label: "Asset",
          value: operation.assetCode,
        },
        {
          label: "Issuer",
          value: operation.assetIssuer ?? "Unknown",
        },
      ],
      operationIndex: operation.operationIndex,
      claimant: recipient,
    });
  }

  if (trustline.is_authorized === false) {
    return createFinding({
      id: `CB004_${operation.operationIndex}_${recipient}`,
      ruleId: "CB004",
      severity: "high",
      title: "Recipient trustline is not authorized",
      explanation:
        `${recipient} has the trustline, but it is not authorized to hold this asset.`,
      whyItMatters:
        "The recipient may be unable to claim the issued asset while authorization is missing.",
      recommendation:
        "Ask the asset issuer to authorize the recipient's trustline before creating the claimable balance.",
      evidence: [
        {
          label: "Recipient",
          value: recipient,
        },
        {
          label: "Asset",
          value: operation.assetCode,
        },
        {
          label: "Trustline authorized",
          value: "No",
        },
      ],
      operationIndex: operation.operationIndex,
      claimant: recipient,
    });
  }
  if (trustline.is_authorized === undefined) {
  return unknownFinding(
    `authorization status for ${operation.assetCode} trustline held by ${recipient}`,
    new Error(
      "Horizon did not include the is_authorized field for this trustline.",
    ),
    operation.operationIndex,
  );
}

  return undefined;
}

function checkIssuerFlags(
  issuerAccount: HorizonAccountResponse,
  operation: ClaimableBalanceOperation,
): AssetInfo {
  return {
    assetCode: operation.assetCode,
    assetIssuer: issuerAccount.account_id,
    authRequired: issuerAccount.flags.auth_required,
    authRevocable: issuerAccount.flags.auth_revocable,
    clawbackEnabled:
      issuerAccount.flags.auth_clawback_enabled,
  };
}

function calculateReserve(
  account: HorizonAccountResponse,
  baseReserve: string,
  operation: ClaimableBalanceOperation,
): ReserveInfo {
  const nativeBalance = account.balances.find(
    (balance) => balance.asset_type === "native",
  );

  const balanceUnits = toUnits(
    nativeBalance?.balance ?? "0",
  );

  const reserveUnits = toUnits(baseReserve);

  const minimumBalanceUnits =
    BigInt(
      2 +
        account.subentry_count +
        account.num_sponsoring -
        account.num_sponsored,
    ) * reserveUnits;

  const availableUnits =
    balanceUnits > minimumBalanceUnits
      ? balanceUnits - minimumBalanceUnits
      : 0n;

  const requiredUnits =
    operation.assetCode === "XLM"
      ? toUnits(operation.amount)
      : 0n;

  return {
    baseReserve,
    minimumBalance: fromUnits(minimumBalanceUnits),
    availableBalance: fromUnits(availableUnits),
    requiredBalance: fromUnits(requiredUnits),
    sufficient: availableUnits >= requiredUnits,
  };
}

function checkSenderAssetFunds(
  sender: HorizonAccountResponse,
  operation: ClaimableBalanceOperation,
): boolean {
  const balance = findBalance(
    sender,
    operation.assetCode,
    operation.assetIssuer,
  );

  if (!balance) {
    return false;
  }

  return (
    toUnits(balance.balance) >=
    toUnits(operation.amount)
  );
}

export async function runLiveChecks(
  options: LiveCheckOptions,
): Promise<LiveCheckResult> {
  const {
    client,
    operations,
  } = options;

  const accountChecks: AccountInfo[] = [];
  const assetChecks: AssetInfo[] = [];
  const reserveChecks: ReserveInfo[] = [];
  const findings: RiskFinding[] = [];

  const accountCache = new Map<
    string,
    Promise<HorizonAccountResponse | null>
  >();

  function loadAccount(
    accountId: string,
  ): Promise<HorizonAccountResponse | null> {
    let request = accountCache.get(accountId);

    if (!request) {
      request = client.getAccount(accountId);
      accountCache.set(accountId, request);
    }

    return request;
  }

  let baseReserve: string | undefined;

  try {
    baseReserve = await client.getBaseReserve();
  } catch (error) {
    findings.push(
      unknownFinding("latest ledger reserve", error),
    );
  }

  for (const operation of operations) {
    const recipients = [
      ...new Set(
        operation.claimants.map(
          (claimant) => claimant.destination,
        ),
      ),
    ];

    for (const recipient of recipients) {
      try {
        const account = await loadAccount(recipient);

        if (!account) {
          accountChecks.push({
            accountId: recipient,
            exists: false,
            balances: [],
          });

          findings.push(
            createFinding({
              id: `CB007_${operation.operationIndex}_${recipient}`,
              ruleId: "CB007",
              severity: "medium",
              title: "Recipient account does not exist",
              explanation:
                `Horizon could not find the recipient account ${recipient}.`,
              whyItMatters:
                "The recipient must have an account before it can claim the balance.",
              recommendation:
                "Confirm the recipient address and ensure the account is created before relying on this claimable balance.",
              evidence: [
                {
                  label: "Recipient",
                  value: recipient,
                },
              ],
              operationIndex: operation.operationIndex,
              claimant: recipient,
            }),
          );

          continue;
        }

        accountChecks.push(mapAccount(account));

        const trustlineFinding = checkRecipientTrustline(
          account,
          operation,
          recipient,
        );

        if (trustlineFinding) {
          findings.push(trustlineFinding);
        }
      } catch (error) {
        findings.push(
          unknownFinding(
            `recipient account ${recipient}`,
            error,
            operation.operationIndex,
          ),
        );
      }
    }

    if (
      operation.assetCode !== "XLM" &&
      operation.assetIssuer
    ) {
      try {
        const issuer = await loadAccount(
          operation.assetIssuer,
        );

        if (!issuer) {
          findings.push(
            unknownFinding(
              `asset issuer ${operation.assetIssuer}`,
              new Error("Issuer account was not found."),
              operation.operationIndex,
            ),
          );
        } else {
          const assetInfo = checkIssuerFlags(
            issuer,
            operation,
          );

          assetChecks.push(assetInfo);

          if (
            assetInfo.authRequired ||
            assetInfo.clawbackEnabled ||
            assetInfo.authRevocable
          ) {
            findings.push(
              createFinding({
                id: `CB008_${operation.operationIndex}`,
                ruleId: "CB008",
                severity: "medium",
                title: "Issuer controls may affect the asset",
                explanation:
                  "The issuer has authorization, revocation, or clawback controls enabled.",
                whyItMatters:
                  "Issuer controls can affect whether a recipient may hold the asset or whether the asset can later be clawed back.",
                recommendation:
                  "Review the issuer's asset policy and confirm the recipient is authorized before creating the claimable balance.",
                evidence: [
                  {
                    label: "Issuer",
                    value: assetInfo.assetIssuer,
                  },
                  {
                    label: "Authorization required",
                    value: String(assetInfo.authRequired),
                  },
                  {
                    label: "Authorization revocable",
                    value: String(assetInfo.authRevocable),
                  },
                  {
                    label: "Clawback enabled",
                    value: String(assetInfo.clawbackEnabled),
                  },
                ],
                operationIndex: operation.operationIndex,
              }),
            );
          }
        }
      } catch (error) {
        findings.push(
          unknownFinding(
            `asset issuer ${operation.assetIssuer}`,
            error,
            operation.operationIndex,
          ),
        );
      }
    }

    if (operation.sourceAccount) {
      try {
        const sender = await loadAccount(
          operation.sourceAccount,
        );

        if (!sender) {
          findings.push(
            unknownFinding(
              `sender account ${operation.sourceAccount}`,
              new Error("Sender account was not found."),
              operation.operationIndex,
            ),
          );
        } else {
          if (baseReserve !== undefined) {
            const reserve = calculateReserve(
              sender,
              baseReserve,
              operation,
            );

            reserveChecks.push(reserve);

            if (!reserve.sufficient) {
              findings.push(
                createFinding({
                  id: `CB005_RESERVE_${operation.operationIndex}`,
                  ruleId: "CB005",
                  severity: "high",
                  title: "Sender may not have enough available XLM",
                  explanation:
                    "The sender's available XLM after its current minimum reserve is below the proposed native XLM amount.",
                  whyItMatters:
                    "The sender must maintain the minimum balance required by its existing account entries.",
                  recommendation:
                    "Increase the sender's XLM balance or review its existing reserve obligations before creating this balance.",
                  evidence: [
                    {
                      label: "Available after current reserve",
                      value: reserve.availableBalance,
                    },
                    {
                      label: "Required native amount",
                      value: reserve.requiredBalance,
                    },
                    {
                      label: "Current base reserve",
                      value: reserve.baseReserve,
                    },
                  ],
                  operationIndex: operation.operationIndex,
                }),
              );
            }
          }

          if (
            operation.assetCode !== "XLM" &&
            !checkSenderAssetFunds(sender, operation)
          ) {
            findings.push(
              createFinding({
                id: `CB005_ASSET_${operation.operationIndex}`,
                ruleId: "CB005",
                severity: "high",
                title: "Sender may not have enough of the payment asset",
                explanation:
                  "The sender's current balance of the specified asset is below the proposed claimable-balance amount.",
                whyItMatters:
                  "The create-claimable-balance operation cannot succeed if the sender cannot fund the specified amount.",
                recommendation:
                  "Verify the sender's asset balance and liabilities before submitting the transaction.",
                evidence: [
                  {
                    label: "Asset",
                    value: operation.assetCode,
                  },
                  {
                    label: "Required amount",
                    value: operation.amount,
                  },
                ],
                operationIndex: operation.operationIndex,
              }),
            );
          }
        }
      } catch (error) {
        findings.push(
          unknownFinding(
            `sender account ${operation.sourceAccount}`,
            error,
            operation.operationIndex,
          ),
        );
      }
    }
  }

  return {
    accountChecks,
    assetChecks,
    reserveChecks,
    findings,
    checkedAt: new Date().toISOString(),
  };
}
