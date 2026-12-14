import {
  isDocumentKind,
  licenseLabel,
  MAX_FILES_PER_UPLOAD,
  projectResponseSchema,
  type Project,
  type SourceFile,
  type SourceFileVersion,
} from "@print-archive/shared";
import { useMutation } from "@tanstack/react-query";
import {
  Download,
  ExternalLink,
  FilePlus,
  Info,
  Pencil,
  Rotate3d,
  Trash2,
  X,
} from "lucide-react";
import { lazy, Suspense, useId, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ErrorBoundary } from "@/components/error-boundary";
import { ConfirmButton, ThumbnailButton } from "@/components/file-actions";
import { FilePicker } from "@/components/file-picker";
import { AddToCollectionMenu } from "@/components/add-to-collection";
import { Markdown } from "@/components/markdown";
import { ProfilesSection } from "@/components/profiles-section";
import { PreviewStrip } from "@/components/preview-strip";
import { projectPreviews, type Preview } from "@/lib/previews";
import { PrintSettingsDialog } from "@/components/print-settings-dialog";
import { ProjectGrid, ThumbnailPlaceholder } from "@/components/project-card";
import { UploadProgress } from "@/components/upload-progress";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { VersionNotes } from "@/components/version-notes";
import { Badge } from "@/components/ui/badge";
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
import { Separator } from "@/components/ui/separator";
import { api, isNotFound } from "@/lib/api";
import { useCanEdit, useCurrentUser } from "@/lib/auth";
import {
  duplicateNames,
  unsupportedDocumentFiles,
  unsupportedSourceFiles,
} from "@/lib/files";
import { serverErrors } from "@/lib/forms";
import {
  dateFormat,
  formatBytes,
  useGenerateThumbnails,
  useProject,
  useRelatedProjects,
  useStoreProject,
  type ViewedModel,
} from "@/lib/projects";
import { pendingThumbnails } from "@/lib/thumbnails";
import { useInvalidateTrashed } from "@/lib/trash";
import { cn } from "@/lib/utils";
import { NotFoundPage } from "@/pages/not-found-page";

const UPLOADS = {
  sources: {
    trigger: "Add files",
    title: "Add source files",
    types: "STL, FCStd, Blender or STEP",
    accept: ".stl,.fcstd,.blend,.step,.stp",
    unsupported: unsupportedSourceFiles,
    only: "Only STL, FCStd, Blender and STEP files",
  },
  documents: {
    trigger: "Add documents",
    title: "Add documents",
    types: "PDF",
    accept: ".pdf",
    unsupported: unsupportedDocumentFiles,
    only: "Only PDF files",
  },
};

