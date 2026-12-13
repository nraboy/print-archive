import { loginRequestSchema } from "@print-archive/shared";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { CenteredPage } from "@/components/centered-page";
import { FormField } from "@/components/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useLogin } from "@/lib/auth";
import { serverErrors, zodFieldErrors, type FieldErrors } from "@/lib/forms";

export function LoginPage() {
  const login = useLogin();
  const [params] = useSearchParams();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const parsed = loginRequestSchema.safeParse({ username, password });
    if (!parsed.success) {
      setFieldErrors(zodFieldErrors(parsed.error));
      return;
    }
    setFieldErrors({});
    // On success the guest route guard redirects to ?next= (or home).
    login.mutate(parsed.data, {
      onError: (error) => {
        const { fields, message } = serverErrors(error);
        setFieldErrors(fields);
        setFormError(message);
      },
    });
  };

  const next = params.get("next");
  const registerHref = next
    ? `/register?next=${encodeURIComponent(next)}`
    : "/register";

  return (
    <CenteredPage>
      <Card>
        <CardHeader>
          <CardTitle>Log in</CardTitle>
          <CardDescription>Welcome back to Print Archive.</CardDescription>
        </CardHeader>
        <form onSubmit={onSubmit} noValidate>
          <CardContent className="grid gap-4">
            {formError && (
              <Alert variant="destructive">
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            )}
            <FormField
              label="Username"
              name="username"
              autoComplete="username"
              autoFocus
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              error={fieldErrors.username}
            />
            <FormField
              label="Password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={fieldErrors.password}
            />
          </CardContent>
          <CardFooter className="mt-6 flex flex-col gap-4">
            <Button type="submit" className="w-full" disabled={login.isPending}>
              {login.isPending ? "Logging in…" : "Log in"}
            </Button>
            <p className="text-muted-foreground text-sm">
              No account?{" "}
              <Link to={registerHref} className="text-foreground underline">
                Register
              </Link>
            </p>
          </CardFooter>
        </form>
      </Card>
    </CenteredPage>
  );
}
