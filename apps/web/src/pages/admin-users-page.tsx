import {
  createUserRequestSchema,
  resetPasswordRequestSchema,
  authUserResponseSchema,
  usersListResponseSchema,
  type AdminUser,
  type DeleteUserProjects,
  type User,
} from "@print-archive/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, LogOut, Trash2, UserPlus } from "lucide-react";
import { useState } from "react";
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
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api } from "@/lib/api";
import { serverErrors, zodFieldErrors, type FieldErrors } from "@/lib/forms";
import { invalidateProjectLists } from "@/lib/projects";

const usersQueryKey = ["admin", "users"] as const;

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

function CreateUserDialog() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: (input: { username: string; password: string }) =>
      api.post("/api/admin/users", input, authUserResponseSchema),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: usersQueryKey }),
  });

  const reset = () => {
    setUsername("");
    setPassword("");
    setFieldErrors({});
    setFormError(null);
  };

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const parsed = createUserRequestSchema.safeParse({ username, password });
    if (!parsed.success) {
      setFieldErrors(zodFieldErrors(parsed.error));
      return;
    }
    setFieldErrors({});
    create.mutate(parsed.data, {
      onSuccess: () => {
        setOpen(false);
        reset();
      },
      onError: (error) => {
        const { fields, message } = serverErrors(error);
        setFieldErrors(fields);
        setFormError(message);
      },
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <UserPlus />
          Add user
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Add user</DialogTitle>
            <DialogDescription>
              Share the password with them; they can change it from their
              Security page.
            </DialogDescription>
          </DialogHeader>
          {formError && (
            <Alert variant="destructive">
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          )}
          <FormField
            label="Username"
            name="username"
            autoComplete="off"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            error={fieldErrors.username}
          />
          <FormField
            label="Password"
            name="password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={fieldErrors.password}
          />
          <DialogFooter>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? "Adding…" : "Add user"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ResetPasswordDialog({ user }: { user: User }) {
  const [open, setOpen] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState<string | undefined>();

  const resetPassword = useMutation({
    mutationFn: (input: { newPassword: string }) =>
      api.postEmpty(`/api/admin/users/${user.id}/password`, input),
  });

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = resetPasswordRequestSchema.safeParse({ newPassword });
    if (!parsed.success) {
      setError(zodFieldErrors(parsed.error).newPassword);
      return;
    }
    setError(undefined);
    resetPassword.mutate(parsed.data, {
      onSuccess: () => {
        setOpen(false);
        setNewPassword("");
      },
      onError: (err) => {
        const { fields, message } = serverErrors(err);
        setError(fields.newPassword ?? message ?? undefined);
      },
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setNewPassword("");
          setError(undefined);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Reset password for ${user.username}`}
        >
          <KeyRound />
          Reset password
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Reset password for {user.username}</DialogTitle>
            <DialogDescription>
              They'll be logged out everywhere and must log in with the new
              password.
            </DialogDescription>
          </DialogHeader>
          <FormField
            label="New password"
            name="newPassword"
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            error={error}
          />
          <DialogFooter>
            <Button type="submit" disabled={resetPassword.isPending}>
              {resetPassword.isPending ? "Saving…" : "Reset password"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteUserButton({ user }: { user: AdminUser }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<DeleteUserProjects>("absorb");
  const [error, setError] = useState<string | null>(null);
  const count = user.projectCount;

  const remove = useMutation({
    mutationFn: () =>
      api.delete(
        `/api/admin/users/${user.id}${count > 0 ? `?projects=${choice}` : ""}`,
      ),
    onSuccess: () => {
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: usersQueryKey });
      invalidateProjectLists(queryClient);
    },
    onError: (err) => setError(serverErrors(err).message),
  });

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setError(null);
      }}
    >
      <AlertDialogTrigger asChild>
        <Button
          variant="ghost-destructive"
          size="sm"
          aria-label={`Delete ${user.username}`}
        >
          <Trash2 />
          Delete
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {user.username}?</AlertDialogTitle>
          <AlertDialogDescription>
            Their account and collections are removed permanently, and they're
            logged out everywhere.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {count > 0 && (
          <fieldset className="grid gap-3">
            <legend className="mb-3 text-sm font-medium">
              They own {count} project{count === 1 ? "" : "s"}
              {user.trashedProjectCount > 0 &&
                ` (${user.trashedProjectCount} in the trash)`}
              . What should happen to {count === 1 ? "it" : "them"}?
            </legend>
            <RadioGroup
              value={choice}
              onValueChange={(value) => setChoice(value as DeleteUserProjects)}
            >
              <div className="flex items-center gap-2">
                <RadioGroupItem value="absorb" id={`absorb-${user.id}`} />
                <Label htmlFor={`absorb-${user.id}`}>
                  Move them to my account
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <RadioGroupItem value="delete" id={`delete-${user.id}`} />
                <Label htmlFor={`delete-${user.id}`}>
                  Delete them and their files
                </Label>
              </div>
            </RadioGroup>
          </fieldset>
        )}
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={remove.isPending}
            onClick={(event) => {
              // Stay open until it's done, so a failure can be shown here.
              event.preventDefault();
              setError(null);
              remove.mutate();
            }}
          >
            Delete user
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function LogOutAllButton({
  onConfirm,
  disabled,
}: {
  onConfirm: () => void;
  disabled: boolean;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" disabled={disabled}>
          <LogOut />
          Log out all users
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Log out all users?</AlertDialogTitle>
          <AlertDialogDescription>
            Everyone has to log in again, including you on your other devices.
            You'll stay logged in here.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>
            Log everyone out
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function AdminUsersPage() {
  const logOutAll = useMutation({
    mutationFn: () => api.postEmpty("/api/admin/users/sessions/revoke-all"),
  });
  const users = useQuery({
    queryKey: usersQueryKey,
    queryFn: ({ signal }) =>
      api.get("/api/admin/users", usersListResponseSchema, { signal }),
  });

  return (
    <section className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Users</h1>
          <p className="text-muted-foreground mt-1">
            Everyone with an account on this Print Archive.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <LogOutAllButton
            onConfirm={() => logOutAll.mutate()}
            disabled={logOutAll.isPending}
          />
          <CreateUserDialog />
        </div>
      </div>

      {(logOutAll.isSuccess || logOutAll.isError) && (
        <Alert variant={logOutAll.isError ? "destructive" : "default"}>
          <AlertDescription>
            {logOutAll.isError
              ? serverErrors(logOutAll.error).message
              : "Everyone else is logged out."}
          </AlertDescription>
        </Alert>
      )}

      {users.isError && (
        <Alert variant="destructive">
          <AlertDescription>Couldn't load users.</AlertDescription>
        </Alert>
      )}

      {users.data && (
        <div className="bg-card rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Username</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Projects</TableHead>
                <TableHead>Joined</TableHead>
                <TableHead className="text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.data.users.map((user) => (
                <TableRow key={user.id}>
                  <TableCell className="font-medium">{user.username}</TableCell>
                  <TableCell>
                    {user.role === "admin" ? (
                      <Badge>Admin</Badge>
                    ) : (
                      <Badge variant="secondary">User</Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    {user.projectCount - user.trashedProjectCount}
                  </TableCell>
                  <TableCell>
                    {dateFormat.format(new Date(user.createdAt))}
                  </TableCell>
                  <TableCell className="text-right">
                    {user.role !== "admin" && (
                      <div className="flex justify-end gap-1">
                        <ResetPasswordDialog user={user} />
                        <DeleteUserButton user={user} />
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}
