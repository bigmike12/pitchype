// Races the Stage 6 and 7 money functions (and the Hype ones) against each other on the local Supabase
// database, each call in its own Postgres session, and checks that money
// never moves twice and the ledger always balances. pgTAP runs in one
// transaction, so it cannot show what happens when sessions overlap; this can.
// Development only: never point it at the live database.
//
//   node scripts/money-race.mjs
//
// Needs Docker with local Supabase running (container supabase_db_pitchype,
// or set RACE_DB_CONTAINER). Reads no env file and no secrets. Prints one
// PASS/FAIL line per scenario and exits 1 if any fails. Every psql session is
// bounded (statement and lock timeouts, and a kill after 45 s), so a stuck
// call fails its scenario instead of hanging the run.
//
// What the invariants prove: the zero-sum, balanced-group and reconciliation
// checks are guaranteed by post_ledger_group() itself, so they are only a
// tripwire for writes that bypass it; the strong per-hire check is
// escrow_not_matching_status, with the overdraft checks per wallet and payout.
//
// The ledger is append-only, so the rows this makes stay in the local
// database for good. They are harmless: every person's email ends
// @race.pitchype.test and every id is random, so reruns never collide.
//
// How calls are made to overlap: see race() in money-race-lib.mjs.

import { randomUUID } from "node:crypto";

import {
  RUN,
  adjustWallet,
  as,
  clickCall,
  clickHireFacts,
  networkClickCall,
  heldClickHire,
  hypeFacts,
  hypePayCall,
  newHypeCreator,
  paidHype,
  startHypeFor,
  startedClickHire,
  attempt,
  charge,
  checker,
  creatorWithBalance,
  denyCall,
  deniedHire,
  draftFacts,
  draftHire,
  disputeFacts,
  disputedHire,
  eventKey,
  eventsStored,
  fmt,
  fund,
  hireFacts,
  invariants,
  json,
  lit,
  must,
  newAdmin,
  newHire,
  overdueHire,
  overlap,
  paymentFacts,
  paymentsOf,
  payoutFacts,
  race,
  racePair,
  rateRequest,
  rateRequestFacts,
  rateApplication,
  rehireFacts,
  rehireOffer,
  recordCall,
  sendDraft,
  setReviewBy,
  sortKeys,
  submitDraftCall,
  requestPayout,
  resetOverlap,
  run,
  settleCall,
  startPayment,
  startedHire,
  submissionFacts,
  submitCall,
  submittedHire,
  sweepCall,
  tally,
  times,
  wallet,
} from "./money-race-lib.mjs";

const PRICE = 5_000_000; // ₦50,000
const CREATOR_NET = 4_750_000; // after the 5% creator fee

function sameCounts(c, label, outcomes, expected) {
  c.eq(label, fmt(tally(outcomes)), fmt(expected));
}

// The hire's clock and its payment's age, set by hand (as the pgTAP tests do).
async function age(hire, payment, { payByAgo, paymentAgo }) {
  await run(`
update public.engagements set pay_by = now() - interval ${lit(payByAgo)} where id = ${lit(hire.id)};
update public.payments set created_at = now() - interval ${lit(paymentAgo)} where reference = ${lit(payment.reference)};`);
}

// 1–2 ---------------------------------------------------------------------------------------------------

async function sameEventKey(c) {
  const hire = await newHire(PRICE);
  const payment = await startPayment(hire);
  const key = `charge.success:${payment.reference}`;
  const outcomes = await race(
    times(5, () => ({ who: as.service, call: recordCall(payment, key) })),
  );
  sameCounts(c, "outcomes", outcomes, { funded: 1, duplicate: 4 });
  const f = await hireFacts(hire);
  c.eq("hire", f.status, "funded");
  c.eq("escrow", f.escrow, -PRICE);
  c.eq("funding groups", f.fundings, 1);
  c.eq("charge groups", f.charges, 1);
  c.eq("events stored", await eventsStored([key]), 1);
  return fmt(tally(outcomes));
}

async function differentEventKeys(c) {
  const hire = await newHire(PRICE);
  const payment = await startPayment(hire);
  const keys = times(
    5,
    (i) => `charge.success:${payment.reference}:${RUN}:${i}`,
  );
  const outcomes = await race(
    keys.map((key) => ({ who: as.service, call: recordCall(payment, key) })),
  );
  sameCounts(c, "outcomes", outcomes, { funded: 1, duplicate: 4 });
  const f = await hireFacts(hire);
  c.eq("hire", f.status, "funded");
  c.eq("escrow", f.escrow, -PRICE);
  c.eq("funding groups", f.fundings, 1);
  c.eq("charge groups", f.charges, 1);
  c.eq("events stored", await eventsStored(keys), 5);
  return fmt(tally(outcomes));
}

// 3 -----------------------------------------------------------------------------------------------------

// The lapse is scoped to the hire's own campaign so it never touches other local data.
function expireCall(hire) {
  return `public.expire_unpaid_engagements(${lit(hire.campaign)})`;
}

async function paymentVsLapse(c) {
  // Inside the 30-minute hold: the payment wins whatever the order. Five
  // rounds, launched in alternating order, so a missing in-flight guard
  // cannot pass by ordering luck.
  const inHold = [];
  for (let round = 1; round <= 5; round++) {
    const held = await newHire(PRICE);
    const p1 = await startPayment(held);
    await age(held, p1, { payByAgo: "1 minute", paymentAgo: "5 minutes" });
    const pair = await racePair(
      { who: as.service, call: recordCall(p1, eventKey("lapse-held")) },
      { who: as.service, call: expireCall(held) },
      round % 2 === 0,
    );
    inHold.push(...pair);
    c.eq(`in hold round ${round}: [payment, lapse]`, pair, ["funded", "0"]);
    const f1 = await hireFacts(held);
    c.eq(
      `in hold round ${round}: hire`,
      [f1.status, f1.cancel_reason, f1.escrow, f1.stranded],
      ["funded", null, -PRICE, 0],
    );
  }

  // Hold expired: the hire lapses and the late money lands in the wallet.
  const lapsed = await newHire(PRICE);
  const p2 = await startPayment(lapsed);
  await age(lapsed, p2, { payByAgo: "1 hour", paymentAgo: "40 minutes" });
  const late = await race([
    { who: as.service, call: recordCall(p2, eventKey("lapse-late")) },
    { who: as.service, call: expireCall(lapsed) },
  ]);
  c.eq("hold expired: [payment, lapse]", late, ["stranded", "1"]);
  const f2 = await hireFacts(lapsed);
  c.eq(
    "hold expired: hire",
    [f2.status, f2.cancel_reason],
    ["cancelled", "payment_expired"],
  );
  c.eq("hold expired: escrow", f2.escrow, 0);
  c.eq("hold expired: business wallet", f2.business_wallet, p2.card);
  return `in hold ${fmt(tally(inHold))} | expired ${fmt(tally(late))}`;
}

// 4 -----------------------------------------------------------------------------------------------------

async function paymentVsCancel(c) {
  // Payment in flight: the cancel is always refused.
  const fresh = await newHire(PRICE);
  const p = await startPayment(fresh);
  const [paid, cancel] = await race([
    { who: as.service, call: recordCall(p, eventKey("cancel-fresh")) },
    {
      who: as.user(fresh.business),
      call: `public.cancel_engagement(${lit(fresh.id)})`,
    },
  ]);
  c.eq("in flight: payment", paid, "funded");
  c.ok(
    `in flight: cancel refused (${cancel})`,
    ["error:payment_in_progress", "error:engagement_locked"].includes(cancel),
  );
  const f = await hireFacts(fresh);
  c.eq(
    "in flight: hire",
    [f.status, f.escrow, f.business_wallet],
    ["funded", -PRICE, 0],
  );

  // Payment older than the hold (pay_by still ahead): either side may win, never both.
  const winners = [];
  for (let round = 1; round <= 3; round++) {
    const hire = await newHire(PRICE);
    const old = await startPayment(hire);
    await run(
      `update public.payments set created_at = now() - interval '40 minutes' where reference = ${lit(old.reference)};`,
    );
    const [result, cancelled] = await racePair(
      { who: as.service, call: recordCall(old, eventKey("cancel-old")) },
      {
        who: as.user(hire.business),
        call: `public.cancel_engagement(${lit(hire.id)})`,
      },
      round % 2 === 0,
    );
    const h = await hireFacts(hire);
    if (result === "funded") {
      winners.push("payment");
      c.eq(
        `round ${round} payment won: cancel`,
        cancelled,
        "error:engagement_locked",
      );
      c.eq(
        `round ${round} payment won: hire`,
        [h.status, h.escrow, h.business_wallet, h.stranded],
        ["funded", -PRICE, 0, 0],
      );
    } else {
      winners.push("cancel");
      c.eq(
        `round ${round} cancel won: [payment, cancel]`,
        [result, cancelled],
        ["stranded", "ok"],
      );
      c.eq(
        `round ${round} cancel won: hire`,
        [h.status, h.cancel_reason, h.escrow, h.fundings],
        ["cancelled", "cancelled_by_business", 0, 0],
      );
      c.eq(
        `round ${round} cancel won: wallet holds the card amount`,
        h.business_wallet,
        old.card,
      );
    }
  }
  c.winners("stale hold", winners);
  return `in flight [${paid}, ${cancel}] | stale hold winners ${fmt(tally(winners))}`;
}

// 5 -----------------------------------------------------------------------------------------------------

async function supersededPayments(c) {
  // As reported: the superseded payment A arrives first, then B.
  const hire = await newHire(PRICE);
  const a = await startPayment(hire);
  const b = await startPayment(hire); // marks A failed
  c.eq("A superseded", (await paymentFacts(a.reference)).status, "failed");
  const first = await attempt(
    as.service,
    recordCall(a, eventKey("superseded-a")),
  );
  const second = await attempt(
    as.service,
    recordCall(b, eventKey("superseded-b")),
  );
  c.eq("[A, B]", [first, second], ["funded", "stranded"]);
  const f = await hireFacts(hire);
  c.eq(
    "hire",
    [f.status, f.escrow, f.fundings, f.stranded],
    ["funded", -PRICE, 1, 1],
  );
  c.eq("business wallet holds B", f.business_wallet, b.card);
  c.eq("both charges booked", f.charges, 2);

  // Both successes at once: one funds, the other is stranded.
  const hire2 = await newHire(PRICE);
  const a2 = await startPayment(hire2);
  const b2 = await startPayment(hire2);
  const both = await race([
    { who: as.service, call: recordCall(a2, eventKey("superseded-a2")) },
    { who: as.service, call: recordCall(b2, eventKey("superseded-b2")) },
  ]);
  sameCounts(c, "concurrent outcomes", both, { funded: 1, stranded: 1 });
  const f2 = await hireFacts(hire2);
  c.eq(
    "concurrent hire",
    [f2.status, f2.escrow, f2.fundings, f2.stranded],
    ["funded", -PRICE, 1, 1],
  );
  c.eq("concurrent wallet holds one card amount", f2.business_wallet, b2.card);
  return `sequential [${first}, ${second}] | concurrent ${fmt(tally(both))}`;
}

// 6 -----------------------------------------------------------------------------------------------------

async function settlementRaces(c) {
  const hire = await newHire(PRICE);
  await fund(hire);
  const releases = await race(
    times(5, () => ({ who: as.postgres, call: settleCall(hire, "release") })),
  );
  sameCounts(c, "5× release", releases, { ok: 5 });
  const f = await hireFacts(hire);
  c.eq(
    "release: hire",
    [f.status, f.settle_outcome, f.escrow],
    ["accepted", "release", 0],
  );
  c.eq("release: settlement groups", f.settlements, 1);
  c.eq("release: creator fee lines", f.creator_fee_lines, 1);
  c.eq("release: creator wallet credited once", f.creator_wallet, CREATOR_NET);

  const winners = [];
  for (let round = 1; round <= 3; round++) {
    const h = await newHire(PRICE);
    await fund(h);
    const outcomes = await racePair(
      { who: as.postgres, call: settleCall(h, "release") },
      { who: as.postgres, call: settleCall(h, "refund") },
      round % 2 === 0,
    );
    sameCounts(c, `round ${round} release vs refund`, outcomes, { ok: 2 });
    const g = await hireFacts(h);
    winners.push(g.settle_outcome);
    c.eq(
      `round ${round}: escrow emptied once`,
      [g.escrow, g.settlements],
      [0, 1],
    );
    if (g.settle_outcome === "release") {
      c.eq(
        `round ${round} release won: wallets`,
        [g.creator_wallet, g.business_wallet],
        [CREATOR_NET, 0],
      );
    } else {
      c.eq(
        `round ${round} refund won: hire`,
        [g.status, g.settle_outcome],
        ["refunded", "refund"],
      );
      c.eq(
        `round ${round} refund won: wallets`,
        [g.creator_wallet, g.business_wallet],
        [0, PRICE],
      );
    }
  }
  c.winners("release vs refund", winners);
  return `5× release ${fmt(tally(releases))} | release vs refund winners ${fmt(tally(winners))}`;
}

// 7 -----------------------------------------------------------------------------------------------------

async function startVsCancel(c) {
  const winners = [];
  for (let round = 1; round <= 3; round++) {
    const hire = await newHire(PRICE);
    await fund(hire);
    const [started, cancelled] = await racePair(
      {
        who: as.user(hire.creator),
        call: `public.start_engagement(${lit(hire.id)})`,
      },
      {
        who: as.user(hire.business),
        call: `public.cancel_funded_engagement(${lit(hire.id)}, true)`,
      },
      round % 2 === 0,
    );
    const f = await hireFacts(hire);
    if (started === "ok") {
      winners.push("start");
      c.eq(
        `round ${round} start won: cancel`,
        cancelled,
        "error:engagement_locked",
      );
      c.eq(
        `round ${round} start won: hire`,
        [f.status, f.escrow, f.business_wallet],
        ["in_progress", -PRICE, 0],
      );
    } else {
      winners.push("cancel");
      c.eq(
        `round ${round} cancel won: [start, cancel]`,
        [started, cancelled],
        ["error:engagement_locked", "ok"],
      );
      c.eq(
        `round ${round} cancel won: hire`,
        [f.status, f.cancel_reason, f.escrow, f.settlements],
        ["cancelled", "cancelled_by_business", 0, 1],
      );
      c.eq(
        `round ${round} cancel won: business wallet got the price once`,
        f.business_wallet,
        PRICE,
      );
    }
  }
  c.winners("start vs cancel", winners);
  return `winners ${fmt(tally(winners))}`;
}

