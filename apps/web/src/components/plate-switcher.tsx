import { ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface Plate {
  index: number;
  name: string | null;
}

const plateLabel = (plate: Plate) =>
  plate.name ? `${plate.index}. ${plate.name}` : `Plate ${plate.index}`;

/** Previous and next plate, around a menu that lists them all. */
export function PlateSwitcher({
  plates,
  selected,
  onSelect,
}: {
  plates: Plate[];
  selected: number;
  onSelect: (index: number) => void;
}) {
  const position = plates.findIndex((p) => p.index === selected);
  const current = plates[position];
  if (!current) return null;
  const previous = plates[position - 1];
  const next = plates[position + 1];

  return (
    <div role="group" aria-label="Plates" className="flex max-w-full gap-1">
      <Button
        size="icon-sm"
        variant="secondary"
        aria-label="Previous plate"
        disabled={!previous}
        onClick={() => previous && onSelect(previous.index)}
      >
        <ChevronLeft />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {/* A fixed width, so the arrows stay put from plate to plate. */}
          <Button
            size="sm"
            variant="secondary"
            className="w-72 min-w-0 shrink"
            title={plateLabel(current)}
          >
            <span className="flex-1 truncate text-left">
              {plateLabel(current)}
            </span>
            <span className="text-muted-foreground text-xs tabular-nums">
              {position + 1} of {plates.length}
            </span>
            <ChevronUp />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" className="max-h-72 w-72">
          <DropdownMenuRadioGroup
            value={String(selected)}
            onValueChange={(value) => onSelect(Number(value))}
          >
            {plates.map((p) => (
              <DropdownMenuRadioItem key={p.index} value={String(p.index)}>
                {plateLabel(p)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        size="icon-sm"
        variant="secondary"
        aria-label="Next plate"
        disabled={!next}
        onClick={() => next && onSelect(next.index)}
      >
        <ChevronRight />
      </Button>
    </div>
  );
}
