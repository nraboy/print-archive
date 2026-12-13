/** Every version's notes, newest first. Nothing when there are none. */
export function VersionNotes({
  versions,
}: {
  versions: { id: string; version: number; notes: string | null }[];
}) {
  const noted = versions.filter((v) => v.notes);
  if (noted.length === 0) return null;
  return (
    <section className="grid gap-2 text-sm">
      <h3 className="font-semibold">Version notes</h3>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
        {noted.map((v) => (
          <div key={v.id} className="contents">
            <dt className="font-medium">v{v.version}</dt>
            <dd className="text-muted-foreground [overflow-wrap:anywhere] whitespace-pre-line">
              {v.notes}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
