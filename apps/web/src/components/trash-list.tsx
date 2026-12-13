import type { TrashedProject } from "@print-archive/shared";
import { useMutation } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import { ConfirmButton } from "@/components/file-actions";
import { ThumbnailPlaceholder } from "@/components/project-card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { serverErrors } from "@/lib/forms";
import { formatBytes } from "@/lib/projects";
import {
  trashPaths,
  useInvalidateTrashed,
  useTrash,
  type TrashScope,
} from "@/lib/trash";

const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

const projects = (count: number) =>
  `${count} ${count === 1 ? "project" : "projects"}`;

/** The trashed projects with restore and delete, for one user or everyone. */
export function TrashList({ scope }: { scope: TrashScope }) {
  const trash = useTrash(scope);
  const invalidate = useInvalidateTrashed();

  const change = useMutation({
    mutationFn: ({ run }: { id?: string; run: () => Promise<unknown> }) =>
      run(),
    // Also after a failure: the list may be out of date, which caused it.
    onSettled: (_data, _error, { id }) => invalidate(id),
  });

  if (trash.isError) {
    return <p className="text-destructive">Couldn't load the trash.</p>;
  }
  if (!trash.data) return null;

  const { projects: items, totalBytes } = trash.data;

  return (
    <div className="grid gap-4">
      {change.error && (
        <Alert variant="destructive">
          <AlertDescription>
            {serverErrors(change.error).message}
          </AlertDescription>
        </Alert>
      )}
      {items.length === 0 ? (
        <p className="text-muted-foreground">Nothing in the trash.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-muted-foreground text-sm">
              {projects(items.length)}, {formatBytes(totalBytes)}
            </p>
            <ConfirmButton
              label="Empty trash"
              title={
                scope === "all" ? "Empty everyone's trash?" : "Empty trash?"
              }
              description={`${projects(items.length)} and all of their files are deleted permanently. This can't be undone.`}
              confirmLabel="Delete permanently"
              disabled={change.isPending}
              onConfirm={() =>
                change.mutate({
                  run: () => api.delete(trashPaths[scope]),
                })
              }
            />
          </div>
          <ul
            aria-label="Trashed projects"
            className="bg-card divide-y rounded-md border"
          >
            {items.map((project) => (
              <TrashRow
                key={project.id}
                project={project}
                showOwner={scope === "all"}
                busy={change.isPending}
                onRestore={() =>
                  change.mutate({
                    id: project.id,
                    run: () =>
                      api.postEmpty(`/api/trash/${project.id}/restore`),
                  })
                }
                onDelete={() =>
                  change.mutate({
                    id: project.id,
                    run: () => api.delete(`/api/trash/${project.id}`),
                  })
                }
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function TrashRow({
  project,
  showOwner,
  busy,
  onRestore,
  onDelete,
}: {
  project: TrashedProject;
  showOwner: boolean;
  busy: boolean;
  onRestore: () => void;
  onDelete: () => void;
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 p-3">
      <div className="flex min-w-0 items-center gap-3">
        {project.thumbnailUrl ? (
          <img
            src={project.thumbnailUrl}
            alt=""
            loading="lazy"
            className="bg-muted h-12 w-16 shrink-0 rounded-md object-contain"
          />
        ) : (
          <ThumbnailPlaceholder className="h-12 w-16 shrink-0 rounded-md [&>svg]:size-6" />
        )}
        <div className="grid min-w-0 gap-0.5">
          <h2 className="font-medium break-words">{project.title}</h2>
          <p className="text-muted-foreground text-sm">
            {showOwner && `${project.owner.username} · `}
            Deleted {date.format(new Date(project.trashedAt))} ·{" "}
            {formatBytes(project.bytes)}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-1">
        <Button variant="outline" size="sm" disabled={busy} onClick={onRestore}>
          <RotateCcw />
          Restore <span className="sr-only">{project.title}</span>
        </Button>
        <ConfirmButton
          label={
            <>
              Delete permanently{" "}
              <span className="sr-only">{project.title}</span>
            </>
          }
          title={`Delete ${project.title} permanently?`}
          description="The project and all of its files are deleted. This can't be undone."
          confirmLabel="Delete permanently"
          disabled={busy}
          onConfirm={onDelete}
        />
      </div>
    </li>
  );
}
