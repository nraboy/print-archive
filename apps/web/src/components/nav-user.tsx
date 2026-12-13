import { LogOut } from "lucide-react";
import { Link, useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { useCurrentUser, useLogout } from "@/lib/auth";

/**
 * The sidebar's footer: a greeting and log out for the signed-in user, or log
 * in / register links for visitors.
 */
export function NavUser({ onNavigate }: { onNavigate: () => void }) {
  const { data: user, isPending } = useCurrentUser();
  const logout = useLogout();
  const navigate = useNavigate();

  if (isPending) return null;

  if (!user) {
    return (
      <div className="flex items-center gap-2">
        <Button asChild variant="outline" size="sm" className="flex-1">
          <Link to="/login" onClick={onNavigate}>
            Log in
          </Link>
        </Button>
        <Button asChild size="sm" className="flex-1">
          <Link to="/register" onClick={onNavigate}>
            Register
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-2">
      <p className="truncate py-2 text-sm font-medium" title={user.username}>
        Welcome {user.username}
      </p>
      <Button
        variant="outline"
        size="sm"
        disabled={logout.isPending}
        onClick={() =>
          logout.mutate(undefined, {
            onSettled: () => {
              onNavigate();
              void navigate("/");
            },
          })
        }
      >
        <LogOut />
        Log out
      </Button>
    </div>
  );
}
