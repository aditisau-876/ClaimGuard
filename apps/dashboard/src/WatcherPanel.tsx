
import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock3,
  LoaderCircle,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Wifi,
  WifiOff,
} from "lucide-react";

import {
  watcherApi,
  WatcherApiError,
  type AddWatcherTargetInput,
  type WatcherQueueItem,
  type WatcherQueueStats,
  type WatcherStatus,
  type WatcherTarget,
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
  const [notice, setNotice] = useState<string | null>(null);

  const [status, setStatus] = useState<WatcherStatus | null>(null);
  const [stats, setStats] = useState<WatcherQueueStats | null>(null);
  const [items, setItems] = useState<WatcherQueueItem[]>([]);
  const [targets, setTargets] = useState<WatcherTarget[]>([]);

  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [addingTarget, setAddingTarget] = useState(false);
  const [removingTargetId, setRemovingTargetId] = useState<string | null>(null);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newBalanceId, setNewBalanceId] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [newCreatedAt, setNewCreatedAt] = useState("");
  const [newAlertBeforeSeconds, setNewAlertBeforeSeconds] = useState("3600");

  const refresh = useCallback(async (credential: string) => {
    const [
      statusResponse,
      statsResponse,
      queueResponse,
      targetsResponse,
    ] = await Promise.all([
      watcherApi.getStatus(credential),
      watcherApi.getQueueStats(credential),
      watcherApi.getQueue(credential),
      watcherApi.getTargets(credential),
    ]);

    setStatus(statusResponse.status);
    setStats(statsResponse.stats);
    setItems(queueResponse.items);
    setTargets(targetsResponse.targets);
    setConnected(true);
  }, []);

  async function connect() {
    const credential = token.trim();

    if (credential.length < 32) {
      setError("Enter your valid operator token (at least 32 characters).");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      await refresh(credential);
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
    setNotice(null);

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
    setNotice(null);

    try {
      await watcherApi.runNow(token.trim());
      await refresh(token.trim());
      setNotice("Watcher check completed.");
    } catch (requestError: unknown) {
      setError(errorMessage(requestError));
    } finally {
      setRunning(false);
    }
  }

  async function retryDelivery(id: string) {
    setRetryingId(id);
    setError(null);
    setNotice(null);

    try {
      await watcherApi.retryDelivery(token.trim(), id);
      await refresh(token.trim());
      setNotice("Delivery moved back into the retry queue.");
    } catch (requestError: unknown) {
      setError(errorMessage(requestError));
    } finally {
      setRetryingId(null);
    }
  }

  async function addTarget(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const balanceId = newBalanceId.trim();

    if (!balanceId) {
      setError("Enter a claimable balance ID.");
      return;
    }

    const input: AddWatcherTargetInput = {
      balanceId,
    };

    if (newLabel.trim()) {
      input.label = newLabel.trim();
    }

    if (newCreatedAt.trim()) {
      const parsedDate = new Date(newCreatedAt);

      if (Number.isNaN(parsedDate.getTime())) {
        setError("Enter a valid creation date and time.");
        return;
      }

      input.createdAt = parsedDate.toISOString();
    }

    if (newAlertBeforeSeconds.trim()) {
      const seconds = Number(newAlertBeforeSeconds);

      if (
        !Number.isSafeInteger(seconds) ||
        seconds < 0
      ) {
        setError("Alert lead time must be a non-negative whole number of seconds.");
        return;
      }

      input.alertBeforeSeconds = seconds;
    }

    setAddingTarget(true);
    setError(null);
    setNotice(null);

    try {
      await watcherApi.addTarget(token.trim(), input);
      await refresh(token.trim());

      setNewBalanceId("");
      setNewLabel("");
      setNewCreatedAt("");
      setNewAlertBeforeSeconds("3600");
      setShowAddForm(false);
      setNotice("Claimable balance added to monitoring.");
    } catch (requestError: unknown) {
      setError(errorMessage(requestError));
    } finally {
      setAddingTarget(false);
    }
  }

  async function removeTarget(balanceId: string) {
    const confirmed = window.confirm(
      "Remove this claimable balance from monitoring? This does not affect the balance on Stellar.",
    );

    if (!confirmed) return;

    setRemovingTargetId(balanceId);
    setError(null);
    setNotice(null);

    try {
      await watcherApi.removeTarget(token.trim(), balanceId);
      await refresh(token.trim());
      setNotice("Watch target removed.");
    } catch (requestError: unknown) {
      setError(errorMessage(requestError));
    } finally {
      setRemovingTargetId(null);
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
              <strong>{targets.length}</strong>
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
                <div className="eyebrow">TARGET MANAGEMENT</div>
                <h3>Watch targets</h3>
              </div>

              <button
                type="button"
                className="button button-primary watcher-add-button"
                onClick={() => {
                  setShowAddForm((current) => !current);
                  setError(null);
                }}
              >
                <Plus size={15} />
                {showAddForm ? "Close form" : "Add balance"}
              </button>
            </div>

            {showAddForm && (
              <form className="watcher-target-form" onSubmit={(event) => void addTarget(event)}>
                <div className="watcher-form-intro">
                  <strong>Add a claimable balance</strong>
                  <p>
                    Enter the balance ID from Stellar. The watcher will begin
                    checking it during its next monitoring cycle.
                  </p>
                </div>

                <label>
                  Claimable balance ID <span>Required</span>
                  <input
                    value={newBalanceId}
                    onChange={(event) => setNewBalanceId(event.target.value)}
                    placeholder="Enter the full claimable balance ID"
                    autoComplete="off"
                    required
                  />
                </label>

                <label>
                  Display label <span>Optional</span>
                  <input
                    value={newLabel}
                    onChange={(event) => setNewLabel(event.target.value)}
                    placeholder="e.g. Treasury payment"
                    maxLength={80}
                  />
                </label>

                <label>
                  Balance creation date and time <span>Optional</span>
                  <input
                    type="datetime-local"
                    value={newCreatedAt}
                    onChange={(event) => setNewCreatedAt(event.target.value)}
                  />
                  <small>
                    Needed when the balance uses relative-time predicates.
                    Use the actual creation time when known.
                  </small>
                </label>

                <label>
                  Alert before deadline (seconds) <span>Optional</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={newAlertBeforeSeconds}
                    onChange={(event) => setNewAlertBeforeSeconds(event.target.value)}
                    placeholder="3600"
                  />
                  <small>
                    3600 seconds = 1 hour. Set 0 to disable the early warning.
                  </small>
                </label>

                <div className="watcher-form-actions">
                  <button
                    type="button"
                    className="button button-ghost"
                    disabled={addingTarget}
                    onClick={() => setShowAddForm(false)}
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    className="button button-primary"
                    disabled={addingTarget || !newBalanceId.trim()}
                  >
                    {addingTarget ? (
                      <LoaderCircle size={15} className="spin" />
                    ) : (
                      <Plus size={15} />
                    )}
                    {addingTarget ? "Adding…" : "Add to watcher"}
                  </button>
                </div>
              </form>
            )}

            {targets.length === 0 ? (
              <div className="watcher-empty">
                No claimable balances are configured for monitoring.
                Use “Add balance” to create your first watch target.
              </div>
            ) : (
              <div className="watcher-balance-list">
                {targets.map((target) => {
                  const state = balanceStates.find(
                    (item) => item.balanceId === target.balanceId,
                  );

                  return (
                    <article className="watcher-balance" key={target.balanceId}>
                      <div className="watcher-balance-top">
                        <div>
                          <strong>{target.label || "Claimable balance"}</strong>
                          <code>{target.balanceId}</code>
                        </div>

                        <button
                          type="button"
                          className="button button-danger-ghost watcher-remove-button"
                          disabled={removingTargetId === target.balanceId}
                          onClick={() => void removeTarget(target.balanceId)}
                          aria-label={`Remove ${target.label || target.balanceId}`}
                          title="Remove watch target"
                        >
                          {removingTargetId === target.balanceId ? (
                            <LoaderCircle size={15} className="spin" />
                          ) : (
                            <Trash2 size={15} />
                          )}
                          Remove
                        </button>
                      </div>

                      <div className="watcher-balance-meta">
                        <span>
                          Monitoring: {state ? claimabilityLabel(state.claimability) : "Awaiting first check"}
                        </span>
                        <span>
                          Alert lead time: {target.alertBeforeSeconds ?? 0} seconds
                        </span>
                        {target.createdAt && (
                          <span>
                            Created: {formatDate(target.createdAt)}
                          </span>
                        )}
                      </div>

                      {state && (
                        <>
                          <div className="watcher-balance-meta">
                            <span>Asset: {state.asset ?? "—"}</span>
                            <span>Amount: {state.amount ?? "—"}</span>
                            <span>
                              Eligible claimants: {state.activeClaimants.length}
                            </span>
                          </div>

                          <div className="watcher-balance-footer">
                            <span>
                              <Clock3 size={13} />
                              Checked: {formatDate(state.lastCheckedAt)}
                            </span>
                            <span>
                              Next deadline: {formatDate(state.nextDeadlineAt)}
                            </span>
                          </div>

                          {state.error && (
                            <div className="watcher-inline-error">
                              <AlertCircle size={14} />
                              {state.error}
                            </div>
                          )}

                          {state.relativeTimeUnknown && (
                            <div className="watcher-inline-warning">
                              Relative-time predicate cannot currently be evaluated.
                            </div>
                          )}
                        </>
                      )}
                    </article>
                  );
                })}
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

      {notice && (
        <div className="watcher-success-banner">
          <CheckCircle2 size={16} />
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss message"
          >
            ×
          </button>
        </div>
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
