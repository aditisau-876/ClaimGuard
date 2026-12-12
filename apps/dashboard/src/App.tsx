import {
  useCallback,
  useEffect,
  useState,
} from "react";
import WatcherPanel from "./WatcherPanel";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Blocks,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clock3,
  Database,
  FileSearch,
  Filter,
  Layers3,
  LoaderCircle,
  Play,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  X,
  Zap,
} from "lucide-react";
import ToolsWorkspace from "./ToolsWorkspace";
import {
  observatoryApi,
  ObservatoryApiError,
} from "./api.js";

import type {
  ObservatoryOverview,
  ObservatoryScanRecord,
  RiskFinding,
  RiskSeverity,
  RiskStatistics,
  ScanResultRecord,
} from "./api.js";
import { ApiHealthIndicator } from "./ApiHealthIndicator";

const EMPTY_STATISTICS: RiskStatistics = {
  scanned: 0,
  critical: 0,
  high: 0,
  medium: 0,
  low: 0,
  info: 0,
  balancesWithFindings: 0,
};

const PAGE_SIZE = 25;

const SEVERITIES: RiskSeverity[] = [
  "critical",
  "high",
  "medium",
  "low",
  "info",
];

function formatDate(value: string | null): string {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Invalid date";

  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-IN").format(value);
}

