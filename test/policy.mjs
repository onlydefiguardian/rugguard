// Policy gate tests: the decision an agent makes before trading must be
// boring, explainable and impossible to talk into a honeypot.
import assert from "node:assert";
import { evaluateTradePolicy, DEFAULT_POLICY } from "../lib/policy.mjs";

const cleanReport = {
  verdict: "SAFE",
  riskScore: 10,
  honeypot: false,
  buyTax: 0,
  sellTax: 1,
  ownerRenounced: true,
  topHolderPercent: 6.5,
  market: { liquidityUsd: 250_000 },
};

// A clean report is allowed and gets a liquidity based position cap:
// 1 percent of $250,000 scaled by 0.9 for a risk score of 10.
const allowed = evaluateTradePolicy(cleanReport);
assert.equal(allowed.decision, "allow");
assert.equal(allowed.suggestedMaxPositionUsd, 2250);
assert.deepEqual(allowed.reasons, []);
console.log("ok clean report allowed with position cap");

// A honeypot is denied even if every other field looks perfect and the
// caller tries to loosen the policy.
const honeypot = evaluateTradePolicy(
  { ...cleanReport, honeypot: true },
  { maxRiskScore: 100, allowCaution: true },
);
assert.equal(honeypot.decision, "deny");
assert.equal(honeypot.suggestedMaxPositionUsd, 0);
console.log("ok honeypot always denied");

// Thin liquidity denies, because exit depth is where agents get trapped.
const thin = evaluateTradePolicy({ ...cleanReport, market: { liquidityUsd: 4_200 } });
assert.equal(thin.decision, "deny");
assert.ok(thin.reasons.some((reason) => reason.includes("Liquidity")));
console.log("ok thin liquidity denied");

// Missing liquidity data denies by default and only reviews when the
// policy explicitly opts out of requiring it.
assert.equal(evaluateTradePolicy({ ...cleanReport, market: {} }).decision, "deny");
assert.equal(
  evaluateTradePolicy({ ...cleanReport, market: {} }, { requireLiquidityData: false }).decision,
  "review",
);
console.log("ok missing liquidity handled by policy");

// CAUTION reviews by default and allows only when the policy opts in.
const cautionReport = { ...cleanReport, verdict: "CAUTION", riskScore: 35 };
assert.equal(evaluateTradePolicy(cautionReport).decision, "review");
assert.equal(evaluateTradePolicy(cautionReport, { allowCaution: true }).decision, "allow");
console.log("ok caution verdict gated by policy");

// Unknown tax reviews instead of silently assuming zero.
const unknownTax = evaluateTradePolicy({ ...cleanReport, sellTax: null });
assert.equal(unknownTax.decision, "review");
assert.ok(unknownTax.reasons.some((reason) => reason.includes("Sell tax is unknown")));
console.log("ok unknown sell tax reviews");

// Punitive sell tax and concentrated holders are caught separately:
// tax denies, concentration reviews.
assert.equal(evaluateTradePolicy({ ...cleanReport, sellTax: 25 }).decision, "deny");
assert.equal(evaluateTradePolicy({ ...cleanReport, topHolderPercent: 45 }).decision, "review");
console.log("ok tax and holder concentration checks");

// The position cap shrinks as risk rises at the same liquidity.
const lowRisk = evaluateTradePolicy(cleanReport).suggestedMaxPositionUsd;
const higherRisk = evaluateTradePolicy(
  { ...cleanReport, verdict: "CAUTION", riskScore: 40 },
  { allowCaution: true },
).suggestedMaxPositionUsd;
assert.ok(higherRisk < lowRisk);
console.log("ok position cap scales down with risk");

// Malformed input fails loudly rather than defaulting to allow.
assert.throws(() => evaluateTradePolicy(null), TypeError);
assert.throws(() => evaluateTradePolicy({ verdict: "SAFE" }), TypeError);
assert.ok(Object.isFrozen(DEFAULT_POLICY));
console.log("ok malformed reports rejected");

console.log("all policy tests passed");
