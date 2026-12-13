import { Navigate, Outlet, useLocation, useSearchParams } from "react-router";
import { safeNextPath } from "@/lib/navigation";
import { useCurrentUser } from "@/lib/auth";
import { NotFoundPage } from "@/pages/not-found-page";

/** Only logged-in users; others go to the login page and come back after. */
export function RequireAuth() {
  const { data: user, isPending } = useCurrentUser();
  const location = useLocation();

  if (isPending) return null;
  if (!user) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  return <Outlet />;
}

/** Admin-only pages look like they don't exist to everyone else. */
export function RequireAdmin() {
  const { data: user, isPending } = useCurrentUser();
  if (isPending) return null;
  if (user?.role !== "admin") return <NotFoundPage />;
  return <Outlet />;
}

/**
 * Login/register pages send logged-in users onward: to `?next=` when it's a
 * same-site path, otherwise to their dashboard. This also performs the post-login redirect.
 */
export function RequireGuest() {
  const { data: user, isPending } = useCurrentUser();
  const [params] = useSearchParams();
  if (isPending) return null;
  if (user) return <Navigate to={safeNextPath(params.get("next"))} replace />;
  return <Outlet />;
}
