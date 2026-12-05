// The fan's receipt for a Hype (Creator Hub design §6.3). Sent once per Hype:
// claim_hype_receipt() marks it sent and answers its details only the first
// time, so the webhook and the return page can both ask. A send that fails is
// logged and not retried: the fan already saw the thank-you page, and the
// Resend idempotency key would make a repeat within 24 hours harmless anyway.

import { hypeReceipt, type HypeReceiptInput } from "./hype-receipt.ts";
import type { EmailMessage } from "./resend.ts";
import { HUB_URL } from "./site.ts";

export type HypeReceiptDeps = {
  claim: (
    reference: string,
  ) => Promise<(HypeReceiptInput & { email: string }) | null>;
  send: (message: EmailMessage) => Promise<void>;
  log: (line: string) => void;
};

async function realDeps(): Promise<HypeReceiptDeps> {
  const [hypes, resend] = await Promise.all([
    import("./db/hypes.ts"),
    import("./resend.ts"),
  ]);
  return {
    claim: hypes.claimHypeReceipt,
    send: resend.sendEmail,
    log: (line) => console.error(line),
  };
}

/** Never throws: a receipt problem must not fail the payment that caused it. */
export async function sendHypeReceipt(
  reference: string,
  deps?: HypeReceiptDeps,
): Promise<void> {
  const d = deps ?? (await realDeps());
  try {
    const claimed = await d.claim(reference);
    if (!claimed) return;
    const { subject, html, text } = hypeReceipt(claimed, HUB_URL);
    await d.send({
      to: claimed.email,
      subject,
      html,
      text,
      idempotencyKey: `hype-receipt:${reference}`,
    });
  } catch (error) {
    // Names the Hype, never the fan: the error text can hold their address.
    const kind = error instanceof Error ? error.name : "unknown";
    d.log(`hype receipt not sent for ${reference} (${kind})`);
  }
}
