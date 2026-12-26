import { cn } from "@/lib/utils";
import {
  isGcodeThreeMfFilename,
  profileInputSchema,
  projectResponseSchema,
  TITLE_MAX,
  type GcodeMismatch,
  type Profile,
  type ProfileVersion,
  type Project,
} from "@print-archive/shared";
import { useMutation } from "@tanstack/react-query";
import {
  Box,
  Download,
  FilePlus,
  ImageIcon,
  Info,
  Loader2,
  MoreHorizontal,
  Pencil,
  Rotate3d,
  Star,
  Timer,
  Trash2,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import { useSearchParams } from "react-router";
import { ConfirmButton } from "@/components/file-actions";
import { FilePicker } from "@/components/file-picker";
import { OpenInSlicerMenu } from "@/components/open-in-slicer";
import { PrintSettingsDialog } from "@/components/print-settings-dialog";
import { PendingPhotos, type PendingPhoto } from "@/components/pending-photos";
import { Markdown } from "@/components/markdown";
import { UploadProgress } from "@/components/upload-progress";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { VersionNotes } from "@/components/version-notes";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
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
import { api, ApiRequestError } from "@/lib/api";
import { useCanEdit } from "@/lib/auth";
import { useBlockStrayDrops } from "@/lib/drops";
import { serverErrors, zodFieldErrors, type FieldErrors } from "@/lib/forms";
import {
  useGenerateThumbnails,
  useRefreshProject,
  useStoreProject,
  useThumbnailAction,
  type ViewedModel,
} from "@/lib/projects";
import { removePhoto, uploadPhoto } from "@/lib/photos";
import { basicInfo, gcodeSummary } from "@/lib/profiles";
import { readProfilePrefill } from "@/lib/threemf-prefill";
import { pendingThumbnails } from "@/lib/thumbnails";

function ProfileTextFields({
  name,
  description,
  onName,
  onDescription,
  errors,
}: {
  name: string;
  description: string;
  onName: (value: string) => void;
  onDescription: (value: string) => void;
  errors: FieldErrors;
}) {
  const id = useId();
  return (
    <>
      <div className="grid gap-2">
        <Label htmlFor={`${id}-name`}>Profile name</Label>
        <Input
          id={`${id}-name`}
          value={name}
          maxLength={TITLE_MAX}
          aria-invalid={!!errors.name}
          onChange={(e) => onName(e.target.value)}
        />
        {errors.name && (
          <p className="text-destructive text-sm">{errors.name}</p>
        )}
      </div>
      <div className="grid gap-2">
        <Label htmlFor={`${id}-description`}>Description (optional)</Label>
        <Textarea
          id={`${id}-description`}
          rows={4}
          value={description}
          aria-invalid={!!errors.description}
          onChange={(e) => onDescription(e.target.value)}
        />
        {errors.description && (
          <p className="text-destructive text-sm">{errors.description}</p>
        )}
      </div>
    </>
  );
}

/**
 * Pick a 3MF; its name and description pre-fill the fields. A photo can be
 * added with it.
 */
function AddProfileDialog({ project }: { project: Project }) {
  const storeProject = useStoreProject();
  const generateThumbnails = useGenerateThumbnails();
  const [, setParams] = useSearchParams();
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  /** The profile exists, but its photo couldn't be added. */
  const [photoFailed, setPhotoFailed] = useState(false);

  const reset = () => {
    setPhotos([]);
    setPhotoFailed(false);
    setFiles([]);
    setName("");
    setDescription("");
    setErrors({});
    setError(null);
    setProgress(null);
  };

  const pick = async (picked: File[]) => {
    const file = picked.at(-1);
    setFiles(file ? [file] : []);
    setError(null);
    if (!file) return;
    const prefill = await readProfilePrefill(file);
    setName(prefill.name);
    setDescription(prefill.description);
  };

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const file = files[0];
    if (!file) return setError("Choose a 3MF file");
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".3mf") || lower.endsWith(".gcode.3mf")) {
      return setError("Profiles must be 3MF files (not gcode.3mf)");
    }
    const parsed = profileInputSchema.safeParse({ name, description });
    if (!parsed.success) return setErrors(zodFieldErrors(parsed.error));
    setErrors({});
    const taken = project.profiles.some(
      (p) => p.name.toLowerCase() === parsed.data.name.toLowerCase(),
    );
    if (taken) {
      return setErrors({
        name: "Another profile already uses this name. Choose another.",
      });
    }

    const form = new FormData();
    form.append("name", parsed.data.name);
    form.append("description", parsed.data.description);
    form.append("file", file);
    setError(null);
    setProgress(0);
    try {
      const res = await api.upload(
        `/api/projects/${project.id}/profiles`,
        form,
        projectResponseSchema,
        setProgress,
      );
      storeProject(res.project);
      generateThumbnails(pendingThumbnails(res.project, [file]));
      const createdProfile = res.project.profiles.find(
        (p) => p.name === parsed.data.name,
      );
      if (createdProfile) {
        setParams(
          (current) => {
            current.set("profile", createdProfile.id);
            return current;
          },
          { replace: true },
        );
      }
      const [photo] = photos;
      if (photo && createdProfile) {
        setProgress(0);
        try {
          const saved = await uploadPhoto(
            project.id,
            photo.file,
            { profileId: createdProfile.id },
            setProgress,
          );
          storeProject(saved.project);
        } catch (err) {
          // Submitting again would add a second profile, so only close.
          setProgress(null);
          setPhotoFailed(true);
          setError(
            `The profile was added, but its photo couldn't be: ${serverErrors(err).message ?? "Upload failed"}. You can add it from the edit page.`,
          );
          return;
        }
      }
      setOpen(false);
      reset();
    } catch (err) {
      setProgress(null);
      const { fields, message } = serverErrors(err);
      setErrors(fields);
      setError(message ?? "Upload failed");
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
          Add profile
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[85vh] flex-col">
        <DialogHeader>
          <DialogTitle>Add a profile</DialogTitle>
          <DialogDescription>
            A 3MF saved from Bambu Studio or OrcaSlicer, with its print
            settings.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => void onSubmit(e)}
          noValidate
          className="-mx-6 -mb-6 grid min-h-0 gap-4 overflow-y-auto px-6 pb-6"
        >
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <FilePicker
            label="3MF file"
            files={files}
            onChange={(picked) => void pick(picked)}
            accept=".3mf"
            disabled={progress !== null}
          />
          {files.length > 0 && (
            <ProfileTextFields
              name={name}
              description={description}
              onName={setName}
              onDescription={setDescription}
              errors={errors}
            />
          )}
          <PendingPhotos
            max={1}
            photos={photos}
            onChange={setPhotos}
            disabled={progress !== null || photoFailed}
          />
          <UploadProgress value={progress} />
          <DialogFooter>
            {photoFailed ? (
              <Button
                type="button"
                onClick={() => {
                  setOpen(false);
                  reset();
                }}
              >
                Close
              </Button>
            ) : (
              <Button type="submit" disabled={progress !== null}>
                Add profile
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditProfileDialog({
  project,
  profile,
  open: openProp,
  onOpenChange,
}: {
  project: Project;
  profile: Profile;
  /** Pass to open it from a menu instead of its own button. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const storeProject = useStoreProject();
  const [ownOpen, setOwnOpen] = useState(false);
  const controlled = openProp !== undefined;
  const open = openProp ?? ownOpen;
  const setOpen = (next: boolean) =>
    controlled ? onOpenChange?.(next) : setOwnOpen(next);
  const [name, setName] = useState(profile.name);
  const [description, setDescription] = useState(profile.description);
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [removePhotoOnSave, setRemovePhotoOnSave] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);

  const savePhoto = async () => {
    const [picked] = photos;
    if (picked) {
      setProgress(0);
      return uploadPhoto(
        project.id,
        picked.file,
        { profileId: profile.id },
        setProgress,
      );
    }
    if (removePhotoOnSave && profile.photo) {
      return removePhoto(project.id, profile.photo.id);
    }
    return null;
  };

  const save = useMutation({
    mutationFn: async (input: { name: string; description: string }) => {
      const res = await api.patch(
        `/api/projects/${project.id}/profiles/${profile.id}`,
        input,
        projectResponseSchema,
      );
      storeProject(res.project);
      try {
        const changed = await savePhoto();
        if (changed) storeProject(changed.project);
      } catch (err) {
        // Saving again is safe, so the dialog stays as it is.
        const reason = serverErrors(err).message ?? "Upload failed";
        throw new Error(
          `The name and description were saved, but the photo couldn't be: ${reason}`,
          { cause: err },
        );
      } finally {
        setProgress(null);
      }
    },
    onSuccess: () => setOpen(false),
    onError: (err) => {
      if (err.cause) return setError(err.message);
      const { fields, message } = serverErrors(err);
      setErrors(fields);
      setError(message);
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (save.isPending) return;
        setOpen(next);
        if (next) {
          setName(profile.name);
          setDescription(profile.description);
          setPhotos([]);
          setRemovePhotoOnSave(false);
          setErrors({});
          setError(null);
        }
      }}
    >
      {!controlled && (
        <DialogTrigger asChild>
          <Button variant="ghost" size="sm">
            <Pencil />
            Edit
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="flex max-h-[85vh] flex-col">
        <DialogHeader>
          <DialogTitle>Edit profile</DialogTitle>
          <DialogDescription>
            Changes only what's shown here. The 3MF's own settings are never
            changed.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="-mx-6 -mb-6 grid min-h-0 gap-4 overflow-y-auto px-6 pb-6"
          onSubmit={(event) => {
            event.preventDefault();
            setError(null);
            const parsed = profileInputSchema.safeParse({ name, description });
            if (!parsed.success) return setErrors(zodFieldErrors(parsed.error));
            save.mutate(parsed.data);
          }}
        >
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <ProfileTextFields
            name={name}
            description={description}
            onName={setName}
            onDescription={setDescription}
            errors={errors}
          />
          <PendingPhotos
            max={1}
            photos={photos}
            onChange={setPhotos}
            saved={removePhotoOnSave ? null : profile.photo?.smallUrl}
            onRemoveSaved={() => setRemovePhotoOnSave(true)}
            disabled={save.isPending}
          />
          <UploadProgress value={progress} />
          <DialogFooter>
            <Button type="submit" disabled={save.isPending}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Everything parsed from the version's 3MF (the "extended info"). */

/**
 * Owner/admin: attach a gcode.3mf to the selected version (or replace its
 * data). The server only keeps the stats, and only takes a file that doesn't
 * match when the upload is forced.
 */
function GcodeDialog({
  project,
  profile,
  version,
  open: openProp,
  onOpenChange,
}: {
  project: Project;
  profile: Profile;
  version: ProfileVersion;
  /** Pass to open it from a menu instead of its own button. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const storeProject = useStoreProject();
  const [ownOpen, setOwnOpen] = useState(false);
  const controlled = openProp !== undefined;
  const open = openProp ?? ownOpen;
  const setOpen = (next: boolean) =>
    controlled ? onOpenChange?.(next) : setOwnOpen(next);
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [mismatches, setMismatches] = useState<GcodeMismatch[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const replacing = version.gcode !== null;
  const mismatched = mismatches.length > 0;
  // The picker is gone while the differences are listed.
  useBlockStrayDrops();

  const reset = () => {
    setFiles([]);
    setError(null);
    setMismatches([]);
    setProgress(null);
  };

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const file = files[0];
    if (!file) return setError("Choose a gcode.3mf file");
    if (!isGcodeThreeMfFilename(file.name)) {
      return setError(
        "Choose a .gcode.3mf file (File → Export → Export plate sliced file, or Export all sliced files)",
      );
    }
    const form = new FormData();
    form.append("file", file);
    // With differences on screen, this is the file they're about. They stay up
    // while forcing, so the dialog doesn't change shape.
    const force = mismatched;
    if (!force) setError(null);
    setProgress(0);
    try {
      const res = await api.upload(
        `/api/projects/${project.id}/profiles/${profile.id}/versions/${version.id}/gcode${force ? "?force=true" : ""}`,
        form,
        projectResponseSchema,
        setProgress,
        "PUT",
      );
      storeProject(res.project);
      setOpen(false);
      reset();
    } catch (err) {
      setProgress(null);
      if (err instanceof ApiRequestError && err.mismatches.length > 0) {
        setError(
          `${file.name} doesn't match v${version.version} of ${profile.name}. Choose the gcode.3mf sliced from this 3MF, or save the 3MF as it was sliced and add it as a new version (on the Edit page) first. You can also force the upload to use these numbers anyway.`,
        );
        setMismatches(err.mismatches);
      } else {
        setError(serverErrors(err).message ?? "Upload failed");
        setMismatches([]);
      }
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
      {!controlled && (
        <DialogTrigger asChild>
          <Button variant="ghost" size="sm">
            <Timer />
            {replacing ? "Replace gcode.3mf" : "Add gcode.3mf"}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-2xl">
        <form
          onSubmit={(e) => void onSubmit(e)}
          noValidate
          className="flex min-h-0 flex-col gap-4"
        >
          <DialogHeader className="pr-6">
            <DialogTitle className="[overflow-wrap:anywhere]">
              {replacing ? "Replace" : "Add"} sliced data for {profile.name} (v
              {version.version})
            </DialogTitle>
            <DialogDescription>
              Upload the gcode.3mf you sliced from this exact 3MF to show print
              time and filament use. Only that data is kept; the gcode.3mf
              itself isn't stored.
              {replacing && " The current sliced data will be replaced."}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className={cn(mismatched && "flex flex-col *:shrink-0")}>
            {error && (
              <Alert variant="destructive">
                <AlertDescription className="[overflow-wrap:anywhere]">
                  {error}
                </AlertDescription>
              </Alert>
            )}
            {mismatched && (
              <div
                role="region"
                aria-label="Fields that don't match"
                tabIndex={0}
                className={cn(
                  "shrink! overflow-y-auto rounded-md border",
                  // On a very short screen, scroll the body, not a sliver of
                  // table.
                  mismatches.length > 4 && "min-h-40",
                )}
              >
                <table className="w-full text-sm max-sm:table-fixed">
                  <thead className="bg-muted sticky top-0 text-left">
                    <tr>
                      <th className="px-3 py-1.5 font-medium">Setting</th>
                      <th className="px-3 py-1.5 font-medium">In the 3MF</th>
                      <th className="px-3 py-1.5 font-medium">
                        In the gcode.3mf
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {mismatches.map((m) => (
                      <tr key={m.field} className="border-t">
                        <td className="px-3 py-1.5 font-mono text-xs max-sm:[overflow-wrap:anywhere]">
                          {m.field}
                        </td>
                        <td className="px-3 py-1.5 [overflow-wrap:anywhere]">
                          {m.profile}
                        </td>
                        <td className="px-3 py-1.5 [overflow-wrap:anywhere]">
                          {m.gcode}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!mismatched && (
              <FilePicker
                label="gcode.3mf file"
                files={files}
                onChange={(picked) => {
                  setFiles(picked.slice(-1));
                  setError(null);
                }}
                accept=".3mf"
                acceptSliced
                disabled={progress !== null}
              />
            )}
            <UploadProgress value={progress} />
            <DialogFooter>
              {mismatched && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={progress !== null}
                  onClick={reset}
                >
                  Choose another file
                </Button>
              )}
              <Button type="submit" disabled={progress !== null}>
                {progress !== null
                  ? "Checking…"
                  : mismatched
                    ? "Force Upload"
                    : "Upload"}
              </Button>
            </DialogFooter>
          </DialogBody>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ProfilePanel({
  project,
  profile,
  onView,
}: {
  project: Project;
  profile: Profile;
  onView: (model: ViewedModel) => void;
}) {
  const storeProject = useStoreProject();
  const canEdit = useCanEdit(project);
  const refresh = useRefreshProject(project.id);
  const [actionError, setActionError] = useState<string | null>(null);
  const latest = profile.versions[0];

  const removeGcode = useMutation({
    mutationFn: (path: string) => api.delete(path),
    onSuccess: () => {
      setActionError(null);
      void refresh();
    },
    onError: (error) => setActionError(serverErrors(error).message),
  });
  const makeDefault = useMutation({
    mutationFn: () =>
      api.post(
        `/api/projects/${project.id}/profiles/${profile.id}/default`,
        undefined,
        projectResponseSchema,
      ),
    onSuccess: (res) => storeProject(res.project),
    onError: (error) => setActionError(serverErrors(error).message),
  });

  if (!latest) return null;
  const base = `/api/projects/${project.id}/profiles/${profile.id}`;

  return (
    <div className="grid gap-3">
      <div className="flex">
        <Button asChild className="flex-1 rounded-r-none">
          <a href={latest.downloadUrl} download={latest.downloadFilename}>
            <Download />
            Download 3MF
          </a>
        </Button>
        <OpenInSlicerMenu
          downloadUrl={latest.downloadUrl}
          downloadFilename={latest.downloadFilename}
          className="border-white/20 rounded-l-none border-l"
        />
      </div>

      <div className="flex gap-2">
        <Button
          variant="outline"
          className="flex-1"
          onClick={() =>
            onView({
              url: latest.downloadUrl,
              label: `${profile.name} v${latest.version}`,
              format: "3mf",
            })
          }
        >
          <Rotate3d />
          View in 3D
        </Button>
        <PrintSettingsDialog
          profile={profile}
          version={latest}
          trigger={
            <Button variant="outline" className="flex-1">
              <Info />
              Print settings
            </Button>
          }
        />
        {canEdit && (
          <ManageProfileMenu
            project={project}
            profile={profile}
            version={latest}
            onMakeDefault={() => makeDefault.mutate()}
            onRemoveGcode={() =>
              removeGcode.mutate(`${base}/versions/${latest.id}/gcode`)
            }
          />
        )}
      </div>

      {actionError && <p className="text-destructive text-sm">{actionError}</p>}
    </div>
  );
}

type ManageDialog = "edit" | "gcode" | "remove-gcode";

/** Owner/admin tools for the selected profile, behind one "⋯" button. */
function ManageProfileMenu({
  project,
  profile,
  version,
  onMakeDefault,
  onRemoveGcode,
}: {
  project: Project;
  profile: Profile;
  version: ProfileVersion;
  onMakeDefault: () => void;
  onRemoveGcode: () => void;
}) {
  const [dialog, setDialog] = useState<ManageDialog | null>(null);
  const thumbnail = useThumbnailAction(version.id, version.downloadUrl, "3mf");
  const close = (open: boolean) => {
    if (!open) setDialog(null);
  };

  return (
    <>
      {/* Non-modal, so the dialogs it opens get focus cleanly. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="icon"
            aria-label={`Manage ${profile.name}`}
          >
            {thumbnail.busy ? (
              <Loader2 className="animate-spin" />
            ) : (
              <MoreHorizontal />
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {/* Which profile these actions change. */}
          <DropdownMenuLabel className="truncate">
            {profile.name}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setDialog("edit")}>
            <Pencil />
            Edit details
          </DropdownMenuItem>
          {!profile.isDefault && (
            <DropdownMenuItem onSelect={onMakeDefault}>
              <Star />
              Make default
            </DropdownMenuItem>
          )}
          {version.info.settings.length > 0 && (
            <DropdownMenuItem onSelect={() => setDialog("gcode")}>
              <Timer />
              {version.gcode ? "Replace" : "Add"} gcode.3mf (v
              {version.version})
            </DropdownMenuItem>
          )}
          {!version.thumbnailFromFile && (
            <DropdownMenuItem
              disabled={thumbnail.busy}
              onSelect={thumbnail.run}
            >
              <ImageIcon />
              {version.thumbnailUrl ? "Regenerate" : "Generate"} thumbnail
            </DropdownMenuItem>
          )}
          {version.gcode && <DropdownMenuSeparator />}
          {version.gcode && (
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => setDialog("remove-gcode")}
            >
              <Trash2 />
              Remove sliced data (v{version.version})
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {thumbnail.failed && !thumbnail.busy && (
        <span className="sr-only" role="status">
          Thumbnail failed
        </span>
      )}

      {dialog === "edit" && (
        <EditProfileDialog
          project={project}
          profile={profile}
          open
          onOpenChange={close}
        />
      )}
      {dialog === "gcode" && (
        <GcodeDialog
          project={project}
          profile={profile}
          version={version}
          open
          onOpenChange={close}
        />
      )}
      <ConfirmButton
        open={dialog === "remove-gcode"}
        onOpenChange={close}
        title={`Remove sliced data from v${version.version}?`}
        description="Print time and filament use are no longer shown for this version. You can upload the gcode.3mf again later."
        confirmLabel="Remove"
        onConfirm={onRemoveGcode}
      />
    </>
  );
}

/** One selectable card per profile, like MakerWorld's print file list. */
const VISIBLE_PROFILES = 4;

/** Whether a profile has anything for its info button to show. */
function hasProfileAbout(profile: Profile): boolean {
  return Boolean(profile.description) || profile.versions.some((v) => v.notes);
}

/** What changed in each version that says so, newest first. */
function ProfilePicker({
  profiles,
  selectedId,
  onSelect,
}: {
  profiles: Profile[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const [describedId, setDescribedId] = useState<string | null>(null);
  const described = profiles.find((p) => p.id === describedId);
  const list = useRef<HTMLDivElement>(null);

  // A profile picked from the thumbnails may be scrolled out of view. Only the
  // list is scrolled, never the page.
  useEffect(() => {
    const box = list.current;
    const item = box?.querySelector('[role="radio"][aria-checked="true"]');
    if (!box || !item) return;
    const outer = box.getBoundingClientRect();
    const inner = item.getBoundingClientRect();
    if (inner.top < outer.top) box.scrollTop -= outer.top - inner.top;
    else if (inner.bottom > outer.bottom) {
      box.scrollTop += inner.bottom - outer.bottom;
    }
  }, [selectedId]);

  return (
    <RadioGroupPrimitive.Root
      ref={list}
      value={selectedId}
      onValueChange={onSelect}
      aria-label="Profile"
      // Only the list scrolls, so the selected profile's actions stay in view.
      // Beside the preview it takes the card's spare height; stacked below it,
      // it's capped at four profiles with the fifth peeking out. The padding
      // keeps the selection and focus rings from being clipped.
      className={cn(
        "-m-[3px] grid content-start gap-2 p-[3px] lg:max-h-none lg:min-h-20 lg:flex-1 lg:overflow-y-auto",
        profiles.length > VISIBLE_PROFILES && "max-h-[21rem] overflow-y-auto",
      )}
    >
      {profiles.map((profile) => {
        const latest = profile.versions[0];
        const image = profile.photo?.smallUrl ?? latest?.thumbnailUrl;
        const material = latest ? basicInfo(latest) : null;
        const hasAbout = hasProfileAbout(profile);
        return (
          // The info button sits beside the radio: buttons can't nest.
          <div key={profile.id} className="relative grid">
            <RadioGroupPrimitive.Item
              value={profile.id}
              className={cn(
                "hover:bg-accent/50 data-[state=checked]:border-primary data-[state=checked]:ring-primary data-[state=checked]:ring-1 focus-visible:ring-ring/50 flex items-center gap-3 rounded-lg border p-2 text-left transition-colors outline-none focus-visible:ring-[3px]",
                hasAbout && "pr-12",
              )}
            >
              <div className="bg-muted flex h-12 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md">
                {image ? (
                  <img
                    src={image}
                    alt=""
                    loading="lazy"
                    className="size-full object-contain"
                  />
                ) : (
                  <Box className="text-muted-foreground size-5" aria-hidden />
                )}
              </div>
              <div className="grid min-w-0 flex-1 gap-0.5">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-sm font-medium">
                    {profile.name}
                  </span>
                  {profile.isDefault && (
                    <Badge variant="outline" className="shrink-0">
                      Default
                    </Badge>
                  )}
                </div>
                <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 text-xs">
                  {latest?.gcode && (
                    <span className="inline-flex items-center gap-1">
                      <Timer className="size-3" aria-hidden />
                      <span className="sr-only">Print time and filament: </span>
                      {gcodeSummary(latest)}
                    </span>
                  )}
                  {material && <span>{material}</span>}
                </div>
              </div>
            </RadioGroupPrimitive.Item>
            {hasAbout && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute top-1/2 right-2 size-8 -translate-y-1/2"
                aria-label={`About ${profile.name}`}
                onClick={() => setDescribedId(profile.id)}
              >
                <Info />
              </Button>
            )}
          </div>
        );
      })}
      {described && (
        <Dialog open onOpenChange={(open) => !open && setDescribedId(null)}>
          <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-2xl">
            <DialogHeader className="pr-6">
              <DialogTitle>{described.name}</DialogTitle>
              <DialogDescription>About this profile</DialogDescription>
            </DialogHeader>
            <DialogBody>
              {described.description && (
                <Markdown>{described.description}</Markdown>
              )}
              <VersionNotes versions={described.versions} />
            </DialogBody>
          </DialogContent>
        </Dialog>
      )}
    </RadioGroupPrimitive.Root>
  );
}

/** Profiles (3MF print variants), with a selector like MakerWorld's. */
export function ProfilesSection({
  project,
  onView,
}: {
  project: Project;
  onView: (model: ViewedModel) => void;
}) {
  const [params, setParams] = useSearchParams();
  const canEdit = useCanEdit(project);
  const { profiles } = project;
  if (profiles.length === 0 && !canEdit) return null;
  // Default first (server order), so it's selected when the page opens.
  const selected =
    profiles.find((p) => p.id === params.get("profile")) ?? profiles[0];

  const select = (id: string) =>
    setParams(
      (current) => {
        current.set("profile", id);
        return current;
      },
      { replace: true },
    );

  return (
    // Side by side with the preview, the card is exactly its height.
    <section className="bg-card flex flex-col gap-4 rounded-xl border p-4 lg:h-[26rem]">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-lg font-semibold">
          Profiles
          {profiles.length > 0 && (
            <span className="text-muted-foreground font-normal">
              {" "}
              ({profiles.length})
            </span>
          )}
        </h2>
        {canEdit && <AddProfileDialog project={project} />}
      </div>
      {!selected ? (
        <p className="text-muted-foreground text-sm">
          No profiles yet. Add a 3MF saved with your slicer settings.
        </p>
      ) : (
        <>
          <ProfilePicker
            profiles={profiles}
            selectedId={selected.id}
            onSelect={select}
          />
          <ProfilePanel
            key={selected.id}
            project={project}
            profile={selected}
            onView={onView}
          />
        </>
      )}
    </section>
  );
}
