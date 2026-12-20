import assert from "node:assert/strict";
import { test } from "node:test";

import { securityHeaderRules } from "./security-headers.ts";

function headersFor(): Record<string, string> {
  const [rule] = securityHeaderRules();
  return Object.fromEntries(rule.headers.map((h) => [h.key, h.value]));
}

test("one rule covers every path, the hub domain's included", () => {
  const rules = securityHeaderRules();
  assert.equal(rules.length, 1);
  assert.equal(rules[0].source, "/:path*");
});

test("no other site can frame a page (clickjacking on pay, accept and approve)", () => {
  const headers = headersFor();
  // Both: older browsers read X-Frame-Options, current ones the CSP directive.
  assert.equal(headers["X-Frame-Options"], "DENY");
  assert.match(headers["Content-Security-Policy"], /(^|; )frame-ancestors 'none'(;|$)/);
});

test("the content security policy blocks plugins and a rewritten base address", () => {
  const csp = headersFor()["Content-Security-Policy"];
  assert.match(csp, /(^|; )object-src 'none'(;|$)/);
  assert.match(csp, /(^|; )base-uri 'self'(;|$)/);
});

test("it does not restrict scripts, forms or frames the page opens", () => {
  // script-src needs a nonce setup for Google Tag Manager and Dojah's widget,
  // and form-action also applies to redirects after a form, which would break
  // sending a payer to Paystack. Add them only with the testing that needs.
  const csp = headersFor()["Content-Security-Policy"];
  for (const directive of ["script-src", "default-src", "form-action", "frame-src", "connect-src"]) {
    assert.ok(!csp.includes(directive), directive);
  }
});

test("browsers are told not to guess content types or leak full addresses", () => {
  const headers = headersFor();
  assert.equal(headers["X-Content-Type-Options"], "nosniff");
  assert.equal(headers["Referrer-Policy"], "strict-origin-when-cross-origin");
});

test("HTTPS is required for two years, for this host only", () => {
  const value = headersFor()["Strict-Transport-Security"];
  assert.equal(value, "max-age=63072000");
  // No includeSubDomains or preload: nothing is known about other subdomains,
  // and preload can't be undone quickly.
});

test("the camera stays available to Dojah's selfie widget", () => {
  // The widget is a script on our own page, so a Permissions-Policy that turns
  // the camera or location off for the page would break identity checks.
  for (const [key, value] of Object.entries(headersFor())) {
    assert.ok(!/camera|geolocation|microphone/i.test(`${key} ${value}`), key);
  }
});
