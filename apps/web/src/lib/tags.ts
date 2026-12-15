import { adminTagListResponseSchema } from "@print-archive/shared";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { invalidateProjectLists, projectsKey } from "@/lib/projects";

const adminTagsKey = ["admin", "tags"] as const;

export function useAdminTags() {
  return useQuery({
    queryKey: adminTagsKey,
    queryFn: async ({ signal }) =>
      (await api.get("/api/admin/tags", adminTagListResponseSchema, { signal }))
        .tags,
  });
}

/**
 * After a tag changes: the manager's list, search results and related
 * projects, and every cached project page (they show tag names).
 */
export function invalidateTags(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: adminTagsKey });
  void queryClient.invalidateQueries({ queryKey: projectsKey });
  invalidateProjectLists(queryClient);
}
