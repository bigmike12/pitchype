// Helpers for scripts/money-race.mjs: psql sessions inside the local Supabase
// database container, a start barrier that makes calls overlap, fixtures,
// and the ledger facts and invariants the scenarios assert. Development only.

import { spawn } from "node:child_process";
import { randomInt, randomUUID } from "node:crypto";

const CONTAINER = process.env.RACE_DB_CONTAINER ?? "supabase_db_pitchype";
const DOMAIN = "race.pitchype.test";

// A short id per run, in every email and event key, so reruns never collide.
export const RUN = randomUUID().slice(0, 8);

// psql -----------------------------------------------------------------------------------------------

// Database-side bounds for every session: a call stuck on a lock fails with
// Postgres's own message instead of hanging the run.
const PGOPTIONS = "-c statement_timeout=30s -c lock_timeout=20s";
// Client-side bound, above both, in case the session never reports back.
const KILL_AFTER_MS = 45_000;

// Every call is its own `docker exec … psql`, so its own Postgres backend:
// separate sessions and transactions, which is the point of this script.
function psql(text) {
  return new Promise((resolve) => {
    const child = spawn("docker", [
      "exec",
      "-i",
      "-e",
      `PGOPTIONS=${PGOPTIONS}`,
      CONTAINER,
      "psql",
      "-X",
      "-q",
      "-At",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "postgres",
      "-d",
      "postgres",
    ]);
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve({
        code: -2,
        stdout,
        stderr: `ERROR:  timeout: psql did not finish within ${KILL_AFTER_MS / 1000} s`,
      });
    }, KILL_AFTER_MS);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: `ERROR:  ${error.message}` });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    child.stdin.end(text);
  });
}

function errorOf(stderr) {
  const match = stderr.match(/ERROR:\s+(.+)/);
  return match ? match[1].trim() : stderr.trim() || "unknown error";
}

