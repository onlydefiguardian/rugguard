"""Check one token with RugGuard and exit with a gateable status.

Usage: python3 examples/check.py <0x contract address> [chain id]
Chain ids: 1 Ethereum, 56 BNB Chain, 8453 Base. Default 56.
Exit codes: 0 SAFE, 1 CAUTION, 2 HIGH RISK, 3 request failed.
Standard library only.
"""
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

BASE = os.environ.get("RUGGUARD_URL", "http://localhost:8788").rstrip("/")


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: python3 examples/check.py <0x contract address> [chain id]", file=sys.stderr)
        return 3
    address = sys.argv[1]
    chain = sys.argv[2] if len(sys.argv) > 2 else "56"
    query = urllib.parse.urlencode({"address": address, "chain": chain})
    try:
        with urllib.request.urlopen(f"{BASE}/v1/safety?{query}", timeout=30) as res:
            body = json.loads(res.read())
    except urllib.error.HTTPError as err:
        body = json.loads(err.read() or b"{}")
        if err.code == 402:
            print("Payment required. This endpoint costs $0.005 USDC per call via x402 v2.", file=sys.stderr)
            print("Pay with an x402 aware client and retry. Requirements:", file=sys.stderr)
            print(json.dumps(body, indent=2), file=sys.stderr)
        else:
            print(f"RugGuard returned HTTP {err.code}: {body.get('error', 'unknown error')}", file=sys.stderr)
        return 3
    except OSError as err:
        print(f"Could not reach RugGuard at {BASE}: {err}", file=sys.stderr)
        return 3

    print(f"{body.get('symbol') or 'Token'} on chain {body.get('chainId')}: "
          f"{body.get('verdict')} (risk score {body.get('riskScore')}/100)")
    for reason in body.get("reasons") or []:
        print(f"- {reason}")
    liquidity = (body.get("market") or {}).get("liquidityUsd")
    if liquidity is not None:
        print(f"Liquidity: ${liquidity:,.0f}")
    return {"SAFE": 0, "CAUTION": 1}.get(body.get("verdict"), 2)


if __name__ == "__main__":
    sys.exit(main())
