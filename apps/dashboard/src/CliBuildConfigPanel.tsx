
import { useState } from "react";
import {
  CheckCircle2,
  Clipboard,
  Download,
  FileJson,
  ShieldCheck,
  XCircle,
} from "lucide-react";

import {
  validateBuilderConfigText,
} from "./builder-config";

import "./CliBuildConfigPanel.css";

const CONFIG_TEMPLATE = {
  network: "testnet",
  sourceAccount: "REPLACE_WITH_SOURCE_PUBLIC_KEY",
  sequenceNumber: "123456",
  asset: {
    code: "XLM",
  },
  amount: "10.0000000",
  claimants: [
    {
      destination: "REPLACE_WITH_CLAIMANT_PUBLIC_KEY",
      predicate: {
        kind: "beforeAbsolute",
        timestamp: "1893456000",
      },
    },
  ],
  fee: "100",
  timeoutSeconds: 30,
};

export default function CliBuildConfigPanel() {
  const [configurationText, setConfigurationText] =
    useState(
      JSON.stringify(CONFIG_TEMPLATE, null, 2),
    );

  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const validation = validateBuilderConfigText(
    configurationText,
  );

  function downloadConfiguration(): void {
    if (!validation.valid) {
      setMessage("Fix the validation errors before downloading.");
      return;
    }

    const blob = new Blob(
      [JSON.stringify(validation.configuration, null, 2)],
      {
        type: "application/json;charset=utf-8",
      },
    );

    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");

    anchor.href = url;
    anchor.download = "claimguard-builder-config.json";

    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();

    window.setTimeout(() => URL.revokeObjectURL(url), 1000);

    setMessage(
      "Configuration downloaded. Place it in your ClaimGuard repository root.",
    );
  }

  async function copyConfiguration(): Promise<void> {
    if (!validation.valid) {
      setMessage("Fix the validation errors before copying.");
      return;
    }

    try {
      await navigator.clipboard.writeText(
        JSON.stringify(validation.configuration, null, 2),
      );

      setCopied(true);
      setMessage("Valid JSON configuration copied.");

      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setMessage(
        "Clipboard access failed. Select the JSON text and copy it manually.",
      );
    }
  }

  function loadTemplate(): void {
    setConfigurationText(
      JSON.stringify(CONFIG_TEMPLATE, null, 2),
    );
    setMessage(null);
    setCopied(false);
  }

  return (
    <section className="cg-cli-config-panel">
      <div className="cg-cli-config-heading">
        <div className="cg-tool-icon">
          <FileJson size={20} />
        </div>

        <div>
          <div className="cg-tool-eyebrow">
            CLI BUILD CONFIGURATION
          </div>

          <h3>Builder configuration generator</h3>

          <p>
            Create and validate the JSON file required by
            <code> claimguard build </code>.
          </p>
        </div>
      </div>

      <div className="cg-cli-config-editor-heading">
        <span>Configuration JSON</span>

        <button
          type="button"
          className="cg-cli-config-reset"
          onClick={loadTemplate}
        >
          Restore template
        </button>
      </div>

      <textarea
        className="cg-cli-config-editor"
        value={configurationText}
        onChange={(event) => {
          setConfigurationText(event.target.value);
          setMessage(null);
          setCopied(false);
        }}
        spellCheck={false}
        rows={23}
        aria-label="Builder configuration JSON"
      />

      <div
        className={
          validation.valid
            ? "cg-cli-config-status valid"
            : "cg-cli-config-status invalid"
        }
      >
        {validation.valid ? (
          <CheckCircle2 size={17} />
        ) : (
          <XCircle size={17} />
        )}

        {validation.valid
          ? "Configuration structure is valid."
          : `${validation.errors.length} validation issue(s) found.`}
      </div>

      {!validation.valid && (
        <div className="cg-cli-config-errors">
          <strong>Validation details</strong>

          <ul>
            {validation.errors.map((item, index) => (
              <li key={`${index}-${item}`}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      {message && (
        <div className="cg-cli-config-message">
          {message}
        </div>
      )}

      <div className="cg-cli-config-actions">
        <button
          type="button"
          className="cg-tool-button cg-tool-button-primary"
          onClick={downloadConfiguration}
          disabled={!validation.valid}
        >
          <Download size={15} />
          Download JSON configuration
        </button>

        <button
          type="button"
          className="cg-tool-button cg-tool-button-secondary"
          onClick={() => void copyConfiguration()}
          disabled={!validation.valid}
        >
          {copied ? (
            <CheckCircle2 size={15} />
          ) : (
            <Clipboard size={15} />
          )}

          {copied ? "Copied" : "Copy JSON"}
        </button>
      </div>

      <div className="cg-tool-note">
        <ShieldCheck size={16} />

        <div>
          <strong>Validation scope</strong>

          <p>
            This validates the JSON structure and supported predicate
            shapes against the CLI configuration parser. The CLI
            builder performs additional Stellar account, asset,
            amount, and transaction validation when you execute it.
          </p>
        </div>
      </div>
    </section>
  );
}
