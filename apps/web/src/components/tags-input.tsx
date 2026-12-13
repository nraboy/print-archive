import { tagSchema, TAGS_PER_PROJECT } from "@print-archive/shared";
import { X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

interface TagsInputProps {
  value: string[];
  onChange: (tags: string[]) => void;
  error?: string | undefined;
}

/** Keys that finish a tag. Pasted text is split on commas and semicolons. */
const DELIMITER_KEYS = new Set(["Enter", ",", ";"]);
const DELIMITERS = /[,;\n]/;

/**
 * Tags shown as chips inside the field. Type a tag and press Enter, comma or
 * semicolon to add it; each chip has an x to remove it, and Backspace in an
 * empty field removes the last one. Stored lowercase.
 */
export function TagsInput({ value, onChange, error }: TagsInputProps) {
  const id = useId();
  const hintId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState("");
  const [draftError, setDraftError] = useState<string | null>(null);
  const full = value.length >= TAGS_PER_PROJECT;

  /** Adds each valid, new tag; keeps the first invalid one in the field. */
  const add = (texts: string[]) => {
    const next = [...value];
    for (const [i, text] of texts.entries()) {
      if (!text.trim()) continue;
      const parsed = tagSchema.safeParse(text);
      if (!parsed.success) {
        setDraft(
          texts
            .slice(i)
            .map((t) => t.trim())
            .filter(Boolean)
            .join(", "),
        );
        setDraftError(parsed.error.issues[0]?.message ?? "Invalid tag");
        if (next.length !== value.length) onChange(next);
        return;
      }
      if (next.length >= TAGS_PER_PROJECT) break;
      if (!next.includes(parsed.data)) next.push(parsed.data);
    }
    if (next.length !== value.length) onChange(next);
    setDraft("");
    setDraftError(null);
  };

  const remove = (tag: string) => {
    onChange(value.filter((t) => t !== tag));
    input.current?.focus();
  };

  const shownError = draftError ?? error;

  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>Tags</Label>
      {/* Looks like one input; clicking anywhere in it focuses the text. */}
      <div
        className={cn(
          "border-input bg-background dark:bg-input/30 flex min-h-11 w-full cursor-text flex-wrap items-center gap-1.5 rounded-md border px-2 py-1.5 shadow-xs transition-[color,box-shadow]",
          "focus-within:border-ring focus-within:ring-ring/50 focus-within:ring-[3px]",
          shownError &&
            "border-destructive ring-destructive/20 dark:ring-destructive/40",
        )}
        onClick={() => input.current?.focus()}
      >
        {value.length > 0 && (
          <ul className="contents" aria-label="Selected tags">
            {value.map((tag) => (
              <li
                key={tag}
                className="bg-secondary text-secondary-foreground inline-flex h-6 items-center gap-1 rounded-md pr-1 pl-2 text-sm"
              >
                {tag}
                <button
                  type="button"
                  className="hover:bg-muted-foreground/20 focus-visible:ring-ring/50 rounded-sm p-0.5 outline-none focus-visible:ring-[3px]"
                  aria-label={`Remove tag ${tag}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    remove(tag);
                  }}
                >
                  <X className="size-3" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        <input
          ref={input}
          id={id}
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          value={draft}
          disabled={full}
          aria-describedby={hintId}
          aria-invalid={shownError ? true : undefined}
          placeholder={
            full
              ? ""
              : value.length === 0
                ? "Type a tag, then press Enter or comma"
                : "Add another"
          }
          className="placeholder:text-muted-foreground min-w-32 flex-1 bg-transparent px-1 text-base outline-none disabled:cursor-not-allowed md:text-sm"
          onChange={(e) => {
            const text = e.target.value;
            // Typed or pasted delimiters split the text into tags.
            if (DELIMITERS.test(text)) add(text.split(DELIMITERS));
            else {
              setDraft(text);
              setDraftError(null);
            }
          }}
          onKeyDown={(e) => {
            if (DELIMITER_KEYS.has(e.key)) {
              e.preventDefault();
              add([draft]);
            } else if (e.key === "Backspace" && !draft && value.length > 0) {
              onChange(value.slice(0, -1));
            }
          }}
          onBlur={() => add([draft])}
        />
      </div>
      <p id={hintId} className="text-muted-foreground text-sm">
        Letters, numbers and spaces, up to 25 characters, {TAGS_PER_PROJECT} per
        project
        {full ? " (all used)" : ""}.
      </p>
      {shownError && <p className="text-destructive text-sm">{shownError}</p>}
    </div>
  );
}
