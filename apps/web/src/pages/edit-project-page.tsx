import {
  projectResponseSchema,
  type Project,
  type ProjectData,
} from "@print-archive/shared";
import { useMutation } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { z } from "zod";
import { ProjectFields } from "@/components/project-form";
import { ProjectFiles } from "@/components/project-files";
import { ProjectPhotos } from "@/components/project-photos";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useCanEdit } from "@/lib/auth";
import { serverErrors, type FieldErrors } from "@/lib/forms";
import {
  projectToValues,
  validateProject,
  type ProjectFormValues,
} from "@/lib/project-form";
import { useProject, useStoreProject } from "@/lib/projects";
import { NotFoundPage } from "@/pages/not-found-page";

function EditForm({ project }: { project: Project }) {
  const navigate = useNavigate();
  const storeProject = useStoreProject();
  const [values, setValues] = useState<ProjectFormValues>(() =>
    projectToValues(project),
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (data: ProjectData) =>
      api.patch(`/api/projects/${project.id}`, data, projectResponseSchema),
  });

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const result = validateProject(values);
    if ("errors" in result) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    save.mutate(result.data, {
      onSuccess: ({ project: updated }) => {
        storeProject(updated);
        void navigate(`/projects/${updated.id}`);
      },
      onError: (error) => {
        const { fields, message } = serverErrors(error);
        setErrors(fields);
        setFormError(message);
      },
    });
  };

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="bg-card grid gap-6 rounded-xl border p-6"
    >
      {formError && (
        <Alert variant="destructive">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      )}
      <ProjectFields values={values} onChange={setValues} errors={errors} />
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save changes"}
        </Button>
        <Button asChild variant="ghost">
          <Link to={`/projects/${project.id}`}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}

/** Set by the new project page when some photos couldn't be added. */
const stateSchema = z.object({ photoError: z.string() });

export function EditProjectPage() {
  const { id = "" } = useParams();
  const state = stateSchema.safeParse(useLocation().state);
  const project = useProject(id);

  if (project.isPending) return null;
  if (!project.data) return <NotFoundPage />;
  return (
    <EditProject
      project={project.data}
      photoError={state.success ? state.data.photoError : null}
    />
  );
}

function EditProject({
  project,
  photoError,
}: {
  project: Project;
  photoError: string | null;
}) {
  const canEdit = useCanEdit(project);
  if (!canEdit) return <NotFoundPage />;

  return (
    <section className="grid gap-6">
      <div className="flex items-center gap-3">
        <Button asChild variant="outline" size="icon">
          <Link to={`/projects/${project.id}`} aria-label="Back to project">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="text-2xl font-semibold tracking-tight">Edit project</h1>
      </div>
      {photoError && (
        <Alert variant="destructive">
          <AlertDescription>{photoError}</AlertDescription>
        </Alert>
      )}
      <EditForm project={project} />
      <ProjectPhotos project={project} />
      <ProjectFiles project={project} />
    </section>
  );
}
