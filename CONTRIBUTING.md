# Contributing to RugGuard

Thanks for helping make token screening safer for agents and traders.

## Ground rules
- Open an issue first for scoring changes, with a token example and expected verdict.
- Never commit secrets, private keys, API keys, or wallet credentials.
- Keep outputs explainable. Every score change needs a human readable reason.
- Add or update tests for behaviour changes.

## Development
Requires Node.js 18 or newer. No dependencies.

```bash
npm test
PAY_TO_ADDRESS=0xYourPayoutWallet node server.mjs
```

## Pull requests
Include summary, motivation, test results, and risk notes. Scoring changes must state which flags changed and why.
