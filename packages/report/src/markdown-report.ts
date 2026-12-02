
import type {
  ClaimGuardAnalysis,
  RiskFinding,
  RiskSeverity,
} from "@claimguard/shared";

export interface MarkdownReportOptions {
  generatedAt?: Date;
  title?: string;
  includeLimitations?: boolean;
}

const SEVERITY_ORDER: RiskSeverity[] = [
  "critical",
  "high",
  "medium",
  "low",
  "info",
];

const SEVERITY_LABELS: Record<RiskSeverity, string> = {
  critical: "CRITICAL",
  high: "HIGH",
  medium: "MEDIUM",
  low: "LOW",
  info: "INFO",
};

const LIMITATIONS = [
  "Static analysis evaluates transaction structure and claimant predicates. It cannot predict whether a recipient will actually claim a balance.",
  "A report without static findings is not a guarantee of future claimability.",
  "Live account, trustline, issuer, and reserve checks are separate from static analysis.",
  "ClaimGuard does not sign or submit transactions and never requires secret keys.",
];

function escapeMarkdown(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, "<br>");
}

function code(value: string): string {
  return `\`${value.replace(/`/g, "\\`")}\``;
}

function formatDate(value: Date): string {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new Error("generatedAt must be a valid Date.");
  }

  return value.toISOString();
}

function formatSeverity(value: RiskSeverity): string {
  return SEVERITY_LABELS[value] ?? value.toUpperCase();
}

function formatSummary(analysis: ClaimGuardAnalysis): string {
  const { summary } = analysis;

  return [
    "| Severity | Findings |",
    "|---|---:|",
    `| Critical | ${summary.critical} |`,
    `| High | ${summary.high} |`,
    `| Medium | ${summary.medium} |`,
    `| Low | ${summary.low} |`,
    `| Info | ${summary.info} |`,
    `| **Total** | **${summary.total}** |`,
  ].join("\n");
}

function formatOperations(analysis: ClaimGuardAnalysis): string {
  if (analysis.operations.length === 0) {
    return "No claimable-balance operations were found in this analysis.";
  }

  const sections = analysis.operations.map((operation) => {
    const claimants =
      operation.claimants.length === 0
        ? "- No claimants parsed"
        : operation.claimants
            .map(
              (claimant) =>
                `- ${code(claimant.destination)} — predicate: ${code(
                  claimant.predicate.kind,
                )}`,
            )
            .join("\n");

    return [
      `### Operation ${operation.operationIndex + 1}`,
      "",
      `- **Asset:** ${escapeMarkdown(operation.assetCode)}`,
      `- **Issuer:** ${
        operation.assetIssuer
          ? code(operation.assetIssuer)
          : "Native asset / not applicable"
      }`,
      `- **Amount:** ${code(operation.amount)}`,
      `- **Source account:** ${
        operation.sourceAccount
          ? code(operation.sourceAccount)
          : "Not specified"
      }`,
      "",
      "**Claimants**",
      claimants,
    ].join("\n");
  });

  return sections.join("\n\n");
}

function formatEvidence(finding: RiskFinding): string {
  if (finding.evidence.length === 0) {
    return "_No additional evidence recorded._";
  }

  return [
    "| Evidence | Value |",
    "|---|---|",
    ...finding.evidence.map(
      (item) =>
        `| ${escapeMarkdown(item.label)} | ${escapeMarkdown(item.value)} |`,
    ),
  ].join("\n");
}

function formatFinding(finding: RiskFinding): string {
  const details = [
    `### ${formatSeverity(finding.severity)} — ${escapeMarkdown(finding.title)}`,
    "",
    `- **Rule:** ${code(finding.ruleId)}`,
    `- **Finding ID:** ${code(finding.id)}`,
    `- **Source:** ${escapeMarkdown(finding.source)}`,
  ];

  if (finding.operationIndex !== undefined) {
    details.push(
      `- **Operation:** ${finding.operationIndex + 1}`,
    );
  }

  if (finding.claimant) {
    details.push(`- **Claimant:** ${code(finding.claimant)}`);
  }

  details.push(
    "",
    "**What was found**",
    "",
    escapeMarkdown(finding.explanation),
    "",
    "**Why it matters**",
    "",
    escapeMarkdown(finding.whyItMatters),
    "",
    "**Recommended action**",
    "",
    escapeMarkdown(finding.recommendation),
    "",
    "**Evidence**",
    "",
    formatEvidence(finding),
  );

  return details.join("\n");
}

function formatFindings(analysis: ClaimGuardAnalysis): string {
  if (analysis.findings.length === 0) {
    return "No findings were reported by the analysis engine.";
  }

  const ordered = [...analysis.findings].sort((a, b) => {
    return (
      SEVERITY_ORDER.indexOf(a.severity) -
      SEVERITY_ORDER.indexOf(b.severity)
    );
  });

  return ordered.map(formatFinding).join("\n\n");
}

/**
 * Creates a human-readable Markdown report from a core analysis.
 */
export function createMarkdownReport(
  analysis: ClaimGuardAnalysis,
  options: MarkdownReportOptions = {},
): string {
  const title = options.title?.trim() || "ClaimGuard Safety Report";
  const generatedAt = formatDate(options.generatedAt ?? new Date());

  const sections = [
    `# ${escapeMarkdown(title)}`,
    "",
    "> Claimable Balance Safety Analysis for Stellar",
    "",
    "## Report Metadata",
    "",
    `- **Product:** ClaimGuard`,
    `- **Network:** ${escapeMarkdown(analysis.network)}`,
    `- **Analysis version:** ${escapeMarkdown(analysis.version)}`,
    `- **Analyzed at:** ${escapeMarkdown(analysis.analyzedAt)}`,
    `- **Report generated at:** ${generatedAt}`,
    "",
    "## Risk Summary",
    "",
    formatSummary(analysis),
    "",
    "## Analyzed Operations",
    "",
    formatOperations(analysis),
    "",
    "## Risk Findings",
    "",
    formatFindings(analysis),
  ];

  if (options.includeLimitations !== false) {
    sections.push(
      "",
      "## Important Limitations",
      "",
      ...LIMITATIONS.map((item) => `- ${item}`),
    );
  }

  sections.push(
    "",
    "---",
    "",
    "_Generated by ClaimGuard. Review all findings before relying on a transaction._",
    "",
  );

  return sections.join("\n");
}

/**
 * Convenience wrapper for callers that need a single Markdown string.
 */
export function serializeMarkdownReport(
  analysis: ClaimGuardAnalysis,
  options: MarkdownReportOptions = {},
): string {
  return createMarkdownReport(analysis, options);
}