function AddFilesDialog({
  project,
  kind,
}: {
  project: Project;
  kind: keyof typeof UPLOADS;
}) {
  const upload = UPLOADS[kind];
  const storeProject = useStoreProject();
  const generateThumbnails = useGenerateThumbnails();
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);

  const reset = () => {
    setFiles([]);
    setError(null);
    setProgress(null);
  };

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const unsupported = upload.unsupported(files);
    const duplicates = duplicateNames(
      files,
      project.sourceFiles.map((f) => f.label),
    );
    if (files.length === 0) return setError("Choose at least one file");
    if (unsupported.length > 0)
      return setError(`${upload.only}: ${unsupported.join(", ")}`);
    if (duplicates.length > 0)
      return setError(
        `These names are already used in this project: ${duplicates.join(", ")}`,
      );

    const form = new FormData();
    for (const file of files) form.append("files", file);
    setError(null);
    setProgress(0);
    try {
      const res = await api.upload(
        `/api/projects/${project.id}/sources`,
        form,
        projectResponseSchema,
        setProgress,
      );
      storeProject(res.project);
      generateThumbnails(pendingThumbnails(res.project, files));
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
        <Button variant="outline" size="sm">
          <FilePlus />
          {upload.trigger}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form
          onSubmit={(e) => void onSubmit(e)}
          noValidate
          className="grid gap-4"
        >
          <DialogHeader>
            <DialogTitle>{upload.title}</DialogTitle>
            <DialogDescription>
              {upload.types}, up to {MAX_FILES_PER_UPLOAD} at a time. Names must
              be unique within the project.
            </DialogDescription>
          </DialogHeader>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <FilePicker
            label="Files"
            files={files}
            onChange={setFiles}
            accept={upload.accept}
            multiple
            max={MAX_FILES_PER_UPLOAD}
            disabled={progress !== null}
          />
          <UploadProgress value={progress} />
          <DialogFooter>
            <Button type="submit" disabled={progress !== null}>
              {upload.trigger}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SourceFileRow({
  project,
  file,
  onView,
}: {
  project: Project;
  file: SourceFile;
  onView: (model: ViewedModel) => void;
}) {
  const latest = file.versions[0];
  const canEdit = useCanEdit(project);

  if (!latest) return null;
  return (
    <li className="grid gap-3 py-4">
      <div className="flex flex-wrap items-center gap-2">
        {latest.thumbnailUrl && (
          <img
            src={latest.thumbnailUrl}
            alt=""
            loading="lazy"
            className="bg-muted size-10 rounded border object-contain"
          />
        )}
        <span className="font-medium break-all">{file.label}</span>
        <Badge variant="outline">{file.kind.toUpperCase()}</Badge>
        <Badge variant="secondary">v{latest.version}</Badge>
      </div>

      <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <span>{formatBytes(latest.sizeBytes)}</span>
        <span>Uploaded {dateFormat.format(new Date(latest.createdAt))}</span>
        {latest.originalFilename !== file.label && (
          <span>from {latest.originalFilename}</span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="outline" size="sm">
          <a href={latest.downloadUrl} download={latest.downloadFilename}>
            <Download />
            Download
          </a>
        </Button>
        {file.kind === "stl" && (
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              onView({
                url: latest.downloadUrl,
                label: `${file.label} v${latest.version}`,
                format: "stl",
              })
            }
          >
            <Rotate3d />
            View in 3D
          </Button>
        )}
        <DetailsDialog file={file} version={latest} />
        {canEdit && file.kind === "stl" && (
          <ThumbnailButton
            versionId={latest.id}
            downloadUrl={latest.downloadUrl}
            hasThumbnail={latest.thumbnailUrl !== null}
            format="stl"
            name={file.label}
          />
        )}
      </div>
    </li>
  );
}

/** A card listing the project's source files or its documents. */
function FileList({
  title,
  project,
  files,
  kind,
  empty,
  onView,
}: {
  title: string;
  project: Project;
  files: SourceFile[];
  kind: keyof typeof UPLOADS;
  empty?: string;
  onView: (model: ViewedModel) => void;
}) {
  const canEdit = useCanEdit(project);
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="bg-card grid gap-2 rounded-xl border p-6"
    >
      <div className="flex items-center justify-between gap-4">
        <h2 id={headingId} className="text-lg font-semibold">
          {title}
        </h2>
        {canEdit && <AddFilesDialog project={project} kind={kind} />}
      </div>
      {files.length === 0 && empty && (
        <p className="text-muted-foreground text-sm">{empty}</p>
      )}
      <ul className="divide-y">
        {files.map((file) => (
          <SourceFileRow
            key={file.id}
            project={project}
            file={file}
            onView={onView}
          />
        ))}
      </ul>
    </section>
  );
}

const ModelViewer = lazy(() => import("@/components/model-viewer"));

/** The model that stands for the project: default profile, else oldest STL. */
function featuredModel(project: Project): ViewedModel | null {
  const profile = project.profiles.find((p) => p.isDefault);
  const printed = profile?.versions[0];
  if (profile && printed) {
    return {
      url: printed.downloadUrl,
      label: `${profile.name} v${printed.version}`,
      format: "3mf",
    };
  }
  const file = project.sourceFiles.find((f) => f.kind === "stl");
  const source = file?.versions[0];
  return file && source
    ? {
        url: source.downloadUrl,
        label: `${file.label} v${source.version}`,
        format: "stl",
      }
    : null;
}

/** Without profiles, the oldest STL's render is the only one there is. */
function sourcePreview(
  project: Project,
  featured: ViewedModel | null,
): Preview[] {
  if (project.profiles.length > 0 || !featured) return [];
  const image = project.sourceFiles.find((f) => f.kind === "stl")?.versions[0]
    ?.thumbnailUrl;
  return image
    ? [
        {
          key: featured.url,
          kind: "render",
          name: featured.label,
          plate: null,
          image,
          model: featured,
        },
      ]
    : [];
}

/** Shows the project thumbnail, or the interactive viewer once opened. */
function ModelPanel({
  project,
  shown,
  viewing,
  onView,
  onClose,
}: {
  project: Project;
  /** The selected thumbnail; without any, the project's own image. */
  shown: Preview | undefined;
  viewing: ViewedModel | null;
  onView: (model: ViewedModel) => void;
  onClose: () => void;
}) {
  const featured = shown ? shown.model : featuredModel(project);
  const image = shown
    ? (shown.largeImage ?? shown.image)
    : project.thumbnailUrl;
  const name = shown
    ? [shown.name, shown.plate].filter(Boolean).join(" · ")
    : null;
  // Print settings go with a profile's images, not the project's own.
  const profile = project.profiles.find((p) => p.id === shown?.profileId);
  const version = profile?.versions[0];
  // A render of one plate among several; a profile photo has no plate.
  const plateIndex =
    shown?.kind === "render" && (version?.info.plates.length ?? 0) > 1
      ? shown.model?.plate
      : undefined;
  // A project's own photo needs no label over it.
  const caption = shown?.kind === "photo" && !shown.profileId ? null : name;

  return (
    <div className="bg-card relative aspect-[4/3] max-h-[26rem] w-full overflow-hidden rounded-xl border lg:aspect-auto lg:h-[26rem]">
      {viewing ? (
        <>
          {/* A viewer that won't load leaves the rest of the page alone. */}
          <ErrorBoundary
            key={`${viewing.url}:${viewing.plate ?? ""}`}
            className="size-full"
          >
            <Suspense
              fallback={
                <div className="text-muted-foreground flex size-full items-center justify-center text-sm">
                  Loading viewer…
                </div>
              }
            >
              <ModelViewer
                key={`${viewing.url}:${viewing.plate ?? ""}`}
                url={viewing.url}
                initialPlate={viewing.plate}
                label={viewing.label}
                format={viewing.format}
              />
            </Suspense>
          </ErrorBoundary>
          <div className="bg-background/80 absolute top-2 left-2 rounded px-2 py-1 text-xs">
            {viewing.label} · drag to rotate, scroll to zoom
          </div>
          <Button
            variant="secondary"
            size="icon"
            className="absolute top-2 right-2"
            aria-label="Close 3D view"
            onClick={onClose}
          >
            <X />
          </Button>
        </>
      ) : (
        <>
          {/* Fills the space beside a photo of another shape. */}
          {shown?.kind === "photo" && shown.image && (
            // The thumbnail, already loaded, is plenty for a blur.
            // It reaches past the box, or the blur would fade at the edges.
            <img
              src={shown.image}
              alt=""
              aria-hidden
              data-testid="backdrop"
              className="absolute -inset-20 h-[calc(100%+10rem)] w-[calc(100%+10rem)] max-w-none object-cover blur-2xl brightness-75"
            />
          )}
          {image ? (
            <img
              src={image}
              alt={name ? `${project.title}: ${name}` : project.title}
              className="relative size-full object-contain"
            />
          ) : (
            <ThumbnailPlaceholder className="size-full" />
          )}
          {caption && (
            <div className="bg-background/80 absolute top-2 left-2 max-w-[calc(100%-1rem)] truncate rounded px-2 py-1 text-xs">
              {caption}
            </div>
          )}
          <div className="absolute right-3 bottom-3 flex gap-2">
            {profile && version && (
              <PrintSettingsDialog
                profile={profile}
                version={version}
                plateIndex={plateIndex}
                tooltip="Print settings"
                trigger={
                  <Button
                    variant="secondary"
                    size="icon"
                    aria-label="Print settings"
                  >
                    <Info />
                  </Button>
                }
              />
            )}
            {featured && (
              <Button variant="secondary" onClick={() => onView(featured)}>
                <Rotate3d />
                View in 3D
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

const numberFormat = new Intl.NumberFormat();
const millimetres = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 2,
});

/** Source file details, with every version's notes. */
function DetailsDialog({
  file,
  version,
}: {
  file: SourceFile;
  version: SourceFileVersion;
}) {
  const { stats } = version;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Info />
          Details
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {file.label} · v{version.version}
          </DialogTitle>
          <DialogDescription>
            Uploaded {dateFormat.format(new Date(version.createdAt))}
            {version.originalFilename !== file.label &&
              ` from ${version.originalFilename}`}
          </DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          {file.kind === "stl" && (
            <>
              <dt className="text-muted-foreground">Dimensions</dt>
              <dd>
                {stats
                  ? `${millimetres.format(stats.sizeX)} × ${millimetres.format(stats.sizeY)} × ${millimetres.format(stats.sizeZ)} mm`
                  : "Unknown"}
              </dd>
              <dt className="text-muted-foreground">Triangles</dt>
              <dd>
                {stats ? numberFormat.format(stats.triangleCount) : "Unknown"}
              </dd>
            </>
          )}
          <dt className="text-muted-foreground">File size</dt>
          <dd>{formatBytes(version.sizeBytes)}</dd>
        </dl>
        <VersionNotes versions={file.versions} />
      </DialogContent>
    </Dialog>
  );
}

/** Hidden when nothing is related (or the request fails). */
function RelatedProjects({ projectId }: { projectId: string }) {
  const related = useRelatedProjects(projectId);
  if (!related.data?.length) return null;
  return (
    <section className="grid gap-3">
      <Separator />
      <h2 className="text-lg font-semibold">Related projects</h2>
      <ProjectGrid projects={related.data} label="Related projects" />
    </section>
  );
}

function ProjectDetails({ project }: { project: Project }) {
  const navigate = useNavigate();
  const { data: user } = useCurrentUser();
  const [viewing, setViewing] = useState<ViewedModel | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const featured = featuredModel(project);
  const previews = [
    ...projectPreviews(project, featured),
    ...sourcePreview(project, featured),
  ];
  const [shownKey, setShownKey] = useState<string | null>(null);
  // The profile card keeps its choice in the URL.
  const [params, setParams] = useSearchParams();
  const [openedWith] = useState(() => params.get("profile"));
  // Until one is picked: the linked profile's first image, else the first.
  const shown =
    previews.find((p) => p.key === shownKey) ??
    previews.find((p) => p.profileId === openedWith) ??
    previews[0];
  const show = (key: string) => {
    setShownKey(key);
    setViewing(null);
    const profileId = previews.find((p) => p.key === key)?.profileId;
    if (profileId) {
      setParams(
        (current) => {
          current.set("profile", profileId);
          return current;
        },
        { replace: true },
      );
    }
  };
  const view = (model: ViewedModel) => {
    setViewing(model);
    panel.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const invalidateTrashed = useInvalidateTrashed();
  const remove = useMutation({
    mutationFn: () => api.delete(`/api/projects/${project.id}`),
    onSuccess: () => {
      invalidateTrashed(project.id);
      void navigate("/");
    },
  });

  const canEdit = useCanEdit(project);
  const documents = project.sourceFiles.filter((f) => isDocumentKind(f.kind));
  const models = project.sourceFiles.filter((f) => !isDocumentKind(f.kind));
  const showProfiles = project.profiles.length > 0 || canEdit;
  const aboutId = useId();

  return (
    <article className="grid gap-8">
      <header className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="grid gap-1">
            <h1 className="text-2xl font-semibold tracking-tight break-words">
              {project.title}
            </h1>
            <p className="text-muted-foreground text-sm">
              by{" "}
              <Link
                to={`/?owner=${encodeURIComponent(project.owner.username)}`}
                className="hover:text-foreground underline-offset-2 hover:underline"
              >
                {project.owner.username}
              </Link>{" "}
              <span className="mx-1.5">·</span> added{" "}
              {dateFormat.format(new Date(project.createdAt))}{" "}
              <span className="mx-1.5">·</span> in{" "}
              <Link
                to={`/?category=${encodeURIComponent(project.category.id)}`}
                className="hover:text-foreground underline-offset-2 hover:underline"
              >
                {project.category.name}
              </Link>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <a href={`/api/projects/${project.id}/download`}>
                <Download />
                Download all
              </a>
            </Button>
            {user && <AddToCollectionMenu projectId={project.id} />}
            {canEdit && (
              <>
                <Button asChild variant="outline">
                  <Link to={`/projects/${project.id}/edit`}>
                    <Pencil />
                    Edit
                  </Link>
                </Button>
                <ConfirmButton
                  label={
                    <>
                      <Trash2 />
                      Delete
                    </>
                  }
                  title={`Move ${project.title} to the trash?`}
                  description="You can restore it from Trash until the trash is emptied."
                  confirmLabel="Move to trash"
                  onConfirm={() => remove.mutate()}
                />
              </>
            )}
          </div>
        </div>
      </header>

      {/* Image or 3D view, with the profiles beside it (like MakerWorld). */}
      <div
        className={
          showProfiles
            ? "grid gap-6 lg:grid-cols-[minmax(0,1fr)_26rem] xl:grid-cols-[minmax(0,1fr)_30rem] lg:items-start"
            : "grid"
        }
      >
        <div ref={panel} className="grid min-w-0 scroll-mt-4 gap-3">
          <ModelPanel
            project={project}
            shown={shown}
            viewing={viewing}
            onView={view}
            onClose={() => setViewing(null)}
          />
          {previews.length > 0 && (
            <PreviewStrip
              previews={previews}
              shownKey={shown?.key ?? null}
              onShow={show}
            />
          )}
        </div>
        {showProfiles && <ProfilesSection project={project} onView={view} />}
      </div>

      <section
        aria-labelledby={aboutId}
        className="bg-card grid gap-4 rounded-xl border p-6"
      >
        <h2 id={aboutId} className="text-lg font-semibold">
          About this project
        </h2>
        {project.description && <Markdown>{project.description}</Markdown>}
        {project.tags.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Tags">
            {project.tags.map((tag) => (
              <li key={tag}>
                <Badge variant="secondary" asChild>
                  <Link to={`/?q=${encodeURIComponent(tag)}`}>{tag}</Link>
                </Badge>
              </li>
            ))}
          </ul>
        )}
        <dl
          className={cn(
            "grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]",
            (project.description || project.tags.length > 0) && "border-t pt-4",
          )}
        >
          <dt className="text-muted-foreground">License</dt>
          <dd>{licenseLabel(project.license)}</dd>
          {project.designer && (
            <>
              <dt className="text-muted-foreground">Designer</dt>
              <dd>
                <Link
                  to={`/?designer=${encodeURIComponent(project.designer)}`}
                  className="hover:text-foreground underline-offset-2 hover:underline"
                >
                  {project.designer.toLowerCase()}
                </Link>
              </dd>
            </>
          )}
          {project.sourceUrl && (
            <>
              <dt className="text-muted-foreground">Source</dt>
              <dd>
                <a
                  href={project.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="inline-flex items-center gap-1 break-all underline underline-offset-2"
                >
                  {project.sourceUrl}
                  <ExternalLink className="size-3 shrink-0" />
                </a>
              </dd>
            </>
          )}
        </dl>
      </section>

      {(documents.length > 0 || canEdit) && (
        <FileList
          title="Documents"
          project={project}
          files={documents}
          kind="documents"
          empty="No documents yet."
          onView={view}
        />
      )}
      <FileList
        title="Source files"
        project={project}
        files={models}
        kind="sources"
        onView={view}
      />

      <RelatedProjects projectId={project.id} />
    </article>
  );
}

export function ProjectPage() {
  const { id = "" } = useParams();
  const project = useProject(id);

  if (project.isPending) return null;
  if (project.isError) {
    if (isNotFound(project.error)) return <NotFoundPage />;
    return <p className="text-destructive">Couldn't load this project.</p>;
  }
  return <ProjectDetails project={project.data} />;
}
