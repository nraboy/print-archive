import {
  MAX_FILES_PER_UPLOAD,
  projectResponseSchema,
  TITLE_MAX,
} from "@print-archive/shared";

interface ProfileText {
  name: string;
  description: string;
}

/** One name field per 3MF, pre-filled from the file. */
function ProfileNames({
  files,
  texts,
  onChange,
  error,
}: {
  files: File[];
  texts: Map<File, ProfileText>;
  onChange: (file: File, name: string) => void;
  error: string | undefined;
}) {
  const id = useId();
  const profiles = files.filter(isProfileFile);
  if (profiles.length === 0) return null;
  return (
    <fieldset className="grid gap-3">
      <legend className="mb-1 text-sm font-medium">Profile names</legend>
      <p className="text-muted-foreground text-sm">
        Each 3MF becomes a profile. Names come from the file; change them if you
        like.
      </p>
      {profiles.map((file, i) => (
        <div key={`${file.name}-${i}`} className="grid gap-1">
          <Label htmlFor={`${id}-${i}`} className="font-normal">
            {file.name}
          </Label>
          <Input
            id={`${id}-${i}`}
            value={texts.get(file)?.name ?? ""}
            maxLength={TITLE_MAX}
            placeholder="Reading the 3MF…"
            onChange={(e) => onChange(file, e.target.value)}
          />
        </div>
      ))}
      {error && <p className="text-destructive text-sm">{error}</p>}
    </fieldset>
  );
}
import { useId, useState } from "react";
import { useNavigate } from "react-router";
import { FilePicker } from "@/components/file-picker";
import { ProjectFields } from "@/components/project-form";
import { PendingPhotos, type PendingPhoto } from "@/components/pending-photos";
import { UploadProgress } from "@/components/upload-progress";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { pendingThumbnails } from "@/lib/thumbnails";
import {
  duplicateNames,
  isProfileFile,
  unsupportedProjectFiles,
  isDocumentFile,
} from "@/lib/files";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { readProfilePrefill } from "@/lib/threemf-prefill";
import { serverErrors, type FieldErrors } from "@/lib/forms";
import {
  emptyProjectValues,
  validateProject,
  type ProjectFormValues,
} from "@/lib/project-form";
import { uploadPhoto } from "@/lib/photos";
import { useGenerateThumbnails, useStoreProject } from "@/lib/projects";

export function NewProjectPage() {
  const navigate = useNavigate();
  const storeProject = useStoreProject();
  const generateThumbnails = useGenerateThumbnails();
  const [values, setValues] = useState<ProjectFormValues>(emptyProjectValues);
  const [files, setFiles] = useState<File[]>([]);
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [profileTexts, setProfileTexts] = useState(
    () => new Map<File, ProfileText>(),
  );

  const chooseFiles = (next: File[]) => {
    setFiles(next);
    for (const file of next.filter(isProfileFile)) {
      if (profileTexts.has(file)) continue;
      void readProfilePrefill(file).then((prefill) =>
        setProfileTexts((current) =>
          current.has(file) ? current : new Map(current).set(file, prefill),
        ),
      );
    }
  };
  const renameProfile = (file: File, name: string) =>
    setProfileTexts((current) =>
      new Map(current).set(file, {
        name,
        description: current.get(file)?.description ?? "",
      }),
    );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);

    const result = validateProject(values);
    const nextErrors: FieldErrors = "errors" in result ? result.errors : {};
    const unsupported = unsupportedProjectFiles(files);
    const duplicates = duplicateNames(files);
    if (files.length === 0) nextErrors.files = "Add at least one file";
    else if (unsupported.length > 0)
      nextErrors.files = `Only STL, FCStd, Blender, STEP, 3MF and PDF files: ${unsupported.join(", ")}`;
    else if (files.every(isDocumentFile))
      nextErrors.files = "Add at least one model or 3MF profile";
    else if (duplicates.length > 0)
      nextErrors.files = `Duplicate file names: ${duplicates.join(", ")}`;

    const profiles = files.filter(isProfileFile).map((file) => {
      const text = profileTexts.get(file);
      return {
        filename: file.name,
        name: text?.name.trim() ?? "",
        description: text?.description ?? "",
      };
    });
    const names = profiles.map((p) => p.name.toLowerCase());
    if (profiles.some((p) => !p.name)) {
      nextErrors.profiles = "Every profile needs a name";
    } else if (new Set(names).size !== names.length) {
      nextErrors.profiles = "Profile names must be different from each other";
    }
    setErrors(nextErrors);
    if (!("data" in result) || nextErrors.files || nextErrors.profiles) return;

    const form = new FormData();
    form.append("data", JSON.stringify({ ...result.data, profiles }));
    for (const file of files) form.append("files", file);

    setProgress(0);
    try {
      const { project } = await api.upload(
        "/api/projects",
        form,
        projectResponseSchema,
        setProgress,
      );
      storeProject(project);
      generateThumbnails(pendingThumbnails(project, files));
      await addPhotos(project.id);
    } catch (error) {
      const { fields, message } = serverErrors(error);
      setErrors(fields);
      setFormError(message);
      setProgress(null);
    }
  };

  /** One at a time, so they keep their order. */
  const addPhotos = async (projectId: string) => {
    let failed = 0;
    let reason = "";
    for (const { file } of photos) {
      setProgress(0);
      try {
        const saved = await uploadPhoto(projectId, file, {}, setProgress);
        storeProject(saved.project);
      } catch (error) {
        failed++;
        reason = serverErrors(error).message ?? "Upload failed";
      }
    }
    // The project exists either way; missing photos are added on its edit page.
    if (failed === 0) return void navigate(`/projects/${projectId}`);
    const noun = failed === 1 ? "photo" : "photos";
    void navigate(`/projects/${projectId}/edit`, {
      state: {
        photoError: `The project was created, but ${failed} ${noun} couldn't be added: ${reason}`,
      },
    });
  };

  const uploading = progress !== null;

  return (
    <section className="grid gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">New project</h1>
      <form
        onSubmit={(e) => void onSubmit(e)}
        noValidate
        className="bg-card grid gap-6 rounded-xl border p-6"
      >
        {formError && (
          <Alert variant="destructive">
            <AlertDescription>{formError}</AlertDescription>
          </Alert>
        )}
        <ProjectFields values={values} onChange={setValues} errors={errors}>
          <FilePicker
            label="Files"
            files={files}
            onChange={chooseFiles}
            accept=".stl,.fcstd,.blend,.step,.stp,.3mf,.pdf"
            multiple
            max={MAX_FILES_PER_UPLOAD}
            error={errors.files}
            hint={`STL, FCStd, Blender or STEP source files, 3MF profiles, or PDF documents: up to ${MAX_FILES_PER_UPLOAD} at a time. You can add more later.`}
            disabled={uploading}
          />
          <ProfileNames
            files={files}
            texts={profileTexts}
            onChange={renameProfile}
            error={errors.profiles}
          />
          <PendingPhotos
            photos={photos}
            onChange={setPhotos}
            disabled={uploading}
          />
        </ProjectFields>
        <UploadProgress value={progress} />
        <div className="flex gap-2">
          <Button type="submit" disabled={uploading}>
            {uploading ? "Creating…" : "Create project"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={uploading}
            onClick={() => void navigate(-1)}
          >
            Cancel
          </Button>
        </div>
      </form>
    </section>
  );
}
