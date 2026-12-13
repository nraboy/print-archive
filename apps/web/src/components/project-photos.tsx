import { PROJECT_PHOTOS_MAX, type Project } from "@print-archive/shared";
import { useMutation } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  ImagePlus,
  MoreHorizontal,
  Star,
  Trash2,
} from "lucide-react";
import { useId, useState } from "react";
import { ConfirmButton } from "@/components/file-actions";
import { usePhotoUpload } from "@/components/photo-upload";
import { UploadProgress } from "@/components/upload-progress";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { serverErrors } from "@/lib/forms";
import { orderPhotos, removePhoto } from "@/lib/photos";
import { useStoreProject } from "@/lib/projects";

/** The same list with the item at `from` moved to `to`. */
function moved<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** Owner/admin: the project's own photos, for the edit page. */
export function ProjectPhotos({ project }: { project: Project }) {
  const titleId = useId();
  const storeProject = useStoreProject();
  const uploader = usePhotoUpload(project.id, project.photos.length);
  const [removing, setRemoving] = useState<string | null>(null);
  const change = useMutation({
    mutationFn: (run: () => Promise<{ project: Project }>) => run(),
    onSuccess: ({ project: updated }) => storeProject(updated),
  });
  const ids = project.photos.map((p) => p.id);
  const move = (from: number, to: number) =>
    change.mutate(() => orderPhotos(project.id, moved(ids, from, to)));
  const full = ids.length >= PROJECT_PHOTOS_MAX;
  const error =
    uploader.error ??
    (change.error && serverErrors(change.error).message) ??
    null;

  return (
    <section
      aria-labelledby={titleId}
      className="bg-card grid gap-4 rounded-xl border p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid gap-1">
          <h2 id={titleId} className="text-lg font-semibold">
            Photos
          </h2>
          <p className="text-muted-foreground text-sm">
            The first is the project's cover. Changes take effect immediately.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={full || uploader.progress !== null}
          onClick={() => uploader.pick()}
        >
          <ImagePlus />
          Add photos
        </Button>
      </div>
      {full && (
        <p className="text-muted-foreground text-sm">
          A project can have {PROJECT_PHOTOS_MAX} photos.
        </p>
      )}
      <UploadProgress value={uploader.progress} />
      {error && <p className="text-destructive text-sm">{error}</p>}
      {project.photos.length > 0 && (
        <ul
          aria-label="Project photos"
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
        >
          {project.photos.map((photo, i) => {
            const name = `photo ${i + 1}`;
            return (
              <li key={photo.id} className="relative">
                <img
                  src={photo.smallUrl}
                  alt={`${project.title}: ${name}`}
                  className="bg-muted aspect-[4/3] w-full rounded-lg border object-cover"
                />
                {i === 0 && (
                  <Badge className="absolute top-2 left-2">Cover</Badge>
                )}
                {/* Non-modal, so the dialogs it opens get focus cleanly. */}
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="secondary"
                      size="icon"
                      className="absolute top-2 right-2 size-8"
                      aria-label={`Manage ${name}`}
                      disabled={change.isPending}
                    >
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      disabled={i === 0}
                      onSelect={() => move(i, 0)}
                    >
                      <Star />
                      Make cover
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={i === 0}
                      onSelect={() => move(i, i - 1)}
                    >
                      <ArrowLeft />
                      Move earlier
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={i === ids.length - 1}
                      onSelect={() => move(i, i + 1)}
                    >
                      <ArrowRight />
                      Move later
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => setRemoving(photo.id)}
                    >
                      <Trash2 />
                      Remove
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmButton
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Remove this photo?"
        description="It is deleted permanently."
        confirmLabel="Remove photo"
        onConfirm={() => {
          const id = removing;
          if (id) change.mutate(() => removePhoto(project.id, id));
        }}
      />
      {uploader.elements}
    </section>
  );
}
