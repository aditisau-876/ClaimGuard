import { useState, type FormEvent } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  CircleAlert,
  Clipboard,
  Download,
  FileCode2,
  LoaderCircle,
  Plus,
  ScanSearch,
  ShieldCheck,
  Trash2,
} from "lucide-react";

import {
  analysisApi,
  AnalysisApiError,
} from "./analysis-api";

import type {
  BuilderResponse,
  ClaimGuardNetwork,
  InspectorAnalyzeResponse,
} from "./analysis-api";

type WorkspaceTab = "inspector" | "builder";

interface ClaimantDraft {
  id: number;
  destination: string;
  predicate: string;
}

const DEFAULT_PREDICATE = JSON.stringify(
  {
    kind: "beforeAbsolute",
    timestamp: "1798761600",
  },
  null,
  2,
);

function getErrorMessage(error: unknown): string {
  if (error instanceof AnalysisApiError) {
    return error.message;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "An unexpected error occurred.";
}

function pretty(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2) ?? "No data available.";
  } catch {
    return String(value);
  }
}

function downloadText(
  filename: string,
  content: string,
  mimeType: string,
) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);

  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  URL.revokeObjectURL(url);
}

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

function ResultBlock({
  title,
  value,
}: {
  title: string;
  value: unknown;
}) {
  return (
    <details className="cg-result-block">
      <summary>{title}</summary>
      <pre>{pretty(value)}</pre>
    </details>
  );
}

function ReportActions({
  reports,
  filename,
}: {
  reports: InspectorAnalyzeResponse["reports"];
  filename: string;
}) {
  return (
    <div className="cg-report-actions">
      <button
        type="button"
        className="cg-secondary-button"
        onClick={() =>
          downloadText(
            `${filename}.json`,
            pretty(reports.json),
            "application/json",
          )
        }
      >
        <Download size={15} />
        Download JSON
      </button>

      <button
        type="button"
        className="cg-secondary-button"
        onClick={() =>
          downloadText(
            `${filename}.md`,
            reports.markdown,
            "text/markdown",
          )
        }
      >
        <Download size={15} />
        Download Markdown
      </button>
    </div>
  );
}

