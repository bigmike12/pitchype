// The fan's receipt for a Hype (Creator Hub design §6.3): sent once, to the
// email they gave at checkout, after the payment is confirmed. The fan has no
// account, so it uses the shared email layout without account settings. It
// carries no email address but ours, and nothing about the creator beyond
// their public name and page.

import { renderEmail } from "./email-template.ts";
import { formatNaira } from "./money.ts";
import { SITE_URL } from "./site.ts";

export type HypeReceiptInput = {
  creatorName: string;
  handle: string;
  /** Null for an anonymous Hype. */
  supporterName: string | null;
  amountKobo: number;
  chargeKobo: number;
  totalKobo: number;
  reference: string;
  paidAt: string;
};

const paidOn = (iso: string) =>
  new Intl.DateTimeFormat("en-NG", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Africa/Lagos",
  }).format(new Date(iso));

export function hypeReceipt(
  hype: HypeReceiptInput,
  hubUrl: string,
): { subject: string; html: string; text: string } {
  const amount = formatNaira(hype.amountKobo);
  return renderEmail(
    {
      subject: `Your ${amount} Hype to ${hype.creatorName}`,
      preview: `Thanks for supporting ${hype.creatorName}. Here’s your receipt.`,
      blocks: [
        {
          type: "p",
          text: `Thanks for supporting ${hype.creatorName}. Here’s your receipt.`,
        },
        {
          type: "list",
          title: "Your receipt",
          items: [
            `Hype: ${amount}`,
            `Card processing: ${formatNaira(hype.chargeKobo)}`,
            `Total paid: ${formatNaira(hype.totalKobo)}`,
            `Paid on ${paidOn(hype.paidAt)}`,
            `Reference: ${hype.reference}`,
          ],
        },
        { type: "p", text: "Hypes can’t be refunded." },
      ],
      button: `See ${hype.creatorName}’s page`,
      href: `/${hype.handle}`,
    },
    {
      // The button goes to the creator's Hub page; the header is a file on
      // the main site, which the Hub domain doesn't serve.
      siteUrl: hubUrl,
      assetUrl: SITE_URL,
      role: "influencer",
      name: hype.supporterName,
      switchable: false,
      guest: true,
    },
  );
}
