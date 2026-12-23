/** Returns `next` only if it is a path on this site, so /login?next= cannot redirect elsewhere. */
export function safeNextPath(next: string): string {
  // Browsers read a backslash as a slash, so "/\\evil.test" would leave the site just like "//evil.test".
  return /^\/(?![/\\])/.test(next) ? next : '/';
}
