
import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  CirclePlus,
  Download,
  FileText,
  LoaderCircle,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";

import {
  analysisApi,
  type BuilderInput,
  type BuilderResponse,
  type ClaimGuardNetwork,
} from "./analysis-api";

type PredicateKind =
  | "unconditional"
  | "beforeAbsolute"
  | "beforeRelative";

interface ClaimantDraft {
  id: number;
  destination: string;
  predicateKind: PredicateKind;
  absoluteDate: string;
  relativeSeconds: string;
}

interface BuilderFormState {
  network: ClaimGuardNetwork;
  sourceAccount: string;
  sequenceNumber: string;
  assetCode: string;
  assetIssuer: string;
  amount: string;
  fee: string;
}

let nextClaimantId = 2;

function createClaimant(): ClaimantDraft {
  return {
    id: nextClaimantId++,
    destination: "",
    predicateKind: "unconditional",
    absoluteDate: "",
    relativeSeconds: "86400",
  };
}

function createInitialClaimant(): ClaimantDraft {
  return {
    id: 1,
    destination: "",
    predicateKind: "unconditional",
    absoluteDate: "",
    relativeSeconds: "86400",
  };
}

function getPredicate(claimant: ClaimantDraft): unknown {
  switch (claimant.predicateKind) {
    case "unconditional":
      return {
        kind: "unconditional",
      };

    case "beforeAbsolute": {
      const timestamp = Math.floor(
        new Date(claimant.absoluteDate).getTime() / 1000,
      );

      return {
        kind: "beforeAbsolute",
        timestamp,
      };
    }

    case "beforeRelative":
      return {
        kind: "beforeRelative",
        seconds: claimant.relativeSeconds,
      };
  }
}

function downloadText(
  filename: string,
  content: string,
  contentType: string,
): void {
  const blob = new Blob([content], {
    type: contentType,
  });

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");

  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  URL.revokeObjectURL(url);
}

function formatJson(value: unknown): string {
  return JSON.stringify(
    value,
    (_key, item: unknown) =>
      typeof item === "bigint" ? item.toString() : item,
    2,
  );
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "The Builder request could not be completed.";
}

