# RugGuard examples

Runnable clients for the RugGuard token safety API. Both examples do the
same thing: check one token, print the verdict with its reasons, and exit
with a status an automated agent or shell script can gate on.

| Exit code | Meaning |
| --- | --- |
| `0` | Verdict `SAFE`, proceed |
| `1` | Verdict `CAUTION`, proceed only with eyes open |
| `2` | Verdict `HIGH RISK`, do not touch |
| `3` | Request failed, including an unpaid HTTP 402 challenge |

## Before you run

Start a local server, or point the examples at a deployed one:

```bash
PAY_TO_ADDRESS=0xYourPayoutWallet node server.mjs
```

The safety endpoint is paid per call, $0.005 USDC on Base via x402 v2.
An unpaid call returns HTTP 402 with payment requirements in the body and
the `PAYMENT-REQUIRED` header. Use an x402 aware client or wallet wrapper
to pay and retry; these examples surface the 402 instead of hiding it, so
you can see exactly what payment is being asked for.

Supported chain ids: `1` Ethereum, `56` BNB Chain, `8453` Base.
Any other chain, or an address that is not a `0x` contract address,
returns HTTP 400 with an `error` field naming the bad parameter.

## JavaScript, Node.js 18 or newer

No dependencies. Uses the built in `fetch`.

```bash
node examples/check.mjs 0xTokenContractAddress 56
RUGGUARD_URL=https://your-deployment.example node examples/check.mjs 0xTokenContractAddress 8453
```

## Python 3

Standard library only, no packages to install.

```bash
python3 examples/check.py 0xTokenContractAddress 56
RUGGUARD_URL=https://your-deployment.example python3 examples/check.py 0xTokenContractAddress 1
```

## Gating a trade in a script

```bash
if node examples/check.mjs "$TOKEN" 56; then
  echo "SAFE, continuing"
else
  echo "Not SAFE, stopping before any buy"
  exit 1
fi
```

Treat `CAUTION` as a human decision, not an automatic yes. The reasons
array explains every point in the risk score, so log it with the trade
decision. A `SAFE` verdict means no red flags were found in the checks
RugGuard runs, not that a token is legitimate. Always do your own
research.
