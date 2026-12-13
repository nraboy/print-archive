import { PHOTO_ACCEPT, PROJECT_PHOTOS_MAX } from "@print-archive/shared";
import { useRef, useState } from "react";
import { serverErrors } from "@/lib/forms";
import { checkPhotoFile, uploadPhoto } from "@/lib/photos";
import { useStoreProject } from "@/lib/projects";

/**
 * Picking and uploading photos of an existing project: several of its own, or
 * one for a profile. Render `elements` once, outside any menu that calls
 * `pick`.
 */
export function usePhotoUpload(projectId: string, projectPhotoCount = 0) {
  const storeProject = useStoreProject();
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const [profileId, setProfileId] = useState<string>();

  /** Opens the file dialog; with a profile, the photo becomes that one's. */
  const pick = (forProfile?: string) => {
    const chooser = input.current;
    if (!chooser) return;
    setError(null);
    setProfileId(forProfile);
    // Set now, not on the next render: the dialog opens at once.
    chooser.multiple = forProfile === undefined;
    chooser.click();
  };

  /** One at a time, so they keep their order; one failing skips only itself. */
  const upload = async (files: File[]) => {
    const problems: string[] = [];
    let chosen = files;
    const room = PROJECT_PHOTOS_MAX - projectPhotoCount;
    if (!profileId && files.length > room) {
      chosen = files.slice(0, room);
      problems.push(`A project can have at most ${PROJECT_PHOTOS_MAX} photos`);
    }
    for (const file of chosen) {
      const problem = checkPhotoFile(file);
      if (problem) {
        problems.push(problem);
        continue;
      }
      setProgress(0);
      try {
        const saved = await uploadPhoto(
          projectId,
          file,
          { ...(profileId && { profileId }) },
          setProgress,
        );
        storeProject(saved.project);
      } catch (err) {
        const reason = serverErrors(err).message ?? "Upload failed";
        problems.push(`${file.name}: ${reason}`);
      }
    }
    setProgress(null);
    setError(problems.join(". ") || null);
  };

  const elements = (
    <input
      ref={input}
      type="file"
      accept={PHOTO_ACCEPT}
      className="hidden"
      aria-label="Choose a photo"
      onChange={(event) => {
        const files = [...(event.target.files ?? [])];
        // So picking the same file again is noticed.
        event.target.value = "";
        if (files.length > 0) void upload(files);
      }}
    />
  );

  return { pick, progress, error, elements };
}
