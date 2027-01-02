# Changelog

## Unreleased
- Security hardening: upstream and payment facilitator calls now time out instead of hanging a paid request, missing GoPlus contract data can no longer produce a SAFE verdict, responses carry nosniff and no store headers, non GET methods are rejected, and internal error details are no longer exposed. Reports now include dataSources so agents can see which checks actually ran.
- Added GitHub Actions test workflow for Node.js 18, 20 and 22, with a committed secret scan before the test suite.
- Added structured bug report and feature request issue forms, plus a pull request template with scoring risk notes.
- Added CONTRIBUTING guide with scoring change rules.
- Added SECURITY policy and vulnerability reporting route.
- Started daily professional GitHub program: tests, docs, features, and genuine external contributions.

## 1.1.0, Dec 29 2026
- Published RugGuard as open source under MIT.
- Token safety API with honeypot, tax, ownership, mintable, proxy, liquidity, and holder concentration checks.
- Explainable verdicts: SAFE, CAUTION, HIGH RISK with 0 to 100 risk score.
- Smoke tests for health, validation, x402 challenge, and OpenAPI.
