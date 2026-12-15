import {
  adminTagResponseSchema,
  TAG_MAX_LENGTH,
  TAG_MERGE_MAX,
  tagCleanupResponseSchema,
  tagRenameInputSchema,
  type AdminTag,
  type TagMergeInput,
  type TagRenameInput,
} from "@print-archive/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Merge, Pencil, Sparkles, Trash2 } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Link } from "react-router";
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
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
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
import { invalidateTags, useAdminTags } from "@/lib/tags";

type SortBy = "name" | "count";

/** Projects using a tag, the trashed ones included. */
const uses = (tag: AdminTag) => tag.projectCount + tag.trashedCount;

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

function useMergeTags() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: TagMergeInput) =>
      api.post("/api/admin/tags/merge", input, adminTagResponseSchema),
    onSuccess: () => invalidateTags(queryClient),
  });
}

function RenameTagDialog({ tag, all }: { tag: AdminTag; all: AdminTag[] }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(tag.name);
  const [error, setError] = useState<string | undefined>();

  const parsed = tagRenameInputSchema.safeParse({ name });
  // Another tag already has this name (as it would be stored).
  const collision = parsed.success
    ? all.find((t) => t.id !== tag.id && t.name === parsed.data.name)
    : undefined;

  const rename = useMutation({
    mutationFn: (input: TagRenameInput) =>
      api.patch(`/api/admin/tags/${tag.id}`, input, adminTagResponseSchema),
    onSuccess: () => invalidateTags(queryClient),
  });
  const merge = useMergeTags();

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!parsed.success) return setError(zodFieldErrors(parsed.error).name);
    const done = {
      onSuccess: () => setOpen(false),
      onError: (err: Error) => {
        const { fields, message } = serverErrors(err);
        setError(fields.name ?? message ?? undefined);
      },
    };
    if (collision) {
      merge.mutate({ sourceIds: [tag.id], targetId: collision.id }, done);
    } else {
      rename.mutate(parsed.data, done);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setName(tag.name);
          setError(undefined);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={`Rename ${tag.name}`}>
          <Pencil />
          Rename
        </Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Rename {tag.name}</DialogTitle>
          </DialogHeader>
          <FormField
            label="Name"
            name="name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError(undefined);
            }}
            error={error}
            maxLength={TAG_MAX_LENGTH}
            autoFocus
          />
          {collision && (
            <p role="status" className="text-muted-foreground text-sm">
              “{collision.name}” already exists. The two will be merged, and “
              {tag.name}” will be removed.
            </p>
          )}
          <DialogFooter>
            <Button
              type="submit"
              disabled={rename.isPending || merge.isPending}
            >
              {collision ? `Merge into “${collision.name}”` : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MergeDialog({
  tags,
  onMerged,
}: {
  tags: AdminTag[];
  onMerged: () => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [targetId, setTargetId] = useState("");
  const merge = useMergeTags();
  const target = tags.find((t) => t.id === targetId) ?? tags[0]!;
  const error = merge.isError ? serverErrors(merge.error) : null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          // Keep the most used tag unless the admin picks another.
          setTargetId([...tags].sort((a, b) => uses(b) - uses(a))[0]!.id);
          merge.reset();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm">
          <Merge />
          Merge {tags.length} tags
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Merge {tags.length} tags</DialogTitle>
          <DialogDescription>
            The other tags are deleted, and their projects get “{target.name}”
            instead.
          </DialogDescription>
        </DialogHeader>
        <RadioGroup
          aria-label="Keep this name"
          value={target.id}
          onValueChange={setTargetId}
        >
          {tags.map((tag) => (
            <div key={tag.id} className="flex items-center gap-2">
              <RadioGroupItem value={tag.id} id={`${id}-${tag.id}`} />
              <Label htmlFor={`${id}-${tag.id}`}>
                {tag.name}
                <span className="text-muted-foreground font-normal">
                  {plural(uses(tag), "project")}
                </span>
              </Label>
            </div>
          ))}
        </RadioGroup>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>
              {error.message ?? Object.values(error.fields)[0]}
            </AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <Button
            disabled={merge.isPending}
            onClick={() =>
              merge.mutate(
                {
                  sourceIds: tags
                    .filter((t) => t.id !== target.id)
                    .map((t) => t.id),
                  targetId: target.id,
                },
                {
                  onSuccess: () => {
                    setOpen(false);
                    onMerged();
                  },
                },
              )
            }
          >
            Merge tags
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteTagButton({ tag }: { tag: AdminTag }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const remove = useMutation({
    mutationFn: () => api.delete(`/api/admin/tags/${tag.id}`),
    onSuccess: () => {
      setOpen(false);
      invalidateTags(queryClient);
    },
  });
  const count = uses(tag);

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
          aria-label={`Delete ${tag.name}`}
        >
          <Trash2 />
          Delete
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {tag.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {count === 0
              ? "No projects use this tag."
              : `It will be removed from ${plural(count, "project")}.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {remove.isError && (
          <p role="alert" className="text-destructive text-sm">
            {serverErrors(remove.error).message ?? "Couldn't delete the tag."}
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
            Delete tag
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function CleanUpButton({ unused }: { unused: number }) {
  const queryClient = useQueryClient();
  const cleanUp = useMutation({
    mutationFn: () =>
      api.post("/api/admin/tags/cleanup", undefined, tagCleanupResponseSchema),
    onSuccess: () => invalidateTags(queryClient),
  });

  return (
    <div className="flex flex-wrap items-center gap-3">
      <p role="status" className="text-muted-foreground text-sm">
        {cleanUp.data &&
          `Removed ${plural(cleanUp.data.deleted, "unused tag")}.`}
        {cleanUp.isError && "Couldn't clean up tags."}
      </p>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button
            variant="outline"
            disabled={unused === 0 || cleanUp.isPending}
          >
            <Sparkles />
            Clean up unused ({unused})
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clean up unused tags?</AlertDialogTitle>
            <AlertDialogDescription>
              Deletes {plural(unused, "tag")} that no project uses. Tags on
              projects in the trash are kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => cleanUp.mutate()}>
              Delete unused tags
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function AdminTagsPage() {
  const tags = useAdminTags();
  const [filter, setFilter] = useState("");
  const [sortBy, setSortBy] = useState<SortBy>("name");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

  const all = useMemo(() => tags.data ?? [], [tags.data]);
  // Only tags still listed count as selected (merged or deleted ones drop out).
  const selectedTags = all.filter((t) => selected.has(t.id));
  const needle = filter.trim().toLowerCase();
  const rows = useMemo(() => {
    const shown = needle ? all.filter((t) => t.name.includes(needle)) : all;
    // The server sends them by name, and the sort keeps that order for ties.
    return sortBy === "name"
      ? shown
      : [...shown].sort((a, b) => uses(b) - uses(a));
  }, [all, needle, sortBy]);
  const unused = all.filter((t) => uses(t) === 0).length;

  const toggle = (id: string, on: boolean) =>
    setSelected((previous) => {
      const next = new Set(previous);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const clearSelection = () => setSelected(new Set());

  const sortHeader = (value: SortBy, label: string) => (
    <TableHead
      aria-sort={
        sortBy !== value
          ? undefined
          : value === "name"
            ? "ascending"
            : "descending"
      }
    >
      <Button
        variant="ghost"
        size="sm"
        className="-ml-3"
        onClick={() => setSortBy(value)}
      >
        {label}
      </Button>
    </TableHead>
  );

  return (
    <section className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Tags</h1>
          <p className="text-muted-foreground mt-1">
            Rename, merge or delete the tags people add to projects.
          </p>
        </div>
        {tags.data && <CleanUpButton unused={unused} />}
      </div>

      {tags.isError && (
        <Alert variant="destructive">
          <AlertDescription>Couldn't load tags.</AlertDescription>
        </Alert>
      )}

      {tags.data && all.length === 0 && (
        <p className="text-muted-foreground">No tags yet.</p>
      )}

      {all.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Input
              type="search"
              aria-label="Filter tags"
              placeholder="Filter tags"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="max-w-xs"
            />
            {selectedTags.length > 0 && (
              <>
                <span className="text-muted-foreground text-sm">
                  {selectedTags.length} selected
                </span>
                {selectedTags.length > TAG_MERGE_MAX + 1 ? (
                  // The kept tag isn't one of the merged ones, hence the + 1.
                  <span className="text-muted-foreground text-sm">
                    Merge at most {TAG_MERGE_MAX + 1} tags at a time
                  </span>
                ) : (
                  selectedTags.length >= 2 && (
                    <MergeDialog
                      tags={selectedTags}
                      onMerged={clearSelection}
                    />
                  )
                )}
                <Button variant="ghost" size="sm" onClick={clearSelection}>
                  Clear selection
                </Button>
              </>
            )}
          </div>

          <div className="bg-card rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <span className="sr-only">Select</span>
                  </TableHead>
                  {sortHeader("name", "Name")}
                  {sortHeader("count", "Projects")}
                  <TableHead className="text-right">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((tag) => (
                  <TableRow key={tag.id}>
                    <TableCell>
                      <Checkbox
                        aria-label={`Select ${tag.name}`}
                        checked={selected.has(tag.id)}
                        onCheckedChange={(v) => toggle(tag.id, v === true)}
                      />
                    </TableCell>
                    <TableCell className="font-medium">
                      <Link
                        to={`/?q=${encodeURIComponent(tag.name)}`}
                        className="hover:underline"
                      >
                        {tag.name}
                      </Link>
                    </TableCell>
                    <TableCell>
                      {tag.projectCount}
                      {tag.trashedCount > 0 && (
                        <span className="text-muted-foreground ml-1 text-sm">
                          +{tag.trashedCount} in trash
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <RenameTagDialog tag={tag} all={all} />
                        <DeleteTagButton tag={tag} />
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {rows.length === 0 && (
              <p className="text-muted-foreground p-4 text-sm">
                No tags match “{filter.trim()}”.
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
