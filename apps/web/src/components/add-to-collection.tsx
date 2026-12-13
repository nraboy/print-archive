import { collectionResponseSchema } from "@print-archive/shared";
import { useQueryClient } from "@tanstack/react-query";
import { BookmarkPlus, Loader2, Plus } from "lucide-react";
import { useState } from "react";
import { CollectionDialog } from "@/components/collection-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/lib/api";
import {
  invalidateCollections,
  useCollections,
  useCreateCollection,
  useToggleInCollection,
} from "@/lib/collections";

/**
 * "Add to collection" on the project page (logged-in users): tick or untick
 * collections, or create a new one with the project already in it.
 */
export function AddToCollectionMenu({ projectId }: { projectId: string }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const collections = useCollections(projectId, menuOpen);
  const toggle = useToggleInCollection();
  const create = useCreateCollection();
  const queryClient = useQueryClient();
  const count =
    collections.data?.collections.filter((c) => c.containsProject).length ?? 0;

  return (
    <>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline">
            <BookmarkPlus />
            Add to collection
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel>
            {count > 0 ? `In ${count} of your collections` : "Your collections"}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {collections.isPending && (
            <div className="text-muted-foreground flex items-center gap-2 px-2 py-1.5 text-sm">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Loading…
            </div>
          )}
          {collections.isError && (
            <p className="text-destructive px-2 py-1.5 text-sm">
              Couldn't load your collections
            </p>
          )}
          {collections.data?.collections.length === 0 && (
            <p className="text-muted-foreground px-2 py-1.5 text-sm">
              No collections yet
            </p>
          )}
          {collections.data?.collections.map((collection) => (
            <DropdownMenuCheckboxItem
              key={collection.id}
              checked={collection.containsProject ?? false}
              // Keep the menu open so several can be ticked in a row.
              onSelect={(event) => event.preventDefault()}
              onCheckedChange={(checked) =>
                toggle.mutate({
                  collectionId: collection.id,
                  projectId,
                  add: checked,
                })
              }
            >
              <span className="truncate">{collection.name}</span>
            </DropdownMenuCheckboxItem>
          ))}
          {toggle.isError && (
            <p className="text-destructive px-2 py-1.5 text-sm">
              Couldn't update that collection
            </p>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setCreating(true)}>
            <Plus />
            New collection…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <CollectionDialog
        open={creating}
        onOpenChange={setCreating}
        title="New collection"
        description="Collections are private bookmarks. This project is added to the new collection."
        submitLabel="Create and add"
        onSubmit={async (values) => {
          const { collection } = await create.mutateAsync(values);
          await api.put(
            `/api/collections/${collection.id}/projects/${projectId}`,
            undefined,
            collectionResponseSchema,
          );
          // Refresh the menu's ticks now that the project is in it.
          await invalidateCollections(queryClient);
        }}
      />
    </>
  );
}
