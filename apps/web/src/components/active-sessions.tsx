import { sessionListResponseSchema, type Session } from "@print-archive/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Monitor, Smartphone, Tablet } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { serverErrors } from "@/lib/forms";
import { invalidateSessions, sessionsQueryKey } from "@/lib/sessions";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const formatDate = (iso: string) => dateFormat.format(new Date(iso));

const ICONS = { desktop: Monitor, phone: Smartphone, tablet: Tablet };

function deviceName({ browser, platform }: Session): string {
  if (browser && platform) return `${browser} on ${platform}`;
  return browser ?? platform ?? "Unknown device";
}

function SessionRow({ session }: { session: Session }) {
  const queryClient = useQueryClient();
  const revoke = useMutation({
    mutationFn: () => api.delete(`/api/account/sessions/${session.id}`),
    // Also on failure: it may already have ended.
    onSettled: () => invalidateSessions(queryClient),
  });
  const Icon = ICONS[session.deviceType ?? "desktop"];
  const name = deviceName(session);

  return (
    <li className="flex items-center gap-3 py-3">
      <Icon className="text-muted-foreground size-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          {name}
          {session.current && <Badge variant="secondary">This device</Badge>}
        </p>
        <p className="text-muted-foreground text-sm">
          {[
            session.ipAddress,
            `Logged in ${formatDate(session.createdAt)}`,
            !session.current && `Last active ${formatDate(session.lastUsedAt)}`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {revoke.isError && (
          <p role="alert" className="text-destructive text-sm">
            {serverErrors(revoke.error).message}
          </p>
        )}
      </div>
      {!session.current && (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              disabled={revoke.isPending}
              aria-label={`Log out ${name}`}
            >
              Log out
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Log out {name}?</AlertDialogTitle>
              <AlertDialogDescription>
                It will need your password to log in again.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => revoke.mutate()}>
                Log it out
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </li>
  );
}

export function ActiveSessionsCard() {
  const sessions = useQuery({
    queryKey: sessionsQueryKey,
    queryFn: ({ signal }) =>
      api.get("/api/account/sessions", sessionListResponseSchema, { signal }),
  });

  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle>Active sessions</CardTitle>
        <CardDescription>Where you're logged in.</CardDescription>
      </CardHeader>
      <CardContent>
        {sessions.isPending ? (
          <Skeleton className="h-12 w-full" />
        ) : sessions.isError ? (
          <Alert variant="destructive">
            <AlertDescription>
              {serverErrors(sessions.error).message}
            </AlertDescription>
          </Alert>
        ) : (
          <ul className="divide-y">
            {/* This device first. */}
            {[...sessions.data.sessions]
              .sort((a, b) => Number(b.current) - Number(a.current))
              .map((session) => (
                <SessionRow key={session.id} session={session} />
              ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
