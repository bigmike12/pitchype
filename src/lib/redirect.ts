// Where to send someone after they sign in or finish signing up (`?next=`).
// Only a path on this site is allowed: anything else could be used in a link
// that signs people in and then lands them on someone else's page.

const MAX_LENGTH = 300;
const CONTROL = /[\u0000-\u001f\u007f]/;

/**
 * `raw` when it is a plain path on this site ("/creators/ada?line=abc#request"),
 * otherwise null. Refuses another host in any spelling a browser accepts (`//`,
 * `/\`, a scheme, or those slashes percent-encoded), control characters, and
 * anything over 300 characters.
 */
export function safeNext(raw: string | null | undefined): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_LENGTH) {
    return null;
  }
  if (!isLocalPath(raw)) return null;

  // What a browser or proxy would see once the escapes are undone.
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  return isLocalPath(decoded) ? raw : null;
}

function isLocalPath(path: string): boolean {
  return (
    path.startsWith("/") &&
    !path.startsWith("//") &&
    !path.includes("\\") &&
    !CONTROL.test(path)
  );
}
