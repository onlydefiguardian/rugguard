# RugGuard

[![Tests](https://github.com/onlydefiguardian/rugguard/actions/workflows/test.yml/badge.svg)](https://github.com/onlydefiguardian/rugguard/actions/workflows/test.yml)

Token safety check for agents and traders. Screen a token contract for honeypot behaviour, punitive taxes, hidden ownership, mintable supply, proxy logic and thin liquidity before touching it.

One call returns a plain verdict, a 0 to 100 risk score and human readable reasons, so an automated agent can decide to proceed, slow down or walk away.

## What it checks

- Honeypot: sells blocked on chain
- Buy and sell tax, elevated above 5 percent, very high above 10 percent
- Mintable supply, hidden owner, ownership that can be taken back
- Proxy contract, trading cooldown, modifiable slippage and anti whale rules
- Unverified contract source
- Liquidity depth of the best trading pair
- Top holder and creator concentration

## Verdicts

| Verdict | Meaning |
| --- | --- |
| `SAFE` | Risk score under 20, no serious red flags found |
| `CAUTION` | Risk score 20 to 49, trade only with eyes open |
| `HIGH RISK` | Risk score 50 plus, or a confirmed honeypot |

## Supported chains

| Chain id | Network |
| --- | --- |
| `1` | Ethereum |
| `56` | BNB Chain |
| `8453` | Base |

## Run it

Requires Node.js 18 or newer. No dependencies, no API keys. Safety data comes from the free GoPlus token security API and DexScreener.

```bash
PAY_TO_ADDRESS=0xYourPayoutWallet node server.mjs
```

The server listens on `PORT`, default `8788`.

| Environment variable | Purpose |
| --- | --- |
| `PAY_TO_ADDRESS` | Wallet that receives x402 payments. Required for the paid endpoint |
| `PORT` | Listen port, default `8788` |
| `PUBLIC_URL` | Public base URL advertised in the OpenAPI document |
| `X402_FACILITATOR` | x402 facilitator, default PayAI |

## API

### `GET /v1/health`

Free health check.

```bash
curl http://localhost:8788/v1/health
```

### `GET /v1/safety?address=0x...&chain=56`

Token safety report. Paid per call, $0.005 USDC on Base via the x402 v2 protocol. Unpaid calls return HTTP 402 with payment requirements in the body and the `PAYMENT-REQUIRED` header. x402 aware clients pay and retry automatically.

Example response:

```json
{
  "token": "0x...",
  "chain": "bsc",
  "chainId": 56,
  "name": "Example Token",
  "symbol": "EXM",
  "verdict": "CAUTION",
  "riskScore": 35,
  "reasons": ["Sell tax 8% is elevated.", "Liquidity $4,200 is thin."],
  "honeypot": false,
  "buyTax": 0,
  "sellTax": 8,
  "ownerRenounced": true,
  "holderCount": 1234,
  "topHolderPercent": 6.5,
  "market": {
    "dex": "pancakeswap",
    "priceUsd": "0.0012",
    "liquidityUsd": 4200,
    "volume24h": 18000,
    "marketCap": 900000
  },
  "checkedAt": "2026-12-29T17:00:00.000Z"
}
```

### `GET /openapi.json`

OpenAPI 3.0 description of the API, for agent tooling and registries.

## How scoring works

Each red flag adds points. A honeypot adds 100 and forces `HIGH RISK`. Taxes, hidden ownership and missing liquidity are weighted heaviest because they are the flags that actually trap funds. The score is capped at 100. Reasons are always returned, so the verdict is explainable rather than a black box.

## Agent policy gate

`lib/policy.mjs` turns a safety report into an `allow`, `review` or
`deny` decision for an automated agent, with a reason for every check
that did not pass and a suggested maximum position size tied to pool
liquidity. A confirmed honeypot is always denied, unknown tax reviews
instead of reading as zero, and thin or missing liquidity denies by
default. See [docs/agent-policy.md](docs/agent-policy.md).

## Tests

```bash
npm test
```

Smoke tests boot the server on a test port and verify the health endpoint, input validation, the 402 payment challenge and the OpenAPI document. Policy tests cover the agent decision gate, including honeypot denial, unknown tax, thin liquidity and position sizing. GitHub Actions runs the full suite and a secret scan on Node.js 18, 20 and 22 for every push and pull request.

## Disclaimer

RugGuard is a screening aid, not financial advice and not a guarantee. A `SAFE` verdict means no red flags were found in the checks above, not that a token is legitimate. Always do your own research.

## License

MIT. See [LICENSE](LICENSE).