// 8 -----------------------------------------------------------------------------------------------------

function payoutCall(amount) {
  return `case when public.request_payout(${amount}) is not null then 'ok' end`;
}

async function payoutRequestRace(c) {
  // ₦5,000 hire, ₦2,000 released, ₦500 minimum creator fee: ₦1,500 in the wallet.
  const small = await creatorWithBalance(500_000, 200_000);
  c.eq("wallet before", await wallet(small.creator, "creator_wallet"), 150_000);
  const two = await race(
    times(2, () => ({
      who: as.user(small.creator),
      call: payoutCall(100_000),
    })),
  );
  sameCounts(c, "2× ₦1,000 against ₦1,500", two, {
    ok: 1,
    "error:payout_not_enough_balance": 1,
  });
  c.eq("wallet after", await wallet(small.creator, "creator_wallet"), 50_000);

  // ₦4,000 released: ₦3,500 in the wallet; five ₦1,000 requests (the minimum).
  const mid = await creatorWithBalance(500_000, 400_000);
  c.eq(
    "wallet before (second creator)",
    await wallet(mid.creator, "creator_wallet"),
    350_000,
  );
  const five = await race(
    times(5, () => ({ who: as.user(mid.creator), call: payoutCall(100_000) })),
  );
  const granted = five.filter((o) => o === "ok").length;
  sameCounts(c, "5× ₦1,000 against ₦3,500", five, {
    ok: 3,
    "error:payout_not_enough_balance": 2,
  });
  c.ok(`granted × ₦1,000 ≤ ₦3,500 (${granted})`, granted * 100_000 <= 350_000);
  c.eq(
    "wallet after (second creator)",
    await wallet(mid.creator, "creator_wallet"),
    350_000 - granted * 100_000,
  );
  return `2× ${fmt(tally(two))} | 5× ${fmt(tally(five))}`;
}

// 9 -----------------------------------------------------------------------------------------------------

async function payoutApprovalRace(c) {
  const admin = await newAdmin();
  const hire = await creatorWithBalance(PRICE, PRICE);
  const payouts = [];
  for (let i = 0; i < 4; i++)
    payouts.push(await requestPayout(hire.creator, 100_000));

  const approve = (id) =>
    `case when public.approve_payout(${lit(id)}) is not null then 'ok' end`;
  const five = await race(
    times(5, () => ({ who: as.user(admin), call: approve(payouts[0]) })),
  );
  sameCounts(c, "5× approve", five, { ok: 1, "error:payout_not_pending": 4 });
  const first = await payoutFacts(payouts[0]);
  c.eq(
    "approved payout",
    [first.status, first.reference, first.in_flight],
    ["processing", `pit_po_${payouts[0].replaceAll("-", "")}`, -100_000],
  );
  c.eq("approval moves no money", first.groups, { payout_requested: 1 });

  const winners = [];
  for (const [i, id] of payouts.slice(1).entries()) {
    const round = i + 1;
    const [approved, rejected] = await racePair(
      { who: as.user(admin), call: approve(id) },
      {
        who: as.user(admin),
        call: `public.reject_payout(${lit(id)}, 'race test')`,
      },
      round % 2 === 0,
    );
    const p = await payoutFacts(id);
    if (approved === "ok") {
      winners.push("approve");
      c.eq(
        `round ${round} approve won: reject`,
        rejected,
        "error:payout_not_pending",
      );
      c.eq(
        `round ${round} approve won: payout`,
        [p.status, p.in_flight],
        ["processing", -100_000],
      );
    } else {
      winners.push("reject");
      c.eq(
        `round ${round} reject won: [approve, reject]`,
        [approved, rejected],
        ["error:payout_not_pending", "ok"],
      );
      c.eq(
        `round ${round} reject won: payout`,
        [p.status, p.in_flight, p.groups.payout_rejected],
        ["rejected", 0, 1],
      );
    }
  }
  const held = 100_000 * (1 + winners.filter((w) => w === "approve").length);
  c.eq(
    "creator wallet",
    await wallet(hire.creator, "creator_wallet"),
    CREATOR_NET - held,
  );
  c.winners("approve vs reject", winners);
  return `5× approve ${fmt(tally(five))} | approve vs reject winners ${fmt(tally(winners))}`;
}

// 10 ----------------------------------------------------------------------------------------------------

async function finishRace(c) {
  const admin = await newAdmin();
  const hire = await creatorWithBalance(PRICE, PRICE);
  const winners = [];
  const all = [];
  for (let round = 1; round <= 3; round++) {
    const id = await requestPayout(hire.creator, 100_000);
    const reference = JSON.parse(
      await must(as.user(admin), `public.approve_payout(${lit(id)})`),
    ).reference;
    const finish = (outcome, i) => ({
      who: as.service,
      call: `public.finish_payout(${lit(reference)}, ${lit(outcome)}, ${lit(eventKey(`transfer-${outcome}-${i}`))}, '{}'::jsonb)`,
    });
    const outcomes = await race([
      ...times(3, (i) => finish("paid", i)),
      ...times(2, (i) => finish("failed", i)),
    ]);
    all.push(...outcomes);
    const p = await payoutFacts(id);
    const paidWon = outcomes.slice(0, 3).includes("paid");
    winners.push(paidWon ? "paid" : "failed");
    sameCounts(
      c,
      `round ${round} outcomes`,
      outcomes,
      paidWon
        ? { paid: 1, duplicate: 2, ignored: 2 }
        : { failed: 1, duplicate: 1, ignored: 3 },
    );
    c.eq(
      `round ${round} payout`,
      [p.status, p.in_flight],
      [paidWon ? "paid" : "failed", 0],
    );
    c.eq(
      `round ${round} one final group`,
      (p.groups.payout_paid ?? 0) + (p.groups.payout_failed ?? 0),
      1,
    );
    c.eq(`round ${round} cash out`, p.paystack, paidWon ? -100_000 : 0);
  }
  const paid = winners.filter((w) => w === "paid").length;
  c.eq(
    "creator wallet (failed ones re-credited once)",
    await wallet(hire.creator, "creator_wallet"),
    CREATOR_NET - paid * 100_000,
  );
  c.winners("paid vs failed", winners);
  return `outcomes ${fmt(tally(all))} | winners ${fmt(tally(winners))}`;
}

// 11 ----------------------------------------------------------------------------------------------------

async function badReports(c) {
  // Since 20261130100000 a card payment for a different amount is applied,
  // not refused: paid more than the card part funds the hire and credits the
  // extra to the business wallet, paid less is stranded whole. What is still
  // refused (and rolled back, event included) is a reference we never issued,
  // an amount that is not positive and a Paystack fee above the amount.
  const hire = await newHire(PRICE);
  const p = await startPayment(hire);
  const unknown = { reference: `pit_${RUN}${"0".repeat(24)}`, card: p.card };
  const keys = {
    unknown: eventKey("unknown"),
    missing: eventKey("missing"),
    fee: eventKey("fee"),
    under: eventKey("under"),
    again: eventKey("again"),
    over: eventKey("over"),
  };
  const refused = await race([
    { who: as.service, call: recordCall(unknown, keys.unknown) },
    { who: as.service, call: recordCall(p, keys.missing, "null") },
    { who: as.service, call: recordCall(p, keys.fee, p.card, p.card + 1) },
  ]);
  c.eq("[unknown, null amount, fee above amount]", refused, [
    "error:no_such_payment",
    "error:invalid_paid_amount",
    "error:invalid_paystack_fee",
  ]);
  c.eq("payment untouched", await paymentFacts(p.reference), {
    status: "initiated",
    ledger_rows: 0,
  });
  c.eq(
    "ledger rows for the unknown reference",
    Number(
      await run(
        `select count(*) from public.ledger_entries where paystack_reference = ${lit(unknown.reference)};`,
      ),
    ),
    0,
  );
  c.eq(
    "refused events rolled back",
    await eventsStored([keys.unknown, keys.missing, keys.fee]),
    0,
  );
  let f = await hireFacts(hire);
  c.eq("hire", [f.status, f.escrow], ["awaiting_payment", 0]);

  // Paid less than the card part: stranded whole, the hire is not funded.
  const under = await attempt(
    as.service,
    recordCall(p, keys.under, p.card - 100),
  );
  c.eq("underpaid is stranded", under, "stranded");
  f = await hireFacts(hire);
  c.eq(
    "underpaid: hire unpaid, everything collected in the wallet",
    [f.status, f.escrow, f.business_wallet],
    ["awaiting_payment", 0, p.card - 100],
  );
  c.eq(
    "a later report for that payment is a duplicate",
    await attempt(as.service, recordCall(p, keys.again)),
    "duplicate",
  );

  // Paid more than the card part: funded, the extra goes to the wallet.
  const hire2 = await newHire(PRICE);
  const p2 = await startPayment(hire2);
  const over = await attempt(
    as.service,
    recordCall(p2, keys.over, p2.card + 100, charge(p2.card + 100)),
  );
  c.eq("overpaid funds the hire", over, "funded");
  f = await hireFacts(hire2);
  c.eq(
    "overpaid: escrow holds the price, the extra is in the wallet",
    [f.status, f.escrow, f.business_wallet],
    ["funded", -PRICE, 100],
  );
  return `${fmt(tally(refused))} | under ${under} | over ${over}`;
}

// 12 ----------------------------------------------------------------------------------------------------

async function walletSpendRace(c) {
  // A ₦60,000 paid hire the business cancels puts ₦60,000 in its wallet
  // through the real functions: enough for one ₦52,500 hire total, not two.
  const seed = await newHire(6_000_000);
  await fund(seed);
  await must(
    as.user(seed.business),
    `public.cancel_funded_engagement(${lit(seed.id)}, true)`,
  );
  c.eq(
    "wallet before",
    await wallet(seed.business, "business_wallet"),
    6_000_000,
  );

  const h1 = await newHire(PRICE, seed);
  const h2 = await newHire(PRICE, seed);
  const pay = (h) => ({
    who: as.user(seed.business),
    call: `public.pay_from_wallet(${lit(h.id)}, true)`,
  });
  const fromWallet = await race([pay(h1), pay(h2)]);
  sameCounts(c, "2× pay_from_wallet", fromWallet, {
    ok: 1,
    "error:not_enough_balance": 1,
  });
  const [f1, f2] = [await hireFacts(h1), await hireFacts(h2)];
  c.eq("wallet only: one hire funded", [f1.status, f2.status].sort(), [
    "awaiting_payment",
    "funded",
  ]);
  c.eq("wallet only: escrow", f1.escrow + f2.escrow, -PRICE);
  c.eq(
    "wallet only: wallet after (₦60,000 − ₦52,500)",
    await wallet(seed.business, "business_wallet"),
    750_000,
  );

  // Card + wallet: two payments both count on the same ₦7,500 wallet part.
  const h3 = await newHire(PRICE, seed);
  const h4 = await newHire(PRICE, seed);
  const p3 = await startPayment(h3);
  const p4 = await startPayment(h4);
  c.eq(
    "card + wallet: both payments lean on the wallet",
    [p3.card, p4.card],
    [4_500_000, 4_500_000],
  );
  const cards = await race([
    { who: as.service, call: recordCall(p3, eventKey("wallet-part-3")) },
    { who: as.service, call: recordCall(p4, eventKey("wallet-part-4")) },
  ]);
  sameCounts(c, "card + wallet: 2 successes", cards, {
    funded: 1,
    stranded: 1,
  });
  const [f3, f4] = [await hireFacts(h3), await hireFacts(h4)];
  c.eq("card + wallet: one hire funded", [f3.status, f4.status].sort(), [
    "awaiting_payment",
    "funded",
  ]);
  c.eq("card + wallet: escrow", f3.escrow + f4.escrow, -PRICE);
  c.eq(
    "card + wallet: wallet after (₦7,500 spent once, ₦45,000 stranded back)",
    await wallet(seed.business, "business_wallet"),
    4_500_000,
  );
  return `wallet only ${fmt(tally(fromWallet))} | card + wallet ${fmt(tally(cards))}`;
}

// 13 ----------------------------------------------------------------------------------------------------

