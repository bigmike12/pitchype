// What a social_connections row means to the app. Pure, so it can be
// unit-tested; lib/db/social.ts does the reading.

export type SocialPlatform = "tiktok" | "youtube" | "instagram";

/**
 * What a platform's refresh and code exchange give back, whichever platform:
 * the token layer stores and reuses exactly this. TikTok's `TokenSet` is the
 * same shape plus its open id.
 */
export type ProviderTokens = {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
  grantedScopes: string[];
};

export type SocialStatus = "connected" | "needs_reconnect";

/** What a creator may see about their own connection: never a token. */
export type OwnSocialConnection = {
  platform: SocialPlatform;
  handle: string;
  scopes: string[];
  status: SocialStatus;
  connectedAt: string;
  lastReadAt: string | null;
  lastError: string | null;
  /** Whether the creator lets businesses they work with see figures read from this account. */
  sharing: boolean;
};

/** A connection with its tokens opened, for server code that calls a platform. */
export type StoredConnection = {
  userId: string;
  platform: SocialPlatform;
  externalId: string;
  handle: string;
  /** What the creator granted, which may be less than we asked for. */
  scopes: string[];
  status: SocialStatus;
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
  lastReadAt: Date | null;
};

type OwnConnectionRow = {
  platform: string;
  handle: string;
  scopes: string[];
  status: string;
  connected_at: string;
  last_read_at: string | null;
  last_error: string | null;
  sharing: boolean;
};

type StoredConnectionRow = {
  user_id: string;
  platform: string;
  external_id: string;
  handle: string;
  scopes: string[];
  status: string;
  access_token_enc: string;
  refresh_token_enc: string;
  access_expires_at: string;
  refresh_expires_at: string;
  last_read_at: string | null;
};

// Anything but "connected" stops us calling the platform for the account.
const statusOf = (value: string): SocialStatus =>
  value === "connected" ? "connected" : "needs_reconnect";

// Both mappers name every field: spreading a row could carry a token along.

export function mapOwnConnection(row: OwnConnectionRow): OwnSocialConnection {
  return {
    platform: row.platform as SocialPlatform,
    handle: row.handle,
    scopes: row.scopes,
    status: statusOf(row.status),
    connectedAt: row.connected_at,
    lastReadAt: row.last_read_at,
    lastError: row.last_error,
    sharing: row.sharing,
  };
}

export function mapStored(
  row: StoredConnectionRow,
  open: (sealed: string) => string,
): StoredConnection {
  return {
    userId: row.user_id,
    platform: row.platform as SocialPlatform,
    externalId: row.external_id,
    handle: row.handle,
    scopes: row.scopes,
    status: statusOf(row.status),
    accessToken: open(row.access_token_enc),
    refreshToken: open(row.refresh_token_enc),
    accessExpiresAt: new Date(row.access_expires_at),
    refreshExpiresAt: new Date(row.refresh_expires_at),
    lastReadAt: row.last_read_at === null ? null : new Date(row.last_read_at),
  };
}
