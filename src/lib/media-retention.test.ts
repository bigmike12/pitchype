import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import {
  runMediaRetention,
  type MediaFileRef,
  type MediaRetentionDeps,
} from "./media-retention.ts";

const realConsoleError = console.error;
let logged: string[] = [];
beforeEach(() => {
  logged = [];
  console.error = (...args: unknown[]) => {
    logged.push(args.map(String).join(" "));
  };
});
afterEach(() => {
  console.error = realConsoleError;
});

const file = (
  id: string,
  area: "campaign" | "proof" = "proof",
): MediaFileRef => ({
  area,
  fileId: id,
  path: `${area}/${id}.mp4`,
});

function fakes(script: {
  warn?: MediaFileRef[];
  due?: MediaFileRef[];
  failDelete?: string[];
  failMarkWarned?: boolean;
  failListWarn?: boolean;
  failMarkRemoved?: boolean;
}) {
  const calls: string[] = [];
  const deps: MediaRetentionDeps = {
    listDueForWarning: async () => {
      calls.push("list-warn");
      await Promise.resolve();
      if (script.failListWarn) throw new Error("db");
      return script.warn ?? [];
    },
    markWarned: async (ids) => {
      calls.push("warned:" + ids.join(","));
      await Promise.resolve();
      if (script.failMarkWarned) throw new Error("db");
      return ids.length;
    },
    listDueForDeletion: async () => {
      calls.push("list-delete");
      await Promise.resolve();
      return script.due ?? [];
    },
    deleteObject: async (area, path) => {
      calls.push(`delete:${area}:${path}`);
      await Promise.resolve();
      if (script.failDelete?.some((id) => path.includes(id))) {
        throw new Error("storage");
      }
    },
    markRemoved: async (ids) => {
      calls.push("removed:" + ids.join(","));
      await Promise.resolve();
      if (script.failMarkRemoved) throw new Error("db");
      return ids.length;
    },
  };
  return { deps, calls };
}

test("warns first, then deletes only what the database says is due", async () => {
  const { deps, calls } = fakes({
    warn: [file("a"), file("b", "campaign")],
    due: [file("c")],
  });
  const result = await runMediaRetention(deps);
  assert.deepEqual(result, { warned: 2, removed: 1, failed: 0 });
  assert.deepEqual(calls, [
    "list-warn",
    "warned:a,b",
    "list-delete",
    "delete:proof:proof/c.mp4",
    "removed:c",
  ]);
});

test("nothing due: nothing is called beyond the two lists", async () => {
  const { deps, calls } = fakes({});
  assert.deepEqual(await runMediaRetention(deps), {
    warned: 0,
    removed: 0,
    failed: 0,
  });
  assert.deepEqual(calls, ["list-warn", "list-delete"]);
});

test("a file that can't be deleted is not marked removed and is counted", async () => {
  const { deps, calls } = fakes({
    due: [file("c"), file("d"), file("e")],
    failDelete: ["d"],
  });
  const result = await runMediaRetention(deps);
  assert.deepEqual(result, { warned: 0, removed: 2, failed: 1 });
  assert.ok(calls.includes("removed:c,e"));
  assert.deepEqual(
    calls.filter((c) => c.startsWith("removed:")),
    ["removed:c,e"],
  );
  assert.ok(
    logged.every((line) => !line.includes("d.mp4")),
    "no paths in logs",
  );
});

test("a failing warning step is counted and deletion still runs", async () => {
  const { deps, calls } = fakes({
    warn: [file("a")],
    due: [file("c")],
    failMarkWarned: true,
  });
  const result = await runMediaRetention(deps);
  assert.deepEqual(result, { warned: 0, removed: 1, failed: 1 });
  assert.ok(calls.includes("removed:c"));
});

test("a failing list is counted once and the other half still runs", async () => {
  const { deps, calls } = fakes({ failListWarn: true, due: [file("c")] });
  const result = await runMediaRetention(deps);
  assert.deepEqual(result, { warned: 0, removed: 1, failed: 1 });
  assert.ok(calls.includes("removed:c"));
});

test("objects deleted but the database mark fails: counted, retried next run", async () => {
  const { deps } = fakes({
    due: [file("c"), file("d")],
    failMarkRemoved: true,
  });
  const result = await runMediaRetention(deps);
  assert.deepEqual(result, { warned: 0, removed: 0, failed: 2 });
});
