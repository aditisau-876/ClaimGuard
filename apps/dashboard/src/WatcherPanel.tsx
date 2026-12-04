
import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock3,
  LoaderCircle,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Wifi,
  WifiOff,
} from "lucide-react";

import {
  watcherApi,
  WatcherApiError,
  type WatcherQueueItem,
  type WatcherQueueStats,
  type WatcherStatus,
} from "./watcher-api";

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Invalid date";

  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function errorMessage(error: unknown): string {
  if (error instanceof WatcherApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "An unexpected error occurred.";
}

function claimabilityLabel(value: string): string {
  switch (value) {
    case "claimable":
      return "Claimable";
    case "not-currently-claimable":
      return "Not currently claimable";
    default:
      return "Unknown";
  }
}

export default function WatcherPanel() {
  const [token, setToken] = useState("");
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [status, setStatus] = useState<WatcherStatus | null>(null);
  const [stats, setStats] = useState<WatcherQueueStats | null>(null);
  const [items, setItems] = useState<WatcherQueueItem[]>([]);

  const [retryingId, setRetryingId] = useState<string | null>(null);

  const refresh = useCallback(async (credential: string) => {
    const [statusResponse, statsResponse, queueResponse] =
      await Promise.all([
        watcherApi.getStatus(credential),
        watcherApi.getQueueStats(credential),
        watcherApi.getQueue(credential),
      ]);

    setStatus(statusResponse.status);
    setStats(statsResponse.stats);
    setItems(queueResponse.items);
    setConnected(true);
  }, []);

  async function connect() {
    if (token.trim().length < 32) {
      setError("Enter your valid operator token (at least 32 characters).");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      await refresh(token.trim());
    } catch (requestError: unknown) {
      setConnected(false);
      setError(errorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }

  async function refreshDashboard() {
    setLoading(true);
    setError(null);

    try {
      await refresh(token.trim());
    } catch (requestError: unknown) {
      setError(errorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }

  async function runWatcher() {
    setRunning(true);
    setError(null);

    try {
      await watcherApi.runNow(token.trim());
      await refresh(token.trim());
    } catch (requestError: unknown) {
      setError(errorMessage(requestError));
    } finally {
      setRunning(false);
    }
  }

  async function retryDelivery(id: string) {
    setRetryingId(id);
    setError(null);

    try {
      await watcherApi.retryDelivery(token.trim(), id);
      await refresh(token.trim());
    } catch (requestError: unknown) {
      setError(errorMessage(requestError));
    } finally {
      setRetryingId(null);
    }
  }

  useEffect(() => {
    if (!connected || !token.trim()) return;

    const interval = window.setInterval(() => {
      void refresh(token.trim()).catch((requestError: unknown) => {
        setError(errorMessage(requestError));
      });
    }, 15000);

    return () => window.clearInterval(interval);
  }, [connected, token, refresh]);

  const scheduler = status?.scheduler;
  const lastCycle = status?.lastRunResult?.cycle;
  const balanceStates = lastCycle?.snapshot.states ?? [];

  return (
    <section className="watcher-panel" id="watcher">
      <div className="watcher-heading">
        <div>
          <div className="eyebrow">CONTINUOUS PROTECTION</div>
          <h2>Balance Watcher</h2>
          <p>
            Monitor claimable balances, deadlines, and alert delivery.
          </p>
        </div>

        <div className={`watcher-connection ${connected ? "online" : "offline"}`}>
          {connected ? <Wifi size={15} /> : <WifiOff size={15} />}
          {connected ? "Connected" : "Not connected"}
        </div>
      </div>

      {!connected ? (
        <div className="watcher-connect">
          <div className="watcher-connect-icon">
            <ShieldCheck size={24} />
          </div>

          <div>
            <strong>Connect to your Watcher Operator</strong>
            <p>
              Enter the operator token configured on your local Watcher
              server. It is kept in this page's memory only.
            </p>
          </div>

          <div className="watcher-token-row">
            <input
              type="password"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder="Paste operator token"
              autoComplete="off"
            />

            <button
              type="button"
              className="button button-primary"
              disabled={loading}
              onClick={() => void connect()}
            >
              {loading ? (
                <LoaderCircle size={16} className="spin" />
              ) : (
                <ShieldCheck size={16} />
              )}
              Connect
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="watcher-toolbar">
            <div className="watcher-live-status">
              <span className={`watcher-live-dot ${scheduler?.started ? "active" : ""}`} />
              <div>
                <strong>
                  {scheduler?.started ? "Monitoring active" : "Monitoring stopped"}
                </strong>
                <span>
                  Polling interval: {scheduler?.intervalMs ?? 0} ms
                </span>
              </div>
            </div>

            <div className="watcher-actions">
              <button
                type="button"
                className="button button-ghost"
                disabled={loading}
                onClick={() => void refreshDashboard()}
              >
                <RefreshCw size={15} />
                Refresh
              </button>

              <button
                type="button"
                className="button button-primary"
                disabled={running || loading}
                onClick={() => void runWatcher()}
              >
                {running ? (
                  <LoaderCircle size={15} className="spin" />
                ) : (
                  <Play size={15} />
                )}
                {running ? "Checking…" : "Run check now"}
              </button>
            </div>
          </div>

          <div className="watcher-stats-grid">
            <div className="watcher-stat">
              <span>Monitored balances</span>
              <strong>{status?.targetCount ?? 0}</strong>
              <small>Configured watch targets</small>
            </div>

            <div className="watcher-stat">
              <span>Delivered alerts</span>
              <strong>{stats?.delivered ?? 0}</strong>
              <small>Successfully sent</small>
            </div>

            <div className="watcher-stat">
              <span>Pending alerts</span>
              <strong>{stats?.pending ?? 0}</strong>
              <small>Awaiting delivery</small>
            </div>

            <div className="watcher-stat">
              <span>Dead-letter alerts</span>
              <strong>{stats?.dead ?? 0}</strong>
              <small>Require manual retry</small>
            </div>
          </div>

          <div className="watcher-section">
            <div className="watcher-section-heading">
              <div>
                <div className="eyebrow">LIVE MONITORING</div>
                <h3>Monitored balances</h3>
              </div>
              <Activity size={18} />
            </div>

            {balanceStates.length === 0 ? (
              <div className="watcher-empty">
                No monitoring cycle has completed yet.
              </div>
            ) : (
              <div className="watcher-balance-list">
                {balanceStates.map((balance) => (
                  <article className="watcher-balance" key={balance.balanceId}>
                    <div className="watcher-balance-top">
                      <div>
                        <strong>{balance.label || "Claimable balance"}</strong>
                        <code>{balance.balanceId}</code>
                      </div>
                      <span className={`watcher-claimability ${balance.claimability}`}>
                        {claimabilityLabel(balance.claimability)}
                      </span>
                    </div>

                    <div className="watcher-balance-meta">
                      <span>Asset: {balance.asset ?? "—"}</span>
                      <span>Amount: {balance.amount ?? "—"}</span>
                      <span>Claimants currently eligible: {balance.activeClaimants.length}</span>
                    </div>

                    <div className="watcher-balance-footer">
                      <span>
                        <Clock3 size={13} />
                        Checked: {formatDate(balance.lastCheckedAt)}
                      </span>
                      <span>
                        Next deadline: {formatDate(balance.nextDeadlineAt)}
                      </span>
                    </div>

                    {balance.error && (
                      <div className="watcher-inline-error">
                        <AlertCircle size={14} />
                        {balance.error}
                      </div>
                    )}

                    {balance.relativeTimeUnknown && (
                      <div className="watcher-inline-warning">
                        Relative-time predicate cannot currently be evaluated.
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>

          <div className="watcher-section">
            <div className="watcher-section-heading">
              <div>
                <div className="eyebrow">DELIVERY MANAGEMENT</div>
                <h3>Recent alert deliveries</h3>
              </div>
              <CheckCircle2 size={18} />
            </div>

            {items.length === 0 ? (
              <div className="watcher-empty">No alert deliveries recorded.</div>
            ) : (
              <div className="watcher-queue-list">
                {items.slice(0, 12).map((item) => (
                  <article className="watcher-queue-item" key={item.id}>
                    <div className="watcher-queue-main">
                      <div className="watcher-queue-title">
                        <strong>{item.alert.type.replaceAll("-", " ")}</strong>
                        <span className={`watcher-queue-status ${item.status}`}>
                          {item.status}
                        </span>
                      </div>

                      <p>{item.alert.message}</p>

                      <small>
                        {formatDate(item.createdAt)} · Attempts: {item.attempts}
                      </small>

                      {item.lastError && (
                        <small className="watcher-queue-error">
                          Last error: {item.lastError}
                        </small>
                      )}
                    </div>

                    {item.status === "dead" && (
                      <button
                        type="button"
                        className="button button-ghost watcher-retry-button"
                        disabled={retryingId === item.id}
                        onClick={() => void retryDelivery(item.id)}
                      >
                        {retryingId === item.id ? (
                          <LoaderCircle size={14} className="spin" />
                        ) : (
                          <RotateCcw size={14} />
                        )}
                        Retry
                      </button>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>

          <div className="watcher-last-run">
            <span>
              <Clock3 size={14} />
              Last monitoring cycle: {formatDate(scheduler?.lastRunAt)}
            </span>
            <span>
              Checked: {lastCycle?.checked ?? 0}
              {" · "}
              Failed: {lastCycle?.failed ?? 0}
            </span>
          </div>

          {scheduler?.lastError && (
            <div className="watcher-inline-error">
              <AlertTriangle size={14} />
              {scheduler.lastError}
            </div>
          )}
        </>
      )}

      {error && (
        <div className="watcher-error-banner">
          <AlertTriangle size={16} />
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
          >
            ×
          </button>
        </div>
      )}
    </section>
  );
}
