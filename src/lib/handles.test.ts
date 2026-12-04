import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import {
  checkHandleShape,
  HANDLE_MESSAGES,
  handleProblemMessage,
  isHubAddress,
  normaliseHandle,
  RESERVED_HANDLES,
} from "./handles.ts";

test("normaliseHandle trims, lowercases and drops one leading @", () => {
  assert.equal(normaliseHandle("  @Ada-Eats "), "ada-eats");
  assert.equal(normaliseHandle("ada"), "ada");
});

test("checkHandleShape accepts 3–30 lowercase letters, numbers and single hyphens", () => {
  for (const ok of ["ada", "ada-eats", "a1-b2-c3", "a".repeat(30)]) {
    assert.equal(checkHandleShape(ok), null, ok);
  }
});

test("checkHandleShape refuses bad shapes", () => {
  for (const bad of [
    "ad",
    "a".repeat(31),
    "-ada",
    "ada-",
    "ada--eats",
    "ada_eats",
    "ada.eats",
    "Ada",
    "",
  ]) {
    assert.equal(checkHandleShape(bad), "invalid", bad);
  }
});

test("every reserved handle is refused as reserved", () => {
  for (const h of RESERVED_HANDLES) {
    assert.equal(checkHandleShape(h), "reserved", h);
  }
});

test("the reserved list holds the words the spec names", () => {
  const required = (
    "admin api app auth blog business campaigns creator creators dashboard " +
    "help home hub hype inbox jobs l login logout me pitchype pricing privacy " +
    "profile r settings signup support terms wallet www"
  ).split(" ");
  for (const word of required) {
    assert.ok(RESERVED_HANDLES.includes(word), word);
  }
});

// The first real (non-group) folder of every route under src/app is a
// path someone could confuse with a handle, so each one is reserved.
function routeSegments(dir: URL, out: Set<string>) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const name = entry.name;
    if (name.startsWith("[") || name.startsWith("_")) continue;
    if (name.startsWith("(")) {
      routeSegments(new URL(`${name}/`, dir), out);
    } else {
      out.add(name);
    }
  }
}

test("every top-level route folder that looks like a handle is reserved", () => {
  const segments = new Set<string>();
  routeSegments(new URL("../app/", import.meta.url), segments);
  for (const segment of segments) {
    if (checkHandleShape(segment) === "invalid") continue;
    assert.ok(RESERVED_HANDLES.includes(segment), segment);
  }
});

test("messages exist for every problem", () => {
  assert.equal(HANDLE_MESSAGES.taken, "That handle is taken. Try another.");
  assert.equal(
    HANDLE_MESSAGES.reserved,
    "That handle isn't available. Try another.",
  );
  assert.equal(
    HANDLE_MESSAGES.invalid,
    "Use 3–30 letters, numbers or single hyphens.",
  );
});

// handle_is_reserved() holds the same list between $reserved_handles$ markers,
// in the newest migration that defines it; keep the two equal.
test("the database's reserved list equals RESERVED_HANDLES", () => {
  const dir = new URL("../../supabase/migrations/", import.meta.url);
  const newest = readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .filter((name) =>
      readFileSync(new URL(name, dir), "utf8").includes("$reserved_handles$"),
    )
    .sort()
    .at(-1);
  assert.ok(newest, "a migration has a $reserved_handles$ block");
  const migration = readFileSync(new URL(newest, dir), "utf8");
  const match = migration.match(
    /\$reserved_handles\$([\s\S]*?)\$reserved_handles\$/,
  );
  assert.ok(match, "the migration has a $reserved_handles$ block");
  const sqlList = match[1]
    .replace(/[{}\s]/g, "")
    .split(",")
    .filter(Boolean);
  assert.deepEqual(sqlList, [...RESERVED_HANDLES]);
});

test("isHubAddress takes any slug a profile can already have, not only new handles", () => {
  // Slugs made from display names before handles: 2 characters, the
  // reserved "creator" fallback, and up to 70 characters.
  for (const ok of [
    "jo",
    "creator",
    "chiamaka-okonkwo-adebayo-beauty",
    "a".repeat(70),
    "adebayo-eats",
  ]) {
    assert.equal(isHubAddress(ok), true, ok);
  }
  for (const bad of [
    "",
    "a".repeat(71),
    "a--b",
    "-a",
    "a-",
    "a_b",
    "Ab",
    "a.b",
    "a b",
    "%e0",
  ]) {
    assert.equal(isHubAddress(bad), false, bad);
  }
});

test("an invalid handle is told why, not just the rule", () => {
  assert.equal(
    handleProblemMessage("bigmike-", "invalid"),
    "A handle can’t end with a hyphen.",
  );
  assert.equal(
    handleProblemMessage("-bigmike", "invalid"),
    "A handle can’t start with a hyphen.",
  );
  assert.equal(
    handleProblemMessage("big--mike", "invalid"),
    "Use one hyphen at a time, not two in a row.",
  );
  assert.equal(
    handleProblemMessage("ab", "invalid"),
    "Use at least 3 characters.",
  );
  assert.equal(
    handleProblemMessage("a".repeat(31), "invalid"),
    "Use 30 characters or fewer.",
  );
  assert.equal(
    handleProblemMessage("big mike!", "invalid"),
    "Use only letters, numbers and hyphens, with no spaces or symbols.",
  );
  // Other answers keep their words.
  assert.equal(
    handleProblemMessage("admin", "reserved"),
    HANDLE_MESSAGES.reserved,
  );
  assert.equal(handleProblemMessage("ada", "taken"), HANDLE_MESSAGES.taken);
});
