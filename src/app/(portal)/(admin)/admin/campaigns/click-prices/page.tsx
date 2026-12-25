import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import {
  HeaderSkeleton,
  PageLoading,
  PanelSkeleton,
} from "@/components/ui/skeleton";
import { requireRole } from "@/lib/auth";
import { listClickPrices } from "@/lib/db/click-prices";
import { listNiches } from "@/lib/db/creators";
import { KOBO_PER_NAIRA } from "@/lib/money";

import { removeClickPriceAction } from "./actions";
import { PriceForm } from "./price-form";

export const metadata: Metadata = { title: "Click prices" };

export default function ClickPricesPage() {
  return (
    <div className="max-w-4xl">
      <Suspense
        fallback={
          <PageLoading label="Loading the prices…">
            <HeaderSkeleton />
            <PanelSkeleton lines={6} />
          </PageLoading>
        }
      >
        <ClickPrices />
      </Suspense>
    </div>
  );
}

async function ClickPrices() {
  await requireRole("admin");
  const [prices, niches] = await Promise.all([listClickPrices(), listNiches()]);
  const naira = (kobo: number) => String(kobo / KOBO_PER_NAIRA);
  const general = prices.find((p) => p.niche === null);
  const own = niches.flatMap((niche) => {
    const price = prices.find((p) => p.niche === niche.slug);
    return price ? [{ niche, price }] : [];
  });
  const without = niches.filter((n) => !prices.some((p) => p.niche === n.slug));
  return (
    <>
      <PageHeader
        title="Click prices"
        lead="The lowest price per click a business can offer in each niche, and the price its form starts with. A campaign with several niches uses the highest of each. A change applies to campaigns sent for listing from now on."
      />
      <p className="mb-4 text-sm">
        <Link href="/admin/campaigns" className="link">
          Back to campaigns to review
        </Link>
      </p>
      <SectionCard id="general-price-title" title="General price" padded>
        <p className="mb-3 text-sm text-muted">
          For every niche without a price of its own.
        </p>
        {general && (
          <PriceForm
            niche="general"
            name="the general price"
            min={naira(general.minKobo)}
            suggested={naira(general.suggestedKobo)}
          />
        )}
      </SectionCard>
      <div className="mt-6">
        <SectionCard
          id="niche-price-title"
          title="Niches with their own price"
          padded
        >
          {own.length === 0 ? (
            <p className="text-muted">Every niche uses the general price.</p>
          ) : (
            <ul className="divide-y divide-hairline">
              {own.map(({ niche, price }) => (
                <li key={niche.slug} className="py-4 first:pt-0 last:pb-0">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <h3 className="font-semibold text-ink">{niche.name}</h3>
                    <form action={removeClickPriceAction}>
                      <input type="hidden" name="niche" value={niche.slug} />
                      <Button type="submit" variant="ghost">
                        Use the general price
                        <span className="sr-only"> for {niche.name}</span>
                      </Button>
                    </form>
                  </div>
                  <PriceForm
                    niche={niche.slug}
                    name={niche.name}
                    min={naira(price.minKobo)}
                    suggested={naira(price.suggestedKobo)}
                  />
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
      {without.length > 0 && (
        <div className="mt-6">
          <SectionCard
            id="add-price-title"
            title="Give a niche its own price"
            padded
          >
            <PriceForm
              // A fresh form once a niche has been added.
              key={without.length}
              choices={without.map((n) => ({ value: n.slug, label: n.name }))}
            />
          </SectionCard>
        </div>
      )}
    </>
  );
}
