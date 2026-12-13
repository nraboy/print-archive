import {
  authUserResponseSchema,
  type LoginRequest,
  type RegisterRequest,
  type User,
} from "@print-archive/shared";
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { api, isUnauthorized } from "./api";

export const meQueryKey = ["auth", "me"] as const;

/** The logged-in user, or null for anonymous visitors. */
export function useCurrentUser() {
  return useQuery({
    queryKey: meQueryKey,
    queryFn: async ({ signal }): Promise<User | null> => {
      try {
        const res = await api.get("/api/auth/me", authUserResponseSchema, {
          signal,
        });
        return res.user;
      } catch (error) {
        if (isUnauthorized(error)) return null;
        throw error;
      }
    },
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}

/** Whether to show a project's editing controls; the server enforces it. */
export function useCanEdit(project: { owner: { id: string } }): boolean {
  const { data: user } = useCurrentUser();
  return !!user && (user.role === "admin" || user.id === project.owner.id);
}

function setUser(queryClient: QueryClient, user: User | null) {
  queryClient.setQueryData(meQueryKey, user);
}

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: LoginRequest) =>
      api.post("/api/auth/login", input, authUserResponseSchema),
    onSuccess: ({ user }) => setUser(queryClient, user),
  });
}

export function useRegister() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RegisterRequest) =>
      api.post("/api/auth/register", input, authUserResponseSchema),
    onSuccess: ({ user }) => setUser(queryClient, user),
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.postEmpty("/api/auth/logout"),
    onSettled: () => {
      // Drop everything cached for the previous user.
      queryClient.clear();
      setUser(queryClient, null);
    },
  });
}

/**
 * For a session the server no longer accepts: drops the user and, as on log
 * out, everything cached for them. Does nothing for a visitor.
 */
export function handleSessionExpired(queryClient: QueryClient) {
  return () => {
    if (!queryClient.getQueryData(meQueryKey)) return;
    setUser(queryClient, null);
    void queryClient.resetQueries({
      predicate: (query) => query.queryKey[0] !== meQueryKey[0],
    });
  };
}
