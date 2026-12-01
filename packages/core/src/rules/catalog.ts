import type { RiskRuleDefinition } from "@claimguard/shared";

export const RISK_RULES: Record<string, RiskRuleDefinition> = {
  CB001: {
    id: "CB001",
    severity: "critical",
    title: "No claimant can ever claim",
    description:
      "None of the claimants has a predicate that permits claiming under the analyzed conditions.",
  },

  CB002: {
    id: "CB002",
    severity: "critical",
    title: "Terminal lockout",
    description:
      "The balance may reach a state where neither the intended recipient nor the sender has a recovery path.",
  },

  CB003: {
    id: "CB003",
    severity: "high",
    title: "No sender fallback",
    description:
      "The sender has no explicit recovery claimant or fallback claim path.",
  },

  CB004: {
    id: "CB004",
    severity: "high",
    title: "Required trustline missing",
    description:
      "The intended recipient may not have the required trustline for the asset.",
  },

  CB005: {
    id: "CB005",
    severity: "high",
    title: "Insufficient sender reserve or funds",
    description:
      "The sender may lack sufficient available funds or reserve to create the claimable balance.",
  },

  CB006: {
    id: "CB006",
    severity: "medium",
    title: "Sender can always reclaim",
    description:
      "The sender may have an unrestricted claimant predicate that allows reclaiming the balance at any time.",
  },

  CB007: {
    id: "CB007",
    severity: "medium",
    title: "Recipient account does not exist",
    description:
      "The destination account may not exist on the selected Stellar network.",
  },

  CB008: {
    id: "CB008",
    severity: "medium",
    title: "Issuer restrictions",
    description:
      "Asset issuer authorization or asset restrictions may prevent the recipient from receiving or maintaining the asset.",
  },

  CB009: {
    id: "CB009",
    severity: "medium",
    title: "Relative-time approximation",
    description:
      "Relative predicates depend on the claimable balance creation time, which may differ from an assumed reference time.",
  },

  CB010: {
    id: "CB010",
    severity: "info",
    title: "Structural warning",
    description:
      "The transaction contains structural patterns that deserve review, such as duplicate claimants, sender-recipient overlap, or deeply nested predicates.",
  },
};

export function getRiskRule(ruleId: string): RiskRuleDefinition | undefined {
  return RISK_RULES[ruleId];
}

export function getAllRiskRules(): RiskRuleDefinition[] {
  return Object.values(RISK_RULES);
}