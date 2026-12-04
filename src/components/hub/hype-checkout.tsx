"use client";

// The working Hype form on a public hub page (design §6.3). The live total is
// for display; the server recomputes and freezes every amount.

import { useActionState, useState } from "react";

import { startHypeAction, type HypeState } from "@/app/hub/[handle]/actions";
import { hypeAmounts } from "@/lib/fees";
import {
  HYPE_PRESETS_NAIRA,
  hypeAmountKobo,
  MAX_HYPE_MESSAGE_LENGTH,
  MAX_HYPE_NAME_LENGTH,
} from "@/lib/hype-form";
import { formatNaira } from "@/lib/money";
import { cn } from "@/lib/utils";

const INPUT =
  "w-full rounded-(--hub-radius) border border-(--hub-hairline) bg-transparent px-3 text-base text-(--hub-ink) placeholder:text-(--hub-muted) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--hub-accent)";

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1 text-sm font-medium text-(--hub-ink)">
      {message}
    </p>
  );
}

export function HypeCheckout({ handle }: { handle: string }) {
  const [state, action, pending] = useActionState<HypeState, FormData>(
    startHypeAction,
    { status: "idle" },
  );
  return (
    <form action={action} className="mt-4 space-y-4 text-left" noValidate>
      <input type="hidden" name="handle" value={handle} />
      {/* React resets a form after its action; remounting the fields from
          what the server sent back keeps the chosen amount and the inputs in
          step with each other. */}
      <HypeFields
        key={JSON.stringify(state.values ?? {})}
        state={state}
        pending={pending}
      />
    </form>
  );
}

function HypeFields({
  state,
  pending,
}: {
  state: HypeState;
  pending: boolean;
}) {
  const typed = state.values;
  const [amount, setAmount] = useState(typed?.amount || "1000");
  const [otherAmount, setOtherAmount] = useState(typed?.otherAmount ?? "");
  const [anonymous, setAnonymous] = useState(typed?.anonymous === "on");
  const [message, setMessage] = useState(typed?.message ?? "");
  const errors = state.errors ?? {};

  const kobo = hypeAmountKobo(amount, otherAmount);
  const total = kobo === null ? null : hypeAmounts(kobo);

  return (
    <>
      <fieldset
        aria-describedby={errors.amount ? "hype-amount-error" : undefined}
      >
        <legend className="text-sm font-semibold">Amount</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {[...HYPE_PRESETS_NAIRA.map(String), "other"].map((value) => (
            <label
              key={value}
              className={cn(
                "cursor-pointer rounded-(--hub-radius) border border-(--hub-hairline) px-3.5 py-2 text-sm font-semibold",
                "has-checked:border-(--hub-accent) has-checked:bg-(--hub-accent) has-checked:text-(--hub-accent-text)",
                "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--hub-accent)",
              )}
            >
              <input
                type="radio"
                name="amount"
                value={value}
                checked={amount === value}
                onChange={() => setAmount(value)}
                className="sr-only"
              />
              {value === "other" ? "Other" : formatNaira(Number(value) * 100)}
            </label>
          ))}
        </div>
        {amount === "other" ? (
          <label className="mt-3 block">
            <span className="text-sm text-(--hub-muted)">
              Amount in naira (₦500 to ₦500,000)
            </span>
            <input
              name="otherAmount"
              inputMode="numeric"
              autoComplete="off"
              value={otherAmount}
              onChange={(event) => setOtherAmount(event.target.value)}
              className={cn(INPUT, "mt-1 h-11")}
              aria-invalid={errors.amount ? true : undefined}
            />
          </label>
        ) : null}
        <FieldError id="hype-amount-error" message={errors.amount} />
      </fieldset>

      <div>
        <label className="block">
          <span className="text-sm font-semibold">Your name</span>
          <input
            name="name"
            autoComplete="name"
            maxLength={MAX_HYPE_NAME_LENGTH}
            defaultValue={typed?.name}
            disabled={anonymous}
            className={cn(INPUT, "mt-1 h-11 disabled:opacity-50")}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? "hype-name-error" : undefined}
          />
        </label>
        <FieldError id="hype-name-error" message={errors.name} />
        <label className="mt-2 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="anonymous"
            checked={anonymous}
            onChange={(event) => setAnonymous(event.target.checked)}
            className="size-4 accent-(--hub-accent)"
          />
          Hype anonymously
        </label>
      </div>

      <div>
        <label className="block">
          <span className="text-sm font-semibold">
            Message{" "}
            <span className="font-normal text-(--hub-muted)">(optional)</span>
          </span>
          <textarea
            name="message"
            rows={3}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            className={cn(INPUT, "mt-1 py-2")}
            aria-invalid={errors.message ? true : undefined}
            aria-describedby="hype-message-count"
          />
        </label>
        <p
          id="hype-message-count"
          className={cn(
            "mt-1 text-right text-xs text-(--hub-muted)",
            message.length > MAX_HYPE_MESSAGE_LENGTH &&
              "font-semibold text-(--hub-ink)",
          )}
        >
          {message.length}/{MAX_HYPE_MESSAGE_LENGTH}
        </p>
        <FieldError id="hype-message-error" message={errors.message} />
      </div>

      <div>
        <label className="block">
          <span className="text-sm font-semibold">Email for your receipt</span>
          <input
            name="email"
            type="email"
            autoComplete="email"
            defaultValue={typed?.email}
            className={cn(INPUT, "mt-1 h-11")}
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? "hype-email-error" : undefined}
          />
        </label>
        <FieldError id="hype-email-error" message={errors.email} />
      </div>

      <p className="text-sm text-(--hub-muted)" aria-live="polite">
        {total
          ? `You pay ${formatNaira(total.totalKobo)} (${formatNaira(total.chargeKobo)} card processing). Hypes can’t be refunded.`
          : "Hypes can’t be refunded."}
      </p>

      {state.message ? (
        <p role="alert" className="text-sm font-medium">
          {state.message}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={pending}
        className="h-12 w-full rounded-(--hub-radius) bg-(--hub-accent) font-semibold text-(--hub-accent-text) disabled:opacity-70"
      >
        {pending ? "Opening checkout…" : "Send a Hype"}
      </button>
    </>
  );
}
