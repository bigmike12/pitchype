/**
 * The one character a business without a logo shows in its place: the first
 * letter or digit of its name, upper-cased ("?" when the name has neither).
 * `Array.from` keeps a character made of several code units whole.
 */
export function logoInitial(name: string): string {
  const first = Array.from(name).find((char) => /[\p{L}\p{N}]/u.test(char));
  return first ? first.toLocaleUpperCase("en") : "?";
}
