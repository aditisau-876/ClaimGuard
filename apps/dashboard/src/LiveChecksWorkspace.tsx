
import { useState, type FormEvent } from "react";
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CircleHelp,
  Clock3,
  Database,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from "lucide-react";

import {
  analysisApi,
  AnalysisApiError,
} from "./analysis-api";

import type {
  ClaimGuardNetwork,
  LiveChecksResponse,
} from "./analysis-api";

function getErrorMessage(error: unknown): string {
  if (error instanceof AnalysisApiError) {
    return error.message;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "An unexpected error occurred.";
}

function formatDate(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(date);
}

function JsonDetails({
  title,
  value,
}: {
  title: string;
  value: unknown;
}) {
  return (
    <details className="cg-live-json-details">
      <summary>{title}</summary>
      <pre>
        {JSON.stringify(value, null, 2) ?? "No data available."}
      </pre>
    </details>
  );
}

function StatCard({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: number;
  icon: typeof Activity;
}) {
  return (
    <article className="cg-live-stat-card">
      <div className="cg-live-stat-icon">
        <Icon size={19} />
      </div>

      <div>
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
    </article>
  );
}

function FindingCard({
  finding,
}: {
  finding: LiveChecksResponse["liveChecks"]["findings"][number];
}) {
  return (
    <article className="cg-live-finding">
      <div className="cg-live-finding-heading">
        <span
          className={`cg-live-severity cg-live-severity-${finding.severity}`}
        >
          {finding.severity}
        </span>

        <span className="cg-live-rule">{finding.ruleId}</span>
      </div>

      <h3>{finding.title}</h3>

      <p>{finding.explanation}</p>

      {finding.whyItMatters && (
        <div className="cg-live-detail">
          <strong>Why it matters</strong>
          <p>{finding.whyItMatters}</p>
        </div>
      )}

      {finding.recommendation && (
        <div className="cg-live-recommendation">
          <ShieldCheck size={16} />
          <div>
            <strong>Recommended action</strong>
            <p>{finding.recommendation}</p>
          </div>
        </div>
      )}

      {finding.evidence.length > 0 && (
        <div className="cg-live-evidence">
          {finding.evidence.map((item, index) => (
            <div key={`${item.label}-${index}`}>
              <span>{item.label}</span>
              <code>{item.value}</code>
            </div>
          ))}
        </div>
      )}
    </article>
  );
}

function AccountChecks({
  result,
}: {
  result: LiveChecksResponse;
}) {
  return (
    <section className="cg-live-panel">
      <div className="cg-live-section-heading">
        <div>
          <span className="cg-live-eyebrow">ACCOUNT VERIFICATION</span>
          <h2>Recipient accounts</h2>
        </div>

        <Database size={19} />
      </div>

      {result.liveChecks.accountChecks.length === 0 ? (
        <p className="cg-live-empty">
          No recipient account checks were returned.
        </p>
      ) : (
        <div className="cg-live-table">
          {result.liveChecks.accountChecks.map((account, index) => (
            <div
              className="cg-live-account-row"
              key={`${account.accountId}-${index}`}
            >
              <div className="cg-live-account-main">
                <code>{account.accountId}</code>

                <span
                  className={
                    account.exists
                      ? "cg-live-status cg-live-status-good"
                      : "cg-live-status cg-live-status-bad"
                  }
                >
                  {account.exists ? "Account exists" : "Not found"}
                </span>
              </div>

              {account.sequence && (
                <div className="cg-live-account-meta">
                  Sequence: {account.sequence}
                </div>
              )}

              {account.balances.length > 0 && (
                <div className="cg-live-balance-list">
                  {account.balances.map((balance, balanceIndex) => (
                    <div
                      key={`${balance.assetCode}-${balance.assetIssuer ?? "native"}-${balanceIndex}`}
                    >
                      <span>
                        {balance.assetCode}
                        {balance.assetIssuer
                          ? ` · ${balance.assetIssuer.slice(0, 8)}…`
                          : ""}
                      </span>

                      <strong>{balance.balance}</strong>

                      {balance.isAuthorized !== undefined && (
                        <span>
                          {balance.isAuthorized
                            ? "Authorized"
                            : "Not authorized"}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function AssetChecks({
  result,
}: {
  result: LiveChecksResponse;
}) {
  return (
    <section className="cg-live-panel">
      <div className="cg-live-section-heading">
        <div>
          <span className="cg-live-eyebrow">ISSUER VERIFICATION</span>
          <h2>Asset controls</h2>
        </div>

        <ShieldCheck size={19} />
      </div>

      {result.liveChecks.assetChecks.length === 0 ? (
        <p className="cg-live-empty">
          No issued-asset issuer checks were returned.
        </p>
      ) : (
        <div className="cg-live-asset-grid">
          {result.liveChecks.assetChecks.map((asset, index) => (
            <article
              className="cg-live-asset-card"
              key={`${asset.assetIssuer}-${asset.assetCode}-${index}`}
            >
              <strong>{asset.assetCode}</strong>
              <code>{asset.assetIssuer}</code>

              <div>
                <span>Authorization required</span>
                <strong>{asset.authRequired ? "Yes" : "No"}</strong>
              </div>

              <div>
                <span>Authorization revocable</span>
                <strong>{asset.authRevocable ? "Yes" : "No"}</strong>
              </div>

              <div>
                <span>Clawback enabled</span>
                <strong>{asset.clawbackEnabled ? "Yes" : "No"}</strong>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function ReserveChecks({
  result,
}: {
  result: LiveChecksResponse;
}) {
  return (
    <section className="cg-live-panel">
      <div className="cg-live-section-heading">
        <div>
          <span className="cg-live-eyebrow">FUNDING VERIFICATION</span>
          <h2>Sender reserve checks</h2>
        </div>

        <Wallet size={19} />
      </div>

      {result.liveChecks.reserveChecks.length === 0 ? (
        <p className="cg-live-empty">
          No reserve calculations were returned.
        </p>
      ) : (
        <div className="cg-live-reserve-grid">
          {result.liveChecks.reserveChecks.map((reserve, index) => (
            <article
              className="cg-live-reserve-card"
              key={index}
            >
              <div className="cg-live-reserve-status">
                {reserve.sufficient ? (
                  <CheckCircle2 size={17} />
                ) : (
                  <AlertCircle size={17} />
                )}

                {reserve.sufficient
                  ? "Sufficient according to this check"
                  : "Insufficient according to this check"}
              </div>

              <div>
                <span>Base reserve</span>
                <strong>{reserve.baseReserve} XLM</strong>
              </div>

              <div>
                <span>Minimum balance</span>
                <strong>{reserve.minimumBalance} XLM</strong>
              </div>

              <div>
                <span>Available balance</span>
                <strong>{reserve.availableBalance} XLM</strong>
              </div>

              <div>
                <span>Required amount</span>
                <strong>{reserve.requiredBalance} XLM</strong>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function ResultsView({
  result,
}: {
  result: LiveChecksResponse;
}) {
  const findingCount = result.liveChecks.findings.length;

  const blockingCount = result.liveChecks.findings.filter(
    (finding) =>
      finding.severity === "critical" ||
      finding.severity === "high",
  ).length;

  return (
    <div className="cg-live-results">
      <section className="cg-live-result-header">
        <div>
          <span className="cg-live-eyebrow">HORIZON PREFLIGHT RESULT</span>
          <h2>Live verification completed</h2>
          <p>
            Network: <strong>{result.network.toUpperCase()}</strong>
            {" · "}
            Checked: {formatDate(result.checkedAt)}
          </p>
        </div>

        <span className="cg-live-complete">
          <CheckCircle2 size={16} />
          Completed
        </span>
      </section>

      <div className="cg-live-stats">
        <StatCard
          label="Accounts checked"
          value={result.liveChecks.accountChecks.length}
          icon={Database}
        />

        <StatCard
          label="Asset checks"
          value={result.liveChecks.assetChecks.length}
          icon={ShieldCheck}
        />

        <StatCard
          label="Reserve checks"
          value={result.liveChecks.reserveChecks.length}
          icon={Wallet}
        />

        <StatCard
          label="Findings"
          value={findingCount}
          icon={Activity}
        />
      </div>

      {blockingCount > 0 && (
        <div className="cg-live-warning">
          <AlertCircle size={19} />
          <div>
            <strong>{blockingCount} high or critical finding(s)</strong>
            <p>
              Review these findings carefully before relying on this
              transaction. This is not a transaction approval.
            </p>
          </div>
        </div>
      )}

      {findingCount === 0 ? (
        <div className="cg-live-no-findings">
          <CheckCircle2 size={23} />
          <div>
            <strong>No live risk findings were reported.</strong>
            <p>
              This does not guarantee that a future transaction will
              succeed or that conditions will remain unchanged.
            </p>
          </div>
        </div>
      ) : (
        <section className="cg-live-panel">
          <div className="cg-live-section-heading">
            <div>
              <span className="cg-live-eyebrow">REVIEW REQUIRED</span>
              <h2>Live findings</h2>
            </div>

            <AlertCircle size={19} />
          </div>

          <div className="cg-live-findings">
            {result.liveChecks.findings.map((finding) => (
              <FindingCard key={finding.id} finding={finding} />
            ))}
          </div>
        </section>
      )}

      <AccountChecks result={result} />
      <AssetChecks result={result} />
      <ReserveChecks result={result} />

      <section className="cg-live-panel">
        <div className="cg-live-section-heading">
          <div>
            <span className="cg-live-eyebrow">TRANSACTION DETAILS</span>
            <h2>Parsed transaction</h2>
          </div>
          <Activity size={19} />
        </div>

        <div className="cg-live-transaction-grid">
          <div>
            <span>Source account</span>
            <code>{result.transaction.sourceAccount}</code>
          </div>

          <div>
            <span>Total operations</span>
            <strong>{result.transaction.operationCount}</strong>
          </div>

          <div>
            <span>Claimable balance operations</span>
            <strong>
              {result.parsed.claimableBalanceOperations}
            </strong>
          </div>

          <div>
            <span>Successfully parsed</span>
            <strong>{result.parsed.successfullyParsed}</strong>
          </div>
        </div>

        {result.parsed.errors.length > 0 && (
          <JsonDetails
            title="Parsing warnings"
            value={result.parsed.errors}
          />
        )}
      </section>

      <section className="cg-live-limitations">
        <div>
          <CircleHelp size={18} />
          <strong>Important limitations</strong>
        </div>

        <ul>
          {result.limitations.map((limitation, index) => (
            <li key={index}>{limitation}</li>
          ))}
        </ul>

        <p>
          These checks are a snapshot of Horizon data. They do not
          reserve funds, sign transactions, or guarantee future
          claimability.
        </p>
      </section>

      <JsonDetails
        title="Complete live-check response"
        value={result}
      />
    </div>
  );
}

export default function LiveChecksWorkspace() {
  const [network, setNetwork] =
    useState<ClaimGuardNetwork>("testnet");

  const [xdr, setXdr] = useState("");
  const [result, setResult] =
    useState<LiveChecksResponse | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (!xdr.trim()) {
      setError("Paste a transaction XDR before running live checks.");
      return;
    }

    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const response = await analysisApi.runLiveChecks({
        network,
        xdr: xdr.trim(),
      });

      setResult(response);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="cg-live-workspace">
      <header className="cg-live-header">
        <a href="/" className="cg-live-brand">
          <span className="cg-live-brand-icon">
            <ShieldCheck size={23} />
          </span>

          <span>
            <strong>CLAIMGUARD</strong>
            <small>Stellar claimable balance safety</small>
          </span>
        </a>

        <a href="/" className="cg-live-back">
          <ArrowLeft size={16} />
          Dashboard
        </a>
      </header>

      <section className="cg-live-intro">
        <span className="cg-live-eyebrow">
          STELLAR HORIZON · LIVE PREFLIGHT
        </span>

        <h1>Verify before you rely.</h1>

        <p>
          Check recipient accounts, issued-asset trustlines,
          issuer controls, and sender reserve conditions using
          live Stellar Horizon data.
        </p>
      </section>

      <section className="cg-live-form-panel">
        <div className="cg-live-form-heading">
          <div>
            <span className="cg-live-eyebrow">NEW LIVE CHECK</span>
            <h2>Transaction details</h2>
          </div>

          <Activity size={20} />
        </div>

        <form onSubmit={handleSubmit}>
          <label htmlFor="cg-live-network">
            Stellar network
          </label>

          <select
            id="cg-live-network"
            value={network}
            onChange={(event) =>
              setNetwork(event.target.value as ClaimGuardNetwork)
            }
            disabled={loading}
          >
            <option value="testnet">Stellar Testnet</option>
            <option value="mainnet">Stellar Mainnet</option>
          </select>

          <label htmlFor="cg-live-xdr">
            Transaction XDR
          </label>

          <textarea
            id="cg-live-xdr"
            value={xdr}
            onChange={(event) => setXdr(event.target.value)}
            placeholder="Paste the unsigned Stellar transaction XDR here..."
            rows={8}
            spellCheck={false}
            disabled={loading}
          />

          <div className="cg-live-form-help">
            <CircleHelp size={15} />
            Paste the transaction envelope XDR. Never paste a secret
            key, seed phrase, or wallet password.
          </div>

          {error && (
            <div className="cg-live-error">
              <AlertCircle size={17} />
              {error}
            </div>
          )}

          <button
            type="submit"
            className="cg-live-submit"
            disabled={loading || !xdr.trim()}
          >
            {loading ? (
              <>
                <LoaderCircle className="cg-live-spin" size={18} />
                Checking Horizon...
              </>
            ) : (
              <>
                <RefreshCw size={17} />
                Run Live Checks
              </>
            )}
          </button>
        </form>
      </section>

      {loading && (
        <div className="cg-live-loading">
          <LoaderCircle className="cg-live-spin" size={22} />
          <div>
            <strong>Contacting Stellar Horizon</strong>
            <p>
              Retrieving account, asset, and reserve information.
            </p>
          </div>
        </div>
      )}

      {result && <ResultsView result={result} />}

      <footer className="cg-live-footer">
        <Clock3 size={15} />
        Live results are time-specific. Always review the transaction
        in your trusted wallet before signing.
      </footer>
    </main>
  );
}
