// "Start from a goal"
// (docs/superpowers/specs/2026-12-25-start-from-a-goal-design.md): the
// starting choices and words each goal puts into the campaign forms. A goal
// never fills in money, dates, a link or any text the business would publish,
// and it isn't stored.

import type { ContentStyle, Deliverable, PaymentModel } from "./campaign.ts";

/** A hint stays under a field; the example shows only while it is empty. */
type Guidance = { hint: string; example: string };

export type InfluencerPreset = {
  deliverables: Deliverable[];
  paymentModel: PaymentModel;
  contentStyle: ContentStyle;
  brief: Guidance;
};

export type UgcPreset = {
  /** Starting values, named as the UGC form's fields are. */
  values: Record<string, string>;
  objective: Guidance;
  brief: Guidance;
};

type Goal = {
  goal: "launch" | "ads" | "visits";
  title: string;
  summary: string;
  /** Completes "Set up to …" above the form. */
  setUpTo: string;
} & (
  | { type: "influencer"; preset: InfluencerPreset }
  | { type: "ugc"; preset: UgcPreset }
);

export const CAMPAIGN_GOALS: readonly Goal[] = [
  {
    goal: "launch",
    title: "Launch a product",
    summary:
      "Creators show what’s new on their own accounts. You pay each one a fixed price.",
    setUpTo: "launch a product",
    type: "influencer",
    preset: {
      // Instagram only: each platform listed is also a requirement to apply.
      deliverables: [
        { platform: "instagram", kind: "reel", quantity: 1 },
        { platform: "instagram", kind: "story", quantity: 1 },
      ],
      paymentModel: "fixed",
      contentStyle: "product_demo",
      brief: {
        hint: "Cover what’s new, who it’s for, where to buy it, and the one thing every post should say.",
        example:
          "We’re launching a ginger zobo in 500ml bottles. Show yourself trying it and tell your followers where to buy it.",
      },
    },
  },
  {
    goal: "ads",
    title: "Get content for your ads",
    summary: "Creators make videos you can use in your own ads.",
    setUpTo: "get content for your ads",
    type: "ugc",
    preset: {
      // Only the right the goal needs: creators agree to these before applying.
      values: {
        content_format: "video",
        // Publishing needs a style; this one leaves it to the creator.
        content_style: "creator_decides",
        rights_paid_ads: "on",
      },
      objective: {
        hint: "What the ad should make someone do or understand.",
        example: "Show how easy it is to open and drink.",
      },
      brief: {
        hint: "Cover what to show in the first three seconds, what to say about the product, and what to leave out.",
        example:
          "A short upright video of you opening and tasting our zobo, in good light, with no other brands in shot.",
      },
    },
  },
  {
    goal: "visits",
    title: "Drive visits to your link",
    summary:
      "Creators share your link and you pay per real visit, up to a budget.",
    setUpTo: "drive visits to your link",
    type: "influencer",
    preset: {
      // A story can carry a tappable link; a reel caption can't.
      deliverables: [{ platform: "instagram", kind: "story", quantity: 1 }],
      paymentModel: "per_click",
      contentStyle: "creator_decides",
      brief: {
        hint: "Cover what’s behind the link and why someone should tap it.",
        example:
          "Our online shop delivers zobo across Lagos. Tell your followers why you’d order and point them to your link.",
      },
    },
  },
];

/** The goal named in the address, or null to ask. */
export function campaignGoal(value: string | undefined): Goal | null {
  return CAMPAIGN_GOALS.find((g) => g.goal === value) ?? null;
}
