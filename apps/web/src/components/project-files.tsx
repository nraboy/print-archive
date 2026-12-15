import {
  isDocumentKind,
  sourceExtensionsFor,
  type Project,
  type Profile,
} from "@print-archive/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ChevronRight,
  Download,
  ImagePlus,
  ImageOff,
  Info,
  MoreHorizontal,
  Pencil,
  Trash2,
} from "lucide-react";
import { useId, useState } from "react";
import {
  ConfirmButton,
  NewVersionDialog,
  RenameFileDialog,
} from "@/components/file-actions";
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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { serverErrors } from "@/lib/forms";
import { removePhoto } from "@/lib/photos";
import {
  dateFormat,
  formatBytes,
  invalidateProjectLists,
  useRefreshProject,
  useStoreProject,
} from "@/lib/projects";

interface Version {
  id: string;
  version: number;
  sizeBytes: number;
  notes: string | null;
  createdAt: string;
  downloadUrl: string;
  downloadFilename: string;
}

/** Notes can be very long, so they stay off the version's line. */
function NotesTooltip({ label, notes }: { label: string; notes: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label={label}
        >
          <Info />
        </Button>
      </TooltipTrigger>
      <TooltipContent className="max-w-sm">
        <div className="max-h-60 overflow-y-auto text-left text-pretty [overflow-wrap:anywhere] whitespace-pre-line">
          {notes}
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

function VersionRow({
  name,
  version: v,
  current,
}: {
  name: string;
  version: Version;
  current: boolean;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <Badge variant={current ? "secondary" : "outline"}>v{v.version}</Badge>
      <span className="text-muted-foreground">
        {dateFormat.format(new Date(v.createdAt))} · {formatBytes(v.sizeBytes)}
      </span>
      {v.notes && (
        <NotesTooltip
          label={`Notes for ${name} v${v.version}`}
          notes={v.notes}
        />
      )}
      <Button asChild variant="ghost" size="sm" className="ml-auto">
        <a
          href={v.downloadUrl}
          download={v.downloadFilename}
          aria-label={`Download ${name} v${v.version}`}
        >
          <Download />
          Download
        </a>
      </Button>
    </li>
  );
}

/** What a profile's menu can do about its photo. */
interface PhotoActions {
  hasPhoto: boolean;
  onPick: () => void;
  onRemove: () => void;
}

/** Both deletes sit behind one "⋯" button, where they can be compared. */
function FileMenu({
  name,
  noun,
  versions,
  isOnlyFile,
  onDeleteLatest,
  onDeleteAll,
  photo,
  rename,
}: {
  photo?: PhotoActions | undefined;
  /** Source files and documents: the API path to rename through. */
  rename?: { path: string } | undefined;
  name: string;
  noun: "file" | "profile" | "document";
  /** Newest first. */
  versions: Version[];
  isOnlyFile: boolean;
  onDeleteLatest: (versionId: string) => void;
  onDeleteAll: () => void;
}) {
  const [dialog, setDialog] = useState<
    "latest" | "all" | "photo" | "rename" | null
  >(null);
  const [latest, previous] = versions;
  if (!latest) return null;
  const close = (open: boolean) => {
    if (!open) setDialog(null);
  };
  // With one version, deleting it would be deleting the whole thing.
  const canDeleteLatest = previous !== undefined;

  return (
    <>
      {/* Non-modal, so the dialogs it opens get focus cleanly. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Manage ${name}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          {rename && (
            <>
              <DropdownMenuItem onSelect={() => setDialog("rename")}>
                <Pencil />
                Rename…
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          {photo && (
            <>
              <DropdownMenuItem onSelect={photo.onPick}>
                <ImagePlus />
                {photo.hasPhoto ? "Replace photo…" : "Add photo…"}
              </DropdownMenuItem>
              {photo.hasPhoto && (
                <>
                  <DropdownMenuItem onSelect={() => setDialog("photo")}>
                    <ImageOff />
                    Remove photo
                  </DropdownMenuItem>
                </>
              )}
              <DropdownMenuSeparator />
            </>
          )}
          {canDeleteLatest && (
            <>
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => setDialog("latest")}
              >
                <Trash2 />
                Delete latest version (v{latest.version})
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem
            variant="destructive"
            disabled={isOnlyFile}
            onSelect={() => setDialog("all")}
          >
            <Trash2 />
            {isOnlyFile ? `Delete ${noun} (last file)` : `Delete ${noun}`}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {rename && (
        <RenameFileDialog
          path={rename.path}
          label={name}
          open={dialog === "rename"}
          onOpenChange={close}
        />
      )}
      {previous && (
        <ConfirmButton
          open={dialog === "latest"}
          onOpenChange={close}
          title={`Delete v${latest.version} of ${name}?`}
          description={`It is deleted permanently, and v${previous.version} becomes the current version.`}
          confirmLabel={`Delete v${latest.version}`}
          onConfirm={() => onDeleteLatest(latest.id)}
        />
      )}
      <ConfirmButton
        open={dialog === "all"}
        onOpenChange={close}
        title={`Delete ${name}?`}
        description="All of its versions are deleted permanently."
        confirmLabel={`Delete ${noun}`}
        onConfirm={onDeleteAll}
      />
      {photo && (
        <ConfirmButton
          open={dialog === "photo"}
          onOpenChange={close}
          title={`Remove the photo of ${name}?`}
          description="It is deleted permanently, and the model's render is shown again."
          confirmLabel="Remove photo"
          onConfirm={photo.onRemove}
        />
      )}
    </>
  );
}

/** A source file or profile: its current version, older ones on demand. */
function FileEntry({
  projectId,
  path,
  name,
  noun,
  extension,
  typeLabel,
  keepsText,
  versions,
  isOnlyFile,
  image,
  photo,
  renamable,
}: {
  /** Source files and documents can be renamed; profiles are edited elsewhere. */
  renamable?: boolean;
  /** Profiles only: its photo, else its render. */
  image?: string | null | undefined;
  photo?: PhotoActions | undefined;
  projectId: string;
  /** The API path of the file or profile. */
  path: string;
  name: string;
  noun: "file" | "profile" | "document";
  extension: string;
  typeLabel: string;
  keepsText: string;
  /** Newest first. */
  versions: Version[];
  /** The project's last file or profile, which can't be deleted. */
  isOnlyFile: boolean;
}) {
  const queryClient = useQueryClient();
  const refresh = useRefreshProject(projectId);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showOlder, setShowOlder] = useState(false);
  const listId = useId();
  const remove = useMutation({
    mutationFn: (target: string) => api.delete(target),
    onSuccess: () => {
      setActionError(null);
      invalidateProjectLists(queryClient);
      void refresh();
    },
    onError: (error) => setActionError(serverErrors(error).message),
  });

  const [latest, ...older] = versions;
  if (!latest) return null;

  return (
    <li className="grid gap-2 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          {image && (
            <img
              src={image}
              alt=""
              className="bg-muted h-12 w-16 shrink-0 rounded-md object-contain"
            />
          )}
          <h3 className="font-medium break-all">{name}</h3>
        </div>
        <div className="flex items-center gap-1">
          <NewVersionDialog
            uploadPath={`${path}/versions`}
            name={name}
            nextVersion={latest.version + 1}
            extension={extension}
            typeLabel={typeLabel}
            keepsText={keepsText}
          />
          <FileMenu
            name={name}
            noun={noun}
            versions={versions}
            isOnlyFile={isOnlyFile}
            onDeleteLatest={(id) => remove.mutate(`${path}/versions/${id}`)}
            onDeleteAll={() => remove.mutate(path)}
            photo={photo}
            rename={renamable ? { path } : undefined}
          />
        </div>
      </div>

      <ul className="grid gap-1" aria-label={`Versions of ${name}`}>
        <VersionRow name={name} version={latest} current />
      </ul>
      {older.length > 0 && (
        <>
          {/* Above the older versions, so it doesn't move when they show. */}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-muted-foreground -ml-2.5 w-fit"
            aria-expanded={showOlder}
            aria-controls={showOlder ? listId : undefined}
            onClick={() => setShowOlder(!showOlder)}
          >
            <ChevronRight className={showOlder ? "rotate-90" : undefined} />
            {older.length} older {older.length === 1 ? "version" : "versions"}
          </Button>
          {showOlder && (
            <ul
              id={listId}
              className="grid gap-1"
              aria-label={`Older versions of ${name}`}
            >
              {older.map((v) => (
                <VersionRow
                  key={v.id}
                  name={name}
                  version={v}
                  current={false}
                />
              ))}
            </ul>
          )}
        </>
      )}
      {actionError && <p className="text-destructive text-sm">{actionError}</p>}
    </li>
  );
}

function FileSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="bg-card grid gap-2 rounded-xl border p-6"
    >
      <div className="grid gap-1">
        <h2 id={id} className="text-lg font-semibold">
          {title}
        </h2>
        <p className="text-muted-foreground text-sm">
          Uploads and deletions take effect immediately.
        </p>
      </div>
      <ul className="divide-y">{children}</ul>
    </section>
  );
}

