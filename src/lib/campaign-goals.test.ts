import assert from "node:assert/strict";
import { test } from "node:test";

import { campaignGoal, CAMPAIGN_GOALS } from "./campaign-goals.ts";
import { isContentStyle, isDeliverableKind } from "./campaign.ts";
import { UGC_CONTENT_FORMATS } from "./ugc.ts";

test("each goal is found by its address, and anything else is no goal", () => {
  assert.equal(campaignGoal("launch")?.type, "influencer");
  assert.equal(campaignGoal("ads")?.type, "ugc");
  assert.equal(campaignGoal("visits")?.type, "influencer");
  for (const value of [undefined, "", "Launch", "ugc", "toString"]) {
    assert.equal(campaignGoal(value), null);
  }
});

test("an influencer goal only fills in choices the form offers", () => {
  for (const goal of CAMPAIGN_GOALS) {
    if (goal.type !== "influencer") continue;
    assert.ok(goal.preset.deliverables.length > 0);
    for (const line of goal.preset.deliverables) {
      // Instagram only: every platform listed is also a requirement to apply.
      assert.equal(line.platform, "instagram");
      assert.ok(isDeliverableKind(line.platform, line.kind));
    }
    assert.ok(isContentStyle(goal.preset.contentStyle));
  }
});

test("the ads goal asks for video and paid ads, and picks no style for the creator", () => {
  const ads = campaignGoal("ads");
  assert.ok(ads?.type === "ugc");
  // Never money, dates or typed text: those are the business's to decide.
  assert.deepEqual(ads.preset.values, {
    content_format: "video",
    content_style: "creator_decides",
    rights_paid_ads: "on",
  });
  assert.ok(
    UGC_CONTENT_FORMATS.some(
      (f) => f.value === ads.preset.values.content_format,
    ),
  );
});

test("the visits goal is paid per click, the launch goal a fixed price", () => {
  const visits = campaignGoal("visits");
  const launch = campaignGoal("launch");
  assert.ok(visits?.type === "influencer" && launch?.type === "influencer");
  assert.equal(visits.preset.paymentModel, "per_click");
  assert.equal(launch.preset.paymentModel, "fixed");
});

test("every goal chooses a content style, so its draft can be published", () => {
  // Publishing refuses a campaign without one, at the very end.
  for (const goal of CAMPAIGN_GOALS) {
    const style =
      goal.type === "ugc"
        ? goal.preset.values.content_style
        : goal.preset.contentStyle;
    assert.ok(isContentStyle(style), goal.goal);
  }
});