function InspectorPanel() {
  const [network, setNetwork] =
    useState<ClaimGuardNetwork>("testnet");

  const [xdr, setXdr] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] =
    useState<InspectorAnalyzeResponse | null>(null);
  const [copied, setCopied] = useState(false);

  async function analyze(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setError(null);
    setResult(null);
    setCopied(false);

    if (!xdr.trim()) {
      setError("Paste a Stellar transaction XDR before analyzing.");
      return;
    }

    setLoading(true);

    try {
      const response = await analysisApi.analyzeTransaction({
        network,
        xdr: xdr.trim(),
      });

      setResult(response);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }

  async function copyReport() {
    if (!result) return;

    const success = await copyText(result.reports.markdown);
    setCopied(success);

    if (!success) {
      setError("Clipboard access failed. Please copy the report manually.");
    }
  }

  return (
    <div className="cg-tool-layout">
      <section className="cg-tool-card">
        <div className="cg-card-heading">
          <div className="cg-card-icon">
            <ScanSearch size={21} />
          </div>

          <div>
            <h2>Transaction Inspector</h2>
            <p>
              Decode and analyze a Stellar transaction before it is submitted.
            </p>
          </div>
        </div>

        <form onSubmit={analyze} className="cg-form">
          <div className="cg-field">
            <label htmlFor="inspector-network">Stellar network</label>

            <select
              id="inspector-network"
              value={network}
              onChange={(event) =>
                setNetwork(event.target.value as ClaimGuardNetwork)
              }
            >
              <option value="testnet">Testnet</option>
              <option value="mainnet">Mainnet</option>
            </select>
          </div>

          <div className="cg-field">
            <div className="cg-label-row">
              <label htmlFor="transaction-xdr">
                Transaction XDR
              </label>

              <span className="cg-field-hint">
                Base64-encoded Stellar transaction
              </span>
            </div>

            <textarea
              id="transaction-xdr"
              value={xdr}
              onChange={(event) => setXdr(event.target.value)}
              placeholder="Paste your Stellar transaction XDR here..."
              rows={8}
              spellCheck={false}
            />
          </div>

          <button
            type="submit"
            className="cg-primary-button"
            disabled={loading}
          >
            {loading ? (
              <>
                <LoaderCircle size={17} className="cg-spin" />
                Analyzing transaction...
              </>
            ) : (
              <>
                <ScanSearch size={17} />
                Analyze transaction
              </>
            )}
          </button>
        </form>

        {error && (
          <div className="cg-error">
            <CircleAlert size={17} />
            <span>{error}</span>
          </div>
        )}
      </section>

      {result && (
        <section className="cg-tool-card cg-output-card">
          <div className="cg-output-heading">
            <div>
              <div className="cg-success-label">
                <CheckCircle2 size={16} />
                Analysis completed
              </div>

              <h2>Inspection results</h2>
              <p>
                The transaction has been decoded and analyzed.
              </p>
            </div>

            <button
              type="button"
              className="cg-secondary-button"
              onClick={() => void copyReport()}
            >
              <Clipboard size={15} />
              {copied ? "Copied" : "Copy report"}
            </button>
          </div>

          <div className="cg-result-grid">
            <div className="cg-result-stat">
              <span>Network</span>
              <strong>{network.toUpperCase()}</strong>
            </div>

            <div className="cg-result-stat">
              <span>Analysis</span>
              <strong>Completed</strong>
            </div>
          </div>

          <ResultBlock
            title="Parsed transaction"
            value={result.parsed}
          />

          <ResultBlock
            title="Risk analysis and findings"
            value={result.analysis}
          />

          <ResultBlock
            title="Full JSON report"
            value={result.reports.json}
          />

          <details className="cg-result-block">
            <summary>Markdown safety report</summary>
            <pre>{result.reports.markdown}</pre>
          </details>

          {result.limitations && result.limitations.length > 0 && (
            <div className="cg-limitations">
              <strong>Analysis limitations</strong>

              <ul>
                {result.limitations.map((item, index) => (
                  <li key={`${index}-${item}`}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          <ReportActions
            reports={result.reports}
            filename="claimguard-inspection-report"
          />
        </section>
      )}
    </div>
  );
}

function BuilderPanel() {
  const [network, setNetwork] =
    useState<ClaimGuardNetwork>("testnet");

  const [sourceAccount, setSourceAccount] = useState("");
  const [sequenceNumber, setSequenceNumber] = useState("");
  const [assetCode, setAssetCode] = useState("XLM");
  const [issuer, setIssuer] = useState("");
  const [amount, setAmount] = useState("10");
  const [fee, setFee] = useState("100");

  const [claimants, setClaimants] = useState<ClaimantDraft[]>([
    {
      id: 1,
      destination: "",
      predicate: DEFAULT_PREDICATE,
    },
  ]);

  const [nextClaimantId, setNextClaimantId] = useState(2);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BuilderResponse | null>(null);
  const [copied, setCopied] = useState(false);

  function updateClaimant(
    id: number,
    field: "destination" | "predicate",
    value: string,
  ) {
    setClaimants((current) =>
      current.map((claimant) =>
        claimant.id === id
          ? { ...claimant, [field]: value }
          : claimant,
      ),
    );
  }

  function addClaimant() {
    setClaimants((current) => [
      ...current,
      {
        id: nextClaimantId,
        destination: "",
        predicate: DEFAULT_PREDICATE,
      },
    ]);

    setNextClaimantId((current) => current + 1);
  }

  function removeClaimant(id: number) {
    setClaimants((current) =>
      current.filter((claimant) => claimant.id !== id),
    );
  }

  async function build(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setError(null);
    setResult(null);
    setCopied(false);

    if (!sourceAccount.trim()) {
      setError("Enter the source account public key.");
      return;
    }

    if (!sequenceNumber.trim()) {
      setError("Enter the source account sequence number.");
      return;
    }

    if (!assetCode.trim()) {
      setError("Enter an asset code.");
      return;
    }

    if (!amount.trim()) {
      setError("Enter the claimable-balance amount.");
      return;
    }

    if (claimants.length === 0) {
      setError("Add at least one claimant.");
      return;
    }

    let parsedClaimants: Array<{
      destination: string;
      predicate: unknown;
    }>;

    try {
      parsedClaimants = claimants.map((claimant, index) => {
        if (!claimant.destination.trim()) {
          throw new Error(
            `Enter a destination public key for claimant ${index + 1}.`,
          );
        }

        let predicate: unknown;

        try {
          predicate = JSON.parse(claimant.predicate);
        } catch {
          throw new Error(
            `The predicate JSON for claimant ${index + 1} is invalid.`,
          );
        }

        if (
          typeof predicate !== "object" ||
          predicate === null ||
          Array.isArray(predicate)
        ) {
          throw new Error(
            `The predicate for claimant ${index + 1} must be a JSON object.`,
          );
        }

        return {
          destination: claimant.destination.trim(),
          predicate,
        };
      });
    } catch (parseError) {
      setError(getErrorMessage(parseError));
      return;
    }

    setLoading(true);

    try {
      const response = await analysisApi.buildTransaction({
        network,
        sourceAccount: sourceAccount.trim(),
        sequenceNumber: sequenceNumber.trim(),
        asset: {
          code: assetCode.trim(),
          ...(issuer.trim() ? { issuer: issuer.trim() } : {}),
        },
        amount: amount.trim(),
        claimants: parsedClaimants,
        ...(fee.trim() ? { fee: fee.trim() } : {}),
      });

      setResult(response);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }

  async function copyXdr() {
    if (!result) return;

    const success = await copyText(result.transactionXdr);
    setCopied(success);

    if (!success) {
      setError("Clipboard access failed. Please copy the XDR manually.");
    }
  }

  return (
    <div className="cg-tool-layout">
      <section className="cg-tool-card">
        <div className="cg-card-heading">
          <div className="cg-card-icon">
            <FileCode2 size={21} />
          </div>

          <div>
            <h2>Safe Balance Builder</h2>
            <p>
              Construct an unsigned Stellar claimable-balance transaction
              and analyze it before signing.
            </p>
          </div>
        </div>

        <form onSubmit={build} className="cg-form">
          <div className="cg-form-grid">
            <div className="cg-field">
              <label htmlFor="builder-network">Network</label>

              <select
                id="builder-network"
                value={network}
                onChange={(event) =>
                  setNetwork(event.target.value as ClaimGuardNetwork)
                }
              >
                <option value="testnet">Testnet</option>
                <option value="mainnet">Mainnet</option>
              </select>
            </div>

            <div className="cg-field">
              <label htmlFor="builder-fee">Fee (stroops)</label>

              <input
                id="builder-fee"
                value={fee}
                onChange={(event) => setFee(event.target.value)}
                inputMode="numeric"
                placeholder="100"
              />
            </div>
          </div>

          <div className="cg-field">
            <label htmlFor="builder-source">
              Source account public key
            </label>

            <input
              id="builder-source"
              value={sourceAccount}
              onChange={(event) => setSourceAccount(event.target.value)}
              placeholder="G..."
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          <div className="cg-field">
            <label htmlFor="builder-sequence">
              Account sequence number
            </label>

            <input
              id="builder-sequence"
              value={sequenceNumber}
              onChange={(event) => setSequenceNumber(event.target.value)}
              placeholder="Enter the current account sequence number"
              inputMode="numeric"
            />
          </div>

          <div className="cg-section-divider">
            <span>Asset details</span>
          </div>

          <div className="cg-form-grid">
            <div className="cg-field">
              <label htmlFor="builder-asset-code">Asset code</label>

              <input
                id="builder-asset-code"
                value={assetCode}
                onChange={(event) => setAssetCode(event.target.value)}
                placeholder="XLM"
              />
            </div>

            <div className="cg-field">
              <label htmlFor="builder-amount">Amount</label>

              <input
                id="builder-amount"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="10"
                inputMode="decimal"
              />
            </div>
          </div>

          {assetCode.trim().toUpperCase() !== "XLM" && (
            <div className="cg-field">
              <label htmlFor="builder-issuer">Asset issuer public key</label>

              <input
                id="builder-issuer"
                value={issuer}
                onChange={(event) => setIssuer(event.target.value)}
                placeholder="G..."
                autoComplete="off"
                spellCheck={false}
              />
            </div>
          )}

          <div className="cg-section-divider">
            <span>Claimants and predicates</span>
          </div>

          {claimants.map((claimant, index) => (
            <div className="cg-claimant-card" key={claimant.id}>
              <div className="cg-claimant-heading">
                <strong>Claimant {index + 1}</strong>

                {claimants.length > 1 && (
                  <button
                    type="button"
                    className="cg-icon-button"
                    onClick={() => removeClaimant(claimant.id)}
                    aria-label={`Remove claimant ${index + 1}`}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </div>

              <div className="cg-field">
                <label htmlFor={`claimant-destination-${claimant.id}`}>
                  Destination public key
                </label>

                <input
                  id={`claimant-destination-${claimant.id}`}
                  value={claimant.destination}
                  onChange={(event) =>
                    updateClaimant(
                      claimant.id,
                      "destination",
                      event.target.value,
                    )
                  }
                  placeholder="G..."
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>

              <div className="cg-field">
                <div className="cg-label-row">
                  <label htmlFor={`claimant-predicate-${claimant.id}`}>
                    Predicate JSON
                  </label>

                  <span className="cg-field-hint">
                    Edit the predicate AST
                  </span>
                </div>

                <textarea
                  id={`claimant-predicate-${claimant.id}`}
                  value={claimant.predicate}
                  onChange={(event) =>
                    updateClaimant(
                      claimant.id,
                      "predicate",
                      event.target.value,
                    )
                  }
                  rows={6}
                  spellCheck={false}
                />
              </div>
            </div>
          ))}

          <button
            type="button"
            className="cg-secondary-button cg-add-claimant"
            onClick={addClaimant}
          >
            <Plus size={16} />
            Add another claimant
          </button>

          <div className="cg-safety-note">
            <ShieldCheck size={18} />
            <div>
              <strong>Unsigned transaction only</strong>
              <p>
                ClaimGuard does not request secret keys, sign transactions,
                or submit transactions to the Stellar network.
              </p>
            </div>
          </div>

          <button
            type="submit"
            className="cg-primary-button"
            disabled={loading}
          >
            {loading ? (
              <>
                <LoaderCircle size={17} className="cg-spin" />
                Building and analyzing...
              </>
            ) : (
              <>
                <FileCode2 size={17} />
                Build safe claimable balance
              </>
            )}
          </button>
        </form>

        {error && (
          <div className="cg-error">
            <CircleAlert size={17} />
            <span>{error}</span>
          </div>
        )}
      </section>

      {result && (
        <section className="cg-tool-card cg-output-card">
          <div className="cg-output-heading">
            <div>
              <div className="cg-success-label">
                <CheckCircle2 size={16} />
                Transaction generated
              </div>

              <h2>Builder results</h2>
              <p>
                Review the generated XDR and all safety findings before
                taking any further action.
              </p>
            </div>
          </div>

          <div className="cg-result-grid">
            <div className="cg-result-stat">
              <span>Network</span>
              <strong>{result.network.toUpperCase()}</strong>
            </div>

            <div className="cg-result-stat">
              <span>Operations</span>
              <strong>{result.operationCount}</strong>
            </div>

            <div className="cg-result-stat">
              <span>Review required</span>
              <strong>{result.reviewRequired ? "Yes" : "No"}</strong>
            </div>
          </div>

          {result.blockingFindings.length > 0 && (
            <div className="cg-findings-warning">
              <strong>Blocking findings</strong>
              <pre>{pretty(result.blockingFindings)}</pre>
            </div>
          )}

          {result.warningFindings.length > 0 && (
            <div className="cg-limitations">
              <strong>Warnings</strong>
              <pre>{pretty(result.warningFindings)}</pre>
            </div>
          )}

          <div className="cg-field">
            <div className="cg-label-row">
              <label htmlFor="generated-xdr">Unsigned transaction XDR</label>

              <button
                type="button"
                className="cg-secondary-button"
                onClick={() => void copyXdr()}
              >
                <Clipboard size={15} />
                {copied ? "Copied" : "Copy XDR"}
              </button>
            </div>

            <textarea
              id="generated-xdr"
              value={result.transactionXdr}
              readOnly
              rows={8}
              spellCheck={false}
            />
          </div>

          <button
            type="button"
            className="cg-secondary-button"
            onClick={() =>
              downloadText(
                "claimguard-unsigned-transaction.xdr",
                result.transactionXdr,
                "text/plain",
              )
            }
          >
            <Download size={15} />
            Download unsigned XDR
          </button>

          <ResultBlock
            title="Full safety analysis"
            value={result.analysis}
          />

          {result.reports && (
            <>
              <ResultBlock
                title="JSON safety report"
                value={result.reports.json}
              />

              <details className="cg-result-block">
                <summary>Markdown safety report</summary>
                <pre>{result.reports.markdown}</pre>
              </details>

              <ReportActions
                reports={result.reports}
                filename="claimguard-builder-report"
              />
            </>
          )}

          {result.signingNotice && (
            <div className="cg-safety-note">
              <ShieldCheck size={18} />
              <div>
                <strong>Signing notice</strong>
                <p>{result.signingNotice}</p>
              </div>
            </div>
          )}

          <p className="cg-generated-date">
            Generated: {new Date(result.generatedAt).toLocaleString()}
          </p>
        </section>
      )}
    </div>
  );
}

export default function AnalysisWorkspace() {
  const [activeTab, setActiveTab] =
    useState<WorkspaceTab>("inspector");

  return (
    <main className="cg-workspace">
      <header className="cg-workspace-header">
        <div className="cg-brand">
          <div className="cg-brand-mark">
            <ShieldCheck size={23} />
          </div>

          <div>
            <span className="cg-brand-name">CLAIMGUARD</span>
            <span className="cg-brand-caption">
              Stellar claimable balance safety
            </span>
          </div>
        </div>

        <a href="/" className="cg-back-link">
          <ArrowLeft size={16} />
          Risk Observatory
        </a>
      </header>

      <section className="cg-workspace-intro">
        <div className="cg-eyebrow">TRANSACTION SECURITY WORKSPACE</div>

        <h1>Protect every claim.</h1>

        <p>
          Inspect transaction XDR, construct safer claimable balances,
          and review risk findings before signing.
        </p>
      </section>

      <nav className="cg-workspace-tabs">
        <button
          type="button"
          className={activeTab === "inspector" ? "active" : ""}
          onClick={() => setActiveTab("inspector")}
        >
          <ScanSearch size={17} />
          Transaction Inspector
        </button>

        <button
          type="button"
          className={activeTab === "builder" ? "active" : ""}
          onClick={() => setActiveTab("builder")}
        >
          <FileCode2 size={17} />
          Safe Balance Builder
        </button>
      </nav>

      {activeTab === "inspector" ? (
        <InspectorPanel />
      ) : (
        <BuilderPanel />
      )}

      <footer className="cg-workspace-footer">
        <ShieldCheck size={15} />
        ClaimGuard never requests or stores Stellar secret keys.
      </footer>
    </main>
  );
}