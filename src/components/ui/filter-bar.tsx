import { X } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { AutoFilterForm } from "@/components/ui/auto-filter-form";
import { cn } from "@/lib/utils";

export type ActiveFilter = {
  /** The filter's name, e.g. "Niche". */
  label: string;
  /** What it is set to, e.g. "Food and drinks". */
  value: string;
  /** The same page with this one filter removed. */
  href: string;
};

/** `action` with `params` as its query string, leaving out empty values. */
export function filterHref(
  action: string,
  params: Record<string, string | undefined>,
) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) query.set(key, value);
  }
  const text = query.toString();
  return text ? `${action}?${text}` : action;
}

/**
 * The toolbar above a list: one slim white card with the fields in a row;
 * filters that are on show underneath as chips (each one a link that drops
 * just that filter) beside "Clear all". The fields apply themselves (a choice
 * at once, a search after a pause), so there is no button. `footer` is an
 * optional row beside the fields for a control that isn't a field (a
 * checkbox). `fieldsClassName` is the grid the fields sit in.
 */
export function FilterBar({
  action,
  label,
  active,
  fieldsClassName,
  footer,
  children,
}: {
  action: string;
  /** The form's accessible name, e.g. "Filter creators". */
  label: string;
  active: ActiveFilter[];
  fieldsClassName: string;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <AutoFilterForm
      action={action}
      aria-label={label}
      className="rounded-card p-3 panel sm:p-4"
    >
      {footer ? (
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className={cn("min-w-0 flex-1 gap-3", fieldsClassName)}>
            {children}
          </div>
          {footer}
        </div>
      ) : (
        <div className={cn("min-w-0 gap-3", fieldsClassName)}>{children}</div>
      )}

      {active.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-hairline pt-3">
          <ul aria-label="Active filters" className="contents">
            {active.map((filter) => (
              <li key={filter.label}>
                <Link
                  href={filter.href}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-soft px-3 text-[0.8125rem] ring-1 ring-hairline hover:ring-ink lg:min-h-8 motion-safe:transition-shadow"
                >
                  <span className="text-muted">{filter.label}</span>
                  <span className="font-medium text-ink">{filter.value}</span>
                  <X aria-hidden="true" className="size-3.5 text-ink" />
                  <span className="sr-only">Remove {filter.label} filter</span>
                </Link>
              </li>
            ))}
          </ul>
          <Link
            href={action}
            className="link ml-auto inline-flex min-h-11 items-center text-[0.8125rem] font-medium lg:min-h-8"
          >
            Clear all
          </Link>
        </div>
      )}
    </AutoFilterForm>
  );
}
