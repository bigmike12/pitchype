"use server";

import { redirect } from "next/navigation";

import { requireRole } from "@/lib/auth";
import { startBatchPayment } from "@/lib/db/money";
import type { FormState } from "@/lib/form-data";
import { initializeTransaction, PaystackError } from "@/lib/paystack";
import { refusalText } from "@/lib/refusals";
import { SITE_URL } from "@/lib/site";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type PayAllState = FormState<never>;

/**
 * Pays for several hires with one card charge. The amounts come from the
 * database (start_batch_payment reads them off each hire), never from the
 * form; the form only says which hires. The fee notice is checked here and
 * again in the database.
 */
export async function payAllAction(
  _previous: PayAllState,
  form: FormData,
): Promise<PayAllState> {
  await requireRole("business");
  const ids = form
    .getAll("engagementId")
    .filter((value): value is string => typeof value === "string");
  if (ids.length === 0 || !ids.every((id) => UUID.test(id))) {
    return { status: "error", message: refusalText("batch_size") };
  }
  if (form.get("feeNoticeSeen") !== "on") {
    return { status: "error", message: refusalText("fee_notice_required") };
  }

  const started = await startBatchPayment(ids, true);
  if (!started.ok) {
    return { status: "error", message: refusalText(started.reason) };
  }

  let authorizationUrl: string;
  try {
    ({ authorizationUrl } = await initializeTransaction({
      email: started.value.email,
      amountKobo: started.value.cardAmountKobo,
      reference: started.value.reference,
      callbackUrl: `${SITE_URL}/business/pay-all/return`,
    }));
  } catch (error) {
    if (error instanceof PaystackError) {
      return {
        status: "error",
        message:
          "We couldn’t reach our payment provider. Nothing was charged. Please try again.",
      };
    }
    throw error;
  }
  // redirect() works by throwing, so it stays outside the try block.
  redirect(authorizationUrl);
}
