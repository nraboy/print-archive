import {
  Box,
  DraftingCompass,
  File as FileIcon,
  FileText,
  Layers,
  Shapes,
  Timer,
  UploadCloud,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { isGcodeThreeMfFilename } from "@print-archive/shared";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { formatBytes } from "@/lib/projects";
import { cn } from "@/lib/utils";

interface FilePickerProps {
  label: string;
  files: File[];
  onChange: (files: File[]) => void;
  /** Comma-separated extensions, e.g. ".stl,.fcstd". */
  accept: string;
  multiple?: boolean;
  max?: number;
  error?: string | undefined;
  hint?: string;
  /** While uploading: files can't be added or removed. */
  disabled?: boolean;
  /**
   * Allow sliced `.gcode.3mf` files, which a `.3mf` accept would otherwise
   * let through. Only the gcode.3mf dialog wants them.
   */
  acceptSliced?: boolean;
}

/** What a file is, from its name. Longer extensions come first. */
const KINDS: { extension: string; label: string; icon: LucideIcon }[] = [
  { extension: ".gcode.3mf", label: "Sliced 3MF", icon: Timer },
  { extension: ".3mf", label: "3MF profile", icon: Layers },
  { extension: ".stl", label: "STL model", icon: Box },
  { extension: ".fcstd", label: "FreeCAD file", icon: DraftingCompass },
  { extension: ".blend", label: "Blender file", icon: Shapes },
  { extension: ".step", label: "STEP file", icon: DraftingCompass },
  { extension: ".stp", label: "STEP file", icon: DraftingCompass },
  { extension: ".pdf", label: "PDF document", icon: FileText },
];

function fileKind(name: string): { label: string; icon: LucideIcon } {
  const lower = name.toLowerCase();
  return (
    KINDS.find((kind) => lower.endsWith(kind.extension)) ?? {
      label: "File",
      icon: FileIcon,
    }
  );
}

const hasFiles = (event: { dataTransfer: DataTransfer | null }) =>
  event.dataTransfer?.types.includes("Files") ?? false;

/** A file dropped beside the dropzone would replace the page, losing the form. */
function useBlockStrayDrops() {
  useEffect(() => {
    const block = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    };
    window.addEventListener("dragover", block);
    window.addEventListener("drop", block);
    return () => {
      window.removeEventListener("dragover", block);
      window.removeEventListener("drop", block);
    };
  }, []);
}

/** Dropzone (or click to choose) that lists picked files for removal. */
export function FilePicker({
  label,
  files,
  onChange,
  accept,
  multiple = false,
  max = 1,
  error,
  hint,
  disabled = false,
  acceptSliced = false,
}: FilePickerProps) {
  const id = useId();
  const hintId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [rejected, setRejected] = useState<string | null>(null);
  const full = multiple && files.length >= max;
  const blocked = disabled || full;
  useBlockStrayDrops();

  const add = (picked: File[]) => {
    if (picked.length === 0 || blocked) return;
    // Dropped files skip the browser's own `accept` filter.
    const extensions = accept.split(",");
    const isAccepted = (file: File) =>
      extensions.some((ext) => file.name.toLowerCase().endsWith(ext));
    const isSliced = (file: File) =>
      !acceptSliced && isGcodeThreeMfFilename(file.name);
    const wrongType = picked.filter((file) => !isAccepted(file));
    const sliced = picked.filter((file) => isAccepted(file) && isSliced(file));
    const accepted = picked.filter(
      (file) => isAccepted(file) && !isSliced(file),
    );
    const room = multiple ? max - files.length : 1;
    const problems = [
      wrongType.length > 0 &&
        `Not a supported file type: ${wrongType.map((f) => f.name).join(", ")}.`,
      sliced.length > 0 &&
        `Sliced gcode.3mf files can't be added here: ${sliced.map((f) => f.name).join(", ")}. ` +
          `Attach one with "Add gcode.3mf" in its profile's ⋯ menu.`,
      accepted.length > room &&
        `Only ${max} ${max === 1 ? "file" : "files"} at a time; not added: ${accepted
          .slice(room)
          .map((f) => f.name)
          .join(", ")}.`,
    ].filter(Boolean);
    setRejected(problems.length > 0 ? problems.join(" ") : null);
    if (accepted.length === 0) return;
    const added = accepted.slice(0, room);
    onChange(multiple ? [...files, ...added] : added);
  };

  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      {/* Outside the dropzone, so its click doesn't bubble back into it. The
          button below is the keyboard route. */}
      <input
        ref={input}
        id={id}
        type="file"
        className="sr-only"
        tabIndex={-1}
        accept={accept}
        multiple={multiple}
        disabled={blocked}
        onChange={(e) => {
          add([...(e.target.files ?? [])]);
          // Lets the same file be chosen again after removing it.
          e.target.value = "";
        }}
      />
      <div
        data-testid="dropzone"
        data-dragging={dragging || undefined}
        className={cn(
          "border-input flex flex-col items-center gap-3 rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors",
          blocked
            ? "cursor-not-allowed"
            : "hover:border-ring hover:bg-accent/50 cursor-pointer",
          dragging && "border-primary bg-accent",
        )}
        onClick={() => {
          if (!blocked) input.current?.click();
        }}
        onDragOver={(e) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = blocked ? "none" : "copy";
          if (!blocked) setDragging(true);
        }}
        onDragLeave={(e) => {
          // Also fires when moving onto a child; only leaving counts.
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDragging(false);
          }
        }}
        onDrop={(e) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          setDragging(false);
          add([...e.dataTransfer.files]);
        }}
      >
        <div className="bg-secondary flex size-12 items-center justify-center rounded-full">
          <UploadCloud className="size-6" aria-hidden />
        </div>
        <div className="grid gap-1">
          <p className="font-medium">
            {full
              ? `${max} of ${max} files added`
              : dragging
                ? "Drop to add"
                : `Drag and drop ${multiple ? "files" : "a file"} here`}
          </p>
          {hint && (
            <p id={hintId} className="text-muted-foreground text-sm">
              {hint}
            </p>
          )}
        </div>
        {/* Its click bubbles up to the dropzone, which opens the chooser. */}
        <Button
          type="button"
          variant="outline"
          disabled={blocked}
          aria-describedby={hint ? hintId : undefined}
        >
          {multiple ? "Choose files" : "Choose file"}
        </Button>
      </div>
      {files.length > 0 && (
        <ul className="grid gap-2" aria-label="Chosen files">
          {files.map((file, index) => {
            const kind = fileKind(file.name);
            return (
              <li
                key={`${file.name}-${index}`}
                className="bg-card flex items-center gap-3 rounded-lg border p-3"
              >
                <div className="bg-secondary flex size-10 shrink-0 items-center justify-center rounded-md">
                  <kind.icon className="size-5" aria-hidden />
                </div>
                <div className="grid min-w-0 flex-1 text-sm">
                  <span className="truncate font-medium" title={file.name}>
                    {file.name}
                  </span>
                  <span className="text-muted-foreground">
                    {kind.label} · {formatBytes(file.size)}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={disabled}
                  aria-label={`Remove ${file.name}`}
                  onClick={() => {
                    setRejected(null);
                    onChange(files.filter((_, i) => i !== index));
                  }}
                >
                  <X />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <div role="alert" className="text-destructive text-sm empty:hidden">
        {rejected && <p>{rejected}</p>}
        {error && <p>{error}</p>}
      </div>
    </div>
  );
}
