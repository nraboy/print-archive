import { collectionInputSchema, TITLE_MAX } from "@print-archive/shared";
import { useId, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { serverErrors, zodFieldErrors, type FieldErrors } from "@/lib/forms";

export interface CollectionValues {
  name: string;
  description: string;
}

/** Create or edit a collection's name and description (controlled open). */
export function CollectionDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  initial = { name: "", description: "" },
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  submitLabel: string;
  initial?: CollectionValues;
  onSubmit: (values: CollectionValues) => Promise<unknown>;
}) {
  const id = useId();
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = collectionInputSchema.safeParse(values);
    if (!parsed.success) return setErrors(zodFieldErrors(parsed.error));
    setErrors({});
    setError(null);
    setSaving(true);
    try {
      await onSubmit({
        name: parsed.data.name,
        description: parsed.data.description,
      });
      onOpenChange(false);
    } catch (err) {
      const server = serverErrors(err);
      setErrors(server.fields);
      setError(server.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setValues(initial);
          setErrors({});
          setError(null);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <form
          onSubmit={(e) => void submit(e)}
          noValidate
          className="grid gap-4"
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <div className="grid gap-2">
            <Label htmlFor={`${id}-name`}>Name</Label>
            <Input
              id={`${id}-name`}
              value={values.name}
              maxLength={TITLE_MAX}
              aria-invalid={!!errors.name}
              onChange={(e) => setValues({ ...values, name: e.target.value })}
            />
            {errors.name && (
              <p className="text-destructive text-sm">{errors.name}</p>
            )}
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${id}-description`}>Description (optional)</Label>
            <Textarea
              id={`${id}-description`}
              rows={3}
              value={values.description}
              aria-invalid={!!errors.description}
              onChange={(e) =>
                setValues({ ...values, description: e.target.value })
              }
            />
            {errors.description && (
              <p className="text-destructive text-sm">{errors.description}</p>
            )}
          </div>
          <DialogFooter>
            <Button type="submit" disabled={saving}>
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