async function settleVsCancel(c) {
  // Release vs the business cancelling: exactly one applies.
  const winners = [];
  for (let round = 1; round <= 3; round++) {
    const hire = await newHire(PRICE);
    await fund(hire);
    const [settled, cancelled] = await racePair(
      { who: as.postgres, call: settleCall(hire, "release") },
      {
        who: as.user(hire.business),
        call: `public.cancel_funded_engagement(${lit(hire.id)}, true)`,
      },
      round % 2 === 0,
    );
    const f = await hireFacts(hire);
    // A settle after the cancel is the silent no-op on a settled hire.
    c.eq(`round ${round}: settle call`, settled, "ok");
    c.eq(
      `round ${round}: escrow emptied once`,
      [f.escrow, f.settlements],
      [0, 1],
    );
    if (f.status === "accepted") {
      winners.push("settle");
      c.eq(
        `round ${round} settle won: cancel`,
        cancelled,
        "error:engagement_locked",
      );
      c.eq(
        `round ${round} settle won: wallets`,
        [f.creator_wallet, f.business_wallet],
        [CREATOR_NET, 0],
      );
    } else {
      winners.push("cancel");
      c.eq(
        `round ${round} cancel won: hire`,
        [cancelled, f.status, f.cancel_reason, f.settle_outcome],
        ["ok", "cancelled", "cancelled_by_business", "refund"],
      );
      c.eq(
        `round ${round} cancel won: wallets`,
        [f.creator_wallet, f.business_wallet],
        [0, PRICE],
      );
    }
  }
  c.winners("release vs cancel", winners);

  // Refund vs the creator starting: settling from in_progress is allowed, so
  // the hire always ends refunded; start either got in first or was refused.
  const orders = [];
  for (let round = 1; round <= 3; round++) {
    const hire = await newHire(PRICE);
    await fund(hire);
    const [refunded, started] = await racePair(
      { who: as.postgres, call: settleCall(hire, "refund") },
      {
        who: as.user(hire.creator),
        call: `public.start_engagement(${lit(hire.id)})`,
      },
      round % 2 === 0,
    );
    const f = await hireFacts(hire);
    c.eq(`refund round ${round}: settle call`, refunded, "ok");
    c.eq(
      `refund round ${round}: hire`,
      [f.status, f.settle_outcome, f.escrow, f.settlements],
      ["refunded", "refund", 0, 1],
    );
    c.eq(
      `refund round ${round}: wallets`,
      [f.creator_wallet, f.business_wallet],
      [0, PRICE],
    );
    if (started === "ok") {
      orders.push("start first");
      c.eq(
        `refund round ${round} start first: started_at set`,
        f.started,
        true,
      );
    } else {
      orders.push("refund first");
      c.eq(
        `refund round ${round} refund first: start`,
        [started, f.started],
        ["error:engagement_locked", false],
      );
    }
  }
  c.winners("refund vs start", orders);
  return `release vs cancel winners ${fmt(tally(winners))} | refund vs start ${fmt(tally(orders))}`;
}

// 14 ----------------------------------------------------------------------------------------------------

async function concurrentStartPayment(c) {
  const hire = await newHire(PRICE);
  const start = {
    who: as.user(hire.business),
    call: `case when public.start_payment(${lit(hire.id)}, true) is not null then 'ok' end`,
  };
  const starts = await race([start, start]);
  sameCounts(c, "2× start_payment", starts, { ok: 2 });
  const payments = await paymentsOf(hire);
  c.eq(
    "one payment initiated, the other superseded",
    payments.map((p) => p.status).sort(),
    ["failed", "initiated"],
  );

  // Paystack then reports success for both: the hire is funded once.
  const late = await race(
    payments.map((p) => ({
      who: as.service,
      call: recordCall(p, eventKey("start-late")),
    })),
  );
  sameCounts(c, "late successes on both", late, { funded: 1, stranded: 1 });
  const f = await hireFacts(hire);
  c.eq(
    "hire",
    [f.status, f.escrow, f.fundings, f.stranded],
    ["funded", -PRICE, 1, 1],
  );
  c.eq(
    "business wallet holds one card amount",
    f.business_wallet,
    payments[0].card,
  );
  return `starts ${fmt(tally(starts))} | late successes ${fmt(tally(late))}`;
}

// 15 ----------------------------------------------------------------------------------------------------

async function requestVsFailedTransfer(c) {
  const admin = await newAdmin();
  const orders = [];
  for (let round = 1; round <= 2; round++) {
    // ₦1,500 in the wallet, ₦1,000 of it in a transfer that is about to fail.
    const hire = await creatorWithBalance(500_000, 200_000);
    const id = await requestPayout(hire.creator, 100_000);
    const reference = JSON.parse(
      await must(as.user(admin), `public.approve_payout(${lit(id)})`),
    ).reference;
    const [requested, finished] = await racePair(
      { who: as.user(hire.creator), call: payoutCall(100_000) },
      {
        who: as.service,
        call: `public.finish_payout(${lit(reference)}, 'failed', ${lit(eventKey("transfer-failed"))}, '{}'::jsonb)`,
      },
      round % 2 === 0,
    );
    c.eq(`round ${round}: transfer`, finished, "failed");
    const balance = await wallet(hire.creator, "creator_wallet");
    if (requested === "ok") {
      orders.push("re-credit first");
      c.eq(`round ${round} re-credit first: wallet`, balance, 50_000);
    } else {
      orders.push("request first");
      c.eq(
        `round ${round} request first: [request, wallet]`,
        [requested, balance],
        ["error:payout_not_enough_balance", 150_000],
      );
    }
  }
  c.winners("request vs re-credit", orders);
  return `orders ${fmt(tally(orders))}`;
}

// The job sweeps every overdue hire in the local database, so a hire left over
// from an aborted run can add to its count. The scenarios therefore judge the
// job's answer only by 'none failed' and 'at least this many released', and
// read what happened to their own hire from the hire itself.
function sweepCounts(answer) {
  const [released, failed] = String(answer).split("/").map(Number);
  return { released, failed };
}

// 16 ----------------------------------------------------------------------------------------------------
//
// Stage 7. Every scenario below ends with exactly one settlement group (or none,
// when the race is not about money) and the shared invariants, which now count
// submitted, denied and disputed hires as holding their price.

async function acceptVsAutoRelease(c) {
  // The business accepts an overdue hire while the daily job releases it.
  // Whoever is second finds it released: accept after the job is refused
  // (engagement_locked), the job after accept finds nothing to do (0).
  // Which call reaches its lock first varies run to run, so later rounds hold
  // one back a few milliseconds ([accept delay, job delay]) to reach both orders.
  const orders = [];
  const lateBy = [
    [0, 0],
    [2, 0],
    [0, 2],
    [4, 0],
    [0, 4],
  ];
  for (let round = 1; round <= lateBy.length; round++) {
    const hire = await overdueHire(PRICE);
    const [accepted, swept] = await racePair(
      {
        who: as.user(hire.business),
        call: `public.accept_submission(${lit(hire.id)})`,
        delayMs: lateBy[round - 1][0],
      },
      {
        who: as.service,
        call: sweepCall,
        delayMs: lateBy[round - 1][1],
      },
      round % 2 === 0,
    );
    const f = await hireFacts(hire);
    c.eq(
      `round ${round}: hire`,
      [
        f.status,
        f.settle_outcome,
        f.escrow,
        f.settlements,
        f.creator_fee_lines,
      ],
      ["auto_released", "release", 0, 1, 1],
    );
    c.eq(
      `round ${round}: wallets`,
      [f.creator_wallet, f.business_wallet],
      [CREATOR_NET, 0],
    );
    c.eq(`round ${round}: submission`, await submissionFacts(hire), [
      {
        round: 1,
        status: "auto_accepted",
        has_reasons: false,
        decided_by_system: true,
      },
    ]);
    if (accepted === "auto_released") {
      orders.push("accept first");
      c.eq(
        `round ${round} accept first: [accept, job]`,
        [accepted, sweepCounts(swept).failed],
        ["auto_released", 0],
      );
    } else {
      orders.push("job first");
      c.eq(
        `round ${round} job first: [accept, job]`,
        [accepted, sweepCounts(swept).released >= 1, sweepCounts(swept).failed],
        ["error:engagement_locked", true, 0],
      );
    }
  }
  c.winners("accept vs auto-release", orders);

  // The job run three times at once on one overdue hire releases it once.
  const hire = await overdueHire(PRICE);
  const sweeps = await race(
    times(3, () => ({ who: as.service, call: sweepCall })),
  );
  c.ok(
    `3× job: ${fmt(tally(sweeps))} (none failed)`,
    sweeps.every((o) => sweepCounts(o).failed === 0),
  );
  const f = await hireFacts(hire);
  c.eq(
    "3× job: hire",
    [f.status, f.escrow, f.settlements, f.creator_wallet],
    ["auto_released", 0, 1, CREATOR_NET],
  );
  c.ok(
    "3× job: someone released it",
    sweeps.some((o) => sweepCounts(o).released >= 1),
  );
  return `accept vs job ${fmt(tally(orders))} | 3× job ${fmt(tally(sweeps))}`;
}

// 17 ----------------------------------------------------------------------------------------------------

async function denyVsAutoRelease(c) {
  // The deadline has passed, so the business may no longer deny: either deny
  // closes the review itself (review_closed) or the job got there first
  // (engagement_locked). Either way the hire is auto-released and no denial is stored.
  const orders = [];
  // Which call reaches its lock first varies run to run, so each round holds
  // one back a few milliseconds ([deny delay, job delay]) to reach both orders.
  const lateBy = [
    [0, 0],
    [0, 2],
    [0, 4],
    [2, 0],
    [4, 0],
  ];
  for (let round = 1; round <= lateBy.length; round++) {
    const hire = await overdueHire(PRICE);
    const [denied, swept] = await racePair(
      {
        who: as.user(hire.business),
        call: denyCall(hire),
        delayMs: lateBy[round - 1][0],
      },
      {
        who: as.service,
        call: sweepCall,
        delayMs: lateBy[round - 1][1],
      },
      round % 2 === 0,
    );
    const f = await hireFacts(hire);
    c.eq(
      `round ${round}: hire`,
      [f.status, f.settle_outcome, f.escrow, f.settlements, f.creator_wallet],
      ["auto_released", "release", 0, 1, CREATOR_NET],
    );
    c.eq(
      `round ${round}: submission, no denial stored`,
      await submissionFacts(hire),
      [
        {
          round: 1,
          status: "auto_accepted",
          has_reasons: false,
          decided_by_system: true,
        },
      ],
    );
    if (denied === "review_closed") {
      orders.push("deny first");
      c.eq(
        `round ${round} deny first: [deny, job]`,
        [denied, sweepCounts(swept).failed],
        ["review_closed", 0],
      );
    } else {
      orders.push("job first");
      c.eq(
        `round ${round} job first: [deny, job]`,
        [denied, sweepCounts(swept).released >= 1, sweepCounts(swept).failed],
        ["error:engagement_locked", true, 0],
      );
    }
  }
  c.winners("deny vs auto-release", orders);
  return `orders ${fmt(tally(orders))}`;
}

// 18 ----------------------------------------------------------------------------------------------------

async function decideVsAcceptOnDispute(c) {
  // Denied work, disputed by the creator: the business may still accept it
  // while the admin decides. One of them settles; the other is refused.
  const admin = await newAdmin();
  const winners = [];
  // The business's accept usually reaches its lock first, so later rounds start
  // it a few milliseconds late to let the admin go first too.
  const lateBy = [0, 1, 2, 3, 4];
  for (let round = 1; round <= lateBy.length; round++) {
    const hire = await disputedHire(PRICE);
    const [decided, accepted] = await racePair(
      {
        who: as.user(admin),
        call: `public.decide_dispute(${lit(hire.dispute)}, 'release', null::bigint, 'race test')`,
      },
      {
        who: as.user(hire.business),
        call: `public.accept_submission(${lit(hire.id)})`,
        delayMs: lateBy[round - 1],
      },
      round % 2 === 0,
    );
    const f = await hireFacts(hire);
    const [dispute] = await disputeFacts(hire);
    c.eq(
      `round ${round}: hire`,
      [
        f.status,
        f.settle_outcome,
        f.escrow,
        f.settlements,
        f.creator_wallet,
        f.business_wallet,
      ],
      ["accepted", "release", 0, 1, CREATOR_NET, 0],
    );
    if (decided === "ok") {
      winners.push("admin decides");
      c.eq(
        `round ${round} admin won: [decide, accept]`,
        [decided, accepted],
        ["ok", "error:engagement_locked"],
      );
      c.eq(`round ${round} admin won: dispute`, dispute, {
        status: "decided",
        outcome: "release",
        closed: true,
      });
      c.eq(
        `round ${round} admin won: submission stays denied`,
        (await submissionFacts(hire)).map((s) => s.status),
        ["denied"],
      );
    } else {
      winners.push("business accepts");
      c.eq(
        `round ${round} business won: [decide, accept]`,
        [decided, accepted],
        ["error:dispute_closed", "accepted"],
      );
      c.eq(`round ${round} business won: dispute`, dispute, {
        status: "decided",
        outcome: "accepted_by_business",
        closed: true,
      });
      c.eq(
        `round ${round} business won: submission`,
        (await submissionFacts(hire)).map((s) => s.status),
        ["accepted"],
      );
    }
  }
  c.winners("decide vs accept", winners);
  return `winners ${fmt(tally(winners))}`;
}

// 19 ----------------------------------------------------------------------------------------------------

async function doubleSubmit(c) {
  // Two submits at once on work in progress: one round 1.
  const fresh = await startedHire(PRICE);
  const first = await race(
    times(2, () => ({ who: as.user(fresh.creator), call: submitCall(fresh) })),
  );
  sameCounts(c, "2× submit_work", first, {
    ok: 1,
    "error:engagement_locked": 1,
  });
  const f1 = await hireFacts(fresh);
  c.eq(
    "hire",
    [f1.status, f1.escrow, f1.settlements],
    ["submitted", -PRICE, 0],
  );
  c.eq("one round 1 waiting for review", await submissionFacts(fresh), [
    {
      round: 1,
      status: "pending_review",
      has_reasons: false,
      decided_by_system: false,
    },
  ]);

  // Two resubmits at once after a denial: one round 2.
  const denied = await deniedHire(PRICE);
  const again = await race(
    times(2, () => ({
      who: as.user(denied.creator),
      call: submitCall(denied),
    })),
  );
  sameCounts(c, "2× resubmit", again, { ok: 1, "error:engagement_locked": 1 });
  const f2 = await hireFacts(denied);
  c.eq(
    "resubmitted hire",
    [f2.status, f2.escrow, f2.settlements],
    ["submitted", -PRICE, 0],
  );
  c.eq("one round 2 waiting for review", await submissionFacts(denied), [
    { round: 1, status: "denied", has_reasons: true, decided_by_system: false },
    {
      round: 2,
      status: "pending_review",
      has_reasons: false,
      decided_by_system: false,
    },
  ]);
  return `first ${fmt(tally(first))} | resubmit ${fmt(tally(again))}`;
}

