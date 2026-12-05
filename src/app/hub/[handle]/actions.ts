"use server";

import { redirect } from "next/navigation";

import { clientIp } from "@/lib/client-ip";
import { startHype, type HypeRefusal } from "@/lib/db/hypes";
import { text, type FormState } from "@/lib/form-data";
import { parseHypeForm, type HypeField } from "@/lib/hype-form";
import { initializeTransaction, PaystackError } from "@/lib/paystack";
import { createRateLimiter } from "@/lib/rate-limit";
import { HUB_URL } from "@/lib/site";

export type HypeState = FormState<HypeField>;

// Fans have no account: slow down one connection and one email address.
const isIpLimited = createRateLimiter({
  name: "hype-start",
  maxAttempts: 10,
  windowMs: 10 * 60 * 1000,
});
const isEmailLimited = createRateLimiter({
  name: "hype-start-email",
  maxAttempts: 5,
  windowMs: 10 * 60 * 1000,
});

const REFUSED: Record<
  Exclude<HypeRefusal, "unavailable">,
  [HypeField, string]
> = {
  amount: ["amount", "Choose a whole amount between ₦500 and ₦500,000."],
  name: [
    "name",
    "Add your name (60 characters or fewer), or Hype anonymously.",
  ],
  message: ["message", "Use 280 characters or fewer."],
  email: ["email", "Enter an email address for your receipt."],
};

const TOO_MANY =
  "Too many Hypes started from here. Wait a few minutes, then try again.";

export async function startHypeAction(
  _previous: HypeState,
  form: FormData,
): Promise<HypeState> {
  const handle = text(form, "handle");
  const fields = {
    amount: text(form, "amount"),
    otherAmount: text(form, "otherAmount"),
    name: text(form, "name"),
    anonymous: text(form, "anonymous"),
    message: text(form, "message"),
    email: text(form, "email"),
  };

  if (await isIpLimited(await clientIp())) {
    return { status: "error", message: TOO_MANY, values: fields };
  }
  const parsed = parseHypeForm(fields);
  if (!parsed.ok) {
    return { status: "error", errors: parsed.errors, values: parsed.values };
  }
  if (await isEmailLimited(parsed.value.email)) {
    return { status: "error", message: TOO_MANY, values: fields };
  }

  const started = await startHype({ handle, ...parsed.value });
  if ("error" in started) {
    if (started.error === "unavailable") {
      return {
        status: "error",
        message: "This page isn’t taking Hypes right now. Nothing was charged.",
        values: fields,
      };
    }
    const [field, message] = REFUSED[started.error];
    return { status: "error", errors: { [field]: message }, values: fields };
  }

  let authorizationUrl: string;
  try {
    ({ authorizationUrl } = await initializeTransaction({
      email: parsed.value.email,
      amountKobo: started.totalKobo,
      reference: started.reference,
      callbackUrl: `${HUB_URL}/hype/return`,
    }));
  } catch (error) {
    if (error instanceof PaystackError) {
      return {
        status: "error",
        message:
          "We couldn’t reach our payment provider. Nothing was charged. Please try again.",
        values: fields,
      };
    }
    throw error;
  }
  // redirect() works by throwing, so it stays outside the try block.
  redirect(authorizationUrl);
}
