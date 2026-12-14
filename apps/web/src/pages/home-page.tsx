import { SEARCH_MAX_LENGTH } from "@print-archive/shared";
import { Loader2, Plus, Search, X } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { CategoryTabs } from "@/components/category-tabs";
import { ProjectGrid } from "@/components/project-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useCurrentUser } from "@/lib/auth";
import {
  useCategories,
  useOwners,
  useProjectList,
  type ProjectFilters,
} from "@/lib/projects";

const ALL = "all";
const SEARCH_DELAY_MS = 300;

/** Filters live in the URL so they survive reloads and can be linked to. */
function useFilters() {
  const [params, setParams] = useSearchParams();
  const filters: ProjectFilters = {
    q: params.get("q")?.trim() ?? "",
    category: params.get("category") ?? "",
    owner: params.get("owner") ?? "",
    designer: params.get("designer")?.trim() ?? "",
  };
  const update = (changes: Partial<ProjectFilters>) => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  };
  return [filters, update] as const;
}

function SearchBox({
  value,
  onSearch,
}: {
  value: string;
  onSearch: (q: string) => void;
}) {
  const [text, setText] = useState(value);
  const search = useEffectEvent((q: string) => onSearch(q));

  // Follow outside changes (e.g. "Clear filters" or a tag link).
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    // Our own search coming back must not strip a space being typed.
    if (value !== text.trim()) setText(value);
  }

  useEffect(() => {
    if (text.trim() === value) return;
    const timer = setTimeout(() => search(text.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text, value]);

  return (
    <form
      role="search"
      className="relative min-w-56 flex-1"
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(text.trim());
      }}
    >
      <Search
        className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
        aria-hidden
      />
      <Input
        type="search"
        aria-label="Search projects"
        placeholder="Search titles, descriptions and tags"
        className="pl-8"
        maxLength={SEARCH_MAX_LENGTH}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
    </form>
  );
}

/**
 * Calls onVisible while the element is near the viewport. Observing again
 * whenever `key` changes re-checks after each page, in case the end of the
 * list is still on screen.
 */
function useNearViewport(onVisible: () => void, key: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useEffectEvent(onVisible);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) visible();
      },
      { rootMargin: "800px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [key]);
  return ref;
}

export function HomePage() {
  const { data: user } = useCurrentUser();
  const [filters, setFilters] = useFilters();
  const categories = useCategories();
  const owners = useOwners();
  const list = useProjectList(filters);
  const filtered = Boolean(
    filters.q || filters.category || filters.owner || filters.designer,
  );

  const loadMore = () => {
    // While old results stand in for new ones, their cursor doesn't apply.
    if (list.isPlaceholderData) return;
    if (list.hasNextPage && !list.isFetchingNextPage && !list.isError) {
      void list.fetchNextPage();
    }
  };
  const projects = list.data?.pages.flatMap((page) => page.projects) ?? [];
  const sentinel = useNearViewport(
    loadMore,
    `${list.data?.pages.length ?? 0}:${list.isFetchingNextPage}:${list.isPlaceholderData}`,
  );

  // An owner from a link may not be in the list (e.g. no projects left).
  const ownerOptions = owners.data ?? [];
  const ownerKnown = ownerOptions.some(
    (o) => o.username.toLowerCase() === filters.owner.toLowerCase(),
  );

  return (
    <section className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="min-w-0 text-2xl font-semibold tracking-tight break-words">
          {filters.designer
            ? `Projects Designed by ${filters.designer.toLowerCase()}`
            : "Projects"}
        </h1>
        {user && (
          <Button asChild>
            <Link to="/projects/new">
              <Plus />
              New project
            </Link>
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SearchBox value={filters.q} onSearch={(q) => setFilters({ q })} />
        <Select
          value={filters.owner ? filters.owner.toLowerCase() : ALL}
          onValueChange={(value) =>
            setFilters({ owner: value === ALL ? "" : value })
          }
        >
          <SelectTrigger className="w-44" aria-label="Owner">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All owners</SelectItem>
            {ownerOptions.map((owner) => (
              <SelectItem key={owner.id} value={owner.username.toLowerCase()}>
                {owner.username}
              </SelectItem>
            ))}
            {filters.owner && !ownerKnown && (
              <SelectItem value={filters.owner.toLowerCase()}>
                {filters.owner}
              </SelectItem>
            )}
          </SelectContent>
        </Select>
        {filtered && (
          <Button
            variant="ghost"
            onClick={() =>
              setFilters({ q: "", category: "", owner: "", designer: "" })
            }
          >
            <X />
            Clear filters
          </Button>
        )}
      </div>

      {categories.data && (
        <CategoryTabs
          categories={categories.data}
          selected={filters.category}
        />
      )}

      {list.isPending && (
        <p className="text-muted-foreground flex items-center gap-2">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Loading projects…
        </p>
      )}
      {list.isError && projects.length === 0 && (
        <p className="text-destructive">Couldn't load projects.</p>
      )}
      {list.isSuccess &&
        projects.length === 0 &&
        // Old empty results say nothing about the cleared filters.
        (filtered || !list.isPlaceholderData) && (
          <p className="text-muted-foreground">
            {filtered
              ? "No projects match these filters."
              : user
                ? "No projects yet. Create the first one."
                : "No projects yet. Log in to add one."}
          </p>
        )}

      {projects.length > 0 && (
        <ProjectGrid projects={projects} label="Projects" />
      )}

      <div ref={sentinel} className="flex justify-center">
        {list.hasNextPage && (
          <Button
            variant="outline"
            onClick={loadMore}
            disabled={list.isFetchingNextPage}
          >
            {list.isFetchingNextPage && <Loader2 className="animate-spin" />}
            {list.isFetchingNextPage ? "Loading…" : "Load more"}
          </Button>
        )}
        {list.isFetchNextPageError && (
          <p className="text-destructive ml-3 self-center text-sm">
            Couldn't load more projects.
          </p>
        )}
      </div>
    </section>
  );
}
