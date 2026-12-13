import type { QueryClient } from "@tanstack/react-query";

export const sessionsQueryKey = ["account", "sessions"] as const;

/** For when other logins are ended some other way. */
export function invalidateSessions(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: sessionsQueryKey });
}