function statusLabel(status: string): string {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function getErrorMessage(error: unknown): string {
  if (error instanceof ObservatoryApiError) {
    return error.message;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "An unexpected error occurred.";
}

function SeverityBadge({
  severity,
}: {
  severity: RiskSeverity;
}) {
  return (
    <span className={`severity-badge severity-${severity}`}>
      <span className="severity-dot" />
      {severity}
    </span>
  );
}

function StatusBadge({
  status,
}: {
  status: string;
}) {
  return (
    <span className={`status-badge status-${status}`}>
      {status === "running" && (
        <LoaderCircle size={12} className="spin" />
      )}
      {status === "completed" && <CheckCircle2 size={12} />}
      {status === "failed" && <AlertCircle size={12} />}
      {statusLabel(status)}
    </span>
  );
}

function StatCard({
  label,
  value,
  description,
  icon: Icon,
  accent,
}: {
  label: string;
  value: number;
  description: string;
  icon: typeof Shield;
  accent: string;
}) {
  return (
    <div className="stat-card">
      <div className="stat-card-top">
        <span className="stat-label">{label}</span>
        <span className={`stat-icon ${accent}`}>
          <Icon size={18} />
        </span>
      </div>

      <div className="stat-value">
        {formatNumber(value)}
      </div>

      <div className="stat-description">
        {description}
      </div>
    </div>
  );
}

function RiskDistribution({
  statistics,
}: {
  statistics: RiskStatistics;
}) {
  const total =
    statistics.critical +
    statistics.high +
    statistics.medium +
    statistics.low +
    statistics.info;

  const values = [
    { label: "Critical", value: statistics.critical, color: "critical" },
    { label: "High", value: statistics.high, color: "high" },
    { label: "Medium", value: statistics.medium, color: "medium" },
    { label: "Low", value: statistics.low, color: "low" },
    { label: "Info", value: statistics.info, color: "info" },
  ];

  return (
    <section className="panel distribution-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">ANALYSIS BREAKDOWN</div>
          <h2>Risk distribution</h2>
        </div>
        <span className="panel-icon">
          <Activity size={18} />
        </span>
      </div>

      {total === 0 ? (
        <div className="empty-chart">
          <div className="empty-chart-icon">
            <ShieldCheck size={25} />
          </div>
          <strong>No risk findings yet</strong>
          <span>Run a scan to see the risk distribution.</span>
        </div>
      ) : (
        <>
          <div className="distribution-total">
            <strong>{formatNumber(total)}</strong>
            <span>total findings</span>
          </div>

          <div className="distribution-bar">
            {values.map((item) => (
              <div
                key={item.color}
                className={`distribution-segment segment-${item.color}`}
                style={{
                  width: `${(item.value / total) * 100}%`,
                }}
                title={`${item.label}: ${item.value}`}
              />
            ))}
          </div>

          <div className="distribution-legend">
            {values.map((item) => (
              <div className="legend-item" key={item.label}>
                <span className={`legend-dot segment-${item.color}`} />
                <span>{item.label}</span>
                <strong>{formatNumber(item.value)}</strong>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function FindingCard({
  finding,
  balance,
}: {
  finding: RiskFinding;
  balance: ScanResultRecord;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <article className="finding-card">
      <button
        type="button"
        className="finding-main"
        onClick={() => setExpanded((current) => !current)}
      >
        <div className="finding-severity">
          <SeverityBadge severity={finding.severity} />
        </div>

        <div className="finding-content">
          <div className="finding-title-row">
            <h3>{finding.title}</h3>
            <span className="rule-id">{finding.ruleId}</span>
          </div>

          <p>{finding.description}</p>

          <div className="finding-meta">
            <span>
              <Database size={12} />
              {balance.balanceId.slice(0, 15)}…
            </span>
            <span>
              <Clock3 size={12} />
              {formatDate(balance.scannedAt)}
            </span>
          </div>
        </div>

        <ChevronDown
          size={17}
          className={`finding-chevron ${expanded ? "expanded" : ""}`}
        />
      </button>

      {expanded && (
        <div className="finding-details">
          {finding.explanation && (
            <div className="detail-block">
              <span className="detail-label">EXPLANATION</span>
              <p>{finding.explanation}</p>
            </div>
          )}

          {finding.whyItMatters && (
            <div className="detail-block">
              <span className="detail-label">WHY IT MATTERS</span>
              <p>{finding.whyItMatters}</p>
            </div>
          )}

          {finding.recommendation && (
            <div className="recommendation-block">
              <div className="recommendation-heading">
                <ShieldCheck size={15} />
                Recommended action
              </div>
              <p>{finding.recommendation}</p>
            </div>
          )}

          {finding.evidence && finding.evidence.length > 0 && (
            <div className="detail-block">
              <span className="detail-label">EVIDENCE</span>
              <div className="evidence-list">
                {finding.evidence.map((item, index) => (
                  <div className="evidence-row" key={`${item.label}-${index}`}>
                    <span>{item.label}</span>
                    <code>{item.value}</code>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="balance-metadata">
            <div>
              <span>Asset</span>
              <strong>{balance.asset}</strong>
            </div>
            <div>
              <span>Amount</span>
              <strong>{balance.amount}</strong>
            </div>
            <div>
              <span>Scan ID</span>
              <code>{balance.scanId}</code>
            </div>
          </div>
        </div>
      )}
    </article>
  );
}

function ResultsPanel({
  results,
  loading,
  error,
  severity,
  setSeverity,
  ruleId,
  setRuleId,
  scanId,
  setScanId,
  onSearch,
  onClear,
  page,
  setPage,
}: {
  results: ScanResultRecord[];
  loading: boolean;
  error: string | null;
  severity: RiskSeverity | "";
  setSeverity: (value: RiskSeverity | "") => void;
  ruleId: string;
  setRuleId: (value: string) => void;
  scanId: string;
  setScanId: (value: string) => void;
  onSearch: () => void;
  onClear: () => void;
  page: number;
  setPage: (value: number | ((current: number) => number)) => void;
}) {
  const flattened = results.flatMap((balance) =>
    balance.findings.map((finding) => ({
      balance,
      finding,
    })),
  );

  const pageCount = Math.max(
    1,
    Math.ceil(flattened.length / PAGE_SIZE),
  );

  const visibleItems = flattened.slice(
    (page - 1) * PAGE_SIZE,
    page * PAGE_SIZE,
  );

  return (
    <section className="panel results-panel">
      <div className="panel-heading results-heading">
        <div>
          <div className="eyebrow">ON-CHAIN EXPOSURE</div>
          <h2>Individual risk findings</h2>
          <p className="panel-subtitle">
            Inspect flagged claimable balances and their evidence.
          </p>
        </div>

        <span className="result-count">
          {formatNumber(flattened.length)} findings
        </span>
      </div>

      <div className="filters">
        <div className="filter-control">
          <label htmlFor="severity-filter">Severity</label>
          <select
            id="severity-filter"
            value={severity}
            onChange={(event) => {
              setSeverity(event.target.value as RiskSeverity | "");
              setPage(1);
            }}
          >
            <option value="">All severities</option>
            {SEVERITIES.map((item) => (
              <option value={item} key={item}>
                {statusLabel(item)}
              </option>
            ))}
          </select>
        </div>

        <div className="filter-control filter-search">
          <label htmlFor="rule-filter">Rule ID</label>
          <div className="input-with-icon">
            <Search size={15} />
            <input
              id="rule-filter"
              value={ruleId}
              onChange={(event) => setRuleId(event.target.value)}
              placeholder="e.g. CB001"
            />
          </div>
        </div>

        <div className="filter-control filter-search">
          <label htmlFor="scan-filter">Scan ID</label>
          <div className="input-with-icon">
            <Database size={15} />
            <input
              id="scan-filter"
              value={scanId}
              onChange={(event) => setScanId(event.target.value)}
              placeholder="Filter by scan"
            />
          </div>
        </div>

        <div className="filter-actions">
          <button
            type="button"
            className="button button-primary button-small"
            onClick={() => {
              setPage(1);
              onSearch();
            }}
          >
            <Filter size={14} />
            Apply
          </button>

          <button
            type="button"
            className="button button-ghost button-small"
            onClick={() => {
              onClear();
              setPage(1);
            }}
          >
            Clear
          </button>
        </div>
      </div>

      {error && (
        <div className="inline-error">
          <AlertCircle size={15} />
          {error}
        </div>
      )}

      {loading ? (
        <div className="loading-state">
          <LoaderCircle className="spin" size={24} />
          <span>Loading findings…</span>
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">
            <FileSearch size={25} />
          </div>
          <strong>No findings to display</strong>
          <span>
            Try changing the filters or run a new Observatory scan.
          </span>
        </div>
      ) : (
        <div className="finding-list">
          {visibleItems.map(({ balance, finding }, index) => (
            <FindingCard
              key={`${balance.scanId}-${balance.balanceId}-${finding.ruleId}-${index}`}
              balance={balance}
              finding={finding}
            />
          ))}
        </div>
      )}

      <div className="pagination">
        <span>
          Page {page} of {pageCount}
        </span>

        <div className="pagination-actions">
          <button
            type="button"
            className="icon-button"
            aria-label="Previous page"
            disabled={page <= 1}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
          >
            <ChevronLeft size={17} />
          </button>

          <button
            type="button"
            className="icon-button"
            aria-label="Next page"
            disabled={page >= pageCount}
            onClick={() => setPage((value) => Math.min(pageCount, value + 1))}
          >
            <ChevronRight size={17} />
          </button>
        </div>
      </div>
    </section>
  );
}

function HistoryPanel({
  history,
}: {
  history: ObservatoryScanRecord[];
}) {
  return (
    <section className="panel history-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">ACTIVITY LOG</div>
          <h2>Recent scans</h2>
        </div>
        <span className="panel-icon">
          <Clock3 size={18} />
        </span>
      </div>

      {history.length === 0 ? (
        <div className="history-empty">
          <span>No scan history available.</span>
        </div>
      ) : (
        <div className="history-table-wrap">
          <table className="history-table">
            <thead>
              <tr>
                <th>Scan</th>
                <th>Status</th>
                <th>Balances</th>
                <th>Started</th>
              </tr>
            </thead>
            <tbody>
              {history.slice(0, 8).map((record) => (
                <tr key={record.id}>
                  <td>
                    <code>{record.id.slice(0, 12)}…</code>
                  </td>
                  <td>
                    <StatusBadge status={record.status} />
                  </td>
                  <td>{formatNumber(record.scannedThisRun)}</td>
                  <td>{formatDate(record.startedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function App() {
  const [overview, setOverview] =
    useState<ObservatoryOverview | null>(null);

  const [history, setHistory] =
    useState<ObservatoryScanRecord[]>([]);

  const [results, setResults] =
    useState<ScanResultRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [resultsLoading, setResultsLoading] = useState(false);
  const [scanStarting, setScanStarting] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [resultsError, setResultsError] = useState<string | null>(null);

  const [severity, setSeverity] = useState<RiskSeverity | "">("");
  const [ruleId, setRuleId] = useState("");
  const [scanId, setScanId] = useState("");

  const [appliedFilters, setAppliedFilters] = useState({
    severity: "" as RiskSeverity | "",
    ruleId: "",
    scanId: "",
  });

  const [page, setPage] = useState(1);

  const [checkpointPath, setCheckpointPath] = useState(
    "data/mainnet-checkpoint.json",
  );

  const [maxRecords, setMaxRecords] = useState("500");
  const [pageLimit, setPageLimit] = useState("200");
  const [requestDelay, setRequestDelay] = useState("500");
  const [resume, setResume] = useState(true);

  const [showScanSettings, setShowScanSettings] = useState(false);

  const refreshOverview = useCallback(async () => {
    const [nextOverview, nextHistory] = await Promise.all([
      observatoryApi.getOverview(),
      observatoryApi.getHistory(),
    ]);

    setOverview(nextOverview);
    setHistory(nextHistory);
  }, []);

  const refreshResults = useCallback(async (
    filters = appliedFilters,
  ) => {
    setResultsLoading(true);
    setResultsError(null);

    try {
      const nextResults = await observatoryApi.getResults({
        ...(filters.severity
          ? { severity: filters.severity }
          : {}),
        ...(filters.ruleId.trim()
          ? { ruleId: filters.ruleId.trim() }
          : {}),
        ...(filters.scanId.trim()
          ? { scanId: filters.scanId.trim() }
          : {}),
        limit: 1000,
        offset: 0,
      });

      setResults(nextResults);
    } catch (requestError: unknown) {
      setResultsError(getErrorMessage(requestError));
    } finally {
      setResultsLoading(false);
    }
  }, [appliedFilters]);

  const refreshAll = useCallback(async () => {
    setError(null);

    try {
      await refreshOverview();
      await refreshResults();
    } catch (requestError: unknown) {
      setError(getErrorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }, [refreshOverview, refreshResults]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (!scanStarting && overview?.status !== "running") {
      return;
    }

    // The scan endpoint completes only after the scan has finished. Poll
    // while its request is pending so operators can see live progress.
    const refreshProgress = () => {
      void refreshOverview().catch((requestError: unknown) => {
        setError(getErrorMessage(requestError));
      });
    };

    refreshProgress();
    const interval = window.setInterval(refreshProgress, 3000);

    return () => window.clearInterval(interval);
  }, [scanStarting, overview?.status, refreshOverview]);

  async function handleStartScan() {
    if (!checkpointPath.trim()) {
      setError("Enter a checkpoint file path.");
      return;
    }

    const parsedMaxRecords = Number(maxRecords);
    const parsedPageLimit = Number(pageLimit);
    const parsedDelay = Number(requestDelay);

    if (
      !Number.isInteger(parsedMaxRecords) ||
      parsedMaxRecords < 1
    ) {
      setError("Maximum records must be a positive integer.");
      return;
    }

    if (
      !Number.isInteger(parsedPageLimit) ||
      parsedPageLimit < 1 ||
      parsedPageLimit > 200
    ) {
      setError("Page limit must be between 1 and 200.");
      return;
    }

    if (!Number.isFinite(parsedDelay) || parsedDelay < 0) {
      setError("Request delay must be a non-negative number.");
      return;
    }

    setScanStarting(true);
    setError(null);

    try {
      await observatoryApi.startScan({
        checkpointPath: checkpointPath.trim(),
        pageLimit: parsedPageLimit,
        maxRecords: parsedMaxRecords,
        requestDelayMs: parsedDelay,
        resume,
      });

      await refreshOverview();
      await refreshResults();
      setShowScanSettings(false);
    } catch (requestError: unknown) {
      setError(getErrorMessage(requestError));
    } finally {
      setScanStarting(false);
    }
  }

  function applyFilters() {
    const nextFilters = {
      severity,
      ruleId,
      scanId,
    };

    setAppliedFilters(nextFilters);
    setPage(1);
    void refreshResults(nextFilters);
  }

  function clearFilters() {
    const emptyFilters = {
      severity: "" as RiskSeverity | "",
      ruleId: "",
      scanId: "",
    };

    setSeverity("");
    setRuleId("");
    setScanId("");
    setAppliedFilters(emptyFilters);
    setPage(1);
    void refreshResults(emptyFilters);
  }

  const statistics =
    overview?.statistics ?? EMPTY_STATISTICS;
  const scanMetrics = overview?.scanMetrics;

  const isRunning =
    scanStarting || overview?.status === "running";
  const isStarting =
    scanStarting && overview?.status !== "running";

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <Shield size={22} />
          </div>
          <div>
            <div className="brand-name">ClaimGuard</div>
            <div className="brand-caption">STELLAR SAFETY KIT</div>
          </div>
        </div>

        <div className="sidebar-section-label">WORKSPACE</div>

        <nav className="sidebar-nav">
          <a className="nav-item active" href="#overview">
            <Blocks size={17} />
            <span>Overview</span>
          </a>
          <a className="nav-item" href="#findings">
            <ShieldAlert size={17} />
            <span>Risk findings</span>
          </a>
          <a className="nav-item" href="#history">
            <Layers3 size={17} />
            <span>Scan history</span>
          </a>
          <a className="nav-item" href="#watcher">
            <Activity size={17} />
            <span>Balance Watcher</span>
          </a>
          <ApiHealthIndicator />
        </nav>

        <div className="sidebar-section-label tools-label">TOOLS</div>

        <div className="sidebar-nav">
  <button
    type="button"
    className="nav-item"
    onClick={() => {
      window.dispatchEvent(
        new CustomEvent("claimguard:open-tool", {
          detail: "analyzer",
        }),
      );
      document.getElementById("tools")?.scrollIntoView({
        behavior: "smooth",
      });
    }}
  >
    <FileSearch size={17} />
    <span>Transaction analyzer</span>
    <span className="nav-soon">CORE</span>
  </button>

  <button
    type="button"
    className="nav-item"
    onClick={() => {
      window.dispatchEvent(
        new CustomEvent("claimguard:open-tool", {
          detail: "builder",
        }),
      );
      document.getElementById("tools")?.scrollIntoView({
        behavior: "smooth",
      });
    }}
  >
    <Zap size={17} />
    <span>Safe balance builder</span>
    <span className="nav-soon">CORE</span>
  </button>

  <button
    type="button"
    className="nav-item"
    onClick={() => {
      window.dispatchEvent(
        new CustomEvent("claimguard:open-tool", {
          detail: "cli",
        }),
      );
      document.getElementById("tools")?.scrollIntoView({
        behavior: "smooth",
      });
    }}
  >
    <Terminal size={17} />
    <span>CLI tools</span>
    <span className="nav-soon">CLI</span>
  </button>
</div>

        <div className="sidebar-bottom">
          <div className="network-card">
            <div className="network-card-top">
              <span className="network-indicator" />
              <span>NETWORK</span>
            </div>
            <strong>Stellar Mainnet</strong>
            <span className="network-subtitle">
              Horizon data source
            </span>
          </div>

          <div className="sidebar-footer">
            <ShieldCheck size={15} />
            <span>Non-custodial by design</span>
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb">
            <span>ClaimGuard</span>
            <span className="breadcrumb-separator">/</span>
            <strong>Risk Observatory</strong>
          </div>

          <div className="topbar-actions">
            <div className="api-indicator">
              <span className={`api-dot ${error ? "offline" : ""}`} />
              {error ? "API unavailable" : "Observatory API"}
            </div>

            <button
              type="button"
              className="icon-button"
              aria-label="Refresh dashboard"
              onClick={() => {
                setLoading(true);
                void refreshAll();
              }}
            >
              <RefreshCw size={16} />
            </button>
          </div>
        </header>

        <div className="page-content">
          <section className="hero-section" id="overview">
            <div>
              <div className="eyebrow hero-eyebrow">
                <span className="live-indicator" />
                STELLAR NETWORK INTELLIGENCE
              </div>

              <h1>
                Risk <span>Observatory</span>
              </h1>

              <p>
                Monitor claimable balance exposure, identify unsafe
                predicates, and understand on-chain risk across Stellar.
              </p>

              <div className="hero-meta">
                <span>
                  <Database size={13} />
                  Horizon-powered scanning
                </span>
                <span>
                  <ShieldCheck size={13} />
                  Core risk engine
                </span>
              </div>
            </div>

            <div className="hero-actions">
              <div className="scan-status">
                <span className={`status-pulse ${isRunning ? "active" : ""}`} />
                <div>
                  <span className="scan-status-label">SCAN STATUS</span>
                  <strong>
                    {isStarting
                      ? "Starting"
                      : overview
                        ? statusLabel(overview.status)
                        : "Connecting"}
                  </strong>
                </div>
              </div>

              <button
                type="button"
                className="button button-primary start-scan-button"
                disabled={isRunning || scanStarting}
                onClick={() => setShowScanSettings(true)}
              >
                {isRunning ? (
                  <LoaderCircle size={16} className="spin" />
                ) : (
                  <Play size={15} />
                )}
                {isStarting
                  ? "Starting scan"
                  : isRunning
                    ? "Scan running"
                    : "Start new scan"}
              </button>
            </div>
          </section>
          <WatcherPanel />
          <ToolsWorkspace />
          {error && (
            <div className="error-banner">
              <AlertTriangle size={18} />
              <div>
                <strong>Unable to complete the request</strong>
                <span>{error}</span>
                <small>
                  Confirm that the Observatory HTTP server is running
                  and that the API URL is correct.
                </small>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Dismiss error"
                onClick={() => setError(null)}
              >
                <X size={16} />
              </button>
            </div>
          )}

          {loading ? (
            <div className="dashboard-loading">
              <LoaderCircle size={26} className="spin" />
              <span>Connecting to the Risk Observatory…</span>
            </div>
          ) : error && !overview ? (
            <div className="dashboard-loading dashboard-error-state" role="alert">
              <AlertCircle size={28} />
              <strong>Risk Observatory data is unavailable</strong>
              <span>Check that the Observatory service is running, then retry.</span>
              <button
                type="button"
                className="button button-primary"
                onClick={() => {
                  setLoading(true);
                  void refreshAll();
                }}
              >
                <RefreshCw size={14} />
                Retry connection
              </button>
            </div>
          ) : (
            <>
              <section className="stats-grid">
                <StatCard
                  label="Balances scanned"
                  value={statistics.scanned}
                  description="Total balances evaluated"
                  icon={Database}
                  accent="accent-blue"
                />
                <StatCard
                  label="Balances with findings"
                  value={statistics.balancesWithFindings}
                  description="Balances with one or more findings"
                  icon={AlertTriangle}
                  accent="accent-orange"
                />
                <StatCard
                  label="Critical findings"
                  value={statistics.critical}
                  description="Highest priority risks"
                  icon={ShieldAlert}
                  accent="accent-red"
                />
                <StatCard
                  label="High findings"
                  value={statistics.high}
                  description="High severity risks"
                  icon={Activity}
                  accent="accent-purple"
                />
              </section>

              {scanMetrics && (
                <section
                  className="panel scan-telemetry-panel"
                  aria-live="polite"
                  aria-label="Scan execution telemetry"
                >
                  <div className="panel-heading">
                    <div>
                      <div className="eyebrow">EXECUTION TELEMETRY</div>
                      <h2>Scan performance</h2>
                      <p className="telemetry-description">
                        Cumulative scanner activity, refreshed live while a scan is running.
                      </p>
                    </div>
                    <span className="panel-icon">
                      <Activity size={18} />
                    </span>
                  </div>
                  <div className="summary-metrics scan-telemetry-grid">
                    <div>
                      <span>Total scan runs</span>
                      <strong>{formatNumber(scanMetrics.totalScans)}</strong>
                    </div>
                    <div>
                      <span>Active scans</span>
                      <strong>{formatNumber(scanMetrics.activeScans)}</strong>
                    </div>
                    <div>
                      <span>Completed / failed</span>
                      <strong>{formatNumber(scanMetrics.completedScans)} / {formatNumber(scanMetrics.failedScans)}</strong>
                    </div>
                    <div>
                      <span>Records processed</span>
                      <strong>{formatNumber(scanMetrics.totalRecordsProcessed)}</strong>
                    </div>
                    <div>
                      <span>Average duration</span>
                      <strong>{(scanMetrics.averageDurationMs / 1000).toFixed(2)}s</strong>
                    </div>
                    <div>
                      <span>Total scan time</span>
                      <strong>{(scanMetrics.totalDurationMs / 1000).toFixed(2)}s</strong>
                    </div>
                    <div>
                      <span>Success rate</span>
                      <strong>
                        {scanMetrics.totalScans === 0
                          ? "—"
                          : `${((scanMetrics.completedScans / scanMetrics.totalScans) * 100).toFixed(1)}%`}
                      </strong>
                    </div>
                    <div>
                      <span>Last started</span>
                      <strong>
                        {scanMetrics.lastStartedAt === null
                          ? "—"
                          : formatDate(new Date(scanMetrics.lastStartedAt).toISOString())}
                      </strong>
                    </div>
                    <div>
                      <span>Last finished</span>
                      <strong>
                        {scanMetrics.lastFinishedAt === null
                          ? "—"
                          : formatDate(new Date(scanMetrics.lastFinishedAt).toISOString())}
                      </strong>
                    </div>
                  </div>
                </section>
              )}

              <section className="overview-grid">
                <RiskDistribution statistics={statistics} />

                <section className="panel scan-summary-panel">
                  <div className="panel-heading">
                    <div>
                      <div className="eyebrow">LATEST EXECUTION</div>
                      <h2>Scan summary</h2>
                    </div>
                    <span className="panel-icon">
                      <RefreshCw size={18} />
                    </span>
                  </div>

                  {overview?.latestScan ? (
                    <>
                      <div className="scan-summary-status">
                        <StatusBadge
                          status={overview.latestScan.status}
                        />
                        <code>
                          {overview.latestScan.id.slice(0, 16)}…
                        </code>
                      </div>

                      <div className="summary-metrics">
                        <div>
                          <span>Balances in this run</span>
                          <strong>
                            {formatNumber(
                              overview.latestScan.scannedThisRun,
                            )}
                          </strong>
                        </div>
                        <div>
                          <span>Started</span>
                          <strong>
                            {formatDate(
                              overview.latestScan.startedAt,
                            )}
                          </strong>
                        </div>
                        <div>
                          <span>Finished</span>
                          <strong>
                            {formatDate(
                              overview.latestScan.finishedAt,
                            )}
                          </strong>
                        </div>
                      </div>

                      {overview.latestScan.error && (
                        <div className="scan-error">
                          <AlertCircle size={14} />
                          {overview.latestScan.error}
                        </div>
                      )}

                      {overview.latestScan.stoppedBecauseOfLimit && (
                        <div className="scan-note">
                          This run stopped because it reached its configured
                          record limit.
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="summary-empty">
                      <CircleHelp size={24} />
                      <strong>No scans have been recorded</strong>
                      <span>
                        Start a scan to populate the Observatory.
                      </span>
                    </div>
                  )}

                  <div className="last-updated">
                    Last updated: {formatDate(overview?.updatedAt ?? null)}
                  </div>
                </section>
              </section>

              <div id="findings">
                <ResultsPanel
                  results={results}
                  loading={resultsLoading}
                  error={resultsError}
                  severity={severity}
                  setSeverity={setSeverity}
                  ruleId={ruleId}
                  setRuleId={setRuleId}
                  scanId={scanId}
                  setScanId={setScanId}
                  onSearch={applyFilters}
                  onClear={clearFilters}
                  page={page}
                  setPage={setPage}
                />
              </div>

              <div id="history">
                <HistoryPanel history={history} />
              </div>
            </>
          )}

          <footer className="page-footer">
            <div>
              <ShieldCheck size={15} />
              ClaimGuard — Protect every claim. Prevent permanent lockouts.
            </div>
            <span>Risk Observatory · Development build</span>
          </footer>
        </div>
      </main>

      {showScanSettings && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setShowScanSettings(false);
            }
          }}
        >
          <section
            className="scan-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="scan-modal-title"
          >
            <div className="modal-heading">
              <div>
                <div className="eyebrow">OBSERVATORY CONTROL</div>
                <h2 id="scan-modal-title">Configure a new scan</h2>
                <p>
                  Set the Horizon scan limits and checkpoint location.
                </p>
              </div>

              <button
                type="button"
                className="icon-button"
                aria-label="Close scan settings"
                onClick={() => setShowScanSettings(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-fields">
              <label className="form-field">
                <span>Checkpoint file path</span>
                <input
                  value={checkpointPath}
                  onChange={(event) =>
                    setCheckpointPath(event.target.value)
                  }
                  placeholder="data/mainnet-checkpoint.json"
                />
                <small>
                  This path is resolved by the backend server process.
                </small>
              </label>

              <div className="form-row">
                <label className="form-field">
                  <span>Maximum records</span>
                  <input
                    type="number"
                    min="1"
                    value={maxRecords}
                    onChange={(event) =>
                      setMaxRecords(event.target.value)
                    }
                  />
                </label>

                <label className="form-field">
                  <span>Page size</span>
                  <input
                    type="number"
                    min="1"
                    max="200"
                    value={pageLimit}
                    onChange={(event) =>
                      setPageLimit(event.target.value)
                    }
                  />
                </label>
              </div>

              <label className="form-field">
                <span>Request delay (milliseconds)</span>
                <input
                  type="number"
                  min="0"
                  value={requestDelay}
                  onChange={(event) =>
                    setRequestDelay(event.target.value)
                  }
                />
              </label>

              <label className="resume-option">
                <input
                  type="checkbox"
                  checked={resume}
                  onChange={(event) => setResume(event.target.checked)}
                />
                <span>
                  <strong>Resume from checkpoint</strong>
                  <small>
                    Continue from the last saved paging token when available.
                  </small>
                </span>
              </label>
            </div>

            <div className="modal-actions">
              <button
                type="button"
                className="button button-ghost"
                onClick={() => setShowScanSettings(false)}
                disabled={scanStarting}
              >
                Cancel
              </button>

              <button
                type="button"
                className="button button-primary"
                onClick={() => void handleStartScan()}
                disabled={scanStarting}
              >
                {scanStarting ? (
                  <LoaderCircle size={16} className="spin" />
                ) : (
                  <Play size={15} />
                )}
                {scanStarting ? "Starting scan…" : "Start scan"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