// 20 ----------------------------------------------------------------------------------------------------

async function withdrawVsAccept(c) {
  // The creator can't walk away once work is submitted, in either order: the
  // withdrawal is refused and the accept releases once.
  const withdrawn = [];
  for (let round = 1; round <= 3; round++) {
    const hire = await submittedHire(PRICE);
    const [withdraw, accepted] = await racePair(
      {
        who: as.user(hire.creator),
        call: `public.withdraw_from_engagement(${lit(hire.id)})`,
      },
      {
        who: as.user(hire.business),
        call: `public.accept_submission(${lit(hire.id)})`,
      },
      round % 2 === 0,
    );
    withdrawn.push(withdraw);
    c.eq(
      `round ${round}: [withdraw, accept]`,
      [withdraw, accepted],
      ["error:engagement_locked", "accepted"],
    );
    const f = await hireFacts(hire);
    c.eq(
      `round ${round}: hire`,
      [
        f.status,
        f.settle_outcome,
        f.escrow,
        f.settlements,
        f.creator_wallet,
        f.business_wallet,
      ],
      ["accepted", "release", 0, 1, CREATOR_NET, 0],
    );
  }
  return `withdraw ${fmt(tally(withdrawn))}`;
}

// 21 ----------------------------------------------------------------------------------------------------

async function decideVsWithdrawDispute(c) {
  // An open dispute is either decided by the admin or withdrawn by its opener,
  // never both. A withdrawal moves no money and returns the hire to denied.
  const admin = await newAdmin();
  const winners = [];
  // Which call reaches its lock first varies run to run, so each round holds
  // one back a few milliseconds ([decide delay, withdraw delay]).
  const lateBy = [
    [0, 0],
    [0, 2],
    [2, 0],
    [0, 4],
    [4, 0],
  ];
  for (let round = 1; round <= lateBy.length; round++) {
    const hire = await disputedHire(PRICE);
    const [decided, withdrew] = await racePair(
      {
        who: as.user(admin),
        call: `public.decide_dispute(${lit(hire.dispute)}, 'release', null::bigint, 'race test')`,
        delayMs: lateBy[round - 1][0],
      },
      {
        who: as.user(hire.creator),
        call: `public.withdraw_dispute(${lit(hire.dispute)})`,
        delayMs: lateBy[round - 1][1],
      },
      round % 2 === 0,
    );
    const f = await hireFacts(hire);
    const [dispute] = await disputeFacts(hire);
    if (decided === "ok") {
      winners.push("admin decides");
      c.eq(
        `round ${round} admin won: [decide, withdraw]`,
        [decided, withdrew],
        ["ok", "error:dispute_closed"],
      );
      c.eq(
        `round ${round} admin won: hire`,
        [f.status, f.settle_outcome, f.escrow, f.settlements, f.creator_wallet],
        ["accepted", "release", 0, 1, CREATOR_NET],
      );
      c.eq(`round ${round} admin won: dispute`, dispute, {
        status: "decided",
        outcome: "release",
        closed: true,
      });
    } else {
      winners.push("creator withdraws");
      c.eq(
        `round ${round} withdraw won: [decide, withdraw]`,
        [decided, withdrew],
        ["error:dispute_closed", "ok"],
      );
      c.eq(
        `round ${round} withdraw won: hire`,
        [
          f.status,
          f.settle_outcome,
          f.escrow,
          f.settlements,
          f.creator_wallet,
          f.business_wallet,
        ],
        ["denied", null, -PRICE, 0, 0, 0],
      );
      c.eq(`round ${round} withdraw won: dispute`, dispute, {
        status: "withdrawn",
        outcome: null,
        closed: true,
      });
    }
  }
  c.winners("decide vs withdraw", winners);
  return `winners ${fmt(tally(winners))}`;
}

// 22 ----------------------------------------------------------------------------------------------------

async function twoClaimsAtOnce(c) {
  // Two email sends running at once must never get the same notification, or a
  // person would be emailed twice. A claim takes its rows with skip locked and
  // counts the attempt in the same statement.
  const person = await newAdmin();
  const ids = times(20, () => randomUUID());
  // Due long ago, so these 20 come first in the claim order even if other
  // runs have left due rows in the local database.
  await run(`
insert into public.notifications (id, user_id, kind, data, email_due_at)
values ${ids
    .map(
      (id) =>
        `(${lit(id)}, ${lit(person.id)}, 'hire_funded', '{}', '2000-01-01')`,
    )
    .join(", ")};`);
  const claim = `(select coalesce(string_agg(id::text, ',' order by id), '') from public.claim_due_emails(50))`;
  const outcomes = await race([
    { who: as.service, call: claim },
    { who: as.service, call: claim },
  ]);
  // An empty claim reads back as "ok" (race() turns an empty result into ok).
  const claimed = outcomes.map((o) => (o === "ok" ? [] : o.split(",")));
  const mine = new Set(ids);
  const [a, b] = claimed.map((list) => list.filter((id) => mine.has(id)));
  c.eq(
    "no row went to both claims",
    a.filter((id) => b.includes(id)),
    [],
  );
  c.eq(
    "together they hold exactly the 20 rows",
    [...a, ...b].sort(),
    [...ids].sort(),
  );
  const attempts = await json(
    `select jsonb_agg(distinct email_attempts) from public.notifications where user_id = ${lit(person.id)}`,
  );
  c.eq("every row was tried once", attempts, [1]);
  return `claims of ${a.length} and ${b.length}`;
}

async function twoClicksAtTheCap(c) {
  // One click below the cap, two visitors click at once: the link row lock
  // means exactly one counts and the other is over the cap.
  for (let round = 1; round <= 10; round++) {
    const hire = await startedClickHire(99);
    const outcomes = await racePair(
      { who: as.service, call: clickCall(hire, `a${round}`) },
      { who: as.service, call: clickCall(hire, `b${round}`) },
      round % 2 === 0,
    );
    c.eq(
      `round ${round}: one billable (no reason), one over the cap`,
      [...outcomes].sort(),
      ["cap_reached", "ok"],
    );
    const counts = await json(`select jsonb_build_object(
        'billable', t.billable_clicks, 'hits', t.total_hits,
        'rowsBillable', (select count(*) filter (where l.is_billable) from public.link_clicks l where l.link_id = t.id),
        'rows', (select count(*) from public.link_clicks l where l.link_id = t.id))
      from public.tracked_links t where t.code = ${lit(hire.code)}`);
    // jsonb orders keys shortest first.
    c.eq(`round ${round}: counters`, counts, {
      hits: 101,
      rows: 2,
      billable: 100,
      rowsBillable: 1,
    });
  }
  return "10 rounds";
}

async function clicksFromOneNetwork(c) {
  // Ten visitors that differ only in user agent click one link from one
  // network at once. The link row lock serialises them, so exactly five count
  // (the per-network limit) and five are refused, never six.
  for (let round = 1; round <= 5; round++) {
    const hire = await startedClickHire(0);
    const network = `race-net-${RUN}-${round}`;
    const outcomes = await race(
      times(10, (i) => ({
        who: as.service,
        call: networkClickCall(hire, `n${round}-${i}`, network),
      })),
    );
    sameCounts(c, `round ${round}: outcomes`, outcomes, {
      ok: 5,
      network_limit: 5,
    });
    const counts = await json(`select jsonb_build_object(
        'billable', t.billable_clicks, 'hits', t.total_hits,
        'rowsBillable', (select count(*) filter (where l.is_billable) from public.link_clicks l where l.link_id = t.id),
        'rows', (select count(*) from public.link_clicks l where l.link_id = t.id))
      from public.tracked_links t where t.code = ${lit(hire.code)}`);
    c.eq(`round ${round}: counters`, counts, {
      hits: 10,
      rows: 10,
      billable: 5,
      rowsBillable: 5,
    });
  }
  return "5 rounds of 10";
}

async function clickVsHireEnding(c) {
  // A click while the creator withdraws: the click either counts (it read the
  // hire before the withdrawal committed) or is refused as hire_ended. The
  // withdrawal always goes through, and nothing errors or deadlocks.
  const seen = [];
  // The click is usually first to its row, so later rounds hold it back.
  // A per-click withdrawal only stops the clicks (no money moves), so it is
  // quicker than a click: holding the withdrawal back lets the click win too.
  const withdrawLateBy = [0, 0, 1, 1, 2, 0, 1, 1, 2, 2];
  for (let round = 1; round <= withdrawLateBy.length; round++) {
    const hire = await startedClickHire();
    const [click, withdraw] = await racePair(
      {
        who: as.service,
        call: clickCall(hire, `v${round}`),
      },
      {
        who: as.user(hire.creator),
        call: `public.withdraw_from_engagement(${lit(hire.id)})`,
        delayMs: withdrawLateBy[round - 1],
      },
      round % 2 === 0,
    );
    seen.push(click === "ok" ? "click first" : "withdraw first");
    c.eq(`round ${round}: withdrawal`, withdraw, "ok");
    c.eq(
      `round ${round}: click outcome is billable or hire_ended`,
      ["ok", "hire_ended"].includes(click),
      true,
    );
  }
  c.winners("click vs withdraw", seen);
  return seen.join(", ");
}

const REASON = "These clicks look wrong to me, please check them.";
const settleJob = "public.settle_due_click_hires() ->> 'failed'";

async function settleJobTwice(c) {
  // Two daily runs at once: every due hire settles exactly once.
  for (let round = 1; round <= 3; round++) {
    const hires = [
      await heldClickHire(10),
      await heldClickHire(0),
      await heldClickHire(500),
    ];
    const [a, b] = await racePair(
      { who: as.service, call: settleJob },
      { who: as.service, call: settleJob },
      round % 2 === 0,
    );
    c.eq(`round ${round}: no failures`, [a, b], ["0", "0"]);
    for (const [i, hire] of hires.entries()) {
      const f = await clickHireFacts(hire);
      c.eq(
        `round ${round} hire ${i + 1}: settled once`,
        [f.settled, f.groups],
        [true, 1],
      );
    }
  }
  return "3 rounds";
}

async function settleJobVsOpenDispute(c) {
  // The job settles a held hire or the business disputes it first; never both.
  const seen = [];
  const lateBy = [0, 1, 2, 3, 4, 0];
  for (let round = 1; round <= lateBy.length; round++) {
    const hire = await heldClickHire(20);
    const [, disputed] = await racePair(
      { who: as.service, call: settleJob },
      {
        who: as.user(hire.business),
        call: `case when public.open_dispute(${lit(hire.id)}, ${lit(REASON)}, '{}', '{}') is not null then 'ok' end`,
        delayMs: lateBy[round - 1],
      },
      round % 2 === 0,
    );
    const f = await clickHireFacts(hire);
    if (disputed === "ok") {
      seen.push("dispute first");
      c.eq(
        `round ${round}: disputed, not settled`,
        [f.status, f.settled, f.groups],
        ["disputed", false, 0],
      );
    } else {
      seen.push("settle first");
      c.eq(
        `round ${round}: settled, dispute refused`,
        [f.settled, f.groups, disputed],
        [true, 1, "error:engagement_locked"],
      );
    }
  }
  c.winners("settle vs dispute", seen);
  return seen.join(", ");
}

async function settleJobVsDecide(c) {
  // An admin decides a disputed held hire while the job runs: one settlement.
  const admin = await newAdmin();
  for (let round = 1; round <= 4; round++) {
    const hire = await heldClickHire(30);
    await must(
      as.user(hire.business),
      `public.open_dispute(${lit(hire.id)}, ${lit(REASON)}, '{}', '{}')`,
    );
    const dispute = await run(
      `select id from public.disputes where engagement_id = ${lit(hire.id)};`,
    );
    const [job, decided] = await racePair(
      { who: as.service, call: settleJob },
      {
        who: as.user(admin),
        call: `public.decide_dispute(${lit(dispute)}, 'split', 100000::bigint, 'race test')`,
      },
      round % 2 === 0,
    );
    const f = await clickHireFacts(hire);
    c.eq(`round ${round}: job and decision`, [job, decided], ["0", "ok"]);
    c.eq(
      `round ${round}: one settlement of ₦1,000`,
      [f.groups, f.released],
      [1, 100000],
    );
  }
  return "4 rounds";
}

async function clickVsSettlement(c) {
  // A click and the settlement on the same hire: the amount released always
  // matches the final count, so no click counts after settlement read it.
  const seen = [];
  const clickLateBy = [0, 1, 2, 3, 0, 1, 2, 3];
  for (let round = 1; round <= clickLateBy.length; round++) {
    const hire = await startedClickHire(10);
    const [click, settled] = await racePair(
      {
        who: as.service,
        call: clickCall(hire, `s${round}`),
        delayMs: clickLateBy[round - 1],
      },
      {
        who: as.postgres,
        call: `public.settle_click_hire(${lit(hire.id)}, null, 'race test')`,
      },
      round % 2 === 0,
    );
    const f = await clickHireFacts(hire);
    seen.push(click === "ok" ? "click first" : "settle first");
    c.eq(
      `round ${round}: click result`,
      ["ok", "hire_ended"].includes(click),
      true,
    );
    c.eq(`round ${round}: settled`, settled, "true");
    c.eq(
      `round ${round}: released matches the count`,
      f.released,
      Math.min(f.billable * 5000, 500000),
    );
  }
  c.winners("click vs settlement", seen);
  return seen.join(", ");
}

// Runner ------------------------------------------------------------------------------------------------

// 29–30 -------------------------------------------------------------------------------------------------

