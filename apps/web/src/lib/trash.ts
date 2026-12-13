import { trashListResponseSchema } from "@print-archive/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { invalidateCollections } from "./collections";
import { invalidateProjectLists, projectKey } from "./projects";

/** Your own trash, or everyone's (admin). */
export type TrashScope = "mine" | "all";

export const trashPaths: Record<TrashScope, string> = {
  mine: "/api/trash",
  all: "/api/admin/trash",
};

const trashKey = ["trash"] as const;

export function useTrash(scope: TrashScope) {
  return useQuery({
    queryKey: [...trashKey, scope],
    queryFn: ({ signal }) =>
      api.get(trashPaths[scope], trashListResponseSchema, { signal }),
  });
}

/**
 * Refreshes everything that changes when a project is trashed, restored or
 * deleted: it appears in or leaves lists, counts and collections.
 */
export function useInvalidateTrashed() {
  const queryClient = useQueryClient();
  return (projectId?: string) => {
    // Dropped rather than refetched, so no stale page flashes up.
    if (projectId) {
      queryClient.removeQueries({ queryKey: projectKey(projectId) });
    }
    invalidateProjectLists(queryClient);
    void invalidateCollections(queryClient);
    for (const queryKey of [trashKey, ["dashboard"], ["admin"]]) {
      void queryClient.invalidateQueries({ queryKey });
    }
  };
}
