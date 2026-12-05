import assert from "node:assert/strict";
import { test } from "node:test";

import { qrPath } from "./qr-path.ts";

test("a hub address makes a square code with a quiet zone", () => {
  const { size, d } = qrPath("https://pitchype.me/bigmike");
  // Version 3 (29 modules) at level M for 27 bytes, plus 2 on each side.
  assert.equal(size, 33);
  // The top-left finder pattern starts at the first module inside the margin.
  assert.ok(d.startsWith("M2 2h1v1h-1z"));
  assert.match(d, /^(M\d+ \d+h1v1h-1z)+$/);
});

test("a longer address makes a bigger code, never a broken one", () => {
  const short = qrPath("https://pitchype.me/ab");
  const long = qrPath(`https://pitchype.me/${"a".repeat(70)}`);
  assert.ok(long.size > short.size);
});