export default function AdvancedBuilderPanel() {
  const [form, setForm] = useState<BuilderFormState>({
    network: "testnet",
    sourceAccount: "",
    sequenceNumber: "",
    assetCode: "XLM",
    assetIssuer: "",
    amount: "",
    fee: "100",
  });

  const [claimants, setClaimants] = useState<ClaimantDraft[]>([
    createInitialClaimant(),
  ]);

  const [result, setResult] = useState<BuilderResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function updateForm<K extends keyof BuilderFormState>(
    key: K,
    value: BuilderFormState[K],
  ): void {
    setForm((current) => ({
      ...current,
      [key]: value,
    }));
  }

  function updateClaimant(
    id: number,
    changes: Partial<ClaimantDraft>,
  ): void {
    setClaimants((current) =>
      current.map((claimant) =>
        claimant.id === id
          ? {
              ...claimant,
              ...changes,
            }
          : claimant,
      ),
    );
  }

  function addClaimant(): void {
    setClaimants((current) => [
      ...current,
      createClaimant(),
    ]);
  }

  function removeClaimant(id: number): void {
    setClaimants((current) =>
      current.filter((claimant) => claimant.id !== id),
    );
  }

  function validateForm(): string | null {
    if (!form.sourceAccount.trim()) {
      return "Enter the source account public key.";
    }

    if (!form.sequenceNumber.trim()) {
      return "Enter the source account sequence number.";
    }

    if (!/^\d+$/.test(form.sequenceNumber.trim())) {
      return "The sequence number must be a non-negative integer.";
    }

    if (!form.assetCode.trim()) {
      return "Enter an asset code.";
    }

    if (!form.amount.trim()) {
      return "Enter an amount.";
    }

    if (
      !/^(?:\d+)(?:\.\d+)?$/.test(form.amount.trim()) ||
      Number(form.amount) <= 0
    ) {
      return "Enter a positive amount using decimal notation.";
    }

    if (
      form.assetCode.trim().toUpperCase() !== "XLM" &&
      !form.assetIssuer.trim()
    ) {
      return "An issuer public key is required for a non-native asset.";
    }

    if (claimants.length === 0) {
      return "Add at least one claimant.";
    }

    
    for (let index = 0; index < claimants.length; index += 1) {
      const claimant = claimants[index];

      // Required for TypeScript's noUncheckedIndexedAccess setting.
      if (claimant === undefined) {
        continue;
      }

      if (!claimant.destination.trim()) {
        return `Enter the destination account for claimant ${index + 1}.`;
      }

      if (claimant.predicateKind === "beforeAbsolute") {
        if (!claimant.absoluteDate) {
          return `Choose an absolute deadline for claimant ${index + 1}.`;
        }

        if (
          !Number.isFinite(
            new Date(claimant.absoluteDate).getTime(),
          )
        ) {
          return `The deadline for claimant ${index + 1} is invalid.`;
        }
      }

      if (claimant.predicateKind === "beforeRelative") {
        if (
          !/^\d+$/.test(claimant.relativeSeconds) ||
          !Number.isSafeInteger(Number(claimant.relativeSeconds))
        ) {
          return `The relative duration for claimant ${index + 1} must be a non-negative safe integer.`;
        }
      }
    }

    if (form.fee.trim() && !/^\d+$/.test(form.fee.trim())) {
      return "The transaction fee must be a non-negative integer string.";
    }

    return null;
  }

  async function handleBuild(): Promise<void> {
    setError(null);
    setResult(null);

    const validationError = validateForm();

    if (validationError) {
      setError(validationError);
      return;
    }

    const input: BuilderInput = {
      network: form.network,
      sourceAccount: form.sourceAccount.trim(),
      sequenceNumber: form.sequenceNumber.trim(),
      asset: {
        code: form.assetCode.trim(),
        ...(form.assetCode.trim().toUpperCase() !== "XLM"
          ? {
              issuer: form.assetIssuer.trim(),
            }
          : {}),
      },
      amount: form.amount.trim(),
      claimants: claimants.map((claimant) => ({
        destination: claimant.destination.trim(),
        predicate: getPredicate(claimant),
      })),
      ...(form.fee.trim()
        ? {
            fee: form.fee.trim(),
          }
        : {}),
    };

    setSubmitting(true);

    try {
      const response = await analysisApi.buildTransaction(input);
      setResult(response);
    } catch (requestError: unknown) {
      setError(getErrorMessage(requestError));
    } finally {
      setSubmitting(false);
    }
  }

  function downloadJsonReport(): void {
    if (!result) return;

    downloadText(
      "claimguard-builder-report.json",
      formatJson(result.reports.json),
      "application/json",
    );
  }

  function downloadMarkdownReport(): void {
    if (!result) return;

    downloadText(
      "claimguard-builder-report.md",
      result.reports.markdown,
      "text/markdown",
    );
  }

  return (
    <section className="cg-tool-panel">
      <div className="cg-tool-heading">
        <span className="cg-tool-icon">
          <ShieldCheck size={20} />
        </span>

        <div>
          <div className="cg-tool-eyebrow">CORE ENGINE</div>
          <h2>Advanced Safe Balance Builder</h2>
          <p>
            Construct an unsigned claimable balance with multiple
            independent claimants and review the generated transaction.
          </p>
        </div>
      </div>

      <div className="cg-tool-warning">
        <AlertCircle size={17} />
        <span>
          This tool creates an unsigned transaction only. Review the
          generated XDR carefully and sign it using your own trusted
          Stellar wallet. Never enter a secret key here.
        </span>
      </div>

      <div className="cg-tool-form">
        <div className="cg-tool-form-grid">
          <label className="cg-tool-field">
            Stellar network
            <select
              value={form.network}
              onChange={(event) =>
                updateForm(
                  "network",
                  event.target.value as ClaimGuardNetwork,
                )
              }
            >
              <option value="testnet">Testnet</option>
              <option value="mainnet">Mainnet</option>
            </select>
          </label>

          <label className="cg-tool-field">
            Asset code
            <input
              value={form.assetCode}
              onChange={(event) =>
                updateForm("assetCode", event.target.value)
              }
              placeholder="XLM"
              maxLength={12}
            />
            <small>Use XLM for the native Stellar asset.</small>
          </label>

          <label className="cg-tool-field cg-tool-field-wide">
            Source account public key
            <input
              value={form.sourceAccount}
              onChange={(event) =>
                updateForm("sourceAccount", event.target.value)
              }
              placeholder="G..."
              autoComplete="off"
            />
          </label>

          <label className="cg-tool-field">
            Source account sequence number
            <input
              value={form.sequenceNumber}
              onChange={(event) =>
                updateForm("sequenceNumber", event.target.value)
              }
              placeholder="123456789"
              inputMode="numeric"
            />
          </label>

          <label className="cg-tool-field">
            Amount
            <input
              value={form.amount}
              onChange={(event) =>
                updateForm("amount", event.target.value)
              }
              placeholder="10.0000000"
              inputMode="decimal"
            />
          </label>

          {form.assetCode.trim().toUpperCase() !== "XLM" && (
            <label className="cg-tool-field cg-tool-field-wide">
              Asset issuer public key
              <input
                value={form.assetIssuer}
                onChange={(event) =>
                  updateForm("assetIssuer", event.target.value)
                }
                placeholder="G..."
                autoComplete="off"
              />
            </label>
          )}

          <label className="cg-tool-field">
            Transaction fee (stroops)
            <input
              value={form.fee}
              onChange={(event) =>
                updateForm("fee", event.target.value)
              }
              placeholder="100"
              inputMode="numeric"
            />
          </label>
        </div>

        <div className="cg-tool-results">
          <div className="cg-tool-heading">
            <span className="cg-tool-icon">
              <CirclePlus size={19} />
            </span>
            <div>
              <h2>Claimants</h2>
              <p>
                Each claimant has a separate destination and claim
                predicate.
              </p>
            </div>
          </div>

          {claimants.map((claimant, index) => (
            <div className="cg-tool-cli-card" key={claimant.id}>
              <div className="cg-tool-claimant-heading">
                <strong>Claimant {index + 1}</strong>

                {claimants.length > 1 && (
                  <button
                    type="button"
                    className="cg-tool-button cg-tool-button-secondary"
                    onClick={() => removeClaimant(claimant.id)}
                    aria-label={`Remove claimant ${index + 1}`}
                  >
                    <Trash2 size={14} />
                    Remove
                  </button>
                )}
              </div>

              <label className="cg-tool-field">
                Destination account public key
                <input
                  value={claimant.destination}
                  onChange={(event) =>
                    updateClaimant(claimant.id, {
                      destination: event.target.value,
                    })
                  }
                  placeholder="G..."
                  autoComplete="off"
                />
              </label>

              <label className="cg-tool-field">
                Claim predicate
                <select
                  value={claimant.predicateKind}
                  onChange={(event) =>
                    updateClaimant(claimant.id, {
                      predicateKind: event.target.value as PredicateKind,
                    })
                  }
                >
                  <option value="unconditional">
                    Unconditional — claim at any time
                  </option>
                  <option value="beforeAbsolute">
                    Before an absolute date and time
                  </option>
                  <option value="beforeRelative">
                    Before a relative duration
                  </option>
                </select>
              </label>

              {claimant.predicateKind === "beforeAbsolute" && (
                <label className="cg-tool-field">
                  Absolute deadline
                  <input
                    type="datetime-local"
                    value={claimant.absoluteDate}
                    onChange={(event) =>
                      updateClaimant(claimant.id, {
                        absoluteDate: event.target.value,
                      })
                    }
                  />
                  <small>
                    The selected local date and time is converted to a
                    Unix timestamp before sending it to the API.
                  </small>
                </label>
              )}

              {claimant.predicateKind === "beforeRelative" && (
                <label className="cg-tool-field">
                  Relative duration (seconds)
                  <input
                    value={claimant.relativeSeconds}
                    onChange={(event) =>
                      updateClaimant(claimant.id, {
                        relativeSeconds: event.target.value,
                      })
                    }
                    placeholder="86400"
                    inputMode="numeric"
                  />
                  <small>
                    Enter the duration in seconds. The Builder API
                    interprets this relative to the balance creation time.
                  </small>
                </label>
              )}
            </div>
          ))}

          <div className="cg-tool-actions">
            <button
              type="button"
              className="cg-tool-button cg-tool-button-secondary"
              onClick={addClaimant}
            >
              <Plus size={15} />
              Add another claimant
            </button>
          </div>
        </div>

        <div className="cg-tool-actions">
          <button
            type="button"
            className="cg-tool-button cg-tool-button-primary"
            onClick={() => void handleBuild()}
            disabled={submitting}
          >
            {submitting ? (
              <LoaderCircle size={15} className="cg-tool-spin" />
            ) : (
              <ShieldCheck size={15} />
            )}
            {submitting ? "Building transaction..." : "Build unsigned transaction"}
          </button>
        </div>

        {error && (
          <div className="cg-tool-error" role="alert">
            <AlertCircle size={17} />
            <span>{error}</span>
          </div>
        )}
      </div>

      {result && (
        <div className="cg-tool-results">
          <div className="cg-tool-success">
            <CheckCircle2 size={17} />
            <span>
              The Builder API returned a transaction. It is unsigned
              and requires independent review before signing.
            </span>
          </div>

          <div className="cg-tool-metrics">
            <div>
              <span>Network</span>
              <strong>{result.network}</strong>
            </div>
            <div>
              <span>Operations</span>
              <strong>{result.operationCount}</strong>
            </div>
            <div>
              <span>Claimants</span>
              <strong>{claimants.length}</strong>
            </div>
            <div>
              <span>Review required</span>
              <strong>{result.reviewRequired ? "Yes" : "No"}</strong>
            </div>
          </div>

          <div className="cg-tool-warning">
            <AlertCircle size={17} />
            <span>
              A successful build is not proof that the transaction will
              be accepted by Stellar. Verify the source account sequence,
              balances, reserves, fee, network and every predicate.
            </span>
          </div>

          <div className="cg-tool-result-block">
            <h4>Unsigned transaction XDR</h4>
            <textarea
              className="cg-tool-xdr-output"
              value={result.transactionXdr}
              readOnly
              rows={5}
              aria-label="Unsigned transaction XDR"
            />
          </div>

          <div className="cg-tool-result-block">
            <h4>Blocking findings</h4>
            <pre className="cg-tool-json">
              {formatJson(result.blockingFindings)}
            </pre>
          </div>

          <div className="cg-tool-result-block">
            <h4>Warning findings</h4>
            <pre className="cg-tool-json">
              {formatJson(result.warningFindings)}
            </pre>
          </div>

          <div className="cg-tool-result-block">
            <h4>Full analysis</h4>
            <pre className="cg-tool-json">
              {formatJson(result.analysis)}
            </pre>
          </div>

          <div className="cg-tool-report-actions">
            <button
              type="button"
              className="cg-tool-button cg-tool-button-secondary"
              onClick={downloadJsonReport}
            >
              <Download size={15} />
              Download JSON report
            </button>

            <button
              type="button"
              className="cg-tool-button cg-tool-button-secondary"
              onClick={downloadMarkdownReport}
            >
              <FileText size={15} />
              Download Markdown report
            </button>
          </div>

          {result.signingNotice && (
            <div className="cg-tool-note">
              <strong>Signing notice</strong>
              <p>{result.signingNotice}</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
