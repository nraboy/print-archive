import { TrashList } from "@/components/trash-list";

export function AdminTrashPage() {
  return (
    <section className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">All trash</h1>
        <p className="text-muted-foreground text-sm">
          Deleted projects from every user, yours included.
        </p>
      </div>
      <TrashList scope="all" />
    </section>
  );
}