// What a per-click application and its hires look like afterwards.
async function rateFacts(r) {
  return json(`select jsonb_build_object(
      'proposed', a.proposed_cpc_kobo,
      'status', a.status,
      'hires', (select count(*) from public.engagements e where e.application_id = a.id),
      'hireRate', (select e.cpc_kobo from public.engagements e where e.application_id = a.id limit 1))
    from public.applications a where a.id = ${lit(r.application)}`);
}

async function approveVsRateChange(c) {
  // The business saw ₦50 a click (the creator had not proposed). The creator
  // proposes ₦100 at the same moment. Either the approval is first, and the
  // hire is at the ₦50 it saw and the change is refused, or the change is
  // first, and the approval is refused as rate_changed. Never a hire at a
  // rate the business did not see.
  const seen = [];
  const lateBy = [0, 0, 1, 1, 2, 0, 1, 1, 2, 2];
  for (let round = 1; round <= lateBy.length; round++) {
    const r = await rateApplication();
    const [approve, change] = await racePair(
      {
        who: as.user(r.business),
        call: `public.approve_application_at_rate(${lit(r.application)}, 500000, 5000)`,
      },
      {
        who: as.user(r.creator),
        call: `public.set_application_rate(${lit(r.application)}, 10000)`,
        delayMs: lateBy[round - 1],
      },
      round % 2 === 0,
    );
    const f = await rateFacts(r);
    if (change === "ok") {
      seen.push("change first");
      c.eq(`round ${round}: approval refused`, approve, "error:rate_changed");
      // jsonb orders keys shortest first, then alphabetically.
      c.eq(`round ${round}: no hire, rate kept`, f, {
        hires: 0,
        status: "submitted",
        hireRate: null,
        proposed: 10000,
      });
    } else {
      seen.push("approval first");
      c.eq(
        `round ${round}: change refused`,
        change,
        "error:application_locked",
      );
      c.eq(
        `round ${round}: approval went through`,
        approve.startsWith("error:"),
        false,
      );
      c.eq(`round ${round}: one hire at the rate seen`, f, {
        hires: 1,
        status: "approved",
        hireRate: 5000,
        proposed: null,
      });
    }
  }
  const order = new Set(seen);
  if (order.size < 2)
    c.warnings.push(`only ${[...order].join(" and ")} happened in 10 rounds`);
  return seen.join(", ");
}

async function approveTwiceAtOnce(c) {
  // A double click on Hire: exactly one hire, the other call refused, no deadlock.
  for (let round = 1; round <= 6; round++) {
    const r = await rateApplication();
    await must(
      as.user(r.creator),
      `public.set_application_rate(${lit(r.application)}, 10000)`,
    );
    const outcomes = await racePair(
      {
        who: as.user(r.business),
        call: `public.approve_application_at_rate(${lit(r.application)}, 500000, 10000)`,
      },
      {
        who: as.user(r.business),
        call: `public.approve_application_at_rate(${lit(r.application)}, 500000, 10000)`,
      },
      round % 2 === 0,
    );
    c.eq(
      `round ${round}: one approval, one refused`,
      outcomes.filter((o) => !o.startsWith("error:")).length,
      1,
    );
    c.eq(
      `round ${round}: the other is application_locked`,
      outcomes.filter((o) => o.startsWith("error:")),
      ["error:application_locked"],
    );
    const f = await rateFacts(r);
    c.eq(`round ${round}: one hire at ₦100`, f, {
      hires: 1,
      status: "approved",
      hireRate: 10000,
      proposed: 10000,
    });
  }
  return "6 rounds";
}

// 31–36 -------------------------------------------------------------------------------------------------
//
// Hypes (Creator Hub design §6). Every function takes the creator's users row
// first, then the Hype, so these races must end with each Hype moved once,
// no wallet or held money below zero and debt never paid twice. A ₦1,000
// Hype: the fan pays ₦1,017, the creator's share is ₦950.

const HYPE = 100_000;
const HYPE_NET = 95_000;

async function hypeSameEventKey(c) {
  const creator = await newHypeCreator();
  const hype = await startHypeFor(creator, HYPE);
  const key = `charge.success:${hype.reference}`;
  const outcomes = await race(
    times(5, () => ({ who: as.service, call: hypePayCall(hype, key) })),
  );
  sameCounts(c, "outcomes", outcomes, { held: 1, duplicate: 4 });
  const f = await hypeFacts(creator);
  c.eq("one hype_received group", f.received, 1);
  c.eq("held once", f.held, HYPE_NET);
  c.eq("events stored", await eventsStored([key]), 1);
  return fmt(tally(outcomes));
}

async function hypeDifferentEventKeys(c) {
  const creator = await newHypeCreator();
  const hype = await startHypeFor(creator, HYPE);
  const keys = times(5, (i) => `charge.success:${hype.reference}:${RUN}:${i}`);
  const outcomes = await race(
    keys.map((key) => ({ who: as.service, call: hypePayCall(hype, key) })),
  );
  sameCounts(c, "outcomes", outcomes, { held: 1, duplicate: 4 });
  const f = await hypeFacts(creator);
  c.eq("one hype_received group", f.received, 1);
  c.eq("held once", f.held, HYPE_NET);
  return fmt(tally(outcomes));
}

async function hypeClearVsPayout(c) {
  // Two Hypes past their hold; the daily job and a payout request (which
  // clears due Hypes itself) arrive together. Each Hype clears once and the
  // payout comes out of what cleared.
  const seen = [];
  for (let round = 1; round <= 4; round++) {
    const creator = await newHypeCreator();
    await paidHype(creator, HYPE, 8);
    await paidHype(creator, HYPE, 9);
    const [job, payout] = await racePair(
      { who: as.service, call: "public.clear_due_hypes()" },
      { who: as.user(creator), call: "public.request_payout(150000)" },
      round % 2 === 0,
    );
    c.ok(
      `round ${round}: the payout went through`,
      !payout.startsWith("error:"),
      payout,
    );
    c.ok(`round ${round}: the job didn't fail`, !job.startsWith("error:"), job);
    seen.push(Number(job) > 0 ? "job cleared some" : "payout cleared both");
    const f = await hypeFacts(creator);
    c.eq(
      `round ${round}: each Hype cleared once`,
      [f.cleared, f.statuses],
      [2, ["cleared", "cleared"]],
    );
    c.eq(
      `round ${round}: wallet ₦1,900 less the ₦1,500 payout`,
      [f.wallet, f.held],
      [2 * HYPE_NET - 150000, 0],
    );
  }
  c.winners("who cleared", seen);
  return seen.join(", ");
}

async function hypeReleaseVsClear(c) {
  // One Hype past its hold and one inside it. Releasing early clears the due
  // one free first and releases only the other; the job clears the due one.
  // The fee is charged on the released Hype alone.
  const seen = [];
  for (let round = 1; round <= 4; round++) {
    const creator = await newHypeCreator();
    await paidHype(creator, HYPE, 8);
    await paidHype(creator, HYPE, 0);
    const [release, job] = await racePair(
      {
        who: as.user(creator),
        call: `public.release_held_hypes_early(${HYPE_NET})`,
      },
      { who: as.service, call: "public.clear_due_hypes()" },
      round % 2 === 0,
    );
    c.ok(
      `round ${round}: the release went through`,
      !release.startsWith("error:"),
      release,
    );
    seen.push(Number(job) > 0 ? "job cleared it" : "release cleared it");
    const f = await hypeFacts(creator);
    c.eq(
      `round ${round}: one cleared, one released early, never both`,
      f.statuses,
      ["cleared", "released_early"],
    );
    c.eq(`round ${round}: one group each`, [f.cleared, f.released], [1, 1]);
    c.eq(`round ${round}: 3% only on the released ₦950`, f.earlyFee, 2850);
    c.eq(
      `round ${round}: wallet ₦950 + ₦921.50, nothing held`,
      [f.wallet, f.held],
      [HYPE_NET + HYPE_NET - 2850, 0],
    );
  }
  c.winners("who cleared the due Hype", seen);
  return seen.join(", ");
}

async function hypeReverseVsClear(c) {
  // A Hype past its hold is reversed by the fan's bank as the job clears it.
  // Either way the creator's share comes back exactly once, from held money
  // or from the wallet, and nothing goes below zero.
  const seen = [];
  for (let round = 1; round <= 4; round++) {
    const creator = await newHypeCreator();
    const hype = await paidHype(creator, HYPE, 8);
    const [reverse, job] = await racePair(
      {
        who: as.service,
        call: `(public.reverse_hype(${lit(hype.reference)}, ${lit(`dispute:race-${RUN}-${round}:resolve`)}, ${hype.totalKobo}, 0) ->> 'result')`,
      },
      { who: as.service, call: "public.clear_due_hypes()" },
      round % 2 === 0,
    );
    c.eq(`round ${round}: reversed`, reverse, "reversed");
    c.ok(`round ${round}: the job didn't fail`, !job.startsWith("error:"), job);
    const f = await hypeFacts(creator);
    seen.push(f.cleared === 1 ? "cleared first" : "reversed first");
    c.eq(
      `round ${round}: one reversal, at most one clearing`,
      [f.reversed, f.cleared <= 1, f.statuses],
      [1, true, ["reversed"]],
    );
    c.eq(
      `round ${round}: nothing left, nothing owed`,
      [f.wallet, f.held, f.debt],
      [0, 0, 0],
    );
  }
  c.winners("order", seen);
  return seen.join(", ");
}

async function hypePayDebtVsClear(c) {
  // A creator owes ₦650 from a reversal and has ₦200 in the wallet; a Hype
  // past its hold clears as they press "Clear it from my balance". The debt
  // is paid exactly once and never goes below zero.
  const seen = [];
  for (let round = 1; round <= 4; round++) {
    const creator = await newHypeCreator();
    const first = await paidHype(creator, HYPE, 9);
    await must(as.service, `public.clear_due_hypes(${lit(creator.id)})`);
    await adjustWallet(creator, -65000, "race fixture: spent");
    await must(
      as.service,
      `public.reverse_hype(${lit(first.reference)}, ${lit(`dispute:race-debt-${RUN}-${round}:resolve`)}, ${first.totalKobo}, 0)`,
    );
    await adjustWallet(creator, 20000, "race fixture: earned");
    await paidHype(creator, HYPE, 8);
    const [pay, job] = await racePair(
      { who: as.user(creator), call: "public.pay_creator_debt()" },
      { who: as.service, call: "public.clear_due_hypes()" },
      round % 2 === 0,
    );
    seen.push(
      pay.startsWith("error:") ? "job paid it all" : "creator paid part",
    );
    if (pay.startsWith("error:"))
      c.eq(`round ${round}: nothing left to pay`, pay, "error:no_debt");
    c.ok(`round ${round}: the job didn't fail`, !job.startsWith("error:"), job);
    const f = await hypeFacts(creator);
    c.eq(`round ${round}: debt paid once, to zero`, f.debt, 0);
    c.eq(
      `round ${round}: ₦200 + ₦950 − ₦650 in the wallet`,
      [f.wallet, f.held],
      [20000 + HYPE_NET - 65000, 0],
    );
  }
  c.winners("order", seen);
  return seen.join(", ");
}

// 37–40 -------------------------------------------------------------------------------------------------

// Rate-card requests (design §9). The creator accepts through accept_rate_request(),
// the brand withdraws or sends through the request functions; none moves money,
// so the checks are about states and hires: one outcome, at most one hire.

const acceptCall = (r) => `public.accept_rate_request(${lit(r.request)})`;
const withdrawCall = (r) => `public.withdraw_rate_request(${lit(r.request)})`;
const sendCall = (r) =>
  `public.send_rate_request(${lit(r.line)}, 1, 'A brief that is long enough for the checks.')`;
const isOk = (o) => !o.startsWith("error:");

async function acceptTwice(c) {
  for (let round = 1; round <= 6; round++) {
    const r = await rateRequest();
    const outcomes = await racePair(
      { who: as.user(r.creator), call: acceptCall(r) },
      { who: as.user(r.creator), call: acceptCall(r) },
      round % 2 === 0,
    );
    c.eq(`round ${round}: one accepted`, outcomes.filter(isOk).length, 1);
    c.eq(
      `round ${round}: the other is request_closed`,
      outcomes.filter((o) => !isOk(o)),
      ["error:request_closed"],
    );
    c.eq(`round ${round}: one hire, one order`, await rateRequestFacts(r), {
      status: "accepted",
      requests: 1,
      pending: 0,
      hires: 1,
      orders: 1,
      linked: 1,
    });
  }
  return "6 rounds";
}

async function acceptVsWithdraw(c) {
  const winners = [];
  for (let round = 1; round <= 8; round++) {
    const r = await rateRequest();
    const [accepted, withdrawn] = await racePair(
      { who: as.user(r.creator), call: acceptCall(r) },
      { who: as.user(r.business), call: withdrawCall(r) },
      round % 2 === 0,
    );
    c.eq(
      `round ${round}: exactly one wins`,
      [isOk(accepted), isOk(withdrawn)].filter(Boolean).length,
      1,
    );
    const f = await rateRequestFacts(r);
    if (isOk(accepted)) {
      winners.push("accept");
      c.eq(
        `round ${round}: accepted means one hire`,
        [f.status, f.hires],
        ["accepted", 1],
      );
    } else {
      winners.push("withdraw");
      c.eq(
        `round ${round}: withdrawn means no hire`,
        [f.status, f.hires],
        ["withdrawn", 0],
      );
      c.eq(
        `round ${round}: accept was refused`,
        accepted,
        "error:request_closed",
      );
    }
  }
  c.winners("accept against withdraw", winners);
  return "8 rounds";
}

async function acceptVsLapse(c) {
  for (let round = 1; round <= 6; round++) {
    const r = await rateRequest({ expiresSql: "now() - interval '1 second'" });
    const [accepted] = await racePair(
      { who: as.user(r.creator), call: acceptCall(r) },
      { who: as.service, call: "public.lapse_rate_requests()" },
      round % 2 === 0,
    );
    c.eq(`round ${round}: accept is refused`, accepted, "error:request_closed");
    const f = await rateRequestFacts(r);
    c.eq(
      `round ${round}: lapsed, no hire`,
      [f.status, f.hires, f.orders],
      ["lapsed", 0, 0],
    );
  }
  return "6 rounds";
}

