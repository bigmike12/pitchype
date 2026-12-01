# Pitchype go-to-market strategy

Status as of 1 December 2026.

Sources are linked where used. Most market figures come from agency, vendor or
commissioned reports, so treat them as directional. §3 of CLAUDE.md applies:
none of these numbers goes into product copy until our own data confirms it.

---

## 1. The bet in one paragraph

Win Lagos first, on the two things a Nigerian small business cannot get from an
agency or from Instagram DMs: **money that is protected until the work is
delivered**, and **pay per click**, so a creator is paid for traffic the
business can measure. Start with direct-to-consumer (D2C) brands that already
sell through Instagram, WhatsApp and an online store, because the
pay-per-click model needs a destination link they control. Seed the creator
side with verified Lagos micro and nano creators, and sell to businesses
founder-led until the marketplace has its own liquidity.

---

## 2. Where we stand

**Built and tested (in test mode):**
- Campaigns, applications, creator directory with verification, chat with
  contact-detail filtering, escrow (funding, settlement, auto-release, disputes),
  payouts with admin approval, reconciliation, notifications and email.
- Pay per click: tracked links, billable-click rules, 72-hour settlement hold,
  business dashboards and CSV export (`CLAUDE.md` §5, §6.6).
- Identity verification exists but is switched **off** for the MVP (§5).

**What blocks a live launch (`docs/TODO.md` §3):**
1. Legal structure for holding escrow and business wallets in Nigeria. This is the
   gate for live money. The plan does not work around it; it needs a lawyer and
   Paystack's view.
2. Terms and privacy notice reviewed by a lawyer, replacing the "waitlist only"
   drafts.
3. Production deploy on Vercel (Frankfurt) and the first admin accounts.
4. Email to the waitlist that sign-up is open. This is our first warm demand list.

**Implication:** the next four to six weeks can run supply and demand discovery in
parallel with the legal work, but no paid hire can happen until item 1 is
settled.

---

## 3. The market

