// Seals the OAuth tokens of connected social accounts before they are stored, so
// a copy of the database alone can't be used to read anyone's account. Server
// only. Error messages never carry a token, a sealed value or the key.

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const VERSION = "v1";
const ALGORITHM = "aes-256-gcm";
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

export class SocialCryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SocialCryptoError";
  }
}

function key(): Buffer {
  const text = process.env.SOCIAL_TOKEN_KEY ?? "";
  if (text === "") {
    throw new SocialCryptoError("The social token key is not set");
  }
  const bytes = Buffer.from(text, "base64");
  if (bytes.length !== 32) {
    throw new SocialCryptoError(
      "The social token key must be 32 bytes, base64 encoded",
    );
  }
  return bytes;
}

/** `v1:<nonce>:<ciphertext>:<tag>`, each part base64. */
export function sealToken(plain: string): string {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(ALGORITHM, key(), nonce);
  const sealed = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [
    VERSION,
    nonce.toString("base64"),
    sealed.toString("base64"),
    cipher.getAuthTag().toString("base64"),
  ].join(":");
}

export function openToken(sealed: string): string {
  const [version, nonce, ciphertext, tag, ...rest] = sealed.split(":");
  if (
    version !== VERSION ||
    nonce === undefined ||
    ciphertext === undefined ||
    tag === undefined ||
    rest.length > 0
  ) {
    throw new SocialCryptoError("The stored token is not in a known format");
  }
  // Read outside the try, so a key that isn't set is reported as that.
  const secret = key();
  try {
    // The tag length is pinned because Node 22 otherwise accepts a tag cut
    // down to 4 bytes, which is far easier to forge.
    const decipher = createDecipheriv(
      ALGORITHM,
      secret,
      Buffer.from(nonce, "base64"),
      { authTagLength: TAG_BYTES },
    );
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertext, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new SocialCryptoError("The stored token could not be opened");
  }
}
