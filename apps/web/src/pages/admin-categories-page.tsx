import {
  categoryInputSchema,
  categoryResponseSchema,
  type Category,
} from "@print-archive/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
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
import {
  Dialog,
  DialogContent,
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
import { serverErrors, zodFieldErrors } from "@/lib/forms";
import { invalidateProjectLists, useCategories } from "@/lib/projects";

function CategoryNameDialog({ category }: { category?: Category }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(category?.name ?? "");
  const [error, setError] = useState<string | undefined>();

  const save = useMutation({
    mutationFn: (input: { name: string }) =>
      category
        ? api.patch(
            `/api/admin/categories/${category.id}`,
            input,
            categoryResponseSchema,
          )
        : api.post("/api/admin/categories", input, categoryResponseSchema),
    onSuccess: () => invalidateProjectLists(queryClient),
  });

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = categoryInputSchema.safeParse({ name });
    if (!parsed.success) return setError(zodFieldErrors(parsed.error).name);
    save.mutate(parsed.data, {
      onSuccess: () => {
        setOpen(false);
        setError(undefined);
        if (!category) setName("");
      },
      onError: (err) => {
        const { fields, message } = serverErrors(err);
        setError(fields.name ?? message ?? undefined);
      },
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setError(undefined);
          setName(category?.name ?? "");
        }
      }}
    >
      <DialogTrigger asChild>
        {category ? (
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Rename ${category.name}`}
          >
            <Pencil />
            Rename
          </Button>
        ) : (
          <Button>
            <Plus />
            Add category
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>
              {category ? `Rename ${category.name}` : "Add category"}
            </DialogTitle>
          </DialogHeader>
          <FormField
            label="Name"
            name="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={error}
            maxLength={100}
            autoFocus
          />
          <DialogFooter>
            <Button type="submit" disabled={save.isPending}>
              {category ? "Save" : "Add category"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteCategoryButton({ category }: { category: Category }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const remove = useMutation({
    mutationFn: () => api.delete(`/api/admin/categories/${category.id}`),
    onSuccess: () => {
      setOpen(false);
      invalidateProjectLists(queryClient);
    },
  });
  const count = category.projectCount;

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) remove.reset();
      }}
    >
      <AlertDialogTrigger asChild>
        <Button
          variant="ghost-destructive"
          size="sm"
          aria-label={`Delete ${category.name}`}
        >
          <Trash2 />
          Delete
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {category.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {count === 0
              ? "No projects use this category."
              : `${count} project${count === 1 ? "" : "s"} will move to Uncategorized.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {remove.isError && (
          <p role="alert" className="text-destructive text-sm">
            {serverErrors(remove.error).message ??
              "Couldn't delete the category."}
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
              remove.mutate();
            }}
          >
            Delete category
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function AdminCategoriesPage() {
  const categories = useCategories();

  return (
    <section className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Categories</h1>
          <p className="text-muted-foreground mt-1">
            Every project belongs to exactly one category.
          </p>
        </div>
        <CategoryNameDialog />
      </div>

      {categories.isError && (
        <Alert variant="destructive">
          <AlertDescription>Couldn't load categories.</AlertDescription>
        </Alert>
      )}

      {categories.data && (
        <div className="bg-card rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Projects</TableHead>
                <TableHead className="text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {categories.data.map((category) => (
                <TableRow key={category.id}>
                  <TableCell className="font-medium">
                    {category.name}
                    {category.builtIn && (
                      <Badge variant="secondary" className="ml-2">
                        Built-in
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>{category.projectCount}</TableCell>
                  <TableCell className="text-right">
                    {!category.builtIn && (
                      <div className="flex justify-end gap-1">
                        <CategoryNameDialog category={category} />
                        <DeleteCategoryButton category={category} />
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