async function sendTwiceAtOnce(c) {
  for (let round = 1; round <= 6; round++) {
    const r = await rateRequest({ pending: false });
    const outcomes = await racePair(
      { who: as.user(r.business), call: sendCall(r) },
      { who: as.user(r.business), call: sendCall(r) },
      round % 2 === 0,
    );
    c.eq(`round ${round}: one sent`, outcomes.filter(isOk).length, 1);
    c.eq(
      `round ${round}: the other is request_open`,
      outcomes.filter((o) => !isOk(o)),
      ["error:request_open"],
    );
    c.eq(
      `round ${round}: one pending row`,
      (await rateRequestFacts(r)).pending,
      1,
    );
  }
  return "6 rounds";
}

// 41-43 -------------------------------------------------------------------------------------------
// The money correction tool (20261215100100): a correction posts once, whatever
// is racing it.

async function paidPayout(creator, admin, amount) {
  const id = await requestPayout(creator, amount);
  const reference = JSON.parse(
    await must(as.user(admin), `public.approve_payout(${lit(id)})`),
  ).reference;
  await must(
    as.service,
    `public.finish_payout(${lit(reference)}, 'paid', ${lit(eventKey("corr-paid"))}, '{}'::jsonb)`,
  );
  return id;
}

const reverseCall = (admin, payout, reference) => ({
  who: as.user(admin),
  call: `case when public.reverse_paid_payout(${lit(payout)}, 100000::bigint, ${lit(reference)}, 'Paystack reversed the transfer') is not null then 'ok' end`,
});

const payOutCall = (admin, business, amount, reference) => ({
  who: as.user(admin),
  call: `case when public.pay_out_business_wallet(${lit(business.id)}, ${amount}::bigint, ${lit(reference)}, 'Sent to the business by hand') is not null then 'ok' end`,
});

async function reverseTwice(c) {
  const admin = await newAdmin();
  const hire = await creatorWithBalance(PRICE, PRICE);
  const a = await paidPayout(hire.creator, admin, 100_000);
  const b = await paidPayout(hire.creator, admin, 100_000);
  const d = await paidPayout(hire.creator, admin, 100_000);

  const four = await race(
    times(4, (i) => reverseCall(admin, a, `PSK-${RUN}-same-${i}`)),
  );
  sameCounts(c, "4× reverse one payout", four, {
    ok: 1,
    "error:payout_already_reversed": 3,
  });
  c.eq(
    "credited once",
    await wallet(hire.creator, "creator_wallet"),
    CREATOR_NET - 300_000 + 100_000,
  );

  // One outside reference cannot back two reversals, even raced.
  const sameReference = await race([
    reverseCall(admin, b, `PSK-${RUN}-ref`),
    reverseCall(admin, d, `PSK-${RUN}-ref`),
  ]);
  sameCounts(c, "2× one reference", sameReference, {
    ok: 1,
    "error:correction_reference_used": 1,
  });
  c.eq(
    "wallet: two of three payouts back, once each",
    await wallet(hire.creator, "creator_wallet"),
    CREATOR_NET - 100_000,
  );
  return `${fmt(tally(four))} | ${fmt(tally(sameReference))}`;
}

async function payOutTwice(c) {
  const admin = await newAdmin();
  const seed = await newHire(6_000_000);
  await fund(seed);
  await must(
    as.user(seed.business),
    `public.cancel_funded_engagement(${lit(seed.id)}, true)`,
  );
  const two = await race([
    payOutCall(admin, seed.business, 4_000_000, `BANK-${RUN}-a`),
    payOutCall(admin, seed.business, 4_000_000, `BANK-${RUN}-b`),
  ]);
  sameCounts(c, "2× pay out ₦40,000 of ₦60,000", two, {
    ok: 1,
    "error:correction_not_enough_balance": 1,
  });
  c.eq(
    "wallet after one payout",
    await wallet(seed.business, "business_wallet"),
    2_000_000,
  );
  const three = await race(
    times(3, () => payOutCall(admin, seed.business, 100_000, `BANK-${RUN}-s`)),
  );
  sameCounts(c, "3× one reference", three, {
    ok: 1,
    "error:correction_reference_used": 2,
  });
  c.eq(
    "wallet after the single ₦1,000",
    await wallet(seed.business, "business_wallet"),
    1_900_000,
  );
  return `${fmt(tally(two))} | ${fmt(tally(three))}`;
}

async function payOutVsSpend(c) {
  const admin = await newAdmin();
  const outcomes = [];
  for (let round = 1; round <= 4; round++) {
    const seed = await newHire(6_000_000);
    await fund(seed);
    await must(
      as.user(seed.business),
      `public.cancel_funded_engagement(${lit(seed.id)}, true)`,
    );
    const hire = await newHire(PRICE, seed);
    const [payout, spend] = await racePair(
      payOutCall(admin, seed.business, 6_000_000, `BANK-${RUN}-r${round}`),
      {
        who: as.user(seed.business),
        call: `case when public.pay_from_wallet(${lit(hire.id)}, true) is not null then 'ok' end`,
      },
      round % 2 === 0,
    );
    const f = await hireFacts(hire);
    const left = await wallet(seed.business, "business_wallet");
    if (payout === "ok") {
      outcomes.push("payout");
      c.eq(
        `round ${round} payout won: [spend, hire, wallet]`,
        [spend, f.status, left],
        ["error:not_enough_balance", "awaiting_payment", 0],
      );
    } else {
      outcomes.push("spend");
      c.eq(
        `round ${round} spend won: [payout, hire, wallet]`,
        [payout, f.status, left],
        ["error:correction_not_enough_balance", "funded", 750_000],
      );
    }
  }
  c.winners("payout vs spend", outcomes);
  return fmt(tally(outcomes));
}

// 44-46 -------------------------------------------------------------------------------------------
// Paying for several hires with one charge (20261218100200): a confirmation
// funds each hire once, however many times or in whatever order it arrives.

async function batchOf(count) {
  const first = await newHire(PRICE);
  const hires = [first];
  for (let i = 1; i < count; i++) hires.push(await newHire(PRICE, first));
  return hires;
}

async function startBatch(hires) {
  const ids = hires.map((h) => lit(h.id)).join(", ");
  const started = JSON.parse(
    await must(
      as.user(hires[0].business),
      `public.start_batch_payment(array[${ids}]::uuid[], true)`,
    ),
  );
  return {
    reference: started.reference,
    card: Number(started.card_amount_kobo),
  };
}

function recordBatchCall(batch, key, paid = batch.card) {
  return `(public.record_batch_payment(${lit(batch.reference)}, ${paid}::bigint, ${charge(paid)}::bigint, ${lit(key)}, '{}'::jsonb)::jsonb ->> 'result')`;
}

async function batchConfirmedManyTimes(c) {
  for (const sameKey of [true, false]) {
    const hires = await batchOf(3);
    const batch = await startBatch(hires);
    const key = eventKey("batch");
    const outcomes = await race(
      times(5, (i) => ({
        who: as.service,
        call: recordBatchCall(batch, sameKey ? key : `${key}-${i}`),
      })),
    );
    const label = sameKey ? "one event key" : "five event keys";
    sameCounts(c, `5 confirmations, ${label}`, outcomes, {
      funded: 1,
      duplicate: 4,
    });
    for (const hire of hires) {
      const f = await hireFacts(hire);
      c.eq(
        `${label}: a hire is funded once`,
        [f.status, f.escrow, f.fundings, f.stranded, f.charges],
        ["funded", -PRICE, 1, 0, 1],
      );
    }
  }
  return "2 rounds of 5 confirmations";
}

async function batchVsSinglePayment(c) {
  const winners = [];
  for (let round = 1; round <= 6; round++) {
    const hires = await batchOf(3);
    const batch = await startBatch(hires);
    const [confirmed, single] = await racePair(
      { who: as.service, call: recordBatchCall(batch, eventKey("bvs")) },
      {
        who: as.user(hires[0].business),
        call: `case when public.start_payment(${lit(hires[0].id)}, true) is not null then 'ok' end`,
      },
      round % 2 === 0,
    );
    c.eq(`round ${round}: the batch is recorded`, confirmed, "funded");
    let accounted = 0;
    for (const hire of hires) {
      const f = await hireFacts(hire);
      c.eq(
        `round ${round}: a hire is funded at most once`,
        f.fundings <= 1,
        true,
      );
      accounted += f.fundings + f.stranded;
    }
    c.eq(`round ${round}: every hire is funded or stranded`, accounted, 3);
    winners.push(single === "ok" ? "single started first" : "batch first");
  }
  return fmt(tally(winners));
}

async function overlappingBatches(c) {
  for (let round = 1; round <= 4; round++) {
    // Hires 0-2 in one batch and 2-4 in the other: hire 2 is in both.
    const hires = await batchOf(5);
    const startedBoth = await race([
      {
        who: as.user(hires[0].business),
        call: `public.start_batch_payment(array[${hires
          .slice(0, 3)
          .map((h) => lit(h.id))
          .join(", ")}]::uuid[], true)::text`,
      },
      {
        who: as.user(hires[0].business),
        call: `public.start_batch_payment(array[${hires
          .slice(2)
          .map((h) => lit(h.id))
          .join(", ")}]::uuid[], true)::text`,
      },
    ]);
    c.eq(
      `round ${round}: both batches start`,
      startedBoth.map((o) => o.startsWith("error:")),
      [false, false],
    );
    const initiated = await json(`
select to_json(count(*)) from (
  select engagement_id from public.payments
   where status = 'initiated' and engagement_id in (${hires.map((h) => lit(h.id)).join(", ")})
   group by engagement_id having count(*) > 1) x`);
    c.eq(`round ${round}: no hire has two payments open`, initiated, 0);

    const batches = startedBoth.map((o) => {
      const v = JSON.parse(o);
      return { reference: v.reference, card: Number(v.card_amount_kobo) };
    });
    const confirmed = await race(
      batches.map((b) => ({
        who: as.service,
        call: recordBatchCall(b, eventKey("overlap")),
      })),
    );
    c.eq(
      `round ${round}: both confirmations answer`,
      confirmed.every((o) => !o.startsWith("error:")),
      true,
    );
    let funded = 0;
    for (const hire of hires) {
      const f = await hireFacts(hire);
      c.eq(
        `round ${round}: a hire is funded at most once`,
        f.fundings <= 1,
        true,
      );
      funded += f.fundings;
    }
    c.eq(`round ${round}: all five hires are funded`, funded, 5);
  }
  return "4 rounds";
}

// 48-52 -------------------------------------------------------------------------------------------
//
// Rehire offers ("Work with them again", 20261221100000-100300). The creator
// accepts through accept_rehire_offer(); the business withdraws or sends through
// the offer functions. None moves money (the hire it makes waits for payment),
// so the checks are about states and hires: one outcome, at most one hire, at
// most one pending offer per pair.

const acceptOfferCall = (r) =>
  `public.accept_rehire_offer(${lit(r.offer)}, false)`;
const withdrawOfferCall = (r) =>
  `public.withdraw_rehire_offer(${lit(r.offer)})`;
const declineOfferCall = (r) => `public.decline_rehire_offer(${lit(r.offer)})`;
const sendOfferCall = (r) =>
  `public.send_rehire_offer(${lit(r.hire)}, 'Third job', 'A brief that is long enough for the checks.', 6000000, ` +
  `public.lagos_today() + 10, null, '[{"platform":"instagram","kind":"reel","quantity":1}]'::jsonb, null)`;

async function acceptOfferFiveTimes(c) {
  for (let round = 1; round <= 4; round++) {
    const r = await rehireOffer();
    const outcomes = await race(
      times(5, () => ({ who: as.user(r.creator), call: acceptOfferCall(r) })),
    );
    c.eq(`round ${round}: one accepted`, outcomes.filter(isOk).length, 1);
    c.eq(
      `round ${round}: the other four are offer_closed`,
      outcomes.filter((o) => !isOk(o)),
      Array(4).fill("error:offer_closed"),
    );
    const f = await rehireFacts(r);
    c.eq(
      `round ${round}: one hire, one hidden campaign, linked`,
      [f.status, f.hires, f.orders, f.linked, f.pending],
      ["accepted", 1, 1, 1, 0],
    );
  }
  return "4 rounds of 5";
}

async function acceptOfferVsWithdraw(c) {
  const winners = [];
  for (let round = 1; round <= 8; round++) {
    const r = await rehireOffer();
    // Withdrawing is much quicker than accepting; a short delay on it lets the
    // accept win some rounds too.
    const [accepted, withdrawn] = await racePair(
      { who: as.user(r.creator), call: acceptOfferCall(r) },
      {
        who: as.user(r.business),
        call: withdrawOfferCall(r),
        delayMs: [0, 2, 4, 6][(round - 1) % 4],
      },
      round % 2 === 0,
    );
    c.eq(
      `round ${round}: exactly one wins`,
      [isOk(accepted), isOk(withdrawn)].filter(Boolean).length,
      1,
    );
    const f = await rehireFacts(r);
    if (isOk(accepted)) {
      winners.push("accept");
      c.eq(
        `round ${round}: accepted means one hire`,
        [f.status, f.hires],
        ["accepted", 1],
      );
      c.eq(
        `round ${round}: withdraw was refused`,
        withdrawn,
        "error:offer_closed",
      );
    } else {
      winners.push("withdraw");
      c.eq(
        `round ${round}: withdrawn means no hire`,
        [f.status, f.hires],
        ["withdrawn", 0],
      );
      c.eq(
        `round ${round}: accept was refused`,
        accepted,
        "error:offer_closed",
      );
    }
  }
  c.winners("accept against withdraw", winners);
  return "8 rounds";
}

