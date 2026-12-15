import {
  FILE_NAME_MAX,
  projectResponseSchema,
  sourceFileRenameSchema,
  splitFilename,
  type SourceFileRename,
} from "@print-archive/shared";
import { useMutation } from "@tanstack/react-query";
import { ImageIcon, Loader2, Upload } from "lucide-react";
import { useId, useState } from "react";
import { FilePicker } from "@/components/file-picker";
import { UploadProgress } from "@/components/upload-progress";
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
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { serverErrors, zodFieldErrors } from "@/lib/forms";
import {
  useGenerateThumbnails,
  useStoreProject,
  useThumbnailJobs,
} from "@/lib/projects";
import { pendingThumbnails, type ModelFormat } from "@/lib/thumbnails";

export function ConfirmButton({
  label,
  title,
  description,
  confirmLabel,
  onConfirm,
  disabled,
  disabledReason,
  open,
  onOpenChange,
}: {
  /** The trigger button's content; unused when opened from a menu. */
  label?: React.ReactNode;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  disabled?: boolean;
  disabledReason?: string;
  /** Pass to open it from elsewhere (e.g. a menu) instead of a button. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const controlled = open !== undefined;
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      {!controlled && (
        <AlertDialogTrigger asChild>
          <Button
            variant="ghost-destructive"
            size="sm"
            disabled={disabled}
            title={disabled ? disabledReason : undefined}
          >
            {label}
          </Button>
        </AlertDialogTrigger>
      )}
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Rename a source file or document. Its extension never changes. */
export function RenameFileDialog({
  path,
  label,
  open,
  onOpenChange,
}: {
  /** The file's API path, e.g. /api/projects/<id>/sources/<fileId>. */
  path: string;
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const storeProject = useStoreProject();
  const nameId = useId();
  const { stem, extension } = splitFilename(label);
  const [name, setName] = useState(stem);
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (input: SourceFileRename) =>
      api.patch(path, input, projectResponseSchema),
    onSuccess: ({ project }) => {
      storeProject(project);
      onOpenChange(false);
    },
    onError: (err) => {
      const { fields, message } = serverErrors(err);
      setError(fields.name ?? message ?? "Couldn't rename the file");
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (save.isPending) return;
        onOpenChange(next);
        if (next) {
          setName(stem);
          setError(null);
        }
      }}
    >
      <DialogContent>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const parsed = sourceFileRenameSchema.safeParse({ name });
            if (!parsed.success) {
              return setError(zodFieldErrors(parsed.error).name ?? null);
            }
            setError(null);
            save.mutate(parsed.data);
          }}
        >
          <DialogHeader>
            <DialogTitle className="[overflow-wrap:anywhere]">
              Rename {label}
            </DialogTitle>
            <DialogDescription>
              Every version downloads under the new name. The {extension}{" "}
              extension stays.
            </DialogDescription>
          </DialogHeader>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <div className="grid gap-2">
            <Label htmlFor={nameId}>Name</Label>
            <div className="flex items-center gap-2">
              <Input
                id={nameId}
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={FILE_NAME_MAX}
                autoFocus
                aria-invalid={error !== null}
              />
              <span className="text-muted-foreground text-sm">{extension}</span>
            </div>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={save.isPending}>
              Rename
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Upload a new version of a source file or profile (same file type only). */
export function NewVersionDialog({
  uploadPath,
  name,
  nextVersion,
  extension,
  typeLabel,
  keepsText,
}: {
  uploadPath: string;
  /** Shown in the title: the file's label or the profile's name. */
  name: string;
  nextVersion: number;
  /** Comma-separated, e.g. ".stl" or ".step,.stp". */
  extension: string;
  /** e.g. "STL" */
  typeLabel: string;
  /** What stays the same, e.g. "The file keeps its name." */
  keepsText: string;
}) {
  const storeProject = useStoreProject();
  const generateThumbnails = useGenerateThumbnails();
  const notesId = useId();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<File[]>([]);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);

  const reset = () => {
    setPicked([]);
    setNotes("");
    setError(null);
    setProgress(null);
  };

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const chosen = picked[0];
    if (!chosen) return setError("Choose a file to upload");
    const lower = chosen.name.toLowerCase();
    const matches = extension.split(",").some((ext) => lower.endsWith(ext));
    if (!matches || lower.endsWith(".gcode.3mf")) {
      return setError(
        `A new version must be the same file type (${typeLabel})`,
      );
    }
    const form = new FormData();
    form.append("notes", notes);
    form.append("file", chosen);
    setError(null);
    setProgress(0);
    try {
      const res = await api.upload(
        uploadPath,
        form,
        projectResponseSchema,
        setProgress,
      );
      storeProject(res.project);
      generateThumbnails(pendingThumbnails(res.project, [chosen]));
      setOpen(false);
      reset();
    } catch (err) {
      setProgress(null);
      setError(serverErrors(err).message ?? "Upload failed");
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (progress !== null) return;
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          <Upload />
          New version
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form
          onSubmit={(e) => void onSubmit(e)}
          noValidate
          className="grid gap-4"
        >
          <DialogHeader>
            <DialogTitle>New version of {name}</DialogTitle>
            <DialogDescription>
              Becomes v{nextVersion}. {keepsText}
            </DialogDescription>
          </DialogHeader>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <FilePicker
            label="File"
            files={picked}
            onChange={setPicked}
            accept={extension}
            disabled={progress !== null}
          />
          <div className="grid gap-2">
            <Label htmlFor={notesId}>What changed? (optional)</Label>
            <Textarea
              id={notesId}
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
          <UploadProgress value={progress} />
          <DialogFooter>
            <Button type="submit" disabled={progress !== null}>
              Upload version
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Owner/admin: (re)render a version's snapshot in this browser. */
export function ThumbnailButton({
  versionId,
  downloadUrl,
  hasThumbnail,
  format,
  name,
}: {
  versionId: string;
  downloadUrl: string;
  hasThumbnail: boolean;
  format: ModelFormat;
  /** For the accessible label, e.g. "base.stl". */
  name: string;
}) {
  const generateThumbnails = useGenerateThumbnails();
  const jobs = useThumbnailJobs();
  const busy = jobs.inProgress.has(versionId);
  const failed = jobs.failed.has(versionId);
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() =>
          generateThumbnails([{ versionId, source: downloadUrl, format }])
        }
        aria-label={`${hasThumbnail ? "Regenerate" : "Generate"} thumbnail for ${name}`}
      >
        {busy ? <Loader2 className="animate-spin" /> : <ImageIcon />}
        {busy
          ? "Rendering…"
          : hasThumbnail
            ? "Regenerate thumbnail"
            : "Generate thumbnail"}
      </Button>
      {failed && !busy && (
        <span className="text-destructive text-sm">Thumbnail failed</span>
      )}
    </>
  );
}
