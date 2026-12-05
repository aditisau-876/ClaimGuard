
import { useState } from "react";
import {
  Check,
  Clipboard,
  Download,
  Terminal,
} from "lucide-react";

import {
  createCliCommand,
  type CliFormat,
  type CliNetwork,
  type CliOperation,
} from "./cli-command-builder";
import CliBuildConfigPanel from "./CliBuildConfigPanel";
import "./CliToolsPanel.css";

export default function CliToolsPanel() {
  const [operation, setOperation] =
    useState<CliOperation>("check");

  const [filePath, setFilePath] = useState(
    "transaction.xdr",
  );

  const [network, setNetwork] =
    useState<CliNetwork>("testnet");

  const [format, setFormat] =
    useState<CliFormat>("markdown");

  const [outputPath, setOutputPath] = useState(
    "claimguard-report.md",
  );

  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const commandResult = (() => {
    try {
      return createCliCommand({
        operation,
        filePath,
        network,
        format,
        ...(operation === "check" && outputPath.trim()
          ? { outputPath }
          : {}),
      });
    } catch {
      return null;
    }
  })();

  async function copyCommand(value: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      setError(null);
    } catch {
      setError(
        "Clipboard access failed. Select and copy the command manually.",
      );
    }
  }

  function downloadCommand(): void {
    if (!commandResult) {
      setError("Enter a valid file path first.");
      return;
    }

    const content = [
      "# ClaimGuard CLI commands",
      "# Run this script from the ClaimGuard repository root.",
      "",
      commandResult.buildCommand,
      'if ($LASTEXITCODE -ne 0) { throw "ClaimGuard CLI build failed." }',
      "",
      commandResult.executionCommand,
    ].join("\n");

    const blob = new Blob([content], {
      type: "text/plain;charset=utf-8",
    });

    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");

    anchor.href = url;
    anchor.download = "claimguard-cli-command.ps1";

    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();

    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function changeOperation(value: CliOperation): void {
    setOperation(value);
    setError(null);
    setCopied(false);
  }

  return (
    <section
      className="cg-tool-panel cg-cli-panel"
      id="tools-cli"
    >
      <div className="cg-tool-heading">
        <div className="cg-tool-icon">
          <Terminal size={20} />
        </div>

        <div>
          <div className="cg-tool-eyebrow">
            LOCAL COMMAND LINE
          </div>

          <h2>ClaimGuard CLI</h2>

          <p>
            Configure a ClaimGuard command, generate its
            PowerShell instructions, and run it locally.
          </p>
        </div>
      </div>
      <CliBuildConfigPanel />
      <div className="cg-cli-operation-selector">
        <button
          type="button"
          className={operation === "check" ? "active" : ""}
          onClick={() => changeOperation("check")}
        >
          Check transaction
        </button>

        <button
          type="button"
          className={operation === "inspect" ? "active" : ""}
          onClick={() => changeOperation("inspect")}
        >
          Inspect XDR
        </button>

        <button
          type="button"
          className={operation === "build" ? "active" : ""}
          onClick={() => changeOperation("build")}
        >
          Build balance
        </button>
      </div>

      <div className="cg-tool-form">
        <label className="cg-tool-field">
          <span>
            {operation === "build"
              ? "Builder configuration JSON file"
              : "Transaction XDR file"}
          </span>

          <input
            value={filePath}
            onChange={(event) =>
              setFilePath(event.target.value)
            }
            placeholder={
              operation === "build"
                ? "builder-config.json"
                : "transaction.xdr"
            }
            spellCheck={false}
          />

          <small>
            Enter a path relative to the ClaimGuard repository
            root, or an absolute Windows path.
          </small>
        </label>

        {operation !== "build" && (
          <label className="cg-tool-field">
            <span>Stellar network</span>

            <select
              value={network}
              onChange={(event) =>
                setNetwork(event.target.value as CliNetwork)
              }
            >
              <option value="testnet">Testnet</option>
              <option value="mainnet">Mainnet</option>
            </select>
          </label>
        )}

        {operation === "check" && (
          <div className="cg-cli-form-grid">
            <label className="cg-tool-field">
              <span>Report format</span>

              <select
                value={format}
                onChange={(event) =>
                  setFormat(event.target.value as CliFormat)
                }
              >
                <option value="markdown">Markdown</option>
                <option value="json">JSON</option>
              </select>
            </label>

            <label className="cg-tool-field">
              <span>Report output path</span>

              <input
                value={outputPath}
                onChange={(event) =>
                  setOutputPath(event.target.value)
                }
                placeholder="claimguard-report.md"
              />
            </label>
          </div>
        )}

        {operation === "build" && (
          <div className="cg-tool-note">
            <strong>Builder configuration required</strong>
            <p>
              The JSON file must contain the network,
              sourceAccount, sequenceNumber, asset, amount,
              and at least one claimant with a predicate.
            </p>
          </div>
        )}

        {error && (
          <div className="cg-tool-error">
            {error}
          </div>
        )}
      </div>

      <div className="cg-cli-command-section">
        <div className="cg-cli-command-heading">
          <div>
            <span className="cg-tool-eyebrow">
              GENERATED COMMAND
            </span>

            <h3>Step 1 — Build CLI</h3>
          </div>
        </div>

        <pre className="cg-cli-command">
          {commandResult?.buildCommand ??
            "Enter a valid file path to generate commands."}
        </pre>

        <button
          type="button"
          className="cg-tool-button cg-tool-button-secondary"
          onClick={() =>
            commandResult &&
            void copyCommand(commandResult.buildCommand)
          }
          disabled={!commandResult}
        >
          <Clipboard size={15} />
          Copy build command
        </button>
      </div>

      <div className="cg-cli-command-section">
        <div className="cg-cli-command-heading">
          <div>
            <span className="cg-tool-eyebrow">
              GENERATED COMMAND
            </span>

            <h3>Step 2 — Execute operation</h3>
          </div>
        </div>

        <pre className="cg-cli-command">
          {commandResult?.executionCommand ??
            "Enter a valid file path to generate commands."}
        </pre>

        <button
          type="button"
          className="cg-tool-button cg-tool-button-primary"
          onClick={() =>
            commandResult &&
            void copyCommand(commandResult.executionCommand)
          }
          disabled={!commandResult}
        >
          {copied ? (
            <Check size={15} />
          ) : (
            <Clipboard size={15} />
          )}

          {copied ? "Copied" : "Copy execution command"}
        </button>
      </div>

      <div className="cg-cli-actions">
        <button
          type="button"
          className="cg-tool-button cg-tool-button-secondary"
          onClick={() =>
            commandResult &&
            void copyCommand(commandResult.fullCommand)
          }
          disabled={!commandResult}
        >
          <Clipboard size={15} />
          Copy both commands
        </button>

        <button
          type="button"
          className="cg-tool-button cg-tool-button-secondary"
          onClick={downloadCommand}
          disabled={!commandResult}
        >
          <Download size={15} />
          Download PowerShell script
        </button>
      </div>

      <div className="cg-tool-note">
        <strong>How to execute</strong>

        <ol>
          <li>
            Open PowerShell and navigate to
            <code> D:\Projects\ClaimGuard </code>.
          </li>

          <li>
            Run the build command first.
          </li>

          <li>
            Run the generated operation command.
          </li>

          <li>
            Review the output and any reported risk findings.
          </li>
        </ol>

        <p>
          The CLI does not sign or submit transactions. Never
          provide a Stellar secret key or recovery phrase.
        </p>
      </div>
    </section>
  );
}
