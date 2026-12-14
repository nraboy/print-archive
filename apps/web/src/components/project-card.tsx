import type { ProjectSummary } from "@print-archive/shared";
import { Box } from "lucide-react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";

/** Shown when a project has no thumbnail (e.g. FCStd only, or not rendered yet). */
export function ThumbnailPlaceholder({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "bg-muted text-muted-foreground flex aspect-[4/3] items-center justify-center",
        className,
      )}
    >
      <Box className="size-10 opacity-50" aria-hidden />
    </div>
  );
}

/**
 * Grid cards show only the thumbnail, the title and who it's by: the original
 * designer, or the owner when none is listed.
 */
export function ProjectCard({ project }: { project: ProjectSummary }) {
  return (
    <Link
      to={`/projects/${project.id}`}
      className="group focus-visible:ring-ring/50 bg-card grid overflow-hidden rounded-lg border outline-none focus-visible:ring-[3px]"
    >
      {project.thumbnailUrl ? (
        <img
          src={project.thumbnailUrl}
          alt={project.title}
          loading="lazy"
          decoding="async"
          className="bg-muted aspect-[4/3] w-full object-contain"
        />
      ) : (
        <ThumbnailPlaceholder />
      )}
      <div className="grid min-w-0 gap-0.5 p-3">
        <span className="line-clamp-2 font-medium break-words group-hover:underline">
          {project.title}
        </span>
        <span className="text-muted-foreground truncate text-sm">
          {project.designer?.toLowerCase() || project.owner.username}
        </span>
      </div>
    </Link>
  );
}

export function ProjectGrid({
  projects,
  label,
}: {
  projects: ProjectSummary[];
  label: string;
}) {
  return (
    <ul
      aria-label={label}
      className="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-4"
    >
      {projects.map((project) => (
        <li key={project.id}>
          <ProjectCard project={project} />
        </li>
      ))}
    </ul>
  );
}
