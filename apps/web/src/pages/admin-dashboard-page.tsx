import { adminStatsSchema } from "@print-archive/shared";
import { useQuery } from "@tanstack/react-query";
import {
  DatabaseBackup,
  FolderArchive,
  Loader2,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { LibraryCheckSection } from "@/components/library-check";
import { Stat, StatGrid } from "@/components/stat";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api } from "@/lib/api";
import { formatBytes } from "@/lib/projects";

const count = new Intl.NumberFormat();

function DownloadButton({
  href,
  label,
  icon: Icon,
}: {
  href: string;
  label: string;
  icon: LucideIcon;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="grid gap-2">
      <Button
        className="w-fit"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setError(null);
          // The download is a plain link; check the session first so an ended
          // one doesn't turn it into a JSON error file.
          api
            .ensureSession()
            .then(() => {
              const link = document.createElement("a");
              link.href = href;
              link.download = "";
              document.body.append(link);
              link.click();
              link.remove();
            })
            .catch(() => setError("Your session expired. Log in again."))
            .finally(() => setBusy(false));
        }}
      >
        {busy ? <Loader2 className="animate-spin" /> : <Icon />}
        {label}
      </Button>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}

export function AdminDashboardPage() {
  const stats = useQuery({
    queryKey: ["admin", "stats"],
    queryFn: ({ signal }) =>
      api.get("/api/admin/stats", adminStatsSchema, { signal }),
  });

  return (
    <section className="grid gap-8">
      <h1 className="text-2xl font-semibold tracking-tight">Admin dashboard</h1>

      {stats.isError && (
        <p className="text-destructive">Couldn't load the stats.</p>
      )}
      {stats.data && (
        <>
          <StatGrid>
            <Stat label="Projects" value={count.format(stats.data.projects)} />
            <Stat label="Users" value={count.format(stats.data.users)} />
            <Stat label="Files" value={`${count.format(stats.data.files)}`} />
            <Stat
              label="Storage used"
              value={formatBytes(stats.data.storageBytes)}
            />
          </StatGrid>
          <p className="text-muted-foreground -mt-4 text-sm">
            {count.format(stats.data.files)} files with{" "}
            {count.format(stats.data.fileVersions)} versions in all. Storage is
            the files volume: every version and thumbnail, including{" "}
            <Link to="/admin/trash" className="underline">
              the trash
            </Link>{" "}
            ({count.format(stats.data.trash.projects)}{" "}
            {stats.data.trash.projects === 1 ? "project" : "projects"},{" "}
            {formatBytes(stats.data.trash.bytes)}).
          </p>

          <section className="grid gap-3">
            <h2 className="text-lg font-semibold">Largest projects</h2>
            {stats.data.largestProjects.length === 0 ? (
              <p className="text-muted-foreground text-sm">No projects yet.</p>
            ) : (
              <div className="bg-card rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Project</TableHead>
                      <TableHead>Owner</TableHead>
                      <TableHead className="text-right">
                        Size (all versions)
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {stats.data.largestProjects.map((project) => (
                      <TableRow key={project.id}>
                        <TableCell>
                          <Link
                            to={`/projects/${project.id}`}
                            className="hover:underline"
                          >
                            {project.title}
                          </Link>
                        </TableCell>
                        <TableCell>{project.owner.username}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatBytes(project.bytes)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </section>
        </>
      )}

      <LibraryCheckSection />

      <section className="grid gap-3">
        <h2 className="text-lg font-semibold">Backup and export</h2>
        <p className="text-muted-foreground max-w-prose text-sm">
          The database backup holds users, projects, collections and file
          details, but no model files. Restoring it is done with a shell script,
          not here.
        </p>
        <p className="text-muted-foreground max-w-prose text-sm">
          The library export is a ZIP of every version of every model file, in
          folders by category and project. It can be very large, and it can't be
          restored into Print Archive.
        </p>
        <div className="flex flex-wrap items-start gap-3">
          <DownloadButton
            href="/api/admin/backup"
            label="Download database backup"
            icon={DatabaseBackup}
          />
          <DownloadButton
            href="/api/admin/export"
            label="Export library"
            icon={FolderArchive}
          />
        </div>
      </section>
    </section>
  );
}
