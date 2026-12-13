import {
  collectionListResponseSchema,
  collectionResponseSchema,
  type CollectionInput,
} from "@print-archive/shared";
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { api } from "@/lib/api";

export const collectionsKey = ["collections"] as const;
const listKey = (projectId?: string) =>
  [...collectionsKey, "list", projectId ?? null] as const;
export const collectionKey = (id: string) =>
  [...collectionsKey, "one", id] as const;

export function invalidateCollections(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: collectionsKey });
}

/** My collections; with a project id, each says whether it holds it. */
export function useCollections(projectId?: string, enabled = true) {
  return useQuery({
    queryKey: listKey(projectId),
    enabled,
    queryFn: ({ signal }) =>
      api.get(
        projectId
          ? `/api/collections?projectId=${encodeURIComponent(projectId)}`
          : "/api/collections",
        collectionListResponseSchema,
        { signal },
      ),
  });
}

export function useCollection(id: string) {
  return useQuery({
    queryKey: collectionKey(id),
    queryFn: ({ signal }) =>
      api.get(`/api/collections/${id}`, collectionResponseSchema, { signal }),
  });
}

export function useCreateCollection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CollectionInput) =>
      api.post("/api/collections", input, collectionResponseSchema),
    onSuccess: () => invalidateCollections(queryClient),
  });
}

/** Adds or removes a project; every collection query is refreshed after. */
export function useToggleInCollection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      collectionId,
      projectId,
      add,
    }: {
      collectionId: string;
      projectId: string;
      add: boolean;
    }): Promise<void> => {
      const path = `/api/collections/${collectionId}/projects/${projectId}`;
      if (add) await api.put(path, undefined, collectionResponseSchema);
      else await api.delete(path);
    },
    onSettled: () => invalidateCollections(queryClient),
  });
}
