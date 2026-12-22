// The small set of things lib/storage.ts needs from a place that keeps files.
// Two implementations exist while we move from Supabase Storage to Cloudflare
// R2 (docs/cloudflare-migration.md): object-store-supabase.ts and
// object-store-r2.ts, chosen by STORAGE_PROVIDER in object-store-select.ts.
// When the move is final the Supabase one is deleted (CLAUDE.md §2: no
// abstraction that outlives its second use).
//
// Types only, so tests and the browser-free code can import it.

/**
 * Where an object lives, in our words, not a provider's:
 * - "public": creators' pictures, readable by anyone through `publicUrl`
 *   (Supabase bucket `profile-photos`).
 * - "proof": screenshots of work, private (bucket `work-proof`).
 * - "campaign": campaign attachments and videos, private (bucket `campaign-files`).
 * Keys inside an area are the same on both providers.
 */
export type StoreArea = "public" | "proof" | "campaign";

export type PutOptions = {
  contentType: string;
  cacheControl?: string;
};

export type ObjectStore = {
  /** The permanent address of a "public" object. No request is made. */
  publicUrl(key: string): string;

  /** Stores an object; throws if the key is already taken (never overwrites). */
  put(
    area: StoreArea,
    key: string,
    bytes: Uint8Array,
    options: PutOptions,
  ): Promise<void>;

  /** The whole object, or null when it isn't there. Any other failure throws. */
  get(area: StoreArea, key: string): Promise<Uint8Array | null>;

  /** The first `length` bytes, or null when it isn't there. */
  getRange(
    area: StoreArea,
    key: string,
    length: number,
  ): Promise<Uint8Array | null>;

  /** The object's size, or null when it isn't there. */
  head(area: StoreArea, key: string): Promise<{ bytes: number } | null>;

  /** Deletes objects; a key that is already gone is not an error. */
  remove(area: StoreArea, keys: string[]): Promise<void>;

  /** Every key in the area that starts with `prefix`, without the area's own prefix. */
  list(area: StoreArea, prefix: string): Promise<string[]>;

  /** Copies inside one area. The destination must not exist yet. */
  copy(area: StoreArea, from: string, to: string): Promise<void>;

  /**
   * A link that reads one object for `seconds`. Signing doesn't check the
   * object exists. `downloadName` makes the browser save it under that name.
   */
  signedGetUrl(
    area: StoreArea,
    key: string,
    seconds: number,
    options?: { downloadName?: string },
  ): Promise<string>;

  /**
   * A link a browser can PUT one object to, once, for `seconds`. R2 signs the
   * declared type (and length, when `bytes` is given) into it, so a different
   * size is refused; Supabase
   * can't, so callers must re-check the size afterwards either way.
   */
  signedPutUrl(
    area: StoreArea,
    key: string,
    seconds: number,
    options: { contentType: string; bytes?: number },
  ): Promise<string>;
};
