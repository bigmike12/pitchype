// What the fan sees after Paystack sends them back (Creator Hub design §6.3).
// A plain function so the words can be tested.

import type { HypeResult } from "@/lib/payments";
import { CONTACT_EMAIL } from "../../../../lib/site.ts";

export type HypeReturnView = {
  tone: "success" | "waiting" | "problem";
  title: string;
  body: string;
};

export function hypeReturnView(
  result: Exclude<HypeResult, "unknown_reference"> | "unreachable",
  creatorName: string,
  reference: string,
): HypeReturnView {
  switch (result) {
    case "held":
    case "duplicate":
      return {
        tone: "success",
        title: `Thanks! Your Hype is on its way to ${creatorName}.`,
        body: "Your receipt is on its way to your email.",
      };
    case "pending":
      return {
        tone: "waiting",
        title:
          "We’re still confirming your payment. You’ll get an email when it’s done.",
        body: "You can close this page.",
      };
    case "failed":
      return {
        tone: "problem",
        title: "Your payment didn’t go through.",
        body: "Nothing was charged. You can try again from the creator’s page.",
      };
    case "needs_review":
      return {
        tone: "waiting",
        title: "Your payment arrived, and our team is checking it.",
        body: `The amount didn’t match what we expected, so a person will look at it. Questions? Write to ${CONTACT_EMAIL} and quote ${reference}.`,
      };
    case "unreachable":
      return {
        tone: "waiting",
        title: "We couldn’t check your payment just now.",
        body: "If you were charged, your Hype will still go through and you’ll get an email.",
      };
  }
}
