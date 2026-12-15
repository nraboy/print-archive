import {
  categoryListResponseSchema,
  ownerListResponseSchema,
  projectListResponseSchema,
  projectResponseSchema,
  relatedProjectsResponseSchema,
  type Project,
} from "@print-archive/shared";
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { api } from "./api";
import {
  generateThumbnails,
  subscribeThumbnailJobs,
  thumbnailJobs,
  type ModelFormat,
  type ThumbnailJob,
} from "./thumbnails";

/** Every cached project page. */
export const projectsKey = ["projects"] as const;
export const projectKey = (id: string) => [...projectsKey, id] as const;
export const categoriesKey = ["categories"] as const;
/** Everything derived from the set of projects: lists, owners, related. */
const projectListsKey = ["project-lists"] as const;
const ownersKey = [...projectListsKey, "owners"] as const;
const relatedKey = (id: string) => [...projectListsKey, "related", id] as const;

/** Refreshes every list after projects are created, changed or deleted. */
export function invalidateProjectLists(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: projectListsKey });
  void queryClient.invalidateQueries({ queryKey: categoriesKey });
}

export interface ProjectFilters {
  q: string;
  category: string;
  owner: string;
  designer: string;
}

/** Newest-first projects, a page at a time (infinite scroll). */
export function useProjectList(filters: ProjectFilters) {
  return useInfiniteQuery({
    queryKey: [...projectListsKey, "list", filters],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => {
      const params = new URLSearchParams();
      if (filters.q) params.set("q", filters.q);
      if (filters.category) params.set("category", filters.category);
      if (filters.owner) params.set("owner", filters.owner);
      if (filters.designer) params.set("designer", filters.designer);
      if (pageParam) params.set("cursor", pageParam);
      const query = params.toString();
      return api.get(
        `/api/projects${query ? `?${query}` : ""}`,
        projectListResponseSchema,
        { signal },
      );
    },
    getNextPageParam: (last) => last.nextCursor,
    // Keep showing the previous results while a new search or filter loads.
    placeholderData: keepPreviousData,
  });
}

export function useOwners() {
  return useQuery({
    queryKey: ownersKey,
    queryFn: async ({ signal }) =>
      (await api.get("/api/owners", ownerListResponseSchema, { signal }))
        .owners,
  });
}

export function useRelatedProjects(id: string) {
  return useQuery({
    queryKey: relatedKey(id),
    queryFn: async ({ signal }) =>
      (
        await api.get(
          `/api/projects/${id}/related`,
          relatedProjectsResponseSchema,
          { signal },
        )
      ).projects,
  });
}

export function useProject(id: string) {
  return useQuery({
    queryKey: projectKey(id),
    queryFn: async ({ signal }) =>
      (await api.get(`/api/projects/${id}`, projectResponseSchema, { signal }))
        .project,
  });
}

export function useCategories() {
  return useQuery({
    queryKey: categoriesKey,
    queryFn: async ({ signal }) =>
      (await api.get("/api/categories", categoryListResponseSchema, { signal }))
        .categories,
  });
}

/** Stores a fresh project from a mutation response and refreshes lists. */
export function useStoreProject() {
  const queryClient = useQueryClient();
  return (project: Project) => {
    queryClient.setQueryData(projectKey(project.id), project);
    invalidateProjectLists(queryClient);
  };
}

const sizeFormat = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 1,
});

export function formatBytes(bytes: number): string {
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${sizeFormat.format(value)} ${units[unit]}`;
}

export const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
});

/** Renders and stores thumbnails in the background, refreshing the views. */
export function useGenerateThumbnails() {
  const store = useStoreProject();
  return (jobs: ThumbnailJob[]) => {
    if (jobs.length > 0) void generateThumbnails(jobs, store);
  };
}

export function useThumbnailJobs() {
  return useSyncExternalStore(subscribeThumbnailJobs, thumbnailJobs);
}

/** Re-fetches the project after a change that returns 204. */
export function useRefreshProject(projectId: string) {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({ queryKey: projectKey(projectId) });
}

/** What the 3D panel shows: a model file and how to read it. */
export interface ViewedModel {
  url: string;
  label: string;
  format: "stl" | "3mf";
  /** 3MF only: the plate to open on (default the first). */
  plate?: number;
}

/** Owner/admin: (re)render one version's snapshot in this browser. */
export function useThumbnailAction(
  versionId: string,
  downloadUrl: string,
  format: ModelFormat,
) {
  const generateThumbnails = useGenerateThumbnails();
  const jobs = useThumbnailJobs();
  return {
    busy: jobs.inProgress.has(versionId),
    failed: jobs.failed.has(versionId),
    run: () => generateThumbnails([{ versionId, source: downloadUrl, format }]),
  };
}
