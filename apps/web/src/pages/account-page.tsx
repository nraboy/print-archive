import { changePasswordRequestSchema } from "@print-archive/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ActiveSessionsCard } from "@/components/active-sessions";
import { FormField } from "@/components/form-field";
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
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { api } from "@/lib/api";
import { useCurrentUser } from "@/lib/auth";
import { serverErrors, zodFieldErrors, type FieldErrors } from "@/lib/forms";
import { invalidateSessions } from "@/lib/sessions";

function ChangePasswordCard() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const queryClient = useQueryClient();

  const change = useMutation({
    mutationFn: (input: { currentPassword: string; newPassword: string }) =>
      api.postEmpty("/api/account/password", input),
  });

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setSaved(false);
    const parsed = changePasswordRequestSchema.safeParse({
      currentPassword,
      newPassword,
    });
    const errors = parsed.success ? {} : zodFieldErrors(parsed.error);
    if (newPassword !== confirm) errors.confirm = "Passwords don't match";
    setFieldErrors(errors);
    if (!parsed.success || errors.confirm) return;

    change.mutate(parsed.data, {
      onSuccess: () => {
        setSaved(true);
        void invalidateSessions(queryClient);
        setCurrentPassword("");
        setNewPassword("");
        setConfirm("");
      },
      onError: (error) => {
        const { fields, message } = serverErrors(error);
        setFieldErrors(fields);
        setFormError(message);
      },
    });
  };

  return (
    // Flat, like the project form's card.
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle>Change password</CardTitle>
        <CardDescription>
          You'll stay logged in here; other devices will be logged out.
        </CardDescription>
      </CardHeader>
      <form onSubmit={onSubmit} noValidate>
        <CardContent className="grid gap-5">
          {formError && (
            <Alert variant="destructive">
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          )}
          {saved && (
            <Alert>
              <AlertDescription>Password changed.</AlertDescription>
            </Alert>
          )}
          <FormField
            label="Current password"
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            error={fieldErrors.currentPassword}
          />
          <div className="grid gap-5 sm:grid-cols-2">
            <FormField
              label="New password"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              error={fieldErrors.newPassword}
            />
            <FormField
              label="Confirm new password"
              name="confirm"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              error={fieldErrors.confirm}
            />
          </div>
        </CardContent>
        <CardFooter className="mt-6">
          <Button type="submit" disabled={change.isPending}>
            {change.isPending ? "Saving…" : "Change password"}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

function OtherDevicesCard() {
  const queryClient = useQueryClient();
  const revoke = useMutation({
    mutationFn: () => api.postEmpty("/api/account/sessions/revoke-others"),
    onSuccess: () => invalidateSessions(queryClient),
  });

  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle>Other devices</CardTitle>
        <CardDescription>
          Log out everywhere else you're logged in, such as a lost phone or a
          shared computer. You'll stay logged in here.
        </CardDescription>
      </CardHeader>
      {(revoke.isSuccess || revoke.isError) && (
        <CardContent>
          <Alert variant={revoke.isError ? "destructive" : "default"}>
            <AlertDescription>
              {revoke.isError
                ? serverErrors(revoke.error).message
                : "Your other devices are logged out."}
            </AlertDescription>
          </Alert>
        </CardContent>
      )}
      <CardFooter>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline" disabled={revoke.isPending}>
              Log out other devices
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Log out other devices?</AlertDialogTitle>
              <AlertDialogDescription>
                They'll need your password to log in again. If someone else
                might know it, change your password instead.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => revoke.mutate()}>
                Log them out
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardFooter>
    </Card>
  );
}

export function AccountPage() {
  const { data: user } = useCurrentUser();
  if (!user) return null;

  return (
    <section className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Security</h1>
        <p className="text-muted-foreground mt-1 flex items-center gap-2">
          Logged in as <span className="text-foreground">{user.username}</span>
          {user.role === "admin" && <Badge variant="secondary">Admin</Badge>}
        </p>
      </div>
      <ChangePasswordCard />
      <ActiveSessionsCard />
      <OtherDevicesCard />
    </section>
  );
}
