// Check one token with RugGuard and exit with a gateable status.
// Usage: node examples/check.mjs <0x contract address> [chain id]
// Chain ids: 1 Ethereum, 56 BNB Chain, 8453 Base. Default 56.
// Exit codes: 0 SAFE, 1 CAUTION, 2 HIGH RISK, 3 request failed.
const base = (process.env.RUGGUARD_URL || "http://localhost:8788").replace(/\/$/, "");
const [address, chain = "56"] = process.argv.slice(2);

if (!address) {
  console.error("Usage: node examples/check.mjs <0x contract address> [chain id]");
  process.exit(3);
}

let res;
try {
  res = await fetch(`${base}/v1/safety?address=${encodeURIComponent(address)}&chain=${encodeURIComponent(chain)}`);
} catch (err) {
  console.error(`Could not reach RugGuard at ${base}: ${err.message}`);
  process.exit(3);
}

const body = await res.json().catch(() => ({}));

if (res.status === 402) {
  console.error("Payment required. This endpoint costs $0.005 USDC per call via x402 v2.");
  console.error("Pay with an x402 aware client and retry. Requirements:");
  console.error(JSON.stringify(body, null, 2));
  process.exit(3);
}
if (!res.ok) {
  console.error(`RugGuard returned HTTP ${res.status}: ${body.error || "unknown error"}`);
  process.exit(3);
}

console.log(`${body.symbol || "Token"} on chain ${body.chainId}: ${body.verdict} (risk score ${body.riskScore}/100)`);
for (const reason of body.reasons || []) console.log(`- ${reason}`);
if (body.market?.liquidityUsd != null) {
  console.log(`Liquidity: $${Number(body.market.liquidityUsd).toLocaleString("en-US")}`);
}

process.exit(body.verdict === "SAFE" ? 0 : body.verdict === "CAUTION" ? 1 : 2);
