import { Box } from "lucide-react";
import type { Preview } from "@/lib/previews";
import { cn } from "@/lib/utils";

/** Small images under the preview; picking one shows it large. */
export function PreviewStrip({
  previews,
  shownKey,
  onShow,
}: {
  previews: Preview[];
  shownKey: string | null;
  onShow: (key: string) => void;
}) {
  return (
    <ul aria-label="Previews" className="flex gap-2 overflow-x-auto p-[3px]">
      {previews.map((preview) => {
        const title = [preview.name, preview.plate].filter(Boolean).join(", ");
        return (
          <li key={preview.key} className="w-24 shrink-0">
            <button
              type="button"
              aria-label={title}
              aria-pressed={preview.key === shownKey}
              title={title}
              onClick={() => onShow(preview.key)}
              className="group focus-visible:ring-ring/50 block w-full rounded-lg outline-none focus-visible:ring-[3px]"
            >
              <span
                className={cn(
                  "bg-card flex h-[4.5rem] items-center justify-center overflow-hidden rounded-lg border",
                  preview.key === shownKey
                    ? "border-primary ring-primary ring-1"
                    : "group-hover:border-ring",
                )}
              >
                {preview.image ? (
                  // The border leaves a box not quite 4:3; "contain" would
                  // show slivers of background beside the image.
                  <img
                    src={preview.image}
                    alt=""
                    className="size-full object-cover"
                  />
                ) : (
                  <Box className="text-muted-foreground size-5" aria-hidden />
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
