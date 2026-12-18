// Form fields, part of the design system: one look for every text-like
// control on the site (auth, onboarding, profiles, campaigns). Labels are always visible;
// hints and errors are wired to the control for screen readers.

import type { LucideIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { SelectInput } from "@/components/ui/select-input";
import { cn } from "@/lib/utils";

const controlClass =
  "block h-12 w-full rounded-control border bg-surface text-base text-ink shadow-[0_1px_2px_rgb(14_14_16/0.04)] placeholder:text-muted focus-visible:border-ink focus-visible:shadow-[0_0_0_4px_rgb(91_61_245/0.12)] motion-safe:transition-[border-color,box-shadow]";

export function controlClasses({
  error,
  icon,
  trailing,
  compact,
}: {
  error?: string;
  icon?: boolean;
  trailing?: boolean;
  /** 44px (36px from 1024px) instead of 48px, for filter toolbars. */
  compact?: boolean;
}) {
  return cn(
    controlClass,
    compact && "h-11 lg:h-9 lg:text-sm",
    error ? "border-danger" : "border-field",
    icon ? (compact ? "pl-9" : "pl-11") : compact ? "pl-3" : "pl-4",
    trailing ? (compact ? "pr-8" : "pr-14") : compact ? "pr-3.5" : "pr-4",
  );
}

export function describedBy(id: string, hint?: ReactNode, error?: string) {
  return (
    [hint ? `${id}-hint` : null, error ? `${id}-error` : null]
      .filter(Boolean)
      .join(" ") || undefined
  );
}

/** Label row; `aside` sits at the right end (e.g. "Forgot your password?"). */
export function FieldLabel({
  htmlFor,
  children,
  aside,
  compact,
}: {
  htmlFor: string;
  children: ReactNode;
  aside?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <label
        htmlFor={htmlFor}
        className={
          compact
            ? "text-[0.8125rem] font-medium text-muted"
            : "font-semibold text-ink"
        }
      >
        {children}
      </label>
      {aside && <span className="text-sm">{aside}</span>}
    </div>
  );
}

export function FieldIcon({
  icon: Icon,
  compact,
}: {
  icon: LucideIcon;
  compact?: boolean;
}) {
  return (
    <Icon
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute top-1/2 -translate-y-1/2 text-muted",
        compact ? "left-3 size-4" : "left-4 size-[1.125rem]",
      )}
    />
  );
}

export function FieldMessages({
  id,
  hint,
  error,
}: {
  id: string;
  hint?: ReactNode;
  error?: string;
}) {
  return (
    <>
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p
          id={`${id}-error`}
          className="mt-1.5 text-sm font-medium text-danger"
        >
          {error}
        </p>
      )}
    </>
  );
}

type FieldProps = {
  label: string;
  name: string;
  /** Defaults to `name`; set it when a page has two fields with one name. */
  id?: string;
  hint?: ReactNode;
  error?: string;
  icon?: LucideIcon;
  labelAside?: ReactNode;
};

export function TextField({
  label,
  name,
  id = name,
  hint,
  error,
  icon,
  labelAside,
  compact,
  className,
  ...input
}: FieldProps & {
  /** A smaller label and control, for filter toolbars. */
  compact?: boolean;
} & Omit<ComponentProps<"input">, "name" | "id">) {
  return (
    <div className={className}>
      <FieldLabel htmlFor={id} aside={labelAside} compact={compact}>
        {label}
      </FieldLabel>
      <div className={compact ? "relative mt-1.5" : "relative mt-2"}>
        {icon && <FieldIcon icon={icon} compact={compact} />}
        <input
          id={id}
          name={name}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, hint, error)}
          className={controlClasses({ error, icon: Boolean(icon), compact })}
          {...input}
        />
      </div>
      <FieldMessages id={id} hint={hint} error={error} />
    </div>
  );
}

/**
 * Classes for a Radix select's trigger: the same field look as the other
 * controls, with the chevron at the field's size (smaller in filter toolbars).
 */
export function selectClasses({
  error,
  icon,
  compact,
}: {
  error?: string;
  icon?: boolean;
  /** 44px (36px from 1024px) instead of 48px, for filter toolbars. */
  compact?: boolean;
}) {
  return cn(
    // No trailing padding: the chevron is laid out by the trigger itself
    // (justify-between), so it sits at the field's right edge, not inside a
    // reserved gutter.
    controlClasses({ error, icon, compact }),
    "flex",
    !compact && "[&>svg]:size-5 [&>svg]:text-ink",
  );
}

export function SelectField({
  label,
  name,
  id = name,
  options,
  placeholder,
  hint,
  error,
  icon,
  compact,
  className,
  defaultValue,
  value,
  onValueChange,
  required,
}: FieldProps & {
  options: { value: string; label: string }[];
  placeholder: string;
  /** A smaller label and control, for filter toolbars. */
  compact?: boolean;
  defaultValue?: string;
  /** Controlled: the chosen value, and what to do when it changes. */
  value?: string;
  onValueChange?: (value: string) => void;
  required?: boolean;
  className?: string;
}) {
  return (
    <div className={className}>
      <FieldLabel htmlFor={id} compact={compact}>
        {label}
      </FieldLabel>
      <div className={compact ? "relative mt-1.5" : "relative mt-2"}>
        {icon && <FieldIcon icon={icon} />}
        <SelectInput
          // A select keeps the choice it started with, so remount when the
          // default changes. After a save or a failed submit it then shows
          // what the server returned, not an old value that would be sent again.
          key={String(defaultValue ?? "")}
          id={id}
          name={name}
          options={options}
          placeholder={placeholder}
          defaultValue={defaultValue}
          value={value}
          onValueChange={onValueChange}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, hint, error)}
          className={selectClasses({ error, icon: Boolean(icon), compact })}
        />
      </div>
      <FieldMessages id={id} hint={hint} error={error} />
    </div>
  );
}

export function TextAreaField({
  label,
  name,
  id = name,
  hint,
  error,
  labelAside,
  optional,
  className,
  ...textarea
}: Omit<FieldProps, "icon"> & {
  /** Adds "(optional)" after the label. */
  optional?: boolean;
} & Omit<ComponentProps<"textarea">, "name" | "id">) {
  return (
    <div className={className}>
      <FieldLabel htmlFor={id} aside={labelAside}>
        {label}
        {optional && (
          <span className="font-normal text-muted"> (optional)</span>
        )}
      </FieldLabel>
      <textarea
        id={id}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        className={cn(
          "mt-2 block w-full rounded-control border bg-surface px-4 py-3 text-base text-ink shadow-[0_1px_2px_rgb(14_14_16/0.04)] focus-visible:border-ink focus-visible:shadow-[0_0_0_4px_rgb(91_61_245/0.12)] motion-safe:transition-[border-color,box-shadow]",
          error ? "border-danger" : "border-field",
        )}
        {...textarea}
      />
      <FieldMessages id={id} hint={hint} error={error} />
    </div>
  );
}