// The offer ran out a second ago: accept is always refused. The lapse either
// writes it (and tells the business once) or, because skip locked passes over
// a row the accept holds, leaves it for the next run, which writes it once.
async function acceptOfferVsLapse(c) {
  for (let round = 1; round <= 6; round++) {
    const r = await rehireOffer({ expiresSql: "now() - interval '1 second'" });
    const [accepted] = await racePair(
      { who: as.user(r.creator), call: acceptOfferCall(r) },
      { who: as.service, call: "public.lapse_rehire_offers()" },
      round % 2 === 0,
    );
    c.eq(`round ${round}: accept is refused`, accepted, "error:offer_closed");
    await must(as.service, "public.lapse_rehire_offers()");
    const f = await rehireFacts(r);
    c.eq(
      `round ${round}: lapsed, no hire, the business told once`,
      [f.status, f.hires, f.orders, f.lapsedNotices],
      ["lapsed", 0, 0, 1],
    );
    await must(as.service, "public.lapse_rehire_offers()");
    c.eq(
      `round ${round}: the next run tells nobody again`,
      (await rehireFacts(r)).lapsedNotices,
      1,
    );
  }
  return "6 rounds";
}

async function sendOfferTwiceAtOnce(c) {
  for (let round = 1; round <= 6; round++) {
    const r = await rehireOffer({ pending: false });
    const outcomes = await racePair(
      { who: as.user(r.business), call: sendOfferCall(r) },
      { who: as.user(r.business), call: sendOfferCall(r) },
      round % 2 === 0,
    );
    c.eq(`round ${round}: one sent`, outcomes.filter(isOk).length, 1);
    c.eq(
      `round ${round}: the other is open_offer_exists`,
      outcomes.filter((o) => !isOk(o)),
      ["error:open_offer_exists"],
    );
    c.eq(`round ${round}: one pending row`, (await rehireFacts(r)).pending, 1);
  }
  return "6 rounds";
}

// An offer that runs out while the business sends a new one to the same
// creator, and the creator answers it at that moment. The answering call's
// transaction starts before the expiry (it finds the offer open and holds its
// row); the send's starts after it (so its lapse step wants that same row, and
// it has already locked the business's user row, which the answer's inserts
// need). Without `skip locked` those two wait on each other and Postgres aborts
// one; with it the send passes over the held row. Whatever the order, nothing
// may deadlock, at most one hire may exist and at most one offer may be pending.
async function answerVsSendAtExpiry(c) {
  const winners = [];
  let deadlocks = 0;
  for (let round = 1; round <= 12; round++) {
    const answerIsAccept = round % 2 === 1;
    const r = await rehireOffer({
      expiresSql: "now() + interval '2500 milliseconds'",
    });
    // The send's transaction is restarted once the offer's time has passed.
    const afterExpiry = `select pg_sleep(greatest(0, extract(epoch from
      (select expires_at - clock_timestamp() from public.rehire_offers where id = ${lit(r.offer)})) + 0.05));
commit; begin;
${as.user(r.business)}`;
    // A short delay on the answer lets the send reach the business's row first
    // in some rounds, so both orders are exercised.
    const answer = {
      who: as.user(r.creator),
      call: answerIsAccept ? acceptOfferCall(r) : declineOfferCall(r),
      delayMs: [0, 1, 2, 3, 4, 6][Math.floor((round - 1) / 2)],
    };
    const send = { who: afterExpiry, call: sendOfferCall(r) };
    const [a, b] = await racePair(answer, send, round % 4 >= 2);
    for (const o of [a, b]) if (/deadlock/i.test(o)) deadlocks++;
    const f = await rehireFacts(r);
    const allowed = ["offer_closed", "open_offer_exists"];
    c.ok(
      `round ${round}: only expected refusals`,
      [a, b].every((o) => isOk(o) || allowed.includes(o.replace("error:", ""))),
      `${a} / ${b}`,
    );
    c.ok(
      `round ${round}: at most one pending offer`,
      f.pending <= 1,
      `${f.pending}`,
    );
    c.ok(`round ${round}: at most one hire`, f.hires <= 1, `${f.hires}`);
    c.eq(
      `round ${round}: a hire exists only if the offer was accepted`,
      f.hires,
      f.status === "accepted" ? 1 : 0,
    );
    if (answerIsAccept) {
      c.eq(
        `round ${round}: accept result matches the offer`,
        isOk(a),
        f.status === "accepted",
      );
    }
    winners.push(`${f.status}/${isOk(b) ? "sent" : "not sent"}`);
  }
  c.eq("no call was aborted by a deadlock", deadlocks, 0);
  c.facts.push(`outcomes by round (offer / new offer): ${winners.join(", ")}`);
  return `12 rounds, ${deadlocks} deadlocks`;
}

// 53-56 -------------------------------------------------------------------------------------------
//
// Approval before posting (20261222100010-100200). A draft is a record beside the
// hire: nothing here may change an engagement's status, escrow or wallets, so the
// checks are about the draft's one outcome, the notices (one per person per
// outcome) and, where a hire ends, that no money moves twice. Every call is held
// open for 200 ms first (as scenario 47 does), because these functions finish in a
// few milliseconds, which is shorter than the spread of the starts.

const held = (expr) => `case when pg_sleep(0.2)::text = '' then (${expr})::text end`;
const approveCall = (draft) => held(`public.approve_post_draft(${lit(draft)})`);
const changesCall = (draft) =>
  held(
    `public.request_draft_changes(${lit(draft)}, array['The caption must name the brand'])`,
  );
const jobCall = held("public.run_draft_deadlines()");
const jobCounts = (o) => (isOk(o) ? JSON.parse(o) : { failed: -1, auto_approved: -1, reminded: -1 });

// The call's transaction is restarted once the draft's review date has passed:
// it sleeps to that moment first, so its now() is later than review_by while a
// call that was not restarted still has a now() before it.
const afterReviewBy = (draft, who) => `select pg_sleep(greatest(0, extract(epoch from
  (select review_by - clock_timestamp() from public.post_drafts where id = ${lit(draft)})) + 0.05));
commit; begin;
${who}`;

// What each person is told, by kind and person, for the outcomes below.
const noticeFor = (kind) => ({
  submitted: { "draft_submitted/business": 1 },
  approved: { "draft_approved/creator": 1 },
  changes: { "draft_changes_requested/creator": 1 },
  auto: { "draft_auto_approved/business": 1, "draft_auto_approved/creator": 1 },
}[kind]);
const notices = (...kinds) => sortKeys(Object.assign({}, ...kinds.map(noticeFor)));

// [answer's delay, other call's delay] in ms, by round. The answer is the slower
// path to the lock (it reads before it locks), so the other call is the one held
// back, by more each round, to reach both orders.
const lateByPairs = [
  [0, 0],
  [0, 4],
  [0, 8],
  [0, 12],
  [0, 16],
  [0, 20],
  [0, 26],
  [0, 32],
];

// 53. The business answers a draft at the instant its review date passes while
// the daily job approves it. Rounds alternate approving and sending back, and
// whether the answer's transaction began before the date (the answer sees the
// draft as still open) or after (the answer finds it lapsed). Exactly one
// decision, one notice per person for it, and never an answer and an approval
// by silence together.
async function answerVsDeadlineJob(c) {
  const orders = [];
  let deadlocks = 0;
  for (let round = 1; round <= 8; round++) {
    const sendsBack = round % 4 >= 3 || round % 4 === 0;
    const restartAnswer = round % 2 === 0;
    const hire = await draftHire(PRICE);
    const draft = await sendDraft(hire);
    await setReviewBy(draft, "now() + interval '2500 milliseconds'");
    const [lateAnswer, lateJob] = lateByPairs[round - 1];
    const answerWho = restartAnswer
      ? afterReviewBy(draft, as.user(hire.business))
      : as.user(hire.business);
    const [answer, job] = await racePair(
      {
        who: answerWho,
        call: sendsBack ? changesCall(draft) : approveCall(draft),
        delayMs: lateAnswer,
      },
      {
        who: afterReviewBy(draft, as.service),
        call: jobCall,
        delayMs: lateJob,
      },
      round % 4 >= 2,
    );
    for (const o of [answer, job]) if (/deadlock/i.test(o)) deadlocks++;
    const f = await draftFacts(hire);
    const j = jobCounts(job);
    const label = `round ${round} (${sendsBack ? "send back" : "approve"}, ${restartAnswer ? "answer after the date" : "answer before the date"})`;
    c.facts.push(`${label}: answer ${answer}, job ${job}`);
    const decided = sendsBack ? "changes_requested" : "approved";
    c.eq(`${label}: the job reports no failure`, j.failed, 0);
    c.eq(`${label}: one draft, none left waiting`, [f.drafts.length, f.pending], [1, 0]);
    if (answer === decided) {
      orders.push("business answer");
      c.eq(
        `${label}: the business's answer stands`,
        [f.drafts[0].status, f.drafts[0].by_business, f.drafts[0].has_reasons],
        [decided, true, sendsBack],
      );
      c.eq(`${label}: the job approved nothing`, j.auto_approved, 0);
      c.eq(
        `${label}: notices`,
        f.notices,
        notices("submitted", sendsBack ? "changes" : "approved"),
      );
    } else {
      // Silence won: the job did it, or the answer found the draft lapsed and
      // did it for them, or the answer found the job had.
      orders.push("silence");
      c.ok(
        `${label}: the answer was the lapse or a refusal`,
        answer === "auto_approved" || answer === "error:draft_decided",
        answer,
      );
      c.eq(
        `${label}: approved by silence, nobody recorded`,
        [f.drafts[0].status, f.drafts[0].by_business, f.drafts[0].has_reasons],
        ["auto_approved", false, false],
      );
      c.eq(
        `${label}: the lapse was written once, by the answer or by the job`,
        j.auto_approved + (answer === "auto_approved" ? 1 : 0),
        1,
      );
      c.eq(`${label}: notices`, f.notices, notices("submitted", "auto"));
    }
    const h = await hireFacts(hire);
    c.eq(
      `${label}: the hire and its money are untouched`,
      [h.status, h.escrow, h.settlements],
      ["in_progress", -PRICE, 0],
    );
  }
  c.eq("no call was aborted by a deadlock", deadlocks, 0);
  c.winners("business answer vs silence", orders);
  return `${fmt(tally(orders))}, ${deadlocks} deadlocks`;
}

// 54. The business answers the waiting draft while the creator sends another.
// A draft waiting (or approved) blocks a second one, so after an approval the
// second is always refused; after a send-back it is accepted, and the order
// decides it. Never two drafts waiting, never a draft after an approval.
async function answerVsSecondDraft(c) {
  const orders = [];
  let deadlocks = 0;
  for (let round = 1; round <= 8; round++) {
    const sendsBack = round % 2 === 0;
    const hire = await draftHire(PRICE);
    const draft = await sendDraft(hire);
    const [lateAnswer, lateSend] = lateByPairs[round - 1];
    const [answer, second] = await racePair(
      {
        who: as.user(hire.business),
        call: sendsBack ? changesCall(draft) : approveCall(draft),
        delayMs: lateAnswer,
      },
      {
        who: as.user(hire.creator),
        call: held(submitDraftCall(hire)),
        delayMs: lateSend,
      },
      round % 4 >= 2,
    );
    for (const o of [answer, second]) if (/deadlock/i.test(o)) deadlocks++;
    const f = await draftFacts(hire);
    const label = `round ${round} (${sendsBack ? "send back" : "approve"})`;
    c.eq(
      `${label}: the answer went through`,
      answer,
      sendsBack ? "changes_requested" : "approved",
    );
    c.ok(`${label}: never two drafts waiting`, f.pending <= 1, `${f.pending}`);
    if (!sendsBack) {
      // Approved first: the second is refused as already approved. Sent first:
      // the first was still waiting, so the second is refused as pending, then approved.
      orders.push(second === "error:draft_already_approved" ? "approve first" : "send first");
      c.ok(
        `${label}: the second draft is refused`,
        second === "error:draft_already_approved" || second === "error:draft_pending",
        second,
      );
      c.eq(
        `${label}: one approved draft and nothing after it`,
        f.drafts.map((d) => d.status),
        ["approved"],
      );
      c.eq(`${label}: notices`, f.notices, notices("submitted", "approved"));
    } else if (isOk(second)) {
      orders.push("send back first");
      c.eq(
        `${label}: the first sent back, the second waiting`,
        f.drafts.map((d) => [d.round, d.status]),
        [[1, "changes_requested"], [2, "pending_review"]],
      );
      c.eq(`${label}: one waiting`, f.pending, 1);
    } else {
      orders.push("send first");
      c.eq(`${label}: refused while the first waited`, second, "error:draft_pending");
      c.eq(
        `${label}: only the sent-back draft`,
        f.drafts.map((d) => [d.round, d.status]),
        [[1, "changes_requested"]],
      );
    }
    c.eq(`${label}: nothing approved twice`, f.approved <= 1, true);
  }
  c.eq("no call was aborted by a deadlock", deadlocks, 0);
  c.winners("answer vs second draft", orders);
  return `${fmt(tally(orders))}, ${deadlocks} deadlocks`;
}

// 55. The business answers a draft while the creator withdraws from the hire.
// The withdrawal settles the hire as creator at fault once, whichever is first.
// An answer that came first stands; one that came second is refused and its
// draft reads closed, is never approved by silence afterwards, and tells nobody.
// The withdrawal is the slower path to the lock, so the answer is held back in
// some rounds and the withdrawal in others.
const withdrawPairs = [[0, 0], [0, 3], [4, 0], [0, 6], [8, 0], [0, 9], [14, 0], [0, 12]];

