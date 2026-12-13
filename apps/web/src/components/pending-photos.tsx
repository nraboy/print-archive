import { PHOTO_ACCEPT, PROJECT_PHOTOS_MAX } from "@print-archive/shared";
import { ImagePlus, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { checkPhotoFile } from "@/lib/photos";

export interface PendingPhoto {
  file: File;
  /** An object URL, for the preview. */
  url: string;
}

/**
 * Photos chosen in a form; they're uploaded when it's submitted. With a `max`
 * of 1, picking another replaces the choice.
 */
export function PendingPhotos({
  photos,
  onChange,
  disabled,
  max = PROJECT_PHOTOS_MAX,
  saved,
  onRemoveSaved,
}: {
  /** Thumbnail of the photo already stored, shown until another is picked. */
  saved?: string | null;
  onRemoveSaved?: () => void;
  /** 1 for a profile's photo, else the project's limit. */
  max?: number;
  photos: PendingPhoto[];
  onChange: (photos: PendingPhoto[]) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const single = max === 1;
  // Previews live as long as the form does.
  const urls = useRef<string[]>([]);
  useEffect(() => {
    urls.current = photos.map((photo) => photo.url);
  }, [photos]);
  useEffect(
    () => () => urls.current.forEach((url) => URL.revokeObjectURL(url)),
    [],
  );

  const choose = (files: File[]) => {
    const room = single ? 1 : max - photos.length;
    const problems = files.map(checkPhotoFile);
    const good = files.filter((_, i) => !problems[i]);
    setError(
      problems.find((p) => p) ??
        (good.length > room
          ? `A project can have at most ${max} photos`
          : null),
    );
    if (single) {
      if (good.length === 0) return;
      photos.forEach((photo) => URL.revokeObjectURL(photo.url));
    }
    onChange([
      ...(single ? [] : photos),
      ...good
        .slice(0, room)
        .map((file) => ({ file, url: URL.createObjectURL(file) })),
    ]);
  };
  const remove = (removed: PendingPhoto) => {
    URL.revokeObjectURL(removed.url);
    onChange(photos.filter((p) => p !== removed));
  };

  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{single ? "Photo" : "Photos"} (optional)</Label>
      {photos.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {photos.map((photo, i) => (
            <li key={photo.url} className="relative">
              {/* Center-cropped, as the thumbnail will be. */}
              <img
                src={photo.url}
                alt={`Photo ${i + 1}: ${photo.file.name}`}
                className="bg-muted aspect-[4/3] w-full rounded-lg border object-cover"
              />
              <Button
                type="button"
                variant="secondary"
                size="icon"
                className="absolute top-2 right-2 size-8"
                aria-label={`Remove ${photo.file.name}`}
                disabled={disabled}
                onClick={() => remove(photo)}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {saved && photos.length === 0 && (
        <div className="relative w-1/2 sm:w-1/3">
          <img
            src={saved}
            alt="Current photo"
            className="bg-muted aspect-[4/3] w-full rounded-lg border object-cover"
          />
          <Button
            type="button"
            variant="secondary"
            size="icon"
            className="absolute top-2 right-2 size-8"
            aria-label="Remove photo"
            disabled={disabled}
            onClick={onRemoveSaved}
          >
            <X />
          </Button>
        </div>
      )}
      <Button
        type="button"
        variant="outline"
        className="w-fit"
        disabled={disabled || (!single && photos.length >= max)}
        onClick={() => input.current?.click()}
      >
        <ImagePlus />
        {!single
          ? "Add photos"
          : photos.length > 0 || saved
            ? "Replace photo"
            : "Add photo"}
      </Button>
      <input
        ref={input}
        id={id}
        type="file"
        accept={PHOTO_ACCEPT}
        multiple={!single}
        className="hidden"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          if (files.length > 0) choose(files);
        }}
      />
      <p className="text-muted-foreground text-sm">
        {single
          ? "A JPG, PNG or WebP picture of the print."
          : `Up to ${max} JPG, PNG or WebP photos. The first is the cover.`}
      </p>
      {error && <p className="text-destructive text-sm">{error}</p>}
    </div>
  );
}
