// Reads the Hype box (Creator Hub design §6.3). The fan has no account, so
// this is the server's first check; start_hype() checks the same limits again
// and freezes the amounts.

import { findContactDetails } from "./contact-details.ts";
import { HYPE_MAX_KOBO, HYPE_MIN_KOBO } from "./fees.ts";
import type { Parsed } from "./form-data.ts";

export const HYPE_PRESETS_NAIRA = [500, 1_000, 2_000, 5_000] as const;
export const MAX_HYPE_NAME_LENGTH = 60;
export const MAX_HYPE_MESSAGE_LENGTH = 280;

export type HypeField =
  "amount" | "otherAmount" | "name" | "anonymous" | "message" | "email";

export type HypeForm = {
  amountKobo: number;
  supporterName: string | null;
  anonymous: boolean;
  message: string | null;
  email: string;
};

const CONTACT = "Messages can’t include phone numbers, emails or links.";
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Whole naira as kobo ("2,500" → 250_000), or null if it isn't a whole number of naira. */
export function hypeAmountKobo(
  amount: string,
  otherAmount: string,
): number | null {
  const typed = (amount === "other" ? otherAmount : amount)
    .replaceAll(",", "")
    .trim();
  if (!/^\d{1,9}$/.test(typed)) return null;
  const kobo = Number(typed) * 100;
  return kobo >= HYPE_MIN_KOBO && kobo <= HYPE_MAX_KOBO ? kobo : null;
}

export function parseHypeForm(
  fields: Record<HypeField, string>,
): Parsed<HypeForm, HypeField> {
  const errors: Partial<Record<HypeField, string>> = {};
  const anonymous = fields.anonymous === "on";
  const name = fields.name.trim();
  const message = fields.message.trim();
  const email = fields.email.trim().toLowerCase();

  const amountKobo = hypeAmountKobo(fields.amount, fields.otherAmount);
  if (amountKobo === null) {
    errors.amount = "Choose a whole amount between ₦500 and ₦500,000.";
  }

  if (!anonymous) {
    if (name === "") errors.name = "Add your name, or Hype anonymously.";
    else if (name.length > MAX_HYPE_NAME_LENGTH) {
      errors.name = `Use ${MAX_HYPE_NAME_LENGTH} characters or fewer.`;
    } else if (findContactDetails(name)) errors.name = CONTACT;
  }

  if (message.length > MAX_HYPE_MESSAGE_LENGTH) {
    errors.message = `Use ${MAX_HYPE_MESSAGE_LENGTH} characters or fewer.`;
  } else if (findContactDetails(message)) errors.message = CONTACT;

  if (email.length > 254 || !EMAIL_SHAPE.test(email)) {
    errors.email = "Enter an email address for your receipt.";
  }

  if (amountKobo === null || Object.keys(errors).length > 0) {
    return { ok: false, errors, values: fields };
  }
  return {
    ok: true,
    value: {
      amountKobo,
      supporterName: anonymous ? null : name,
      anonymous,
      message: message === "" ? null : message,
      email,
    },
  };
}
