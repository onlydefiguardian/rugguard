# Agent pre trade policy gate

RugGuard tells an agent what a token looks like. The policy gate in
`lib/policy.mjs` turns that report into one decision before any order is
placed: `allow`, `review` or `deny`, with a reason for every check that
did not pass and a suggested maximum position size tied to pool
liquidity.

## Why a separate gate

A verdict alone is easy to misuse. An agent that trades on `SAFE` with no
liquidity floor can still buy into a pool it cannot exit, and an agent
that treats unknown tax as zero tax will misprice every exit. The gate
makes those rules explicit, testable and identical across every agent
that imports it.

## Usage

```js
import { evaluateTradePolicy } from "./lib/policy.mjs";

const report = await fetch(
  "https://your-rugguard-host/v1/safety?address=0x...&chain=56",
).then((res) => res.json());

const gate = evaluateTradePolicy(report, {
  maxRiskScore: 40,
  minLiquidityUsd: 25_000,
});

if (gate.decision === "deny") {
  console.log("Skip:", gate.reasons.join(" "));
} else if (gate.decision === "review") {
  console.log("Needs a human or a second source:", gate.reasons.join(" "));
} else {
  console.log("Allowed up to $", gate.suggestedMaxPositionUsd);
}
```

## Decision rules

| Signal | Result |
| --- | --- |
| Honeypot confirmed | `deny`, always, no policy override |
| Risk score above `maxRiskScore` (default 49) | `deny` |
| Verdict `HIGH RISK` | `deny` |
| Verdict `CAUTION` | `review`, unless `allowCaution` is set |
| Buy or sell tax above the limit (default 5 percent) | `deny` |
| Buy or sell tax unknown | `review`, never assumed to be zero |
| Liquidity below `minLiquidityUsd` (default $10,000) | `deny` |
| Liquidity data missing | `deny`, unless `requireLiquidityData` is off |
| Top holder above `maxTopHolderPercent` (default 20 percent) | `review` |
| Ownership not renounced, when `requireOwnerRenounced` is set | `deny` |

Any `deny` check wins over `review`, and any `review` check wins over
`allow`. Malformed reports throw a `TypeError` instead of defaulting to
a decision, so a broken upstream response can never read as permission
to trade.

## Position cap

`suggestedMaxPositionUsd` is `maxLiquidityShare` of pool liquidity
(default 1 percent), scaled down as the risk score rises, and zero for
denied trades. It is a ceiling for sizing code, not a recommendation to
trade that size.

## Tests

```bash
npm test
```

`test/policy.mjs` covers the allow path, the honeypot hard block, thin
and missing liquidity, caution gating, unknown tax, holder
concentration, position cap scaling and malformed input.