| Fact | Figure | Source and caveat |
|---|---|---|
| Nigeria influencer spend, projected 2025 | ₦58.9bn (about ₦161.4bn since 2021) | DottsMediaHouse, Nigeria Influencer Marketing Report, 4th edition. Via [Pulse](https://www.pulse.ng/story/dottsmediahouse-nigerias-influencer-marketing-report-2026032412350558836). Press excerpts only; full report not read. |
| Global-style estimate for Nigeria | $5.31m (2025), 7.65% growth | Pandora-derived estimate repeated across many blogs; probably one source, not independent. |
| Micro creator rates | ₦25k–₦100k (5k–50k followers, Lagos) to ₦40k–₦250k (10k–100k followers) per post | Agency and blog ranges that disagree. Use as a sanity check, not a price list. |
| Instagram users in Nigeria | about 9.6m (June 2026) | [NapoleonCat](https://stats.napoleoncat.com/social-media-users-in-nigeria/2026/). Ages 25–34 are the largest group. |
| TikTok users | about 37.4m (January 2025) | [IntelPoint, citing DataReportal](https://intelpoint.co/insights/tiktok-closely-rivals-facebook-in-nigeria-with-tiktoks-37-40m-users-representing-15-8-of-the-national-population/). Older figure; check the [DataReportal 2026 page](https://datareportal.com/reports/digital-2026-nigeria) for a current one. |
| WhatsApp reach | over 95% of internet users aged 16+ (Q3 2024) | [Statista](https://www.statista.com/study/116050/social-media-in-nigeria). |
| SMEs that say Meta platforms widened their customers | 81% of surveyed online businesses | Meta-commissioned research (Public First), so treat as optimistic. [BrandSpur](https://brandspurng.com/2026/05/22/81-of-nigerian-businesses-say-meta-has-expanded-their-customer-base-as-new-research-values-platforms-economic-contribution-at-820-million/). |

**What this says:** the spend is real and growing, the audience lives on Instagram,
TikTok and WhatsApp, and most of the money goes through informal DMs and agencies.
We found no public survey of how Nigerian SMEs hire creators or track sales from
them. That is a research gap we should close ourselves (§7, step 1).

---

## 4. Competitors

Named Nigerian and African creator marketplaces found in search (none verified
beyond their own or third-party descriptions):

| Player | What the sources say | Our read |
|---|---|---|
| Plaqad (Lagos, founded 2017) | Influencer marketplace; reported $1.5m seed funding; brands pay upfront. [Tracxn](https://tracxn.com/d/companies/plaqad/__IRO-3oCv5dIx41L0GDujslj6ij70Bot8IyZTThULkHY) | The most established local player. Its pricing and take rate are not public in what we read. |
| SplashGig | Escrow: funds held until the brand confirms delivery; creators withdraw to Nigerian banks. [Liners](https://liners.com/splashgig) | Closest to our escrow promise. Direct competitor on trust. |
| NFTC | Lagos marketplace aimed at nano creators (1k–100k followers). [Liners](https://liners.com/nftc) | Overlaps our nano segment. |
| InfluencerAds.ng | Claims to be "Nigeria's first and largest" ads marketplace. [Site](https://influencerads.ng/) | Self-description; ignore the claim. |
| TrendUpp, Creator Gigs Africa, Kriata | Smaller local marketplaces named in directories. [Entrepreneurs.ng](https://entrepreneurs.ng/best-marketing-platforms-in-nigeria/), [Diglancers](https://diglancers.com/creator-marketplaces-in-africa/) | Check their live sites before any positioning claim. |
| Pan-African lists (Wowzi, UseHype, Webfluential, theSALT, Teka) | Listed as African creator platforms. [ICON](https://iconpolls.com/blogs/top-10-best-influencer-marketing-platforms-for-african-micro-influencers-in-2026) | Mostly not Nigeria-first. |
| Global freelance platforms (Fiverr, Upwork) | Fiverr: 20% seller fee plus buyer fees. Upwork: 0–15% freelancer fee plus 3–10% client fee. [Comeup](https://comeup.com/en/experts/fiverr-vs-upwork) | Not influencer campaigns, but they set the take-rate expectation for "marketplace". |
| Agencies and DM deals | Still how most SME campaigns happen. | Our real competitor for the first 100 businesses. |

**Gaps:** no competitor's take rate, verified-creator count or escrow terms were
confirmed. Before we claim "lowest fees" or "escrow", check each live site and
terms page, and record the date.

---

## 5. Positioning

**One line:** *Hire Nigerian creators and pay only for the results you can count,
with the money held until the work is delivered.*

Why this is a real wedge:
- **Escrow** answers the business's first fear (paying and getting nothing) and
  the creator's (working and not being paid). SplashGig and Plaqad also claim
  upfront or escrow payment, so escrow alone does not differentiate us. Our edge
  must be the combination below.
- **Pay per click** is the differentiator. A business pays for tracked traffic
  to its own store, with a per-creator budget cap and a visible click dashboard.
  The business sees traffic, not follower counts. We found no competitor doing
  this in what we searched; confirm before claiming it.
- **Verified creators** (bio-code check, `CLAUDE.md` §12) and campaign review for
  a business's first campaign build trust without identity checks, which are off.

Do not claim: "lowest fees", "guaranteed results", ARCON or FCCPC compliance,
audience numbers, or any testimonial until it is true and documented.

---

## 6. Who we sell to first

**Businesses (buyers), in priority order:**
1. **D2C online sellers** with a store or checkout link and an Instagram or
   WhatsApp sales funnel: beauty and skincare, fashion, food and drink, home goods.
   They have a destination URL, a monthly marketing budget and a reason to count
   clicks. Lagos is the first city.
2. **Event and ticketing promoters**: short campaigns with a clear end date and a
   link to tickets. Fits pay per click well.
3. **Small agencies** running campaigns for several clients. Higher volume, but
   they will push for features early and may bypass escrow (§12 risk). Serve them
   once the core flow is proven.

Avoid at launch: regulated categories (gambling, betting, some financial products)
until `CLAUDE.md` §12 item 10 is decided; large brands that need reach measured by
agencies; anyone who wants a celebrity.

**Creators (supply), in priority order:**
1. **Nano creators (1k–10k followers)** in Lagos: cheapest to recruit, highest
   trust, most willing to take pay-per-click work.
2. **Micro creators (10k–100k)** in Lagos and Abuja: the core of paid campaigns.
3. Abuja and Port Harcourt micro creators once Lagos has repeat hires.

---

## 7. Cold start: which side first

The sources agree on the playbook: pick the scarce side and subsidise it, and
expand one market at a time. For Pitchype, the scarce side is **paying businesses
with a real campaign**. Creator supply is plentiful, but low-quality supply
destroys business trust, so supply must be curated before demand arrives.

Sequence:
1. **Research (weeks 1–3, no legal dependency).** Interview 30 Lagos D2C sellers
   and 20 creators: how they pay, how they track results, what they would pay,
   and what would stop them. Publish nothing from this yet; use it to set the
   first offer.
2. **Seed supply (weeks 2–8).** Recruit about 100 verified Lagos nano and micro
   creators through the directory and direct outreach. Target: complete profiles,
   verified bios, honest follower ranges, and a reason to come back. (The 100
   figure is a planning assumption to test, not a benchmark.)
3. **Concierge demand (after legal clearance).** Founder-run outreach to the
   first 20–50 businesses. The team writes the brief with them, reviews applicants
   and sets up the tracked link. Manual work is fine here: it is how we learn
   the real workflow before automating it.
4. **Open the marketplace (once fill rates hold).** Let businesses post and hire
   without help. Keep the founder concierge for the first 20 businesses in each
   city.

Expansion rule: do not open a new city or niche until the current one passes the
liquidity bar in §11 for six straight weeks.

---

## 8. Channels

Ordered by expected cost-to-result for the first 90 days:

1. **Founder-led outreach** to D2C sellers on Instagram and WhatsApp, and through
   Lagos SME and business networks. Highest quality, lowest cost, does not scale.
2. **Creator-led distribution.** Every verified creator gets a profile link to
   share with businesses and with their own audience. A creator who brings a
   business earns a referral (needs a fee decision, §13).
3. **The creator directory as SEO.** It is public and indexable (creators can opt
   out). Long-tail pages by city and niche can rank for "hire influencer Lagos
   beauty". Check `CLAUDE.md` §4 and the sitemap before adding pages.
4. **Our own data, later.** Once enough campaigns close, publish anonymised
   benchmarks from our own records: typical click cost and click-through by niche.
   This is the only statistic we can put in marketing under §3.
5. **Creator meetups and SME events in Lagos.** Cheap, personal, good for supply.
   Keep budgets small until a channel shows a measurable hire rate.
6. **Paid social** only after the funnel is measured end to end. Test small,
   Instagram-first, aimed at business owners, with a fixed daily cap.
7. **AI assistants.** `llms.txt` already exists. Keep the public pages accurate
   so assistants describe us correctly; it costs nothing to maintain.

Not now: affiliate programme, outbound email lists bought from third parties
(NDPC consent rules, see §12), large sponsorships.

---

## 9. Pricing and unit economics

Current model (`CLAUDE.md` §6.1): business pays 5% on top of the agreed price;
creator pays 5% of what they earn (minimum ₦500 each side); payout fee passed
through to the creator.

Example, ₦50,000 job:

| Line | Amount |
|---|---|
| Business pays (price + 5%) | ₦52,500 |
| Creator receives (price − 5%) | ₦47,500 |
| Our gross fees | ₦5,000 (about 10% of the price) |
| Paystack charge on the business payment (estimate, incl. VAT) | about ₦954 |
| Our net before support costs | about ₦4,046 |

This is about half of Fiverr's 20% seller fee before buyer fees, and below
Upwork's combined range. The comparison is not like-for-like: Fiverr and Upwork
sell freelance services, not campaign work with escrowed clicks.

**Launch recommendation:** keep the 5% + 5% model. `CLAUDE.md` §10 already says
to launch near 10% total and raise only once repeat use proves people stay.
Do not add a subscription or featured placement before there is repeat use.

**Pay per click economics** (`CLAUDE.md` §6.1): the business fee is kept only on
what was spent, never less than ₦500 or Paystack's charge on that payment, so a
paid per-click hire does not lose money. A creator's rate is their own; a higher
rate means fewer clicks for the same budget, not more spend.

**Possible later revenue, all needing your decision:** featured creators (labelled
"Featured", capped, per `CLAUDE.md` §10); alert subscriptions for creators;
verified-creator subscription. None before repeat use.

**Launch incentive (a choice, not built):** waive the business fee on the first
paid campaign to get the first hires. It costs roughly ₦2,500 per job and does not
change the model. Recommended if the concierge phase shows businesses stalling at
the first payment.

---

## 10. Phases and 90-day plan

**Phase 0: prepare (now to legal clearance).** Interviews, creator seeding, waitlist
email, production deploy, admin accounts, lawyer review. No live money.

**Phase 1: Lagos concierge pilot (about weeks 6–12 after clearance).** 20–50
businesses, founder-run; 100 verified creators; first paid hires on live money.
Learn: brief quality, applicant quality, click quality, payout friction, dispute
rate.

**Phase 2: Lagos open (months 4–6).** Self-serve sign-up for businesses; fill
rate and repeat hires become the goals; creator referrals; first anonymised
benchmarks.

**Phase 3: Abuja and TikTok depth (months 6–9).** Second city once Lagos passes
§11 for six weeks; TikTok-native creators; agency accounts with the controls in
§12.

**Phase 4: other markets (later).** Ghana or Kenya only after Nigerian unit
economics and legal structure are proven. Requires its own currency, payments and
legal review. Not in this plan.

---

## 11. Measures

Leading and liquidity measures (proposed targets to set after the pilot):

- **Campaign fill rate:** share of listed campaigns that fill their slots.
- **Applications per campaign:** target of at least 5 before we call a campaign
  liquid.
- **Time to first paid hire:** from campaign listing to funded engagement.
- **Hire-to-start rate:** share of funded hires where the creator clicks Start work.
- **Repeat business:** share of businesses with a second campaign within 60 days.
- **Creator activity:** share of verified creators who apply in a given month.

Quality and trust measures:
- Dispute rate per completed hire and share of auto-releases vs manual accepts.
- Contact-detail strikes per 100 chats (leakage signal).
- Per-click: billable clicks vs total clicks (fraud signal) and refunds.

Money measures (`CLAUDE.md` §6.4): net revenue per paid job after Paystack and
support costs; Paystack reconciliation difference, which should always be zero.

---

## 12. Risks

| Risk | Why it matters | Mitigation |
|---|---|---|
| **Escrow licensing** | Holding third-party funds may need a regulatory structure. A live-money launch depends on it. | Lawyer and Paystack review before any live hire. Do not launch money flows on a guess. |
| **ARCON and FCCPC** | ARCON reportedly requires approval for influencer ads and now regulates digital channels ([Techpoint](https://techpoint.africa/?p=325097)). FCCPC influencer-disclosure rules are in 2026 drafts ([FCCPC](https://fccpc.gov.ng/wp-content/uploads/2026/04/FCCPC-Consumer-Protection-Regulations-Guidance-Notes-2026-Exposure-Draft.pdf)). | Ask the lawyer for the exact obligations; decide whether the platform must register; build a disclosure reminder into briefs and submissions. |
| **Data protection** | NDPC treats direct marketing as personal-data processing that needs consent ([Mondaq](https://webiis10.mondaq.com/nigeria/advertising-marketing-branding/1760438/compliance-by-design-managing-regulatory-risks-in-digital-campaigns)). | Do not buy email lists. Use opt-in only. Lawyer to review. |
| **Fake or inflated creators** | Self-reported follower ranges can be inflated; identity checks are off. | Keep the bio-code verification; first-campaign review; reports; per-click click-quality checks. |
| **Off-platform deals** | Businesses and creators bypass escrow, the biggest leakage risk (`CLAUDE.md` §10). | Escrow protection, auto-release, dispute help and wallet are the reasons to stay. Strikes as enforcement. |
| **Supply quality vs demand volume** | Pushing demand before supply is curated burns business trust. | Seed and verify supply before opening demand (§7). |
| **Competitors with more supply** | Plaqad and others have longer histories. | Compete on per-click and trust, and on Lagos D2C depth; do not compete on directory size. |
| **Seasonality** | December is a festive spending period in Nigeria (a hypothesis to test, not a sourced figure). | Plan the pilot to measure real demand before the next peak. |
| **Dependence on one payment provider** | Paystack is the only processor (by design, `CLAUDE.md` §2). | Accept for launch; revisit only if a second provider is needed. |

---

## 13. Decisions needed from you

1. **Escrow and wallet legal structure** (blocks live money). Who engages the
   lawyer and Paystack, and when?
2. **Launch city and niche.** This plan assumes Lagos D2C sellers. Confirm or
   change.
3. **Launch incentive:** waive the business fee on the first campaign? (§9)
4. **Creator referral:** a fee credit or cash for bringing a business? This needs
   a fee rule and the money code, so it is a decision, not a quick change.
5. **Founder-led concierge:** can the team commit time to 20–50 businesses in the
   pilot? This is the main resource question.
6. **Regulated categories:** gambling and betting stay out until decided
   (`CLAUDE.md` §12 item 10).
7. **Agencies:** serve them in Phase 3, or wait?

---

## 14. What I could not verify

- Competitors' live take rates, verified-creator counts and escrow terms.
- A Nigerian SME survey on how businesses hire creators or track sales (none found).
- The DottsMediaHouse full report; only press excerpts were read.
- Whether the FCCPC 2026 drafts are final, and ARCON's exact disclosure text.
- Current TikTok and WhatsApp user counts for 2026 (the TikTok figure is from
  January 2025).
- Whether the pay-per-click launch goal (noted for 30 November) has shipped.
  Check the repo before using it in any plan.
- Lagos creator rate ranges are agency and blog estimates and disagree widely.
