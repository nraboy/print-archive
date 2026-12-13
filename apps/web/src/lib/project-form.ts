import {
  projectInputSchema,
  UNCATEGORIZED_ID,
  type Project,
  type ProjectData,
} from "@print-archive/shared";
import { zodFieldErrors, type FieldErrors } from "./forms";

export interface ProjectFormValues {
  title: string;
  description: string;
  categoryId: string;
  tags: string[];
  sourceUrl: string;
  designer: string;
  license: string;
}

export function emptyProjectValues(): ProjectFormValues {
  return {
    title: "",
    description: "",
    categoryId: UNCATEGORIZED_ID,
    tags: [],
    sourceUrl: "",
    designer: "",
    license: "none",
  };
}

export function projectToValues(project: Project): ProjectFormValues {
  return {
    title: project.title,
    description: project.description,
    categoryId: project.category.id,
    tags: project.tags,
    sourceUrl: project.sourceUrl ?? "",
    designer: project.designer ?? "",
    license: project.license,
  };
}

export function validateProject(
  values: ProjectFormValues,
): { data: ProjectData } | { errors: FieldErrors } {
  const parsed = projectInputSchema.safeParse(values);
  return parsed.success
    ? { data: parsed.data }
    : { errors: zodFieldErrors(parsed.error) };
}
