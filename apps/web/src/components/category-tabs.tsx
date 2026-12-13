import { UNCATEGORIZED_ID, type Category } from "@print-archive/shared";
import { ChevronDown } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/** Category pills shown besides "All" before the rest move into "More". */
const MAX_PILLS = 6;

const PILL_CLASS =
  "focus-visible:ring-ring/50 flex h-9 items-center gap-2 rounded-full border px-4 text-sm font-medium outline-none focus-visible:ring-[3px]";

/**
 * Splits the categories that have projects into pills (the biggest first) and
 * the "More" menu (by name). "Uncategorized" goes last in either.
 */
function splitCategories(categories: Category[]) {
  const used = categories.filter((c) => c.projectCount > 0);
  const ranked = used
    .filter((c) => c.id !== UNCATEGORIZED_ID)
    .sort(
      (a, b) => b.projectCount - a.projectCount || a.name.localeCompare(b.name),
    );
  const pills = ranked.slice(0, MAX_PILLS);
  const more = [
    ...ranked.slice(MAX_PILLS).sort((a, b) => a.name.localeCompare(b.name)),
    ...used.filter((c) => c.id === UNCATEGORIZED_ID),
  ];
  // A menu holding one category would be no shorter than its pill.
  return more.length > 1
    ? { pills, more }
    : { pills: [...pills, ...more], more: [] };
}

/**
 * One-click category filter, keeping the search and owner filter. The
 * selected category always has a pill, even when it's one from "More".
 */
export function CategoryTabs({
  categories,
  selected,
}: {
  categories: Category[];
  /** Category id, or "" for all of them. */
  selected: string;
}) {
  const [params] = useSearchParams();
  const hrefFor = (id: string) => {
    const next = new URLSearchParams(params);
    if (id) next.set("category", id);
    else next.delete("category");
    const query = next.toString();
    return query ? `/?${query}` : "/";
  };

  const { pills, more } = splitCategories(categories);
  const current = categories.find((c) => c.id === selected);
  const tabs = [
    {
      id: "",
      name: "All",
      projectCount: categories.reduce((sum, c) => sum + c.projectCount, 0),
    },
    ...pills,
    ...(current && !pills.includes(current) ? [current] : []),
  ];

  return (
    <nav aria-label="Categories">
      <ul className="flex flex-wrap gap-2">
        {tabs.map((tab) => {
          const active = tab.id === selected;
          return (
            <li key={tab.id}>
              <Link
                to={hrefFor(tab.id)}
                replace
                aria-current={active ? "true" : undefined}
                className={cn(
                  PILL_CLASS,
                  active
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card hover:bg-accent",
                )}
              >
                {/* The space keeps the name and count apart when read aloud. */}
                {tab.name}{" "}
                <span
                  className={cn(
                    "text-xs tabular-nums",
                    !active && "text-muted-foreground",
                  )}
                >
                  {tab.projectCount}
                </span>
              </Link>
            </li>
          );
        })}
        {more.length > 0 && (
          <li>
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(PILL_CLASS, "bg-card hover:bg-accent")}
              >
                More
                <ChevronDown className="size-4" aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-48">
                {more.map((category) => (
                  <DropdownMenuItem key={category.id} asChild>
                    <Link
                      to={hrefFor(category.id)}
                      replace
                      aria-current={
                        category.id === selected ? "true" : undefined
                      }
                      className="justify-between gap-4"
                    >
                      {category.name}{" "}
                      <span className="text-muted-foreground text-xs tabular-nums">
                        {category.projectCount}
                      </span>
                    </Link>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </li>
        )}
      </ul>
    </nav>
  );
}
