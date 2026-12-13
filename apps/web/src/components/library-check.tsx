import {
  deletedPartialsSchema,
  libraryCheckSchema,
  type LibraryCheck,
} from "@print-archive/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FolderSearch, Loader2, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { formatBytes } from "@/lib/projects";

function Finding({
  title,
  help,
  children,
}: {
  title: string;
  help: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-2">
      <h3 className="font-medium">{title}</h3>
      <p className="text-muted-foreground max-w-prose text-sm">{help}</p>
      <ul className="bg-card max-h-72 divide-y overflow-y-auto rounded-md border text-sm">
        {children}
      </ul>
    </div>
  );
}

function Row({ children, bytes }: { children: ReactNode; bytes?: number }) {
  return (
    <li className="flex justify-between gap-4 px-3 py-2">
      <span className="min-w-0 break-all">{children}</span>
      {bytes !== undefined && (
        <span className="text-muted-foreground shrink-0 tabular-nums">
          {formatBytes(bytes)}
        </span>
      )}
    </li>
  );
}

function Results({ check }: { check: LibraryCheck }) {
  const { missing, untracked, partials } = check;
  if (!missing.length && !untracked.length && !partials.length) {
    return (
      <p className="text-sm">
        No problems found: nothing is missing or left over.
      </p>
    );
  }
  return (
    <>
      {missing.length > 0 && (
        <Finding
          title={`Missing files (${missing.length})`}
          help="The database lists these, but they aren't on disk. Upload them again from the project's edit page, or restore them from your copy of the files volume. A thumbnail can be regenerated."
        >
          {missing.map((file, index) => (
            <Row key={index}>
              {file.project.trashed ? (
                `${file.project.title} (in trash)`
              ) : (
                <Link
                  to={`/projects/${file.project.id}`}
                  className="hover:underline"
                >
                  {file.project.title}
                </Link>
              )}
              : {file.item}
            </Row>
          ))}
        </Finding>
      )}
      {untracked.length > 0 && (
        <Finding
          title={`Files without a record (${untracked.length})`}
          help="These are on the files volume, but nothing in the database points to them. They are left alone: check them, then remove them by hand if you don't need them."
        >
          {untracked.map((entry) => (
            <Row key={entry.path} bytes={entry.bytes}>
              {entry.path}
              {entry.folder && "/"}
            </Row>
          ))}
        </Finding>
      )}
      {partials.length > 0 && (
        <Finding
          title={`Partial files (${partials.length})`}
          help="Left behind when the server stopped while copying an upload. They are safe to delete. Deleting while an upload is being saved makes that upload fail."
        >
          {partials.map((file) => (
            <Row key={file.path} bytes={file.bytes}>
              {file.path}
            </Row>
          ))}
        </Finding>
      )}
    </>
  );
}

export function LibraryCheckSection() {
  const queryClient = useQueryClient();
  const check = useMutation({
    mutationFn: () => api.get("/api/admin/library-check", libraryCheckSchema),
  });
  const remove = useMutation({
    mutationFn: () =>
      api.deleteReturning(
        "/api/admin/library-check/partials",
        deletedPartialsSchema,
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "stats"] });
      check.mutate();
    },
  });
  const busy = check.isPending || remove.isPending;
  const error = check.error ?? remove.error;

  return (
    <section className="grid gap-3">
      <h2 className="text-lg font-semibold">Missing and leftover files</h2>
      <p className="text-muted-foreground max-w-prose text-sm">
        Find files that have gone missing, and leftovers taking up space. Worth
        running after restoring a backup, after the server stopped unexpectedly,
        or if a download fails. Checking changes nothing.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button
          disabled={busy}
          onClick={() => {
            remove.reset();
            check.mutate();
          }}
        >
          {check.isPending ? (
            <Loader2 className="animate-spin" />
          ) : (
            <FolderSearch />
          )}
          Check for problems
        </Button>
        {!!check.data?.partials.length && (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => remove.mutate()}
          >
            <Trash2 />
            Delete partial files
          </Button>
        )}
      </div>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-5" aria-live="polite">
        {remove.data && (
          <p className="text-sm">
            Deleted {remove.data.deleted} partial{" "}
            {remove.data.deleted === 1 ? "file" : "files"}.
          </p>
        )}
        {check.data && <Results check={check.data} />}
      </div>
    </section>
  );
}
