import {
  collectionResponseSchema,
  type Collection,
} from "@print-archive/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil, Trash2, X } from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { CollectionDialog } from "@/components/collection-dialog";
import { ConfirmButton } from "@/components/file-actions";
import { Markdown } from "@/components/markdown";
import { ProjectCard } from "@/components/project-card";
import { Button } from "@/components/ui/button";
import { api, isNotFound } from "@/lib/api";
import {
  collectionKey,
  collectionsKey,
  invalidateCollections,
  useCollection,
  useToggleInCollection,
} from "@/lib/collections";
import { NotFoundPage } from "@/pages/not-found-page";

function CollectionDetails({ collection }: { collection: Collection }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const toggle = useToggleInCollection();
  const remove = useMutation({
    mutationFn: () => api.delete(`/api/collections/${collection.id}`),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: collectionKey(collection.id) });
      void invalidateCollections(queryClient);
      void navigate("/collections");
    },
  });

  return (
    <section className="grid gap-6">
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="grid min-w-0 gap-1">
            <h1 className="text-2xl font-semibold tracking-tight break-words">
              {collection.name}
            </h1>
            <p className="text-muted-foreground text-sm">
              {collection.projectCount}{" "}
              {collection.projectCount === 1 ? "project" : "projects"} · private
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setEditing(true)}>
              <Pencil />
              Edit
            </Button>
            <ConfirmButton
              label={
                <>
                  <Trash2 />
                  Delete
                </>
              }
              title={`Delete ${collection.name}?`}
              description="Only the collection is deleted; its projects stay in the library."
              confirmLabel="Delete collection"
              onConfirm={() => remove.mutate()}
            />
          </div>
        </div>
        {collection.description && (
          <Markdown>{collection.description}</Markdown>
        )}
      </div>

      {collection.projects.length === 0 ? (
        <p className="text-muted-foreground">
          Nothing here yet. Use "Add to collection" on a project's page.
        </p>
      ) : (
        <ul
          aria-label={`Projects in ${collection.name}`}
          className="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-4"
        >
          {collection.projects.map((project) => (
            <li key={project.id} className="relative">
              <ProjectCard project={project} />
              <Button
                variant="secondary"
                size="icon"
                className="absolute top-2 right-2 size-8"
                aria-label={`Remove ${project.title} from ${collection.name}`}
                title="Remove from collection"
                onClick={() =>
                  toggle.mutate({
                    collectionId: collection.id,
                    projectId: project.id,
                    add: false,
                  })
                }
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <CollectionDialog
        open={editing}
        onOpenChange={setEditing}
        title="Edit collection"
        description="Collections are private bookmarks of projects."
        submitLabel="Save"
        initial={{ name: collection.name, description: collection.description }}
        onSubmit={async (values) => {
          const res = await api.patch(
            `/api/collections/${collection.id}`,
            values,
            collectionResponseSchema,
          );
          queryClient.setQueryData(collectionKey(collection.id), res);
          await queryClient.invalidateQueries({
            queryKey: [...collectionsKey, "list"],
          });
        }}
      />
    </section>
  );
}

export function CollectionPage() {
  const { id = "" } = useParams();
  const collection = useCollection(id);
  if (collection.isPending) return null;
  if (collection.isError) {
    if (isNotFound(collection.error)) return <NotFoundPage />;
    return <p className="text-destructive">Couldn't load this collection.</p>;
  }
  return <CollectionDetails collection={collection.data.collection} />;
}
