// Small helpers shared by the form parsers. Kept free of framework imports so
// the parsers can be unit-tested with Node's test runner.

export type FieldErrors<Field extends string> = Partial<Record<Field, string>>;

export type Parsed<Value, Field extends string> =
  | { ok: true; value: Value }
  // `values` is what was typed (never passwords), so the form can show it again.
  | {
      ok: false;
      errors: FieldErrors<Field>;
      values: Partial<Record<Field, string>>;
    };

/** What a form's server action returns, for `useActionState`. */
export type FormState<Field extends string> = {
  status: "idle" | "error" | "success";
  /** Form-level message, shown above the submit button. */
  message?: string;
  errors?: FieldErrors<Field>;
  values?: Partial<Record<Field, string>>;
};

/** A text field's value, or "" for missing or non-text values. */
export function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

const UUID_SHAPE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for the shape of a UUID; the database still decides whether it exists. */
export function isUuid(value: string): boolean {
  return UUID_SHAPE.test(value);
}

/**
 * What was typed in a form, as strings, so a refused save can show it again.
 * A field sent more than once (a list of points, ticked boxes) is its values
 * joined by new lines, each trimmed; read it back with splitRepeated().
 * Action bookkeeping fields and files are left out.
 */
export function typedValues(form: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [name, value] of form.entries()) {
    if (typeof value !== "string" || name.startsWith("$ACTION")) continue;
    values[name] = Object.hasOwn(values, name)
      ? `${values[name]}\n${value.trim()}`
      : value.trim();
  }
  return values;
}

/** The values of a repeated field joined by typedValues(), one per row; none for "" or missing. */
export function splitRepeated(joined: string | undefined): string[] {
  return joined === undefined || joined === "" ? [] : joined.split("\n");
}
