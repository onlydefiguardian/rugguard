// RugGuard API — token safety / honeypot check for agents, before they touch a token.
// Price: $0.005 USDC per check on Base (eip155:8453), paid via x402 v2.
// Set PAY_TO_ADDRESS to your own payout wallet before running a paid instance.
// Data: GoPlus token_security (free, no key) + DexScreener (free, no key).
// Run: node server.mjs  (PORT, default 8788)
import http from "node:http";

const PORT = Number(process.env.PORT || 8788);
const PAY_TO = process.env.PAY_TO_ADDRESS || "";
const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const NETWORK = "eip155:8453";
const PRICE_ATOMIC = "5000"; // $0.005 USDC (6 decimals)
// Facilitator must support x402 v2 exact settlement on Base mainnet (eip155:8453).
const FACILITATOR = process.env.X402_FACILITATOR || "https://facilitator.payai.network";
const UPSTREAM_TIMEOUT_MS = 8000;
const FACILITATOR_TIMEOUT_MS = 10000;

const CHAINS = { "1": "ethereum", "56": "bsc", "8453": "base" };
const GOPLUS_CHAIN = { "1": "1", "56": "56", "8453": "8453" };

// ---- x402 v2 ----
function paymentRequirements() {
  return {
    scheme: "exact", network: NETWORK, amount: PRICE_ATOMIC,
    asset: USDC_BASE, payTo: PAY_TO, maxTimeoutSeconds: 60,
    extra: { name: "USD Coin", version: "2", decimals: 6 },
  };
}
function paymentRequired(resourceUrl) {
  return {
    x402Version: 2,
    resource: { url: resourceUrl, description: "RugGuard token safety check — $0.005 USDC on Base.", mimeType: "application/json" },
    accepts: [paymentRequirements()],
    extensions: { bazaar: { name: "RugGuard", description: "Token safety check for agents: honeypot, tax, ownership, and liquidity screening before touching a token.", tags: ["token-safety", "honeypot", "crypto"] } },
  };
}
function send402(res, resourceUrl) {
  const body = JSON.stringify(paymentRequired(resourceUrl));
  res.writeHead(402, {
    "Content-Type": "application/json",
    "PAYMENT-REQUIRED": Buffer.from(body).toString("base64"),
  });
  res.end(body);
}
function decodePayment(h) { try { return JSON.parse(Buffer.from(h, "base64").toString("utf8")); } catch { try { return JSON.parse(Buffer.from(h, "base64url").toString("utf8")); } catch { return null; } } }
async function facilitator(path, body) {
  const r = await fetch(`${FACILITATOR}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(FACILITATOR_TIMEOUT_MS) });
  let data = null; try { data = JSON.parse(await r.text()); } catch {}
  return { ok: r.ok, data };
}
async function requirePayment(req, res, resourceUrl) {
  // v2 clients send PAYMENT-SIGNATURE; accept legacy X-PAYMENT as fallback,
  // but only v2 payloads are verified (the challenge served is v2-only).
  const header = req.headers["payment-signature"] || req.headers["x-payment"];
  if (!header) { send402(res, resourceUrl); return false; }
  const payload = decodePayment(header);
  if (!payload || payload.x402Version !== 2) { send402(res, resourceUrl); return false; }
  const requirements = paymentRequirements();
  try {
    const v = await facilitator("/verify", { x402Version: 2, paymentPayload: payload, paymentRequirements: requirements });
    if (!v.ok || !v.data?.isValid) { send402(res, resourceUrl); return false; }
    const s = await facilitator("/settle", { x402Version: 2, paymentPayload: payload, paymentRequirements: requirements });
    if (!s.ok || !s.data?.success) { send402(res, resourceUrl); return false; }
    const settled = Buffer.from(JSON.stringify(s.data)).toString("base64");
    res.setHeader("PAYMENT-RESPONSE", settled);
    res.setHeader("X-Payment-Response", settled);
    return true;
  } catch { res.writeHead(502, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: "Payment facilitator unreachable" })); return false; }
}

// ---- safety check ----
function num(x) { const n = parseFloat(x); return Number.isFinite(n) ? n : 0; }
function isAddr(a) { return /^0x[0-9a-fA-F]{40}$/.test(a || ""); }

async function fetchJson(url) {
  let r;
  try { r = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  } catch { return null; }
  if (!r.ok) return null;
  try { return await r.json(); } catch { return null; }
}

async function safetyCheck(address, chainId) {
  const [gp, ds] = await Promise.all([
    fetchJson(`https://api.gopluslabs.io/api/v1/token_security/${GOPLUS_CHAIN[chainId]}?contract_addresses=${address}`),
    fetchJson(`https://api.dexscreener.com/latest/dex/tokens/${address}`),
  ]);
  const g = gp?.result?.[address.toLowerCase()] || gp?.result?.[address] || null;
  const pairs = Array.isArray(ds?.pairs) ? ds.pairs.filter(p => p.chainId === CHAINS[chainId]) : [];
  pairs.sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0));
  const best = pairs[0] || null;

  const reasons = [];
  let score = 0;
  const flag = (pts, text) => { score += pts; reasons.push(text); };

  if (!g) flag(35, "Contract security data unavailable from GoPlus, so honeypot, tax and ownership could not be verified. Treat as unverified, not safe.");
  const honeypot = g?.is_honeypot === "1";
  if (honeypot) flag(100, "Honeypot: sells are blocked on-chain.");
  const buyTax = num(g?.buy_tax), sellTax = num(g?.sell_tax);
  if (buyTax > 10) flag(40, `Buy tax ${buyTax}% is very high.`);
  else if (buyTax > 5) flag(15, `Buy tax ${buyTax}% is elevated.`);
  if (sellTax > 10) flag(40, `Sell tax ${sellTax}% is very high.`);
  else if (sellTax > 5) flag(15, `Sell tax ${sellTax}% is elevated.`);
  if (g?.is_mintable === "1") flag(15, "Owner can mint new tokens.");
  if (g?.hidden_owner === "1") flag(25, "Hidden owner detected.");
  if (g?.can_take_back_ownership === "1") flag(20, "Ownership can be taken back (not truly renounced).");
  if (g?.is_proxy === "1") flag(10, "Proxy contract: logic can change.");
  if (g?.trading_cooldown === "1") flag(10, "Trading cooldown enabled.");
  if (g?.personal_slippage_modifiable === "1") flag(10, "Personal slippage can be changed.");
  if (g?.anti_whale_modifiable === "1") flag(10, "Anti-whale rules can be changed.");
  if (g?.is_open_source === "0") flag(10, "Contract source not verified.");

  const liq = best?.liquidity?.usd || 0;
  if (!best) flag(60, "No trading pair found — no liquid market to sell into.");
  else if (liq < 1000) flag(30, `Liquidity only $${Math.round(liq)} — very thin.`);
  else if (liq < 10000) flag(15, `Liquidity $${Math.round(liq).toLocaleString()} is thin.`);

  const holders = g?.holders || [];
  const topReal = holders.filter(h => !["0x000000000000000000000000000000000000dead", "0x0000000000000000000000000000000000000000"].includes((h.address || "").toLowerCase()) && !h.is_locked);
  const topPct = topReal.length ? Math.max(...topReal.map(h => num(h.percent))) : 0;
  if (topPct > 20) flag(15, `Top holder owns ${topPct.toFixed(1)}% of supply.`);
  const creatorPct = num(g?.creator_percent);
  if (creatorPct > 10) flag(15, `Creator still holds ${creatorPct.toFixed(1)}% of supply.`);

  score = Math.min(100, score);
  const verdict = honeypot || score >= 50 ? "HIGH RISK" : score >= 20 ? "CAUTION" : "SAFE";
  if (reasons.length === 0) reasons.push("No red flags found in contract, tax, ownership, or liquidity checks.");

  return {
    token: address, chain: CHAINS[chainId], chainId: Number(chainId),
    name: g?.token_name || best?.baseToken?.name || null,
    symbol: g?.token_symbol || best?.baseToken?.symbol || null,
    verdict, riskScore: score, reasons,
    honeypot, buyTax, sellTax,
    owner: g?.owner_address || null,
    ownerRenounced: g?.owner_address ? ["0x000000000000000000000000000000000000dead", "0x0000000000000000000000000000000000000000"].includes(g.owner_address.toLowerCase()) : null,
    holderCount: g?.holder_count ? Number(g.holder_count) : null,
    topHolderPercent: topReal.length ? Number(topPct.toFixed(2)) : null,
    market: best ? {
      pair: best.pairAddress, dex: best.dexId, pairUrl: best.url,
      priceUsd: best.priceUsd || null, liquidityUsd: liq,
      volume24h: best.volume?.h24 || null, marketCap: best.marketCap || best.fdv || null,
    } : null,
    dataSources: { goplus: Boolean(g), dexscreener: Boolean(ds) },
    checkedAt: new Date().toISOString(),
  };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method !== "GET") {
      res.writeHead(405, { "Content-Type": "application/json", Allow: "GET" });
      res.end(JSON.stringify({ error: "Method not allowed. Use GET." }));
      return;
    }
    if (url.pathname === "/v1/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "ok", service: "rugguard-api", time: new Date().toISOString(), uptimeSec: Math.floor(process.uptime()) }));
      return;
    }
    if (url.pathname === "/openapi.json") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(OPENAPI));
      return;
    }
    if (url.pathname === "/v1/safety") {
      const address = url.searchParams.get("address") || "";
      const chain = url.searchParams.get("chain") || "56";
      if (!isAddr(address)) { res.writeHead(400, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: "Query param 'address' must be a 0x token contract address." })); return; }
      if (!CHAINS[chain]) { res.writeHead(400, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: "Query param 'chain' must be 1, 56, or 8453." })); return; }
      if (!PAY_TO) { res.writeHead(503, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: "Server not configured: set PAY_TO_ADDRESS." })); return; }
      const resource = `https://${req.headers.host || "localhost"}/v1/safety?address=${address}&chain=${chain}`;
      if (!(await requirePayment(req, res, resource))) return;
      const report = await safetyCheck(address, chain);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(report));
      return;
    }
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found. See /openapi.json." }));
  } catch (e) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Internal error" }));
  }
});

