// Smoke tests: boot the server on a test port and check the public surface.
import { spawn } from "node:child_process";
import assert from "node:assert";

const PORT = 18788;
const base = `http://localhost:${PORT}`;
const child = spawn("node", ["server.mjs"], {
  env: { ...process.env, PORT: String(PORT), PAY_TO_ADDRESS: "0x000000000000000000000000000000000000dEaD" },
  stdio: "ignore",
});

async function waitUp() {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(`${base}/v1/health`); if (r.ok) return; } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error("server did not start");
}

try {
  await waitUp();

  const health = await (await fetch(`${base}/v1/health`)).json();
  assert.equal(health.status, "ok");
  console.log("ok health");

  const bad = await fetch(`${base}/v1/safety?address=nope&chain=56`);
  assert.equal(bad.status, 400);
  console.log("ok address validation");

  const badChain = await fetch(`${base}/v1/safety?address=0x000000000000000000000000000000000000dEaD&chain=999`);
  assert.equal(badChain.status, 400);
  console.log("ok chain validation");

  const unpaid = await fetch(`${base}/v1/safety?address=0x000000000000000000000000000000000000dEaD&chain=56`);
  assert.equal(unpaid.status, 402);
  const challenge = await unpaid.json();
  assert.equal(challenge.x402Version, 2);
  assert.equal(challenge.accepts[0].amount, "5000");
  assert.ok(unpaid.headers.get("payment-required"), "PAYMENT-REQUIRED header present");
  console.log("ok x402 challenge");

  const healthRes = await fetch(`${base}/v1/health`);
  assert.equal(healthRes.headers.get("x-content-type-options"), "nosniff");
  assert.equal(healthRes.headers.get("cache-control"), "no-store");
  console.log("ok security headers");

  const post = await fetch(`${base}/v1/health`, { method: "POST" });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("allow"), "GET");
  console.log("ok method guard");

  const spec = await (await fetch(`${base}/openapi.json`)).json();
  assert.equal(spec.info.title, "RugGuard API");
  assert.ok(spec.paths["/v1/safety"]);
  console.log("ok openapi");

  console.log("all smoke tests passed");
} finally {
  child.kill();
}