/** Owner/admin: new versions and deletion, for the edit page. */
export function ProjectFiles({ project }: { project: Project }) {
  const base = `/api/projects/${project.id}`;
  const documents = project.sourceFiles.filter((f) => isDocumentKind(f.kind));
  const models = project.sourceFiles.filter((f) => !isDocumentKind(f.kind));
  const isOnlyFile = project.profiles.length + models.length <= 1;
  const uploader = usePhotoUpload(project.id);
  const storeProject = useStoreProject();
  const removal = useMutation({
    mutationFn: (photoId: string) => removePhoto(project.id, photoId),
    onSuccess: ({ project: updated }) => storeProject(updated),
  });
  const photoError =
    uploader.error ??
    (removal.error && serverErrors(removal.error).message) ??
    null;
  const photoActions = (profile: Profile): PhotoActions => ({
    hasPhoto: profile.photo !== null,
    onPick: () => uploader.pick(profile.id),
    onRemove: () => {
      if (profile.photo) removal.mutate(profile.photo.id);
    },
  });

  return (
    <>
      {project.profiles.length > 0 && (
        <FileSection title="Profiles">
          {project.profiles.map((profile) => (
            <FileEntry
              key={profile.id}
              projectId={project.id}
              path={`${base}/profiles/${profile.id}`}
              name={profile.name}
              noun="profile"
              extension=".3mf"
              typeLabel="3MF"
              keepsText="The profile keeps its name and description."
              versions={profile.versions}
              isOnlyFile={isOnlyFile}
              image={
                profile.photo?.smallUrl ?? profile.versions[0]?.thumbnailUrl
              }
              photo={photoActions(profile)}
            />
          ))}
          {uploader.progress !== null && (
            <li className="py-2">
              <UploadProgress value={uploader.progress} />
            </li>
          )}
          {photoError && (
            <li className="text-destructive py-2 text-sm">{photoError}</li>
          )}
        </FileSection>
      )}
      {uploader.elements}
      {models.length > 0 && (
        <FileSection title="Source files">
          {models.map((file) => (
            <FileEntry
              key={file.id}
              projectId={project.id}
              path={`${base}/sources/${file.id}`}
              name={file.label}
              noun="file"
              extension={sourceExtensionsFor(file.kind)}
              typeLabel={file.kind.toUpperCase()}
              keepsText="It keeps the file's current name."
              versions={file.versions}
              isOnlyFile={isOnlyFile}
              renamable
            />
          ))}
        </FileSection>
      )}
      {documents.length > 0 && (
        <FileSection title="Documents">
          {documents.map((file) => (
            <FileEntry
              key={file.id}
              projectId={project.id}
              path={`${base}/sources/${file.id}`}
              name={file.label}
              noun="document"
              extension={sourceExtensionsFor(file.kind)}
              typeLabel={file.kind.toUpperCase()}
              keepsText="It keeps the document's current name."
              versions={file.versions}
              isOnlyFile={false}
              renamable
            />
          ))}
        </FileSection>
      )}
    </>
  );
}
