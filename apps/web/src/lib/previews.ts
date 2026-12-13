import type { Project } from "@print-archive/shared";
import type { ViewedModel } from "./projects";

export interface Preview {
  key: string;
  kind: "photo" | "render";
  /** Absent on a project's own photos and on an STL-only project's render. */
  profileId?: string;
  /** The profile's name. */
  name: string;
  /** "Plate 2" (plus its name, if any) on multi-plate profiles. */
  plate: string | null;
  /** For the strip. */
  image: string | null;
  /** For the large view, when there's a bigger one. */
  largeImage?: string;
  /** What "View in 3D" opens while this is shown; null if nothing can. */
  model: ViewedModel | null;
}

/**
 * The project's photos, then every profile's photo and latest version: one
 * image each, or one per plate. Images are null where the 3MF had none and
 * nothing was rendered. `featured` is what a project photo opens in 3D.
 */
export function projectPreviews(
  project: Project,
  featured: ViewedModel | null,
): Preview[] {
  const photos: Preview[] = project.photos.map((photo, i) => ({
    key: `photo:${photo.id}`,
    kind: "photo",
    name: `Photo ${i + 1}`,
    plate: null,
    image: photo.smallUrl,
    largeImage: photo.largeUrl,
    model: featured,
  }));
  const profiles = project.profiles.flatMap((profile) => {
    const version = profile.versions[0];
    if (!version) return [];
    const { plates } = version.info;
    const multiPlate = plates.length > 1;
    const photo: Preview[] = profile.photo
      ? [
          {
            key: `photo:${profile.photo.id}`,
            kind: "photo",
            profileId: profile.id,
            name: profile.name,
            plate: "Photo",
            image: profile.photo.smallUrl,
            largeImage: profile.photo.largeUrl,
            model: {
              url: version.downloadUrl,
              label: `${profile.name} v${version.version}`,
              format: "3mf",
            },
          },
        ]
      : [];
    const renders = (multiPlate ? plates : [null]).map((plate, i): Preview => {
      const key = `${version.id}:${plate?.index ?? 1}`;
      // The stored thumbnail is the first plate.
      const image =
        i === 0
          ? version.thumbnailUrl
          : (version.plateImages.find((p) => p.plate === plate?.index)?.url ??
            null);
      const label = plate
        ? [`Plate ${plate.index}`, plate.name].filter(Boolean).join(": ")
        : null;
      return {
        key,
        kind: "render",
        profileId: profile.id,
        name: profile.name,
        plate: label,
        image,
        model: {
          url: version.downloadUrl,
          label: `${profile.name} v${version.version}`,
          format: "3mf",
          ...(plate && { plate: plate.index }),
        },
      };
    });
    return [...photo, ...renders];
  });

  return [...photos, ...profiles];
}
