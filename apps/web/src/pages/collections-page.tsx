import { Plus } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { CollectionDialog } from "@/components/collection-dialog";
import { ThumbnailPlaceholder } from "@/components/project-card";
import { Button } from "@/components/ui/button";
import { useCollections, useCreateCollection } from "@/lib/collections";

export function CollectionsPage() {
  const navigate = useNavigate();
  const collections = useCollections();
  const create = useCreateCollection();
  const [creating, setCreating] = useState(false);

  return (
    <section className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Collections</h1>
          <p className="text-muted-foreground text-sm">
            Private bookmarks; only you can see them. Add projects from their
            page.
          </p>
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus />
          New collection
        </Button>
      </div>

      {collections.isError && (
        <p className="text-destructive">Couldn't load your collections.</p>
      )}
      {collections.data?.collections.length === 0 && (
        <p className="text-muted-foreground">
          No collections yet. Create one here, or from a project's "Add to
          collection" menu.
        </p>
      )}
      {collections.data && collections.data.collections.length > 0 && (
        <ul
          aria-label="Collections"
          className="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-4"
        >
          {collections.data.collections.map((collection) => (
            <li key={collection.id}>
              <Link
                to={`/collections/${collection.id}`}
                className="group focus-visible:ring-ring/50 bg-card grid overflow-hidden rounded-lg border outline-none focus-visible:ring-[3px]"
              >
                {collection.coverUrl ? (
                  <img
                    src={collection.coverUrl}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="bg-muted aspect-[4/3] w-full object-contain"
                  />
                ) : (
                  <ThumbnailPlaceholder />
                )}
                <div className="grid gap-0.5 p-3">
                  <span className="line-clamp-2 font-medium break-words group-hover:underline">
                    {collection.name}
                  </span>
                  <span className="text-muted-foreground text-sm">
                    {collection.projectCount}{" "}
                    {collection.projectCount === 1 ? "project" : "projects"}
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <CollectionDialog
        open={creating}
        onOpenChange={setCreating}
        title="New collection"
        description="Collections are private bookmarks of projects."
        submitLabel="Create"
        onSubmit={async (values) => {
          const { collection } = await create.mutateAsync(values);
          void navigate(`/collections/${collection.id}`);
        }}
      />
    </section>
  );
}
