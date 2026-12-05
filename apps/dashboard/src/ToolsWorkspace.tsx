
import { useEffect, useState } from "react";
import "./ToolsWorkspace.css";

import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Download,
  FileSearch,
  LoaderCircle,
  Play,
  ShieldCheck,
  Terminal,
  Zap,
} from "lucide-react";

import {
  analysisApi,
  AnalysisApiError,
  type ClaimGuardNetwork,
  type InspectorAnalyzeResponse,
  type LiveChecksResponse,
} from "./analysis-api.js";

import AdvancedBuilderPanel from "./AdvancedBuilderPanel";
import CliToolsPanel from "./CliToolsPanel";

type ToolTab = "analyzer" | "builder" | "cli";

function errorMessage(error: unknown): string {
  if (error instanceof AnalysisApiError) {
    return error.message;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "An unexpected error occurred.";
}

function saveTextFile(
  filename: string,
  content: string,
  contentType: string,
): void {
  const blob = new Blob([content], { type: contentType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");

  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  URL.revokeObjectURL(url);
}

function JsonPanel({
  title,
  value,
}: {
  title: string;
  value: unknown;
}) {
  return (
    <div className="cg-tool-result-block">
      <h4>{title}</h4>
      <pre className="cg-tool-json">
        {JSON.stringify(value, null, 2) ?? "No data returned."}
      </pre>
    </div>
  );
}

function ReportActions({
  json,
  markdown,
  prefix,
}: {
  json: unknown;
  markdown: string;
  prefix: string;
}) {
  return (
    <div className="cg-tool-report-actions">
      <button
        type="button"
        className="cg-tool-button cg-tool-button-secondary"
        onClick={() =>
          saveTextFile(
            `${prefix}-report.json`,
            JSON.stringify(json, null, 2),
            "application/json",
          )
        }
      >
        <Download size={15} />
        Download JSON
      </button>

      <button
        type="button"
        className="cg-tool-button cg-tool-button-secondary"
        onClick={() =>
          saveTextFile(
            `${prefix}-report.md`,
            markdown,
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

// -----------------------------------------------------------------------------
// Transaction Analyzer and Live Horizon Checks
// -----------------------------------------------------------------------------

function AnalyzerTool() {
  const [network, setNetwork] =
    useState<ClaimGuardNetwork>("testnet");

  const [xdr, setXdr] = useState("");
  const [loading, setLoading] = useState(false);
  const [liveLoading, setLiveLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);

  const [result, setResult] =
    useState<InspectorAnalyzeResponse | null>(null);

  const [liveResult, setLiveResult] =
    useState<LiveChecksResponse | null>(null);

  async function analyze(): Promise<void> {
    if (!xdr.trim()) {
      setError("Paste a Stellar transaction XDR first.");
      return;
    }

    setLoading(true);
    setError(null);
    setResult(null);
    setLiveResult(null);
    setLiveError(null);

    try {
      const response = await analysisApi.analyzeTransaction({
        network,
        xdr: xdr.trim(),
      });

      setResult(response);
    } catch (requestError: unknown) {
      setError(errorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }

  async function runLiveChecks(): Promise<void> {
    if (!xdr.trim()) {
      setLiveError("Paste a Stellar transaction XDR first.");
      return;
    }

    setLiveLoading(true);
    setLiveError(null);
    setLiveResult(null);

    try {
      const response = await analysisApi.runLiveChecks({
        network,
        xdr: xdr.trim(),
      });

      setLiveResult(response);
    } catch (requestError: unknown) {
      setLiveError(errorMessage(requestError));
    } finally {
      setLiveLoading(false);
    }
  }

  return (
    <section className="cg-tool-panel" id="tools-analyzer">
      <div className="cg-tool-heading">
        <div className="cg-tool-icon">
          <FileSearch size={20} />
        </div>

        <div>
          <div className="cg-tool-eyebrow">CORE ENGINE</div>
          <h2>Transaction Analyzer</h2>
          <p>
            Decode a Stellar transaction, inspect claimable-balance
            operations, and evaluate predicate risks.
          </p>
        </div>
      </div>

      <div className="cg-tool-form">
        <label className="cg-tool-field">
          <span>Stellar network</span>

          <select
            value={network}
            onChange={(event) =>
              setNetwork(event.target.value as ClaimGuardNetwork)
            }
          >
            <option value="testnet">Testnet</option>
            <option value="mainnet">Mainnet</option>
          </select>
        </label>

        <label className="cg-tool-field">
          <span>Transaction XDR</span>

          <textarea
            value={xdr}
            onChange={(event) => setXdr(event.target.value)}
            placeholder="Paste the base64-encoded Stellar transaction XDR..."
            rows={7}
            spellCheck={false}
          />

          <small>
            Use an unsigned or signed transaction envelope XDR. Never
            paste a secret key or recovery phrase.
          </small>
        </label>

        {error && (
          <div className="cg-tool-error" role="alert">
            <AlertCircle size={16} />
            {error}
          </div>
        )}

        <div className="cg-tool-actions">
          <button
            type="button"
            className="cg-tool-button cg-tool-button-primary"
            onClick={() => void analyze()}
            disabled={loading || liveLoading}
          >
            {loading ? (
              <LoaderCircle className="cg-tool-spin" size={16} />
            ) : (
              <Play size={15} />
            )}

            {loading ? "Analyzing…" : "Analyze transaction"}
          </button>

          <button
            type="button"
            className="cg-tool-button cg-tool-button-secondary"
            onClick={() => void runLiveChecks()}
            disabled={loading || liveLoading}
          >
            {liveLoading ? (
              <LoaderCircle className="cg-tool-spin" size={16} />
            ) : (
              <Activity size={15} />
            )}

            {liveLoading ? "Checking Horizon…" : "Run live checks"}
          </button>
        </div>
      </div>

      {result && (
        <div className="cg-tool-results">
          <div className="cg-tool-success">
            <CheckCircle2 size={17} />
            Static transaction analysis completed.
          </div>

          <JsonPanel
            title="Transaction details"
            value={result.transaction}
          />

          <JsonPanel
            title="Parsed claimable-balance operations"
            value={result.parsed}
          />

          <JsonPanel
            title="Risk analysis"
            value={result.analysis}
          />

          <ReportActions
            json={result.reports.json}
            markdown={result.reports.markdown}
            prefix="claimguard-analysis"
          />

          {result.limitations && (
            <div className="cg-tool-note">
              <strong>Analysis limitations</strong>

              <ul>
                {result.limitations.map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {liveError && (
        <div className="cg-tool-error" role="alert">
          <AlertCircle size={16} />
          {liveError}
        </div>
      )}

      {liveResult && (
        <div className="cg-tool-results">
          <div className="cg-tool-success">
            <CheckCircle2 size={17} />
            Live Horizon checks completed.
          </div>

          <div className="cg-tool-metrics">
            <div>
              <span>Network</span>
              <strong>{liveResult.network}</strong>
            </div>

            <div>
              <span>Accounts checked</span>
              <strong>
                {liveResult.liveChecks.accountChecks.length}
              </strong>
            </div>

            <div>
              <span>Live findings</span>
              <strong>
                {liveResult.liveChecks.findings.length}
              </strong>
            </div>

            <div>
              <span>Checked at</span>
              <strong>
                {new Date(liveResult.checkedAt).toLocaleString()}
              </strong>
            </div>
          </div>

          <JsonPanel
            title="Live findings"
            value={liveResult.liveChecks.findings}
          />

          <JsonPanel
            title="Account checks"
            value={liveResult.liveChecks.accountChecks}
          />

          <JsonPanel
            title="Issuer-level asset controls"
            value={liveResult.liveChecks.assetChecks}
          />

          <JsonPanel
            title="Reserve checks"
            value={liveResult.liveChecks.reserveChecks}
          />

          {liveResult.limitations.length > 0 && (
            <div className="cg-tool-note">
              <strong>Live-check limitations</strong>

              <ul>
                {liveResult.limitations.map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

// -----------------------------------------------------------------------------
// CLI Tools
// -----------------------------------------------------------------------------

function CliTool() {
  return <CliToolsPanel />;
}
// -----------------------------------------------------------------------------
// Main Tools Workspace
// -----------------------------------------------------------------------------

export default function ToolsWorkspace() {
  const [activeTab, setActiveTab] =
    useState<ToolTab>("analyzer");

  useEffect(() => {
    function handleToolNavigation(event: Event) {
      const selected = (
        event as CustomEvent<ToolTab>
      ).detail;

      if (
        selected === "analyzer" ||
        selected === "builder" ||
        selected === "cli"
      ) {
        setActiveTab(selected);
      }
    }

    window.addEventListener(
      "claimguard:open-tool",
      handleToolNavigation,
    );

    return () => {
      window.removeEventListener(
        "claimguard:open-tool",
        handleToolNavigation,
      );
    };
  }, []);

  return (
    <section className="cg-tools-workspace" id="tools">
      <div className="cg-tools-title">
        <div>
          <div className="cg-tool-eyebrow">
            CLAIMGUARD WORKSPACE
          </div>

          <h2>Security tools</h2>

          <p>
            Analyze transactions, construct unsigned claimable balances,
            and use the local command-line toolkit.
          </p>
        </div>

        <ShieldCheck size={25} />
      </div>

      <div
        className="cg-tools-tabs"
        role="tablist"
        aria-label="ClaimGuard tools"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "analyzer"}
          className={activeTab === "analyzer" ? "active" : ""}
          onClick={() => setActiveTab("analyzer")}
        >
          <FileSearch size={15} />
          Analyzer
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "builder"}
          className={activeTab === "builder" ? "active" : ""}
          onClick={() => setActiveTab("builder")}
        >
          <Zap size={15} />
          Builder
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "cli"}
          className={activeTab === "cli" ? "active" : ""}
          onClick={() => setActiveTab("cli")}
        >
          <Terminal size={15} />
          CLI tools
        </button>
      </div>

      {activeTab === "analyzer" && <AnalyzerTool />}

      {activeTab === "builder" && <AdvancedBuilderPanel />}

      {activeTab === "cli" && <CliTool />}
    </section>
  );
}
