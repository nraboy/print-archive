import { TrashList } from "@/components/trash-list";

export function TrashPage() {
  return (
    <section className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Trash</h1>
        <p className="text-muted-foreground text-sm">
          Your deleted projects stay here until you delete them permanently.
        </p>
      </div>
      <TrashList scope="mine" />
    </section>
  );
}
