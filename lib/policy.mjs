// Agent pre trade policy gate.
//
// A RugGuard report says what a token looks like. An agent still needs a
// decision rule that turns that report into allow, review or deny before
// any order is placed, plus a position cap tied to real liquidity so one
// thin pool cannot absorb an outsized trade. This module is that rule.
// It is pure and dependency free, so it can run inside an agent loop,
// a cron job or a test with no network access.

export const DEFAULT_POLICY = Object.freeze({
  maxRiskScore: 49,
  minLiquidityUsd: 10_000,
  maxBuyTaxPercent: 5,
  maxSellTaxPercent: 5,
  maxTopHolderPercent: 20,
  requireOwnerRenounced: false,
  requireLiquidityData: true,
  allowCaution: false,
  // Never suggest more than this share of pool liquidity for one trade.
  maxLiquidityShare: 0.01,
});

function isNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function check(name, status, detail) {
  return { name, status, detail };
}

/**
 * Evaluate a RugGuard safety report against an agent trade policy.
 *
 * @param {object} report Report shaped like the /v1/safety response.
 * @param {object} [policy] Overrides for DEFAULT_POLICY.
 * @returns {{decision: "allow"|"review"|"deny", reasons: string[],
 *   checks: Array<{name: string, status: "pass"|"review"|"fail", detail: string}>,
 *   suggestedMaxPositionUsd: number}}
 */
export function evaluateTradePolicy(report, policy = {}) {
  if (!report || typeof report !== "object" || Array.isArray(report)) {
    throw new TypeError("report must be an object");
  }
  if (!isNumber(report.riskScore)) {
    throw new TypeError("report.riskScore must be a finite number");
  }
  const limits = { ...DEFAULT_POLICY, ...policy };
  const checks = [];
  const reasons = [];

  const record = (name, status, detail) => {
    checks.push(check(name, status, detail));
    if (status !== "pass") reasons.push(detail);
  };

  // Hard blocks first. A honeypot traps funds on exit, so no policy
  // override may allow it.
  if (report.honeypot === true) {
    record("honeypot", "fail", "Honeypot confirmed. Sells may be blocked, so the trade is denied outright.");
  } else if (report.honeypot === false) {
    record("honeypot", "pass", "No honeypot behaviour detected.");
  } else {
    record("honeypot", "review", "Honeypot status is unknown, so a human or a second source should confirm before trading.");
  }

  if (report.riskScore > limits.maxRiskScore) {
    record("riskScore", "fail", `Risk score ${report.riskScore} is above the policy limit of ${limits.maxRiskScore}.`);
  } else {
    record("riskScore", "pass", `Risk score ${report.riskScore} is within the policy limit of ${limits.maxRiskScore}.`);
  }

  const verdict = typeof report.verdict === "string" ? report.verdict.toUpperCase() : "";
  if (verdict === "HIGH RISK") {
    record("verdict", "fail", "RugGuard verdict is HIGH RISK.");
  } else if (verdict === "CAUTION" && !limits.allowCaution) {
    record("verdict", "review", "RugGuard verdict is CAUTION and this policy does not auto allow caution trades.");
  } else if (verdict === "SAFE" || verdict === "CAUTION") {
    record("verdict", "pass", `RugGuard verdict is ${verdict}.`);
  } else {
    record("verdict", "review", "RugGuard verdict is missing or unrecognised.");
  }

  for (const [field, limit, label] of [
    ["buyTax", limits.maxBuyTaxPercent, "Buy tax"],
    ["sellTax", limits.maxSellTaxPercent, "Sell tax"],
  ]) {
    const value = report[field];
    if (!isNumber(value)) {
      record(field, "review", `${label} is unknown, so the true cost of entry or exit cannot be verified.`);
    } else if (value > limit) {
      record(field, "fail", `${label} ${value}% is above the policy limit of ${limit}%.`);
    } else {
      record(field, "pass", `${label} ${value}% is within the policy limit of ${limit}%.`);
    }
  }

  const liquidity = report.market?.liquidityUsd;
  if (!isNumber(liquidity)) {
    record(
      "liquidity",
      limits.requireLiquidityData ? "fail" : "review",
      "Liquidity data is missing, so exit depth cannot be verified.",
    );
  } else if (liquidity < limits.minLiquidityUsd) {
    record("liquidity", "fail", `Liquidity $${liquidity.toLocaleString("en-US")} is below the policy minimum of $${limits.minLiquidityUsd.toLocaleString("en-US")}.`);
  } else {
    record("liquidity", "pass", `Liquidity $${liquidity.toLocaleString("en-US")} meets the policy minimum.`);
  }

  if (isNumber(report.topHolderPercent)) {
    if (report.topHolderPercent > limits.maxTopHolderPercent) {
      record("topHolder", "review", `Top holder controls ${report.topHolderPercent}% of supply, above the policy limit of ${limits.maxTopHolderPercent}%. One wallet can move or crash the price.`);
    } else {
      record("topHolder", "pass", `Top holder concentration ${report.topHolderPercent}% is within the policy limit.`);
    }
  } else {
    record("topHolder", "review", "Top holder concentration is unknown.");
  }

  if (limits.requireOwnerRenounced) {
    if (report.ownerRenounced === true) {
      record("ownerRenounced", "pass", "Ownership is renounced.");
    } else {
      record("ownerRenounced", "fail", "Ownership is not confirmed renounced and this policy requires it.");
    }
  }

  const hasFail = checks.some((entry) => entry.status === "fail");
  const hasReview = checks.some((entry) => entry.status === "review");
  const decision = hasFail ? "deny" : hasReview ? "review" : "allow";

  // Position cap: a small share of pool liquidity, scaled down as risk
  // rises. Denied trades get a cap of zero so sizing code cannot
  // accidentally trade on a stale number.
  let suggestedMaxPositionUsd = 0;
  if (decision !== "deny" && isNumber(liquidity)) {
    const riskScale = Math.max(0, 1 - report.riskScore / 100);
    suggestedMaxPositionUsd = Math.round(liquidity * limits.maxLiquidityShare * riskScale * 100) / 100;
  }

  return { decision, reasons, checks, suggestedMaxPositionUsd };
}