async function answerVsWithdraw(c) {
  // What a withdrawal settles to with no draft anywhere near it.
  const control = await startedHire(PRICE);
  await must(as.user(control.creator), `public.withdraw_from_engagement(${lit(control.id)})`);
  const expected = await hireFacts(control);
  c.eq(
    "control: a withdrawal refunds the business once",
    [expected.status, expected.escrow, expected.settlements],
    ["refunded", 0, 1],
  );

  const orders = [];
  let deadlocks = 0;
  for (let round = 1; round <= 8; round++) {
    const sendsBack = round % 2 === 0;
    const hire = await draftHire(PRICE);
    const draft = await sendDraft(hire);
    const [lateAnswer, lateWithdraw] = withdrawPairs[round - 1];
    const [answer, withdraw] = await racePair(
      {
        who: as.user(hire.business),
        call: sendsBack ? changesCall(draft) : approveCall(draft),
        delayMs: lateAnswer,
      },
      {
        who: as.user(hire.creator),
        call: held(`public.withdraw_from_engagement(${lit(hire.id)})`),
        delayMs: lateWithdraw,
      },
      round % 4 >= 2,
    );
    for (const o of [answer, withdraw]) if (/deadlock/i.test(o)) deadlocks++;
    const label = `round ${round} (${sendsBack ? "send back" : "approve"})`;
    const decided = sendsBack ? "changes_requested" : "approved";
    c.eq(`${label}: the withdrawal went through`, withdraw, "ok");
    const h = await hireFacts(hire);
    c.eq(
      `${label}: the hire ended once, the business refunded`,
      [h.status, h.settle_outcome, h.escrow, h.settlements, h.creator_fee_lines],
      ["refunded", "refund_creator_fault", 0, 1, 0],
    );
    c.eq(
      `${label}: wallets as a withdrawal with no draft`,
      [h.business_wallet, h.creator_wallet],
      [expected.business_wallet, expected.creator_wallet],
    );
    const f = await draftFacts(hire);
    const read = JSON.parse(
      await must(as.user(hire.business), `public.hire_post_drafts(${lit(hire.id)})`),
    );
    if (answer === decided) {
      orders.push("answer first");
      c.eq(
        `${label}: the answer stands`,
        [f.drafts[0].status, f.drafts[0].by_business],
        [decided, true],
      );
      c.eq(
        `${label}: reads as answered`,
        read.drafts.map((d) => d.effective_status),
        [decided],
      );
      c.eq(`${label}: notices`, f.notices, notices("submitted", sendsBack ? "changes" : "approved"));
    } else {
      orders.push("withdraw first");
      c.eq(`${label}: the answer was refused`, answer, "error:engagement_locked");
      c.eq(
        `${label}: the draft is still waiting in the table, and reads closed`,
        [f.drafts.map((d) => d.status), read.drafts.map((d) => d.effective_status)],
        [["pending_review"], ["closed"]],
      );
      c.eq(`${label}: only the sending notice exists`, f.notices, notices("submitted"));
    }
    // Past its date, a draft on an ended hire is still not approved, by the job
    // or by the creator's apply call, and nobody is told.
    await setReviewBy(draft, "now() - interval '1 minute'");
    const [job, apply] = await Promise.all([
      attempt(as.service, jobCall),
      attempt(as.user(hire.creator), `public.apply_draft_deadline(${lit(hire.id)})::text`),
    ]);
    c.eq(`${label}: the job reports no failure`, jobCounts(job).failed, 0);
    c.eq(`${label}: applying the date on an ended hire answers false`, apply, "false");
    const after = await draftFacts(hire);
    c.eq(`${label}: nothing changed after the date`, [after.drafts, after.notices], [f.drafts, f.notices]);
  }
  c.eq("no call was aborted by a deadlock", deadlocks, 0);
  c.winners("answer vs withdraw", orders);
  return `${fmt(tally(orders))}, ${deadlocks} deadlocks`;
}

// 56. The daily job twice at once. Two drafts past their date are approved once
// each (one notice per person), one draft with a day left is reminded once, and a
// third run finds nothing to do. The counts are checked against what was due in
// the whole database just before, so other people's drafts cannot skew them.
async function deadlineJobTwice(c) {
  const dueNow = `select json_build_object(
    'overdue', (select count(*) from public.post_drafts p join public.engagements g on g.id = p.engagement_id
                 where p.status = 'pending_review' and g.status = 'in_progress' and g.settled_at is null
                   and p.review_by <= now()),
    'remind', (select count(*) from public.post_drafts p join public.engagements g on g.id = p.engagement_id
                where p.status = 'pending_review' and g.status = 'in_progress' and g.settled_at is null
                  and p.reminded_at is null and p.review_by > now() and p.review_by <= now() + interval '2 days'))`;
  let deadlocks = 0;
  for (let round = 1; round <= 4; round++) {
    const lapsed = [await draftHire(PRICE), await draftHire(PRICE)];
    const reminded = await draftHire(PRICE);
    for (const hire of [...lapsed, reminded]) {
      const draft = await sendDraft(hire);
      await setReviewBy(
        draft,
        hire === reminded ? "now() + interval '1 day'" : "now() - interval '1 minute'",
      );
    }
    const before = await json(dueNow);
    const [a, b] = await race([
      { who: as.service, call: jobCall },
      { who: as.service, call: jobCall },
    ]);
    for (const o of [a, b]) if (/deadlock/i.test(o)) deadlocks++;
    const [ja, jb] = [jobCounts(a), jobCounts(b)];
    const label = `round ${round}`;
    c.eq(`${label}: neither run failed a draft`, [ja.failed, jb.failed], [0, 0]);
    c.eq(
      `${label}: each lapsed draft approved once between the two runs`,
      ja.auto_approved + jb.auto_approved,
      Number(before.overdue),
    );
    c.eq(
      `${label}: each reminder sent once between the two runs`,
      ja.reminded + jb.reminded,
      Number(before.remind),
    );
    for (const hire of lapsed) {
      const f = await draftFacts(hire);
      c.eq(
        `${label}: a lapsed draft, one decision, one notice per person`,
        [f.drafts.map((d) => [d.status, d.by_business]), f.notices],
        [[["auto_approved", false]], notices("submitted", "auto")],
      );
    }
    const f = await draftFacts(reminded);
    c.eq(
      `${label}: the draft with a day left was reminded once and is still waiting`,
      [f.drafts.map((d) => [d.status, d.reminded]), f.notices],
      [[["pending_review", true]], sortKeys({ ...notices("submitted"), "draft_reminder/business": 1 })],
    );
    // Safe to run again: nothing left to do.
    const again = jobCounts(await must(as.service, jobCall));
    c.eq(`${label}: a third run does nothing`, [again.auto_approved, again.reminded, again.failed], [0, 0, 0]);
  }
  c.eq("no call was aborted by a deadlock", deadlocks, 0);
  return `4 rounds, ${deadlocks} deadlocks`;
}

const scenarios = [
  ["1 same event key ×5", sameEventKey],
  ["2 same reference, 5 event keys", differentEventKeys],
  ["3 payment vs lapse", paymentVsLapse],
  ["4 payment vs business cancel", paymentVsCancel],
  ["5 superseded payments", supersededPayments],
  ["6 settlement races", settlementRaces],
  ["7 start vs cancel", startVsCancel],
  ["8 payout request race", payoutRequestRace],
  ["9 payout approval race", payoutApprovalRace],
  ["10 transfer finish race", finishRace],
  ["11 unknown reference, bad amounts", badReports],
  ["12 wallet spend race", walletSpendRace],
  ["13 settle vs cancel and start", settleVsCancel],
  ["14 concurrent start_payment", concurrentStartPayment],
  ["15 payout request vs failed transfer", requestVsFailedTransfer],
  ["16 accept vs auto-release", acceptVsAutoRelease],
  ["17 deny vs auto-release", denyVsAutoRelease],
  ["18 decide dispute vs accept", decideVsAcceptOnDispute],
  ["19 double submit", doubleSubmit],
  ["20 withdraw vs accept", withdrawVsAccept],
  ["21 decide dispute vs withdraw dispute", decideVsWithdrawDispute],
  ["22 two claims at once", twoClaimsAtOnce],
  ["23 two clicks at the cap", twoClicksAtTheCap],
  ["24 click vs hire ending", clickVsHireEnding],
  ["25 settle job twice at once", settleJobTwice],
  ["26 settle job vs open dispute", settleJobVsOpenDispute],
  ["27 settle job vs decide dispute", settleJobVsDecide],
  ["28 click vs settlement", clickVsSettlement],
  ["29 approve vs rate change", approveVsRateChange],
  ["30 approve twice at once", approveTwiceAtOnce],
  ["31 Hype paid, same event key ×5", hypeSameEventKey],
  ["32 Hype paid, 5 event keys", hypeDifferentEventKeys],
  ["33 clear job vs payout request", hypeClearVsPayout],
  ["34 release early vs clear job", hypeReleaseVsClear],
  ["35 reversal vs clear job", hypeReverseVsClear],
  ["36 pay debt vs clear job", hypePayDebtVsClear],
  ["37 accept a rate request twice at once", acceptTwice],
  ["38 accept vs withdraw", acceptVsWithdraw],
  ["39 accept vs the daily lapse", acceptVsLapse],
  ["40 send twice at once", sendTwiceAtOnce],
  ["41 reverse a paid payout twice at once", reverseTwice],
  ["42 pay a business wallet out twice at once", payOutTwice],
  ["43 pay a business wallet out vs paying a hire from it", payOutVsSpend],
  ["44 one batch confirmed five times at once", batchConfirmedManyTimes],
  ["45 batch confirmation vs paying one hire alone", batchVsSinglePayment],
  ["46 two overlapping batches at once", overlappingBatches],
  ["47 ten clicks from one network at once", clicksFromOneNetwork],
  ["48 accept a rehire offer five times at once", acceptOfferFiveTimes],
  ["49 accept a rehire offer vs withdraw", acceptOfferVsWithdraw],
  ["50 accept a rehire offer vs the daily lapse", acceptOfferVsLapse],
  ["51 send a rehire offer twice at once", sendOfferTwiceAtOnce],
  ["52 answer an offer vs send at its expiry", answerVsSendAtExpiry],
  ["53 answer a draft vs the deadline job", answerVsDeadlineJob],
  ["54 answer a draft vs a second draft", answerVsSecondDraft],
  ["55 answer a draft vs withdraw", answerVsWithdraw],
  ["56 the deadline job twice at once", deadlineJobTwice],
];

async function runOnce(scenario) {
  resetOverlap();
  const c = checker();
  let counts = "";
  try {
    counts = await scenario(c);
  } catch (error) {
    c.failures.push(`stopped: ${error.message}`);
  }
  return { c, counts, stats: { ...overlap } };
}

console.log(`money race, run ${RUN}`);
let failed = 0;
let ran = 0;
const overall = { races: 0, spreadMs: 0, marginMs: Infinity };
// RACE_ONLY=52,48 runs just those scenarios (by their number).
const only = process.env.RACE_ONLY?.split(",").map((n) => n.trim());
for (const [name, scenario] of scenarios) {
  if (only && !only.includes(name.split(" ")[0])) continue;
  ran++;
  let { c, counts, stats } = await runOnce(scenario);
  // A race where some call finished before another started proves nothing.
  // That can be a scheduler hiccup, so the scenario (fresh fixtures) runs once more.
  let rerun = "";
  if (c.failures.length === 0 && stats.misses > 0) {
    rerun = `rerun once: calls did not overlap in ${stats.misses} of ${stats.races} races`;
    ({ c, counts, stats } = await runOnce(scenario));
  }
  if (stats.misses > 0) {
    c.failures.push(
      `calls did not overlap in ${stats.misses} of ${stats.races} races${rerun ? ", on the rerun too" : ""}`,
    );
  }
  try {
    for (const problem of await invariants())
      c.failures.push(`invariant: ${problem}`);
    c.facts.push("invariants hold");
  } catch (error) {
    c.failures.push(`invariants not checked: ${error.message}`);
  }

  const pass = c.failures.length === 0;
  if (!pass) failed++;
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}  ${counts}`);
  for (const line of pass ? c.facts : c.failures)
    console.log(`      ${pass ? "-" : "!"} ${line}`);
  for (const line of c.warnings) console.log(`      ~ warning: ${line}`);
  if (rerun) console.log(`      ~ ${rerun}`);
  if (stats.races > 0) {
    console.log(
      `      ~ overlap: ${stats.races} races, starts within ${stats.spreadMs.toFixed(1)} ms, ` +
        `all calls running together for at least ${stats.marginMs.toFixed(1)} ms`,
    );
    overall.races += stats.races;
    overall.spreadMs = Math.max(overall.spreadMs, stats.spreadMs);
    overall.marginMs = Math.min(overall.marginMs, stats.marginMs);
  }
}

let totals = "not read";
try {
  totals = await run("select public.ledger_totals();");
} catch (error) {
  totals = `not read (${error.message})`;
}
console.log(`\n${ran - failed}/${ran} scenarios PASS  ledger_totals ${totals}`);
console.log(
  `${overall.races} races; starts within ${overall.spreadMs.toFixed(1)} ms; ` +
    `shortest time all of a race's calls were running together: ${overall.marginMs.toFixed(1)} ms ` +
    "(includes one client round trip of measuring).",
);
// A dev server with a real Resend key would otherwise try to email these
// fake addresses. Notifications are not append-only, so clearing is allowed.
try {
  await run(
    "update public.notifications n set email_due_at = null from public.users u " +
      "where u.id = n.user_id and u.email like '%@race.pitchype.test' and n.emailed_at is null;",
  );
} catch (error) {
  console.log(
    `Could not clear the email queue for race people: ${error.message}`,
  );
}
console.log(
  "Note: the ledger is append-only, so this run's rows (people @race.pitchype.test) stay in the local database.",
);
process.exit(failed ? 1 : 0);
