/** Where signing in leads when no page was asked for. */
const SIGNED_IN_HOME = "/dashboard";

/** Only allow same-site absolute paths, so `?next=` can't redirect off-site. */
export function safeNextPath(next: string | null): string {
  if (!next || !/^\/(?![/\\])/.test(next)) return SIGNED_IN_HOME;
  return next;
}