export function lit(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

// Runs setup or check SQL as postgres; any error stops the scenario.
export async function run(text) {
  const result = await psql(text);
  if (result.code !== 0)
    throw new Error(`SQL failed: ${errorOf(result.stderr)}`);
  return result.stdout.trim();
}

// One JSON value from a select that returns a single json column.
export async function json(select) {
  return JSON.parse(await run(`select coalesce((${select})::text, 'null');`));
}

// Who a session acts as. The money functions read the signed-in person from
// the JWT claims (current_user_id() maps auth.uid() through users.auth_user_id).
export const as = {
  postgres: "",
  service: "set local role service_role;",
  user: (person) =>
    `set local role authenticated; set local request.jwt.claims = ${lit(
      JSON.stringify({ sub: person.auth, role: "authenticated" }),
    )};`,
};

// The SQL for one call in its own transaction. `gate` is an optional statement
// run inside the transaction just before the call (the barrier). The result
// is the call's value as text ('ok' for void), or `error:<message>`.
// STARTED and ENDED are clock_timestamp() just before the call and just after
// it (before commit, or after the rollback of a refused call), so race() can
// check every call started before any finished.
const now = `(extract(epoch from clock_timestamp()) * 1000)::text`;
function callText(who, expr, gate = "", delayMs = 0) {
  return `begin;
${who}
${gate}
${delayMs > 0 ? `select pg_sleep(${delayMs / 1000});` : ""}
select ${now} as race_started \\gset
\\echo STARTED :race_started
\\set ON_ERROR_STOP 0
select coalesce(nullif((${expr})::text, ''), 'ok') as race_result \\gset
\\if :ERROR
\\echo REFUSED :LAST_ERROR_MESSAGE
rollback;
\\endif
\\set ON_ERROR_STOP 1
select ${now} as race_ended \\gset
\\echo ENDED :race_ended
\\if :{?race_result}
commit;
\\echo RESULT :race_result
\\endif
`;
}

function outcomeOf(result) {
  const refused = result.stdout.match(/^REFUSED (.*)$/m);
  if (refused) return `error:${refused[1].trim()}`;
  if (result.code !== 0) return `error:${errorOf(result.stderr)}`;
  const line = result.stdout.match(/^RESULT (.*)$/m);
  return line ? line[1] : "error:no result";
}

function timing(result, label) {
  const value = Number(
    result.stdout.match(new RegExp(`^${label} (\\S+)$`, "m"))?.[1],
  );
  return Number.isNaN(value) ? null : value;
}

// One call, alone. Returns the outcome string.
export async function attempt(who, expr) {
  return outcomeOf(await psql(callText(who, expr)));
}

// One call that must succeed (fixture setup).
export async function must(who, expr) {
  const outcome = await attempt(who, expr);
  if (outcome.startsWith("error:"))
    throw new Error(`setup call failed: ${expr}: ${outcome}`);
  return outcome;
}

// The start barrier ---------------------------------------------------------------------------------
//
// Spawning `docker exec` takes 100–300 ms per process, far longer than the
// money functions run, so calls launched "at once" would really run one after
// another. To make them overlap:
//   1. A coordinator session takes an exclusive transaction-level advisory
//      lock on a random key, then loops until it sees `calls.length` waiters
//      on that key in pg_locks.
//   2. Once the lock is confirmed held, every worker session starts: it opens
//      its transaction, sets its role, and asks for the same key in SHARED
//      mode, so it blocks behind the coordinator.
//   3. The coordinator's transaction ends, releasing the key. Shared requests
//      do not conflict with each other, so Postgres grants all waiters in the
//      same instant, and each worker sends its money call immediately (its
//      snapshot is taken after the barrier, so nothing it reads is stale).
// From there the calls contend on the real row locks inside the functions.
export async function race(calls) {
  const key = randomInt(1, 2 ** 31 - 1);
  const onKey = `locktype = 'advisory' and classid = 0 and objid = ${key}::oid
    and database = (select oid from pg_database where datname = current_database())`;
  const coordinator = psql(`do $$
declare
  deadline timestamptz := clock_timestamp() + interval '20 seconds';
begin
  perform pg_advisory_xact_lock(${key});
  while (select count(*) from pg_locks where ${onKey} and not granted) < ${calls.length} loop
    if clock_timestamp() > deadline then
      raise exception 'barrier_timeout';
    end if;
    perform pg_sleep(0.005);
  end loop;
end
$$;`);

  // Workers may not start before the coordinator holds the key, or the
  // first ones would slip through ungated.
  for (let i = 0; ; i++) {
    if (
      (await run(
        `select exists (select 1 from pg_locks where ${onKey} and granted);`,
      )) === "t"
    )
      break;
    if (i >= 100)
      throw new Error("barrier: the coordinator never took the lock");
  }

  const gate = `select pg_advisory_xact_lock_shared(${key}) \\gset`;
  const workers = calls.map((c) =>
    psql(callText(c.who, c.call, gate, c.delayMs)),
  );
  const [held, ...results] = await Promise.all([coordinator, ...workers]);
  const outcomes = results.map(outcomeOf);
  if (held.code !== 0) throw new Error(`barrier: ${errorOf(held.stderr)}`);

  // Proof the calls overlapped: every call started before any call finished.
  const starts = results.map((r) => timing(r, "STARTED"));
  const ends = results.map((r) => timing(r, "ENDED"));
  if ([...starts, ...ends].includes(null)) {
    throw new Error(
      `race: a call did not report its timings (outcomes ${outcomes.join(", ")})`,
    );
  }
  const spread = Math.max(...starts) - Math.min(...starts);
  const margin = Math.min(...ends) - Math.max(...starts);
  overlap.races++;
  overlap.spreadMs = Math.max(overlap.spreadMs, spread);
  overlap.marginMs = Math.min(overlap.marginMs, margin);
  if (margin <= 0) overlap.misses++;
  return outcomes;
}

// Per scenario: how many races ran, the widest gap between the first and last
// call starting, the smallest time all calls were running together, and how
// many races had no such time. The runner resets it for each scenario.
export const overlap = {};
export function resetOverlap() {
  Object.assign(overlap, {
    races: 0,
    spreadMs: 0,
    marginMs: Infinity,
    misses: 0,
  });
}
resetOverlap();

// Two competing calls; `flip` launches them in the other order, so repeated
// rounds exercise both interleavings. Results come back in the given order.
export async function racePair(a, b, flip) {
  if (!flip) return race([a, b]);
  const [rb, ra] = await race([b, a]);
  return [ra, rb];
}

// A call may carry `delayMs`: it then sleeps after the barrier and before its
// start time is taken, so the call that is usually first to a lock can be made
// to arrive second. The start time is taken after the sleep, so the overlap
// check measures real work: a delayed call that only starts once the other has
// finished fails the "calls did not overlap" check instead of passing it.
export function times(n, make) {
  return Array.from({ length: n }, (_, i) => make(i));
}

// Fixtures ------------------------------------------------------------------------------------------
//
// Same shape as the pgTAP tests: app users with an auth_user_id, a business
// profile, an open campaign, an approved application and an awaiting_payment
// engagement due in 48 hours. Each hire gets its own business, so wallet
// money from one hire never changes how another is paid.

export function newPerson(role, tag) {
  return {
    id: randomUUID(),
    auth: randomUUID(),
    role,
    email: `${tag}-${RUN}-${randomUUID().slice(0, 8)}@${DOMAIN}`,
  };
}

export function userRow(p) {
  return `(${lit(p.id)}, ${lit(p.auth)}, ${lit(p.email)}, ${lit(p.role)})`;
}

// A verified identity (and, for creators, a clear screening) so the identity
// gates do not stand in the way of scenarios about money. Direct inserts, as
// the pgTAP fixtures do; the identity scenarios use the real functions.
export function verifiedSql(p) {
  const kind = p.role === "influencer" ? "creator_nin" : "owner_nin";
  const screening =
    p.role === "influencer"
      ? `
insert into public.screenings (user_id, subject, trigger, status)
values (${lit(p.id)}, 'person', 'admin', 'clear');`
      : "";
  return `
insert into public.identity_checks (user_id, kind, status, reference, legal_name_entered,
                                    legal_name_on_record, id_last3, id_fingerprint, counted, decided_at)
values (${lit(p.id)}, ${lit(kind)}, 'verified', ${lit(`pit_id_race_${p.id.replaceAll("-", "")}`)},
        'Race Tester', 'RACE TESTER', '000', ${lit(`v1:race-${p.id}`)}, true, now());${screening}`;
}

export async function newAdmin() {
  const admin = newPerson("admin", "admin");
  await run(
    `insert into public.users (id, auth_user_id, email, role) values ${userRow(admin)};`,
  );
  return admin;
}

// `sameBusinessAs` (another hire) puts this hire on that hire's business and
// campaign, for the scenarios about one business's wallet.
export async function newHire(price, sameBusinessAs = null) {
  const business = sameBusinessAs?.business ?? newPerson("business", "biz");
  const creator = newPerson("influencer", "creator");
  const campaign = sameBusinessAs?.campaign ?? randomUUID();
  const application = randomUUID();
  const id = randomUUID();
  const businessSql = sameBusinessAs
    ? ""
    : `
insert into public.users (id, auth_user_id, email, role) values ${userRow(business)};${verifiedSql(business)}
insert into public.business_profiles (user_id, business_name, contact_name, state, city)
values (${lit(business.id)}, 'Race Test Business', 'Race Tester', 'Lagos', 'Ikeja');
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at)
values (${lit(campaign)}, ${lit(business.id)}, 'open', 'Money race test',
        'A brief that is long enough for the checks.', 500000, 10,
        public.lagos_today() + 10, public.lagos_today() + 20, now(), now());`;
  await run(`${businessSql}
insert into public.users (id, auth_user_id, email, role) values ${userRow(creator)};${verifiedSql(creator)}
insert into public.applications (id, campaign_id, creator_id, status)
values (${lit(application)}, ${lit(campaign)}, ${lit(creator.id)}, 'approved');
insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by)
values (${lit(id)}, ${lit(application)}, ${lit(campaign)}, ${lit(business.id)}, ${lit(creator.id)},
        ${price}, now() + interval '48 hours');`);
  return { id, price, business, creator, campaign };
}

// A started per-click hire with its tracked link: ₦50 a click, a ₦5,000
// budget, so the cap is 100 clicks. `billable` clicks are already counted
// (the counters only; no rows), so a race can start one click below the cap.
export async function startedClickHire(billable = 0) {
  const hire = await newHire(500000);
  // The terms are locked once a campaign is live, so set them as a draft.
  await run(`
update public.campaigns set status = 'draft' where id = ${lit(hire.campaign)};
update public.campaigns set payment_model = 'per_click', cpc_kobo = 5000, niches = '{fashion}',
       destination_url = 'https://shop.example.com/race'
 where id = ${lit(hire.campaign)};
update public.campaigns set status = 'open', content_style = 'storytelling' where id = ${lit(hire.campaign)};
-- The hire was made before the campaign became per-click, so it was stored
-- without a rate; a real hire is stamped with its rate when it is approved.
update public.engagements set cpc_kobo = 5000 where id = ${lit(hire.id)};`);
  await fund(hire);
  await must(as.user(hire.creator), `public.start_engagement(${lit(hire.id)})`);
  hire.code = await run(
    `select code from public.tracked_links where engagement_id = ${lit(hire.id)};`,
  );
  if (billable > 0) {
    await run(`update public.tracked_links set billable_clicks = ${billable}, total_hits = ${billable}
                where engagement_id = ${lit(hire.id)};`);
  }
  return hire;
}

// A live per-click campaign (₦50 a click, ₦5,000 per creator) with one
// undecided application, for the approval and rate-change races.
export async function rateApplication() {
  const business = newPerson("business", "biz");
  const creator = newPerson("influencer", "creator");
  const campaign = randomUUID();
  const application = randomUUID();
  await run(`
insert into public.users (id, auth_user_id, email, role) values ${userRow(business)}, ${userRow(creator)};
insert into public.business_profiles (user_id, business_name, contact_name, state, city)
values (${lit(business.id)}, 'Race Test Business', 'Race Tester', 'Lagos', 'Ikeja');
insert into public.campaigns (id, business_id, status, title, brief, payment_model, cpc_kobo, price_kobo,
                              destination_url, places, applications_close_on, deliver_by,
                              published_at, submitted_at, approved_at)
values (${lit(campaign)}, ${lit(business.id)}, 'open', 'Money race rate test',
        'A brief that is long enough for the checks.', 'per_click', 5000, 500000,
        'https://shop.example.com/race', 10, public.lagos_today() + 10, public.lagos_today() + 20,
        now(), now(), now());
insert into public.applications (id, campaign_id, creator_id, status)
values (${lit(application)}, ${lit(campaign)}, ${lit(creator.id)}, 'submitted');`);
  return { application, business, creator, campaign };
}

// A brand and a listed creator with one Instagram reel line at ₦40,000 and,
// unless `pending` is false, one pending request for it (inserted directly, as
// the other fixtures are). `expiresSql` is the request's expires_at.
export async function rateRequest({
  pending = true,
  expiresSql = "now() + interval '5 days'",
} = {}) {
  const business = newPerson("business", "biz");
  const creator = newPerson("influencer", "creator");
  const line = randomUUID();
  const request = randomUUID();
  const slug = `rc${randomUUID().slice(0, 8)}`;
  await run(`
insert into public.users (id, auth_user_id, email, role) values ${userRow(business)}, ${userRow(creator)};${verifiedSql(business)}${verifiedSql(creator)}
insert into public.business_profiles (user_id, business_name, contact_name, state, city)
values (${lit(business.id)}, 'Race Test Business', 'Race Tester', 'Lagos', 'Ikeja');
insert into public.influencer_profiles (user_id, display_name, state, city, slug, niches, published)
values (${lit(creator.id)}, 'Race Test Creator', 'Lagos', 'Yaba', ${lit(slug)}, '{fashion}', true);
insert into public.influencer_platforms (user_id, platform, handle, follower_range)
values (${lit(creator.id)}, 'instagram', ${lit(slug)}, '1k_5k');
insert into public.rate_card_lines (id, user_id, platform, kind, price_kobo, turnaround_days, position)
values (${lit(line)}, ${lit(creator.id)}, 'instagram', 'reel', 4000000, 7, 1);${
    pending
      ? `
insert into public.rate_card_requests (id, business_id, creator_id, line_id, platform, kind, quantity,
                                       unit_price_kobo, turnaround_days, brief, expires_at)
values (${lit(request)}, ${lit(business.id)}, ${lit(creator.id)}, ${lit(line)}, 'instagram', 'reel', 2,
        4000000, 7, 'A brief that is long enough for the checks.', ${expiresSql});`
      : ""
  }`);
  return { business, creator, line, request };
}

// What the race left behind for a rate-card request.
export function rateRequestFacts(r) {
  return json(`
select json_build_object(
  'status', (select status from public.rate_card_requests where business_id = ${lit(r.business.id)}
              and creator_id = ${lit(r.creator.id)} order by created_at limit 1),
  'requests', (select count(*) from public.rate_card_requests where business_id = ${lit(r.business.id)}),
  'pending', (select count(*) from public.rate_card_requests where business_id = ${lit(r.business.id)}
               and status = 'pending'),
  'hires', (select count(*) from public.engagements where creator_id = ${lit(r.creator.id)}),
  'orders', (select count(*) from public.campaigns where business_id = ${lit(r.business.id)}
              and source = 'rate_card'),
  'linked', (select count(*) from public.rate_card_requests q join public.engagements e on e.id = q.engagement_id
              where q.business_id = ${lit(r.business.id)}))`);
}

// A rehire offer (20261221100000): a business, a creator, the settled hire the
// offer comes from, and (unless `pending` is false) one pending offer from the
// business to the creator. `expiresSql` is when it runs out.
export async function rehireOffer({
  pending = true,
  expiresSql = "now() + interval '5 days'",
} = {}) {
  const business = newPerson("business", "biz");
  const creator = newPerson("influencer", "creator");
  const campaign = randomUUID();
  const application = randomUUID();
  const hire = randomUUID();
  const offer = randomUUID();
  const slug = `rh${randomUUID().slice(0, 8)}`;
  await run(`
insert into public.users (id, auth_user_id, email, role) values ${userRow(business)}, ${userRow(creator)};${verifiedSql(business)}${verifiedSql(creator)}
insert into public.business_profiles (user_id, business_name, contact_name, state, city)
values (${lit(business.id)}, 'Race Test Business', 'Race Tester', 'Lagos', 'Ikeja');
insert into public.influencer_profiles (user_id, display_name, state, city, slug, niches, published)
values (${lit(creator.id)}, 'Race Test Creator', 'Lagos', 'Yaba', ${lit(slug)}, '{fashion}', true);
insert into public.campaigns (id, business_id, status, campaign_type, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at)
values (${lit(campaign)}, ${lit(business.id)}, 'in_progress', 'influencer', 'Earlier job',
        'The brief of the earlier job, long enough.', 6000000, 1,
        public.lagos_today() - 5, public.lagos_today() - 1, now(), now());
insert into public.campaign_platforms (campaign_id, platform, min_followers)
values (${lit(campaign)}, 'instagram', '1k_5k');
insert into public.campaign_deliverables (campaign_id, position, platform, kind, quantity)
values (${lit(campaign)}, 1, 'instagram', 'reel', 2);
insert into public.applications (id, campaign_id, creator_id, status)
values (${lit(application)}, ${lit(campaign)}, ${lit(creator.id)}, 'approved');
insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, status,
                                agreed_price_kobo, pay_by, settled_at, settle_outcome, released_kobo, refunded_kobo)
values (${lit(hire)}, ${lit(application)}, ${lit(campaign)}, ${lit(business.id)}, ${lit(creator.id)}, 'accepted',
        6000000, now() + interval '48 hours', now() - interval '2 days', 'release', 6000000, 0);${
          pending
            ? `
insert into public.rehire_offers (id, business_id, creator_id, source_engagement_id, campaign_type, title, brief,
                                  deliverables, price_kobo, deliver_by, status, expires_at, created_at)
values (${lit(offer)}, ${lit(business.id)}, ${lit(creator.id)}, ${lit(hire)}, 'influencer', 'Second job',
        'A brief that is long enough for the checks.',
        '[{"platform":"instagram","kind":"reel","quantity":2}]', 6000000, public.lagos_today() + 10,
        'pending', ${expiresSql}, now() - interval '1 hour');`
            : ""
        }`);
  return { business, creator, hire, offer };
}

// What the race left behind for a rehire offer: the offers from the business
// to the creator, and the hires and hidden campaigns an accepted one made.
export function rehireFacts(r) {
  return json(`
select json_build_object(
  'status', (select status from public.rehire_offers where id = ${lit(r.offer)}),
  'offers', (select count(*) from public.rehire_offers where business_id = ${lit(r.business.id)}),
  'pending', (select count(*) from public.rehire_offers where business_id = ${lit(r.business.id)}
               and creator_id = ${lit(r.creator.id)} and status = 'pending'),
  'hires', (select count(*) from public.engagements e join public.campaigns k on k.id = e.campaign_id
             where e.creator_id = ${lit(r.creator.id)} and k.source = 'rehire'),
  'orders', (select count(*) from public.campaigns where business_id = ${lit(r.business.id)}
              and source = 'rehire'),
  'linked', (select count(*) from public.rehire_offers q join public.engagements e on e.id = q.engagement_id
              where q.business_id = ${lit(r.business.id)}),
  'lapsedNotices', (select count(*) from public.notifications
                     where user_id = ${lit(r.business.id)} and kind = 'rehire_offer_lapsed'))`);
}

// Approval before posting (20261223100100-100300) -------------------------------------------------
//
// A started fixed-price hire on a campaign that requires drafts. The campaign
// is already live and the switch locks on submit, so it is set with triggers
// off for this one session, as checkpointHire() does for its terms.
export async function draftHire(price) {
  const hire = await startedHire(price);
  await run(`set session_replication_role = replica;
update public.campaigns set drafts_required = true where id = ${lit(hire.campaign)};`);
  return hire;
}

// The creator sends a draft; returns its id.
export async function sendDraft(hire) {
  return must(
    as.user(hire.creator),
    `public.submit_post_draft(${lit(hire.id)}, array['https://drive.google.com/file/d/race-${RUN}']::text[], null)`,
  );
}

export function submitDraftCall(hire) {
  return `public.submit_post_draft(${lit(hire.id)}, array['https://drive.google.com/file/d/race-${RUN}-2']::text[], null)::text`;
}

// A draft that is past its review date (the job and the answers read the
// stored date), or whose date is `ahead` away. Set by hand as the database
// owner; the sending function always writes now() + 3 days.
export async function setReviewBy(draft, sql) {
  await run(
    `update public.post_drafts set review_by = ${sql} where id = ${lit(draft)};`,
  );
}

// What the race left behind for a hire's drafts: each draft's state, who
// answered it, and how many draft notices each person got, by kind.
export async function draftFacts(hire) {
  const facts = await json(`
select json_build_object(
  'drafts', coalesce((select json_agg(json_build_object(
                'round', d.round, 'status', d.status,
                'by_business', coalesce(d.decided_by = e.business_id, false),
                'has_reasons', d.change_reasons is not null,
                'reminded', d.reminded_at is not null) order by d.round)
              from public.post_drafts d where d.engagement_id = e.id), '[]'::json),
  'pending', (select count(*) from public.post_drafts d
               where d.engagement_id = e.id and d.status = 'pending_review'),
  'approved', (select count(*) from public.post_drafts d
                where d.engagement_id = e.id and d.status in ('approved', 'auto_approved')),
  'notices', coalesce((select json_object_agg(k, c) from (
                select n.kind::text || '/' || case when n.user_id = e.business_id then 'business' else 'creator' end as k,
                       count(*) as c
                  from public.notifications n
                 where n.data ->> 'engagement_id' = e.id::text and left(n.kind::text, 6) = 'draft_'
                 group by 1) x), '{}'::json))
  from public.engagements e where e.id = ${lit(hire.id)}`);
  facts.notices = sortKeys(facts.notices);
  return facts;
}

// An object with its keys in code-point order, so two can be compared as JSON.
export function sortKeys(object) {
  return Object.fromEntries(
    Object.entries(object).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

// A started per-click hire whose click window ended 4 days ago, so its 72-hour
// hold is over and the daily job settles it.
export async function heldClickHire(billable = 0) {
  const hire = await startedClickHire(billable);
  await run(`
update public.campaigns set status = 'draft' where id = ${lit(hire.campaign)};
update public.campaigns set applications_close_on = public.lagos_today() - 4,
       deliver_by = public.lagos_today() - 4
 where id = ${lit(hire.campaign)};
update public.campaigns set status = 'open', content_style = 'storytelling' where id = ${lit(hire.campaign)};
-- Both people were told 73 hours ago, so the job may settle it.
update public.engagements set click_hold_notified_at = now() - interval '73 hours'
 where id = ${lit(hire.id)};`);
  return hire;
}

// How many settlement groups a hire has, and what it released.
export async function clickHireFacts(hire) {
  return json(`select jsonb_build_object(
      'status', e.status, 'released', e.released_kobo, 'settled', e.settled_at is not null,
      'groups', (select count(distinct l.group_id) from public.ledger_entries l
                  where l.engagement_id = e.id and l.event_type = 'hire_settled'),
      'billable', (select t.billable_clicks from public.tracked_links t where t.engagement_id = e.id))
    from public.engagements e where e.id = ${lit(hire.id)}`);
}

export function clickCall(hire, visitor) {
  return `public.record_click(${lit(hire.code)}, ${lit(visitor)}, null, null, 'unknown', 'human') ->> 'reason'`;
}

// A click that also carries its network, as the redirect sends it: visitors
// that differ only in user agent share one network hash. The pause comes
// first, so every call stays in flight until the others have started. A click
// takes a few milliseconds, which is shorter than the spread of the starts, so
// without it the overlap check would fail for reasons that have nothing to do
// with the limit. The click still runs and takes the link's row lock as it does
// in the redirect.
export function networkClickCall(hire, visitor, network) {
  return `case when pg_sleep(0.2)::text = '' then (public.record_click(${lit(hire.code)}, ${lit(visitor)}, null, null, 'unknown', 'human', ${lit(network)}) ->> 'reason') end`;
}

export function eventKey(label) {
  return `race-${RUN}-${label}-${randomUUID().slice(0, 8)}`;
}

// Paystack's card charge (1.5% + ₦100, ₦100 waived under ₦2,500, capped at
// ₦2,000, plus 7.5% VAT); only needs to be a plausible 0..card amount.
export function charge(card) {
  const flat = card >= 250000 ? 10000 : 0;
  return Math.round(
    Math.min(Math.round((card * 150) / 10000) + flat, 200000) * 1.075,
  );
}

export async function startPayment(hire) {
  const started = JSON.parse(
    await must(
      as.user(hire.business),
      `public.start_payment(${lit(hire.id)}, true)`,
    ),
  );
  return {
    reference: started.reference,
    card: Number(started.card_amount_kobo),
  };
}

export function recordCall(
  payment,
  key,
  paid = payment.card,
  fee = charge(payment.card),
) {
  return `public.record_card_payment(${lit(payment.reference)}, ${paid}::bigint, ${fee}::bigint, ${lit(key)}, '{}'::jsonb)`;
}

export async function fund(hire) {
  const payment = await startPayment(hire);
  const outcome = await must(as.service, recordCall(payment, eventKey("fund")));
  if (outcome !== "funded")
    throw new Error(`setup: funding returned ${outcome}`);
  return payment;
}

// settle_engagement_internal() is internal (no role may call it), so as postgres.
export function settleCall(hire, outcome, release = null) {
  return `public.settle_engagement_internal(${lit(hire.id)}, ${lit(outcome)}, ${release ?? "null"}::bigint, 'race test', null)`;
}

// A creator with exactly `release − creator fee` in their wallet.
export async function creatorWithBalance(price, release) {
  const hire = await newHire(price);
  await fund(hire);
  await must(
    as.postgres,
    settleCall(hire, release === price ? "release" : "split", release),
  );
  await must(
    as.service,
    `public.save_bank_account_for(${lit(hire.creator.id)}, '058', 'GTBank', '1234', 'RACE TESTER', ${lit(`RCP_race_${RUN}`)})`,
  );
  return hire;
}

export async function requestPayout(creator, amount) {
  return must(as.user(creator), `public.request_payout(${amount})`);
}

// Hypes (Creator Hub) -------------------------------------------------------------------------------
// A creator whose Hub is live with Hype on, a verified identity and a bank
// account, so request_payout() can run. Each has its own handle.

export async function newHypeCreator() {
  const creator = newPerson("influencer", "hyper");
  const handle = `race-${randomUUID().slice(0, 8)}`;
  await run(`
insert into public.users (id, auth_user_id, email, role) values ${userRow(creator)};${verifiedSql(creator)}
insert into public.influencer_profiles (user_id, display_name, state, city, slug)
values (${lit(creator.id)}, 'Race Hyper', 'Lagos', 'Yaba', ${lit(handle)});
update public.influencer_profiles set hub_published = true, hype_enabled = true where user_id = ${lit(creator.id)};`);
  await must(
    as.service,
    `public.save_bank_account_for(${lit(creator.id)}, '058', 'GTBank', '1234', 'RACE TESTER', ${lit(`RCP_hype_${RUN}`)})`,
  );
  return creator;
}

// Starts a Hype; answers its reference and what the fan pays.
export async function startHypeFor(creator, amountKobo) {
  const started = JSON.parse(
    await must(
      as.service,
      `public.start_hype(${lit(creator.id)}, ${amountKobo}, 'Race Fan', false, null, 'fan@race.pitchype.test')`,
    ),
  );
  return { reference: started.reference, totalKobo: started.totalKobo };
}

export function hypePayCall(hype, key, paidAt = "now()") {
  return `public.record_hype_payment(${lit(hype.reference)}, ${lit(key)}, ${hype.totalKobo}, 'NGN', 1524, ${paidAt}, '{}')`;
}

// A Hype paid `daysAgo` days ago (8 or more: its hold is over, so it's due).
export async function paidHype(creator, amountKobo, daysAgo = 0) {
  const hype = await startHypeFor(creator, amountKobo);
  await must(
    as.service,
    hypePayCall(
      hype,
      `charge.success:${hype.reference}`,
      `now() - interval '${daysAgo} days'`,
    ),
  );
  return hype;
}

// Moves money in or out of a creator's wallet, as a correction (test fixture).
export async function adjustWallet(creator, kobo, why) {
  await run(`select public.post_ledger_group('correction', null, ${lit(why)}, null, null, null, null, null,
  jsonb_build_array(jsonb_build_object('account', 'creator_wallet', 'owner', ${lit(creator.id)}, 'amount', ${-kobo}),
                    jsonb_build_object('account', 'paystack', 'amount', ${kobo})));`);
}

// A creator's Hypes and money: statuses (sorted), groups by event, balances.
export function hypeFacts(creator) {
  return json(`select json_build_object(
  'statuses', (select coalesce(json_agg(h.status::text order by h.status::text), '[]'::json)
                 from public.hypes h where h.creator_id = ${lit(creator.id)} and h.status <> 'started'),
  'received', (select count(distinct l.group_id) from public.ledger_entries l
                join public.hypes h on h.id = l.hype_id
               where h.creator_id = ${lit(creator.id)} and l.event_type = 'hype_received'),
  'cleared', (select count(distinct l.group_id) from public.ledger_entries l
               where l.owner_user_id = ${lit(creator.id)} and l.event_type = 'hype_cleared'),
  'released', (select count(distinct l.group_id) from public.ledger_entries l
                where l.owner_user_id = ${lit(creator.id)} and l.event_type = 'hype_released_early'),
  'reversed', (select count(distinct l.group_id) from public.ledger_entries l
                join public.hypes h on h.id = l.hype_id
               where h.creator_id = ${lit(creator.id)} and l.event_type = 'hype_reversed'),
  'earlyFee', (select coalesce(-sum(l.amount_kobo), 0) from public.ledger_entries l
                where l.event_type = 'hype_released_early' and l.account = 'platform_revenue'
                  and l.actor_user_id = ${lit(creator.id)}),
  'wallet', public.wallet_balance(${lit(creator.id)}, 'creator_wallet'),
  'held', public.wallet_balance(${lit(creator.id)}, 'creator_wallet_held'),
  'debt', public.wallet_balance(${lit(creator.id)}, 'creator_debt'))`);
}

// Stage 7 fixtures: a hire taken through the real functions, as the people
// would. Each helper builds on the one before it.

// Funded, then started by the creator.
export async function startedHire(price) {
  const hire = await newHire(price);
  await fund(hire);
  await must(as.user(hire.creator), `public.start_engagement(${lit(hire.id)})`);
  return hire;
}

// 'ok' when a submission was made. submit_work() returns the new id, which
// differs on every call, so it is turned into a word the outcomes can be counted by.
export function submitCall(hire) {
  return `case when public.submit_work(${lit(hire.id)}, null, array['https://example.com/race-proof']::text[], array[]::uuid[]) is not null then 'ok' end`;
}

export function denyCall(hire) {
  return `public.deny_submission(${lit(hire.id)}, array['The post is not what was agreed'])`;
}

// Submitted: round 1 waiting for review.
export async function submittedHire(price) {
  const hire = await startedHire(price);
  await must(as.user(hire.creator), submitCall(hire));
  return hire;
}

// Submitted, with the review deadline already past. Set by hand as the
// database owner; submit_work() always writes now() + 7 days.
export async function overdueHire(price) {
  const hire = await submittedHire(price);
  await run(
    `update public.submissions set review_deadline_at = now() - interval '1 minute' where engagement_id = ${lit(hire.id)};`,
  );
  return hire;
}

// Submitted, then denied by the business.
export async function deniedHire(price) {
  const hire = await submittedHire(price);
  await must(as.user(hire.business), denyCall(hire));
  return hire;
}

// Denied, then disputed by the creator. Returns the hire with its dispute id.
export async function disputedHire(price) {
  const hire = await deniedHire(price);
  const dispute = await must(
    as.user(hire.creator),
    `public.open_dispute(${lit(hire.id)}, 'The business denied work that matches the brief exactly.', array[]::text[], array[]::uuid[])`,
  );
  return { ...hire, dispute };
}

// A started hire on a campaign with weekly checkpoints (progress updates), so
// the checkpoint paths have something to act on: a kickoff due in 48 hours and
// two checkpoints, 5 and 12 days out. The campaign is already live and its
// terms are locked, so they are set with triggers off for this one session
// (session_replication_role), as a draft would have had them.
export async function checkpointHire(price) {
  const hire = await newHire(price);
  await run(`set session_replication_role = replica;
update public.campaigns
   set post_from = public.lagos_today(), ends_on = public.lagos_today() + 30,
       checkpoints_enabled = true, checkpoint_interval_days = 7,
       checkpoint_evidence = '{progress_update}'
 where id = ${lit(hire.campaign)};
insert into public.campaign_checkpoints (campaign_id, seq, due_on)
values (${lit(hire.campaign)}, 1, public.lagos_today() + 5),
       (${lit(hire.campaign)}, 2, public.lagos_today() + 12);`);
  await fund(hire);
  await must(as.user(hire.creator), `public.start_engagement(${lit(hire.id)})`);
  return hire;
}

// 'ok' for a call that returns an id; ids differ on every call.
const okIfId = (expr) => `case when ${expr} is not null then 'ok' end`;

export function kickoffCall(hire) {
  return okIfId(
    `public.submit_kickoff(${lit(hire.id)}, true, true, null, array[]::uuid[])`,
  );
}

// Evidence for the hire's overdue progress checkpoint (a written update of 20+
// characters). Found through the hire's own rows: creators can't read the
// campaign's schedule table.
export function checkpointEvidenceCall(hire) {
  return okIfId(`public.submit_checkpoint(
    (select c.id from public.hire_checkpoints c
      where c.engagement_id = ${lit(hire.id)} and c.kind = 'progress' and c.status = 'overdue'
      order by c.due_at limit 1),
    'Filmed two of the three reels so far.', array[]::text[], null, null, null, null, array[]::uuid[])`);
}

export function openDisputeCall(hire) {
  return okIfId(
    `public.open_dispute(${lit(hire.id)}, 'The first checkpoint never came and the creator has gone quiet since.', array[]::text[], array[]::uuid[])`,
  );
}

// The daily job's checkpoint step, as one word: 'reminded/overdue/warned/dispute_available/failed'.
export const noticesCall = `(select concat_ws('/', n ->> 'reminded', n ->> 'overdue', n ->> 'warned', n ->> 'dispute_available', n ->> 'failed')
   from (select public.run_checkpoint_notices() as n) x)`;

// Sets a checkpoint row by hand (the clock can't be moved inside a race): its
// status and due time relative to now.
export function setRow(hire, seq, status, dueOffset) {
  const where =
    seq === 0
      ? `c.kind = 'kickoff'`
      : `c.campaign_checkpoint_id = (select k.id from public.campaign_checkpoints k
                                      where k.campaign_id = ${lit(hire.campaign)} and k.seq = ${seq})`;
  return run(
    `update public.hire_checkpoints c set status = ${lit(status)}, due_at = now() + interval ${lit(dueOffset)}
      where c.engagement_id = ${lit(hire.id)} and ${where};`,
  );
}

// Facts about a hire's checkpoints: rows by status, how many pieces of
// evidence, and the trail by event, in a stable order.
export function checkpointFacts(hire) {
  return json(`
select json_build_object(
  'rows', (select coalesce(json_agg(c.status order by c.kind <> 'kickoff', c.due_at), '[]'::json)
             from public.hire_checkpoints c where c.engagement_id = ${lit(hire.id)}),
  'evidence', (select count(*) from public.checkpoint_evidence v where v.engagement_id = ${lit(hire.id)}),
  'events', (select coalesce(json_object_agg(event, n), '{}'::json) from (
               select ev.event, count(*) as n from public.checkpoint_events ev
                where ev.engagement_id = ${lit(hire.id)} group by ev.event) e),
  'disputes', (select count(*) from public.disputes d where d.engagement_id = ${lit(hire.id)})
)`);
}

// What the release job returns, as one word: 'released/failed'.
export const sweepCall = `(select released::text || '/' || failed::text from public.release_overdue_submissions())`;

// Facts -----------------------------------------------------------------------------------------------

export function hireFacts(hire) {
  return json(`
select json_build_object(
  'status', e.status,
  'cancel_reason', e.cancel_reason,
  'settle_outcome', e.settle_outcome,
  'started', e.started_at is not null,
  'escrow', coalesce((select sum(l.amount_kobo) from public.ledger_entries l
                       where l.engagement_id = e.id and l.account = 'escrow'), 0),
  'fundings', (select count(distinct l.group_id) from public.ledger_entries l
                where l.engagement_id = e.id and l.account = 'escrow' and l.amount_kobo < 0),
  'settlements', (select count(distinct l.group_id) from public.ledger_entries l
                   where l.engagement_id = e.id and l.event_type = 'hire_settled'),
  'creator_fee_lines', (select count(*) from public.ledger_entries l
                         where l.engagement_id = e.id and l.event_type = 'hire_settled'
                           and l.account = 'platform_revenue' and l.amount_kobo < 0),
  'stranded', (select count(distinct l.group_id) from public.ledger_entries l
                where l.engagement_id = e.id and l.event_type = 'payment_received'
                  and l.account = 'business_wallet' and l.amount_kobo < 0),
  'charges', (select count(distinct l.group_id) from public.ledger_entries l
               where l.engagement_id = e.id and l.event_type = 'paystack_fee'),
  'business_wallet', public.wallet_balance(e.business_id, 'business_wallet'),
  'creator_wallet', public.wallet_balance(e.creator_id, 'creator_wallet')
) from public.engagements e where e.id = ${lit(hire.id)}`);
}

// A hire's submissions in round order: what was decided, whether reasons were
// stored, and whether the system (no person) decided it.
export function submissionFacts(hire) {
  return json(`
select coalesce(json_agg(json_build_object(
  'round', s.round, 'status', s.status,
  'has_reasons', s.denial_reasons is not null,
  'decided_by_system', s.decided_at is not null and s.decided_by is null) order by s.round), '[]'::json)
  from public.submissions s where s.engagement_id = ${lit(hire.id)}`);
}

// A hire's disputes, oldest first.
export function disputeFacts(hire) {
  return json(`
select coalesce(json_agg(json_build_object(
  'status', d.status, 'outcome', d.outcome, 'closed', d.closed_at is not null)
  order by d.opened_at), '[]'::json)
  from public.disputes d where d.engagement_id = ${lit(hire.id)}`);
}

export function payoutFacts(payoutId) {
  return json(`
select json_build_object(
  'status', p.status,
  'reference', p.reference,
  'in_flight', coalesce((select sum(l.amount_kobo) from public.ledger_entries l
                          where l.payout_id = p.id and l.account = 'payout_in_flight'), 0),
  'paystack', coalesce((select sum(l.amount_kobo) from public.ledger_entries l
                         where l.payout_id = p.id and l.account = 'paystack'), 0),
  'groups', (select coalesce(json_object_agg(g.event_type, g.n), '{}'::json) from (
               select l.event_type, count(distinct l.group_id) as n from public.ledger_entries l
                where l.payout_id = p.id group by l.event_type) g)
) from public.payouts p where p.id = ${lit(payoutId)}`);
}

// A hire's card payments, oldest first.
export function paymentsOf(hire) {
  return json(`
select coalesce(json_agg(json_build_object('reference', p.reference, 'status', p.status,
                                           'card', p.card_amount_kobo) order by p.created_at, p.id), '[]'::json)
  from public.payments p where p.engagement_id = ${lit(hire.id)}`);
}

export function paymentFacts(reference) {
  return json(`
select json_build_object(
  'status', p.status,
  'ledger_rows', (select count(*) from public.ledger_entries l where l.payment_id = p.id)
) from public.payments p where p.reference = ${lit(reference)}`);
}

export function wallet(person, kind) {
  return json(
    `select to_json(public.wallet_balance(${lit(person.id)}, ${lit(kind)}))`,
  );
}

export async function eventsStored(keys) {
  return Number(
    await run(
      `select count(*) from public.payment_events where event_key in (${keys.map(lit).join(", ")});`,
    ),
  );
}

// Invariants ----------------------------------------------------------------------------------------
//
// Checked after every scenario, over the whole ledger and over every person
// and hire this script has ever made (so earlier runs are re-checked too).
// Stored signs: cash and expense positive, liabilities and revenue negative,
// so a wallet, escrow or payout in flight summing above zero is overdrawn.
export async function invariants() {
  const f = await json(`
with totals as (select public.ledger_totals() as j),
v as (
  select (j ->> 'paystack')::numeric as ps, (j ->> 'escrow')::numeric as es,
         (j ->> 'business_wallet')::numeric as bw, (j ->> 'creator_wallet')::numeric as cw,
         (j ->> 'payout_in_flight')::numeric as pif, (j ->> 'platform_revenue')::numeric as pr,
         (j ->> 'paystack_fees')::numeric as pf,
         -- The Hype accounts (Creator Hub design §6.8): held money is owed like a
         -- wallet; creator debt is owed to us, like cash.
         coalesce((j ->> 'creator_wallet_held')::numeric, 0) as ch,
         coalesce((j ->> 'creator_debt')::numeric, 0) as cd
    from totals
),
race_users as (select id from public.users where email like ${lit(`%@${DOMAIN}`)})
select json_build_object(
  'sum', (select ps + es + bw + cw + ch + pif + pr + pf + cd from v),
  'identity_gap', (select ps - (-(es + bw + cw + ch + pif + pr) - pf - cd) from v),
  'unbalanced_groups', (select count(*) from (
      select 1 from public.ledger_entries group by group_id having sum(amount_kobo) <> 0) x),
  'overdrawn_wallets', (select count(*) from (
      select 1 from public.ledger_entries l
       where l.account in ('business_wallet', 'creator_wallet', 'creator_wallet_held')
         and l.owner_user_id in (select id from race_users)
       group by l.owner_user_id, l.account having sum(l.amount_kobo) > 0) x),
  -- Debt is an asset (positive); paid down below zero would be paying twice.
  'negative_debt', (select count(*) from (
      select 1 from public.ledger_entries l
       where l.account = 'creator_debt' and l.owner_user_id in (select id from race_users)
       group by l.owner_user_id having sum(l.amount_kobo) < 0) x),
  'overdrawn_escrow', (select count(*) from (
      select 1 from public.ledger_entries l join public.engagements e on e.id = l.engagement_id
       where l.account = 'escrow' and e.business_id in (select id from race_users)
       group by l.engagement_id having sum(l.amount_kobo) > 0) x),
  'overdrawn_in_flight', (select count(*) from (
      select 1 from public.ledger_entries l join public.payouts p on p.id = l.payout_id
       where l.account = 'payout_in_flight' and p.user_id in (select id from race_users)
       group by l.payout_id having sum(l.amount_kobo) > 0) x),
  -- A hire with work running, under review, denied or disputed holds exactly its
  -- price; any other status (settled, cancelled, refunded, unpaid) holds nothing.
  'escrow_not_matching_status', (select count(*) from public.engagements e
       where e.business_id in (select id from race_users)
         and coalesce((select sum(l.amount_kobo) from public.ledger_entries l
                        where l.engagement_id = e.id and l.account = 'escrow'), 0)
             <> case when e.status in ('funded', 'in_progress', 'submitted', 'denied', 'disputed')
                     then -e.agreed_price_kobo else 0 end)
)`);
  const problems = [];
  if (Number(f.sum) !== 0)
    problems.push(`ledger_totals() sums to ${f.sum}, not 0`);
  if (Number(f.identity_gap) !== 0)
    problems.push(`reconciliation identity off by ${f.identity_gap}`);
  for (const name of [
    "unbalanced_groups",
    "overdrawn_wallets",
    "negative_debt",
    "overdrawn_escrow",
    "overdrawn_in_flight",
    "escrow_not_matching_status",
  ]) {
    if (Number(f[name]) !== 0) problems.push(`${name}: ${f[name]}`);
  }
  return problems;
}

// Reporting -------------------------------------------------------------------------------------------

export function tally(outcomes) {
  const counts = {};
  for (const o of outcomes) counts[o] = (counts[o] ?? 0) + 1;
  return counts;
}

export function fmt(counts) {
  return Object.keys(counts)
    .sort()
    .map((k) => `${k}:${counts[k]}`)
    .join(" ");
}

// Collects the facts a scenario asserts; any mismatch fails the scenario.
// Warnings (such as one winner every round) are printed but don't fail it.
export function checker() {
  const failures = [];
  const facts = [];
  const warnings = [];
  return {
    failures,
    facts,
    warnings,
    winners(label, list) {
      if (new Set(list).size < 2) {
        warnings.push(
          `${label}: only ${list[0]} ever won in ${list.length} rounds`,
        );
      }
    },
    eq(label, actual, expected) {
      const a = JSON.stringify(actual);
      const e = JSON.stringify(expected);
      if (a === e) facts.push(`${label} = ${a}`);
      else failures.push(`${label}: expected ${e}, got ${a}`);
    },
    ok(label, condition, detail = "") {
      if (condition) facts.push(label);
      else failures.push(`${label}${detail ? ` (${detail})` : ""}`);
    },
  };
}
