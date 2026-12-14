import { dashboardSchema, type Dashboard } from "@print-archive/shared";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useId } from "react";
import { Link } from "react-router";
import { ProjectGrid } from "@/components/project-card";
import { Stat, StatGrid } from "@/components/stat";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useCurrentUser } from "@/lib/auth";
import { dateFormat, formatBytes } from "@/lib/projects";

const count = new Intl.NumberFormat();
const KIND_LABELS = {
  stl: "STL",
  fcstd: "FCStd",
  blend: "Blend",
  pdf: "PDF",
  step: "STEP",
  "3mf": "3MF",
} as const;

function Section({
  title,
  link,
  children,
}: {
  title: string;
  link?: { to: string; text: string };
  children: React.ReactNode;
}) {
  return (
    <section className="grid content-start gap-3">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-lg font-semibold">{title}</h2>
        {link && (
          <Link to={link.to} className="text-sm underline underline-offset-4">
            {link.text}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

/** A card of rows: a project link, a line of detail and a value. */
function RowList({
  title,
  rows,
}: {
  title: string;
  rows: {
    key: string;
    projectId: string;
    text: string;
    detail?: string;
    value: string;
  }[];
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="bg-card grid min-w-0 content-start gap-2 rounded-xl border p-6"
    >
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      <ul className="divide-y">
        {rows.map((row) => (
          <li
            key={row.key}
            className="flex items-center justify-between gap-4 py-2.5 text-sm last:pb-0"
          >
            <div className="grid min-w-0">
              <Link
                to={`/projects/${row.projectId}`}
                className="truncate font-medium hover:underline"
                title={row.text}
              >
                {row.text}
              </Link>
              {row.detail && (
                <span className="text-muted-foreground truncate">
                  {row.detail}
                </span>
              )}
            </div>
            <span className="text-muted-foreground shrink-0 tabular-nums">
              {row.value}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function OwnProjects({
  data,
  username,
}: {
  data: Dashboard;
  username: string;
}) {
  if (data.projects === 0) {
    return (
      <div className="bg-card grid justify-items-center gap-4 rounded-xl border p-10 text-center">
        <div className="grid gap-1">
          <h2 className="text-lg font-semibold">No projects yet</h2>
          <p className="text-muted-foreground text-sm">
            Projects you add to the library show up here.
          </p>
        </div>
        <Button asChild>
          <Link to="/projects/new">
            <Plus />
            Add your first project
          </Link>
        </Button>
      </div>
    );
  }
  return (
    <>
      <Section
        title="Your newest projects"
        link={{
          to: `/?owner=${encodeURIComponent(username)}`,
          text: "View all your projects",
        }}
      >
        <ProjectGrid
          projects={data.newestProjects}
          label="Your newest projects"
        />
      </Section>
      <div className="grid gap-6 lg:grid-cols-2">
        <RowList
          title="Latest uploads"
          rows={data.latestUploads.map((upload) => ({
            key: upload.versionId,
            projectId: upload.project.id,
            text: upload.project.title,
            detail: `${upload.name} · ${KIND_LABELS[upload.kind]} · v${upload.version}`,
            value: dateFormat.format(new Date(upload.createdAt)),
          }))}
        />
        <RowList
          title="Largest projects"
          rows={data.largestProjects.map((project) => ({
            key: project.id,
            projectId: project.id,
            text: project.title,
            value: formatBytes(project.bytes),
          }))}
        />
      </div>
    </>
  );
}

/** The signed-in user's own overview (the admin has another for everyone). */
export function DashboardPage() {
  const { data: user } = useCurrentUser();
  const dashboard = useQuery({
    // Per user, so nobody sees the previous account's numbers.
    queryKey: ["dashboard", user?.id],
    enabled: Boolean(user),
    queryFn: ({ signal }) =>
      api.get("/api/dashboard", dashboardSchema, { signal }),
  });
  const data = dashboard.data;

  return (
    <section className="grid gap-8">
      <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
      {dashboard.isError && (
        <p className="text-destructive">Couldn't load your dashboard.</p>
      )}
      {data && user && (
        <>
          <StatGrid>
            <Stat label="Your projects" value={count.format(data.projects)} />
            <Stat label="Your files" value={count.format(data.files)} />
            <Stat label="Storage used" value={formatBytes(data.storageBytes)} />
            <Stat
              label="Your collections"
              value={count.format(data.collections)}
            />
          </StatGrid>
          <OwnProjects data={data} username={user.username} />
          {data.recentlySaved.length > 0 && (
            <Section
              title="Recently saved to collections"
              link={{ to: "/collections", text: "View collections" }}
            >
              <ProjectGrid
                projects={data.recentlySaved}
                label="Recently saved to collections"
              />
            </Section>
          )}
        </>
      )}
    </section>
  );
}
