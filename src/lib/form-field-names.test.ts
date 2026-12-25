import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// A field's name or id shadows the form's own property of the same name. A
// field called "style" makes `form.style` that field, so when Next.js hides the
// page you just left (React's <Activity>), the form stays on screen.
test("no form field is called style", () => {
  const root = join(import.meta.dirname, "..");
  const offenders = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".tsx"))
    .filter((file) =>
      /\b(name|id)=\{?["']style["']/.test(
        readFileSync(join(root, file), "utf8"),
      ),
    );
  assert.deepEqual(offenders, []);
});
