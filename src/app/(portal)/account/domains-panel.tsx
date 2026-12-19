"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { verificationRecord } from "@/lib/domain-verify";
import type { BusinessDomain } from "@/lib/db/domains";

import {
  addDomainAction,
  checkDomainAction,
  removeDomainAction,
  type DomainState,
} from "./domain-actions";

export function DomainsPanel({ domains }: { domains: BusinessDomain[] }) {
  const [state, formAction] = useActionState<DomainState, FormData>(
    addDomainAction,
    { status: "idle" },
  );

  return (
    <div className="max-w-xl space-y-5">
      {domains.map((d) => (
        <div
          key={d.domain}
          className="rounded-card bg-canvas p-4 ring-1 ring-hairline"
        >
          <p className="font-medium text-ink">
            {d.domain}{" "}
            <span className="text-sm font-normal text-muted">
              {d.verified ? "Verified" : "Not verified yet"}
            </span>
          </p>
          {!d.verified && (
            <>
              <p className="mt-2 text-sm">
                In your domain’s DNS settings, add a TXT record with the name{" "}
                <strong>@</strong> and this value, then check. DNS can take a
                little while to update.
              </p>
              <p className="mt-2 break-all rounded-card bg-white p-3 font-mono text-sm ring-1 ring-hairline">
                {verificationRecord(d.token)}
              </p>
              <form action={checkDomainAction} className="mt-3">
                <input type="hidden" name="domain" value={d.domain} />
                <Button type="submit" variant="secondary">
                  Check now
                </Button>
              </form>
            </>
          )}
          <form action={removeDomainAction} className="mt-3">
            <input type="hidden" name="domain" value={d.domain} />
            <Button type="submit" variant="ghost">
              Remove
            </Button>
          </form>
        </div>
      ))}
      <form action={formAction} className="space-y-3">
        <TextField
          label="Add a website"
          name="domain"
          placeholder="example.com"
          hint="The site your campaign links point to. Subdomains are covered."
          autoComplete="off"
        />
        <Button type="submit">Add website</Button>
        <FormMessage status={state.status} message={state.message} />
      </form>
    </div>
  );
}
