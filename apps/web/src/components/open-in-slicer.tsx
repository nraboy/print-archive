import { ChevronDown, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  isMacPlatform,
  openInSlicerUrl,
  SLICERS,
  slicerFileUrl,
} from "@/lib/slicers";

/**
 * Opens a profile version's 3MF straight in the slicer via its URL scheme.
 * If nothing happens (slicer not installed, scheme not registered), the
 * Download button next to it is the fallback.
 */
export function OpenInSlicerMenu({
  downloadUrl,
  downloadFilename,
  className,
}: {
  downloadUrl: string;
  downloadFilename: string;
  /** For the trigger, e.g. to join it to a Download button. */
  className?: string;
}) {
  const fileUrl = slicerFileUrl(
    window.location.origin,
    downloadUrl,
    downloadFilename,
  );
  const mac = isMacPlatform(navigator.userAgent);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="icon" aria-label="Open in slicer" className={className}>
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {SLICERS.map((slicer) => (
          <DropdownMenuItem key={slicer.id} asChild>
            <a href={openInSlicerUrl(slicer.id, fileUrl, mac)}>
              <ExternalLink />
              Open in {slicer.name}
            </a>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
          Bambu Studio asks before opening files from outside MakerWorld; choose
          Yes. If nothing opens, use Download instead.
        </DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
