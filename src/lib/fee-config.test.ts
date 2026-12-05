import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  BUSINESS_FEE_BPS,
  HYPE_EARLY_RELEASE_BPS,
  HYPE_FEE_BPS,
  HYPE_HOLD_DAYS,
  HYPE_MAX_KOBO,
  HYPE_MIN_KOBO,
  INFLUENCER_FEE_BPS,
  MIN_FEE_KOBO,
  MIN_PAYOUT_KOBO,
  PAYSTACK_CAP_KOBO,
  PAYSTACK_FLAT_KOBO,
  PAYSTACK_FLAT_WAIVED_UNDER_KOBO,
  PAYSTACK_RATE_BPS,
  PAYSTACK_VAT_BPS,
  TRANSFER_FEE_TIERS,
  TRANSFER_STAMP_DUTY_FROM_KOBO,
  TRANSFER_STAMP_DUTY_KOBO,
} from "./fees.ts";

// The ledger migration seeds fee_config from one JSON literal between
// $fee_config_seed$ markers; read it and check it equals the TS constants.
const migration = readFileSync(
  new URL(
    "../../supabase/migrations/20261113100000_create_ledger.sql",
    import.meta.url,
  ),
  "utf8",
);
const match = migration.match(
  /\$fee_config_seed\$([\s\S]*?)\$fee_config_seed\$/,
);
assert.ok(match, "the migration has a $fee_config_seed$ block");
const seed = JSON.parse(match[1]);

test("seeded fee_config rates and minimum fee equal src/lib/fees.ts", () => {
  assert.equal(seed.business_fee_bps, BUSINESS_FEE_BPS);
  assert.equal(seed.creator_fee_bps, INFLUENCER_FEE_BPS);
  assert.equal(seed.min_fee_kobo, MIN_FEE_KOBO);
  assert.equal(seed.min_payout_kobo, MIN_PAYOUT_KOBO);
});

test("seeded Paystack card rate equals src/lib/fees.ts", () => {
  assert.deepEqual(seed.paystack_rate, {
    rate_bps: PAYSTACK_RATE_BPS,
    flat_kobo: PAYSTACK_FLAT_KOBO,
    flat_waived_under_kobo: PAYSTACK_FLAT_WAIVED_UNDER_KOBO,
    cap_kobo: PAYSTACK_CAP_KOBO,
    vat_bps: PAYSTACK_VAT_BPS,
  });
});

test("seeded transfer fee tiers and stamp duty equal src/lib/fees.ts", () => {
  assert.deepEqual(
    seed.transfer_fee_tiers,
    TRANSFER_FEE_TIERS.map((t) => ({
      up_to_kobo: t.upToKobo === Infinity ? null : t.upToKobo,
      fee_kobo: t.feeKobo,
    })),
  );
  assert.equal(seed.transfer_stamp_duty_kobo, TRANSFER_STAMP_DUTY_KOBO);
  assert.equal(
    seed.transfer_stamp_duty_from_kobo,
    TRANSFER_STAMP_DUTY_FROM_KOBO,
  );
});

// The Hype columns are added with their seed values as column defaults.
const hypeMigration = readFileSync(
  new URL(
    "../../supabase/migrations/20261207100600_hype_fee_config.sql",
    import.meta.url,
  ),
  "utf8",
);

function columnDefault(column: string): number {
  const found = hypeMigration.match(
    new RegExp(`add column ${column} \\w+ not null default (\\d+)`),
  );
  assert.ok(found, `${column} is added with a default`);
  return Number(found[1]);
}

test("the Hype columns' seed values equal src/lib/fees.ts", () => {
  assert.equal(columnDefault("hype_fee_bps"), HYPE_FEE_BPS);
  assert.equal(columnDefault("hype_min_kobo"), HYPE_MIN_KOBO);
  assert.equal(columnDefault("hype_max_kobo"), HYPE_MAX_KOBO);
  assert.equal(columnDefault("hype_hold_days"), HYPE_HOLD_DAYS);
  assert.equal(columnDefault("hype_early_release_bps"), HYPE_EARLY_RELEASE_BPS);
});

test("the SQL Paystack charge reads every part of fee_config.paystack_rate", () => {
  for (const key of Object.keys(seed.paystack_rate)) {
    assert.ok(
      hypeMigration.includes(`rate ->> '${key}'`),
      `paystack_charge() reads ${key}`,
    );
  }
});