const OPENAPI = {
  openapi: "3.0.3",
  info: { title: "RugGuard API", version: "1.1.0", description: "Token safety check for agents: honeypot, tax, ownership, and liquidity screening before touching a token. Paid per call via x402 v2 ($0.005 USDC on Base, eip155:8453). Every trading agent should call this before buying." },
  servers: [{ url: process.env.PUBLIC_URL || "http://localhost:8788" }],
  paths: {
    "/v1/health": { get: { operationId: "health", summary: "Health check (free)", responses: { "200": { description: "Service is up.", content: { "application/json": { schema: { type: "object" } } } } } } },
    "/v1/safety": { get: {
      operationId: "tokenSafety", summary: "Token safety check",
      description: "Screens a token for honeypot, buy/sell tax, mintable supply, hidden owner, ownership take-back, proxy, and liquidity. Returns a verdict (SAFE / CAUTION / HIGH RISK), a 0-100 risk score, and human-readable reasons. Costs $0.005 USDC per call via x402 v2; unpaid calls return 402 with payment details.",
      parameters: [
        { name: "address", in: "query", required: true, schema: { type: "string" }, description: "Token contract address (0x...)." },
        { name: "chain", in: "query", required: false, schema: { type: "string", enum: ["1", "56", "8453"], default: "56" }, description: "Chain id: 1 Ethereum, 56 BNB Chain, 8453 Base." },
      ],
      responses: {
        "200": { description: "Safety report.", content: { "application/json": { schema: { type: "object" } } } },
        "400": { description: "Invalid address or chain." },
        "402": { description: "Payment required (x402).", content: { "application/json": { schema: { type: "object" } } } },
      } } },
  },
};

server.listen(PORT, () => console.log(`rugguard-api listening on :${PORT}`));
