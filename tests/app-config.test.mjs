import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const configUrl = new URL("../src-tauri/tauri.conf.json", import.meta.url);
const config = JSON.parse(await readFile(configUrl, "utf8"));

test("Tauri applies a restrictive content security policy in production", () => {
  const csp = config.app.security.csp;

  assert.equal(typeof csp, "string");
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /connect-src ipc: http:\/\/ipc\.localhost/);
  assert.match(csp, /object-src 'none'/);
  assert.doesNotMatch(csp, /unsafe-eval|https?:\*/);
});

test("Tauri development CSP allows Vite HMR only on its local ports", () => {
  const devCsp = config.app.security.devCsp;

  assert.equal(typeof devCsp, "string");
  assert.match(devCsp, /ws:\/\/localhost:1420/);
  assert.match(devCsp, /ws:\/\/127\.0\.0\.1:1421/);
  assert.doesNotMatch(devCsp, /connect-src[^;]*\bws:\s*(?:;|$)/);
});
